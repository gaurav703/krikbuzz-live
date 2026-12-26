import { useEffect, useState } from 'react';
import type { LiveMatchState, Recap as InningsRecap } from '../lib/live-feed';

export function Recap({ live }: { live: LiveMatchState }) {
  const [loaded, setLoaded] = useState<InningsRecap | null>();
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const connected = live.connection === 'live';
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/matches/demo/recap', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Recap unavailable');
        setLoaded((await response.json()).recap);
        setFailed(false);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [connected, reload]);

  // A request can finish after a newer recap arrives over the socket.
  const recap = live.recap && live.recap.innings >= (loaded?.innings ?? 0) ? live.recap : loaded;
  return (
    <section className="panel recap" aria-labelledby="recap-heading">
      <h2 id="recap-heading">Last innings recap</h2>
      {recap ? (
        <>
          <p className="prediction-over">{recap.score.battingTeam} {recap.score.runs}/{recap.score.wickets} · Match {recap.score.matchNumber}, innings {recap.score.inningsInMatch}</p>
          <ul>{recap.highlights.map((text) => <li key={text}>{text}</li>)}</ul>
        </>
      ) : failed ? (
        <p className="error" role="alert">Couldn’t load the recap. <button type="button" className="switch" onClick={() => setReload((count) => count + 1)}>Retry</button></p>
      ) : (
        <p className="score-message">{loaded === null ? 'Three highlights appear here when an innings ends.' : 'Loading the recap…'}</p>
      )}
    </section>
  );
}
