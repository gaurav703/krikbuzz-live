import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '../lib/icons';
import type { ChatMessage, LiveMatchState } from '../lib/live-feed';

type Props = { live: LiveMatchState; session: { token: string; user: { id: string } } | null; active: boolean; onSessionExpired: () => void };

export function Chat({ live, session, active, onSessionExpired }: Props) {
  const [history, setHistory] = useState<ChatMessage[]>();
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [text, setText] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const log = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);

  // Chat isn't replayed over the socket, so reload recent messages on reconnect.
  const connected = live.connection === 'live';
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/matches/demo/chat', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Chat unavailable');
        setHistory((await response.json()).messages);
        setFailed(false);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [connected, reload]);

  const byId = new Map([...(history ?? []), ...live.chat].map((message) => [message.id, message]));
  const messages = [...byId.values()].sort((a, b) => Number(a.id) - Number(b.id)).slice(-50);
  const latest = messages.at(-1)?.id;
  useEffect(() => {
    if (atEnd.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [latest, active]);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!session || pending || !text.trim()) return;
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/matches/demo/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(20000),
      });
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? 'Please try again.');
        return;
      }
      atEnd.current = true;
      setHistory((current) => [...(current ?? []), result.message]);
      setText('');
    } catch {
      setError('Could not confirm your message was sent. Check the chat before trying again.');
      setReload((count) => count + 1);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="talk">
      <h2 className="visually-hidden">Fan chat</h2>
      <div
        className="talk-log" ref={log} role="log" aria-label="Chat messages" tabIndex={0}
        onScroll={({ currentTarget: list }) => { atEnd.current = list.scrollHeight - list.scrollTop - list.clientHeight < 40; }}
      >
        {!history && !failed && <p className="muted">Loading messages…</p>}
        {failed && <p className="error" role="alert">Couldn’t load the chat. <button type="button" className="link" onClick={() => setReload((count) => count + 1)}>Retry</button></p>}
        {history && !messages.length && <p className="muted">No messages yet. Say hello.</p>}
        {messages.map((message) => {
          const mine = message.userId === session?.user.id;
          return <p key={message.id} className="bubble" data-mine={mine}><b className={mine ? 'visually-hidden' : undefined}>{mine ? 'You' : message.name}</b>{message.text}</p>;
        })}
      </div>
      {session ? (
        <form className="composer" onSubmit={send}>
          {error && <p className="error" role="alert">{error}</p>}
          <input aria-label="Message" placeholder="Message the fans" value={text} onChange={(event) => setText(event.target.value)} maxLength={280} autoComplete="off" required />
          <button type="submit" className="square" aria-label={pending ? 'Sending…' : 'Send'} aria-disabled={pending}><Icon name="send" /></button>
        </form>
      ) : (
        <div className="gate">
          <p>Join the chat with a free account.</p>
          <a className="button" href="#signup">Create account</a>
          <a className="button secondary" href="#login">Log in</a>
        </div>
      )}
    </div>
  );
}
