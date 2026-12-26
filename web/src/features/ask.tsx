import { useState } from 'react';

const suggestions = ['Who is the top scorer?', 'What’s the current run rate?', 'How many runs came from the last over?'];

export function Ask() {
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<{ question: string; answer: string }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function ask(asked: string) {
    if (pending || !asked.trim()) return;
    setPending(true);
    setError('');
    setResult(undefined);
    try {
      const response = await fetch('/api/matches/demo/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: asked }),
        signal: AbortSignal.timeout(10000),
      });
      const body = await response.json();
      if (response.ok) setResult({ question: asked, answer: body.answer });
      else setError(body.error ?? 'Please try again.');
    } catch {
      setError('Could not get an answer. Try again in a moment.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="ask-heading">
      <h2 id="ask-heading">Ask the match</h2>
      <form onSubmit={(event) => { event.preventDefault(); void ask(question); }}>
        <label>Your question<input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={300} autoComplete="off" required /></label>
        <button type="submit" aria-disabled={pending}>{pending ? 'Checking the scorebook…' : 'Ask'}</button>
      </form>
      <div className="suggestions" role="group" aria-label="Example questions">
        {suggestions.map((text) => (
          <button key={text} type="button" aria-disabled={pending} onClick={() => { setQuestion(text); void ask(text); }}>{text}</button>
        ))}
      </div>
      <div aria-live="polite">
        {result && <p className="answer"><span>{result.question}</span>{result.answer}</p>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
