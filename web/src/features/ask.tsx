import { useEffect, useRef, useState } from 'react';
import { Icon } from '../lib/icons';
import { useSpeech } from '../lib/speech';

const suggestions = ['Who is the top scorer?', 'What’s the current run rate?', 'How many runs came from the last over?'];

export function Ask() {
  const [question, setQuestion] = useState('');
  const [exchanges, setExchanges] = useState<{ question: string; answer?: string }[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const speech = useSpeech(setQuestion);
  const listening = speech.status === 'listening';
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [exchanges, listening]);

  async function ask(asked: string) {
    if (pending || !asked.trim()) return;
    setPending(true);
    speech.reset();
    setError('');
    setExchanges((current) => [...current.slice(-9), { question: asked }]);
    try {
      const response = await fetch('/api/matches/demo/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: asked }),
        signal: AbortSignal.timeout(20000),
      });
      const body = await response.json();
      if (response.ok) {
        setExchanges((current) => [...current.slice(0, -1), { question: asked, answer: body.answer }]);
        setQuestion('');
        return;
      }
      setError(body.error ?? 'Please try again.');
    } catch {
      setError('Could not get an answer. Try again in a moment.');
    } finally {
      // A question without an answer stays in the field to try again.
      setExchanges((current) => current.filter(({ answer }) => answer !== undefined));
      setPending(false);
    }
  }

  return (
    <div className="talk">
      <h2 className="visually-hidden">Ask the match</h2>
      {listening ? (
        <div className="listening">
          <span><Icon name="mic" size={44} /></span>
          <p className="listening-title">Listening…</p>
          <p className="muted">You can check the words before you send them. Your browser may use an online speech service.</p>
        </div>
      ) : (
        <div className="talk-log" ref={log} role="log" aria-label="Questions and answers" tabIndex={0}>
          {!exchanges.length && <p className="muted">Ask about the score, run rate, target, top scorer, wickets or the last over. Answers come from this match’s recorded balls.</p>}
          {exchanges.map(({ question: asked, answer }, index) => (
            <div key={index} className="exchange">
              <p className="bubble" data-mine="true">{asked}</p>
              {answer === undefined ? <p className="bubble">Checking the scorebook…</p> : <p className="bubble answer">{answer}</p>}
            </div>
          ))}
        </div>
      )}
      <div className="suggestions" role="group" aria-label="Example questions" hidden={listening}>
        {suggestions.map((text) => (
          <button key={text} type="button" aria-disabled={pending} onClick={() => void ask(text)}>{text}</button>
        ))}
      </div>
      <form className="composer" onSubmit={(event) => { event.preventDefault(); void ask(question); }}>
        <p className="muted" role="status">
          {!speech.supported && 'Voice input isn’t supported in this browser. You can type any question.'}
          {speech.status === 'done' && 'Check your question, then send it.'}
        </p>
        {(speech.error || error) && <p className="error" role="alert">{speech.error || error}</p>}
        <input aria-label="Your question" placeholder="Ask about this match" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={300} autoComplete="off" required />
        {speech.supported && (
          <button type="button" className="square" data-tone={listening ? 'stop' : 'quiet'} aria-label={listening ? 'Stop listening' : 'Speak'} onClick={speech.toggle}><Icon name={listening ? 'stop' : 'mic'} /></button>
        )}
        <button type="submit" className="square" aria-label="Ask" aria-disabled={pending}><Icon name="send" /></button>
      </form>
    </div>
  );
}
