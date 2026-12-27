import { useEffect, useRef, useState } from 'react';

export type Score = {
  innings: number;
  matchNumber: number;
  inningsInMatch: number;
  battingTeam: string;
  battingShortName: string;
  bowlingTeam: string;
  bowlingShortName: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  maxOvers: number;
  runRate: number;
  target: number | null;
  completed: boolean;
};

export type Ball = {
  type: 'ball';
  seq: number;
  innings: number;
  over: number;
  batter: string;
  bowler: string;
  batRuns: number;
  extras: number;
  extraType: 'wide' | 'no-ball' | null;
  wicket: boolean;
  score: Score;
  commentary?: string | null;
};

export type ChatMessage = { id: string; userId: string; name: string; text: string; createdAt: string };

type Match = { id: string; latestSeq: number; score: Score };
type Feed = { score: Score; balls: Ball[]; savedAt: number };
export type LeaderboardEntry = { rank: number; userId: string; name: string; points: number };
type Settlement = { innings: number; over: number; leaderboard: LeaderboardEntry[] };
export type Recap = { innings: number; score: Score; highlights: string[] };
export type MatchControl = { mode: 'automatic' | 'manual'; intervalSeconds: number };
// `nextMatchIn` is set after a finished match: seconds to the next one, or null when it waits for the admin.
export type LiveMatchState = { waiting: boolean; nextMatchIn?: number | null; control?: MatchControl; feed?: Feed; connection: Connection; settlement?: Settlement; chat: ChatMessage[]; recap?: Recap; retryNow: () => void };
const historySize = 18;

// Replaying a long absence ball by ball is slow, so older snapshots reload the recent score.
const maxReplayAgeMs = 10 * 60 * 1000;

const cacheKey = 'krikbuzz:demo:feed';
type Connection = 'loading' | 'live' | 'retrying';

function savedFeed(): Feed | undefined {
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) ?? 'null');
    if (cached?.score && Array.isArray(cached.balls) && Number.isInteger(cached.balls.at(-1)?.seq) && Number.isFinite(cached.savedAt)) {
      return cached;
    }
  } catch {
    // Storage may be unavailable in a private browser session.
  }
}

async function getJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) });
  if (!response.ok) throw new Error('Match data unavailable');
  return response.json();
}

export function useLiveMatch(): LiveMatchState {
  const [feed, setFeed] = useState<Feed>();
  const [connection, setConnection] = useState<Connection>('loading');
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [recap, setRecap] = useState<Recap>();
  const [settlement, setSettlement] = useState<Settlement>();
  const [control, setControl] = useState<MatchControl>();
  // True when the match is quiet, such as while an admin decides the next ball.
  const [waiting, setWaiting] = useState(false);
  const [nextMatchIn, setNextMatchIn] = useState<number | null>();

  const reconnect = useRef(() => {});

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let snapshot = savedFeed();
    let cursor = snapshot?.balls.at(-1)?.seq ?? 0;
    let socket: WebSocket | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let watchdog: ReturnType<typeof setTimeout>;
    let attempts = 0;
    let lastBallAt = Date.now();
    // Commentary can arrive just before a replayed ball, so keep it by sequence.
    const commentary = new Map<number, string>();
    if (snapshot) setFeed(snapshot);

    function apply(balls: Ball[], initialScore?: Score) {
      const fresh = balls.filter((ball) => ball.seq > cursor);
      if (!fresh.length && !initialScore) return;
      for (const [index, ball] of fresh.entries()) {
        if (ball.seq !== cursor + index + 1 || !ball.score) throw new Error('Gap in match history');
      }
      const last = fresh.at(-1);
      const score = last?.score ?? initialScore;
      if (!score) return;
      cursor = last?.seq ?? cursor;
      save({ score, balls: [...(snapshot?.balls ?? []), ...fresh.map(withCommentary)].slice(-historySize), savedAt: Date.now() });
    }

    function save(next: Feed) {
      snapshot = next;
      setFeed(next);
      try {
        localStorage.setItem(cacheKey, JSON.stringify(next));
      } catch {
        // The in-memory cursor still handles reconnects in this tab.
      }
    }

    function addCommentary(entries: { seq: number; text: string }[]) {
      for (const { seq, text } of entries) commentary.set(seq, text);
      for (const seq of commentary.keys()) if (seq <= cursor - historySize) commentary.delete(seq);
      if (snapshot) save({ ...snapshot, balls: snapshot.balls.map(withCommentary) });
    }

    const withCommentary = (ball: Ball): Ball => ({ ...ball, commentary: ball.commentary ?? commentary.get(ball.seq) ?? null });

    // Commentary is not replayed for balls this tab already has.
    async function loadMissedCommentary() {
      const first = snapshot?.balls.find((ball) => !ball.commentary);
      if (!first) return;
      try {
        const { balls } = await getJson<{ balls: Ball[] }>(`/api/matches/demo/balls?since=${first.seq - 1}`, signal);
        if (!signal.aborted) addCommentary(balls.flatMap(({ seq, commentary: text }) => text ? [{ seq, text }] : []));
      } catch {
        // The ball outcome is still shown without its commentary.
      }
    }

    function retry(repairGap = false) {
      clearTimeout(watchdog);
      clearTimeout(retryTimer);
      socket?.close();
      socket = undefined;
      if (signal.aborted) return;
      setConnection('retrying');
      const delay = Math.min(10000, 500 * 2 ** attempts++) + Math.random() * 250;
      retryTimer = setTimeout(() => {
        retryTimer = undefined;
        void connect(repairGap);
      }, delay);
    }

    async function connect(repairGap = false) {
      try {
        if (!snapshot || Date.now() - snapshot.savedAt > maxReplayAgeMs) {
          const { matches } = await getJson<{ matches: Match[] }>('/api/matches', signal);
          const demo = matches.find((match) => match.id === 'demo');
          if (!demo) throw new Error('Demo match unavailable');
          const since = Math.max(0, demo.latestSeq - historySize);
          const { balls } = await getJson<{ balls: Ball[] }>(`/api/matches/demo/balls?since=${since}`, signal);
          if (signal.aborted) return;
          snapshot = undefined;
          cursor = since;
          apply(balls, demo.score);
        } else if (repairGap) {
          const { balls } = await getJson<{ balls: Ball[] }>(`/api/matches/demo/balls?since=${cursor}`, signal);
          if (signal.aborted) return;
          apply(balls);
        }

        const url = new URL('/ws', location.href);
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        url.searchParams.set('matchId', 'demo');
        url.searchParams.set('since', String(cursor));
        const active = new WebSocket(url);
        socket = active;

        function watch() {
          clearTimeout(watchdog);
          // Balls or heartbeats arrive every few seconds. A silent connection may
          // survive a network switch without the browser receiving a close frame.
          watchdog = setTimeout(() => retry(), 10000);
        }
        watch();
        active.onopen = () => { void loadMissedCommentary(); };
        active.onmessage = (event) => {
          if (socket !== active || signal.aborted) return;
          try {
            const message = JSON.parse(event.data);
            if (message.type === 'leaderboard') setSettlement(message);
            if (message.type === 'commentary') addCommentary([{ seq: message.ballSeq, text: message.commentary }]);
            if (message.type === 'recap') setRecap(message.recap);
            if (message.type === 'chat') setChat((current) => [...current, message.message].slice(-50));
            if (message.type === 'control') setControl(message.control);
            if (message.type === 'heartbeat') {
              if (message.latestSeq !== cursor) throw new Error('Gap in match history');
              setNextMatchIn(message.nextMatchIn);
              setWaiting(Date.now() - lastBallAt > 5000);
            } else if (message.type === 'ball') {
              apply([message]);
              setNextMatchIn(undefined);
              setWaiting(false);
              lastBallAt = Date.now();
            }
            else return;
            attempts = 0;
            setConnection('live');
            watch();
          } catch {
            retry(true);
          }
        };
        active.onclose = (event) => {
          if (socket !== active || signal.aborted) return;
          if (event.code === 1008) {
            // A recreated demo database can have a lower sequence than this tab.
            snapshot = undefined;
            cursor = 0;
          }
          retry();
        };
      } catch {
        retry(repairGap);
      }
    }

    window.addEventListener('offline', () => {
      if (socket) retry();
    }, { signal });
    reconnect.current = () => {
      if (retryTimer === undefined) return;
      clearTimeout(retryTimer);
      retryTimer = undefined;
      void connect();
    };
    window.addEventListener('online', () => reconnect.current(), { signal });

    void connect();
    return () => {
      controller.abort();
      clearTimeout(retryTimer);
      clearTimeout(watchdog);
      socket?.close();
    };
  }, []);

  return { feed, waiting: waiting && connection === 'live', control, nextMatchIn, connection, settlement, chat, recap, retryNow: () => reconnect.current() };
}
