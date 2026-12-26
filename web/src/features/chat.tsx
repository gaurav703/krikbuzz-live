import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ChatMessage, LiveMatchState } from '../lib/live-feed';

type Props = { live: LiveMatchState; session: { token: string } | null; onSessionExpired: () => void };

export function Chat({ live, session, onSessionExpired }: Props) {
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
  }, [latest]);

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
        signal: AbortSignal.timeout(15000),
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
    <section className="panel" aria-labelledby="chat-heading">
      <h2 id="chat-heading">Fan chat</h2>
      {!history && !failed && <p className="score-message">Loading messages…</p>}
      {failed && <p className="error" role="alert">Couldn’t load the chat. <button type="button" className="switch" onClick={() => setReload((count) => count + 1)}>Retry</button></p>}
      {history && !messages.length && <p className="score-message">No messages yet. Say hello.</p>}
      {!!messages.length && (
        <div
          className="chat-log" ref={log} role="log" aria-label="Chat messages" tabIndex={0}
          onScroll={({ currentTarget: list }) => { atEnd.current = list.scrollHeight - list.scrollTop - list.clientHeight < 40; }}
        >
          <ol>
            {messages.map((message) => <li key={message.id}><strong>{message.name}</strong>{message.text}</li>)}
          </ol>
        </div>
      )}
      {session ? (
        <form onSubmit={send}>
          <label>Message<input value={text} onChange={(event) => setText(event.target.value)} maxLength={280} autoComplete="off" required /></label>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" aria-disabled={pending}>{pending ? 'Sending…' : 'Send'}</button>
        </form>
      ) : <p className="score-message"><a href="#account">Log in or sign up</a> to join the chat.</p>}
    </section>
  );
}
