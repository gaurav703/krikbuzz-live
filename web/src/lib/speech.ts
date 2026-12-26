import { useEffect, useRef, useState } from 'react';

type ResultEvent = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type Recognition = {
  lang: string;
  interimResults: boolean;
  onresult: ((event: ResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type SpeechWindow = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

const { SpeechRecognition, webkitSpeechRecognition } = window as SpeechWindow;
const Recognizer = SpeechRecognition ?? webkitSpeechRecognition;

const messages: Record<string, string> = {
  'not-allowed': 'Microphone access is blocked. Allow it in your browser settings, or type your question.',
  'service-not-allowed': 'Voice input is turned off in this browser. Type your question instead.',
  'audio-capture': 'No microphone was found. Type your question instead.',
  'no-speech': 'We didn’t hear anything. Try again, or type your question.',
  network: 'Voice input needs a connection to your browser’s speech service. Type your question instead.',
};

export function useSpeech(onTranscript: (text: string) => void) {
  const [status, setStatus] = useState<'idle' | 'listening' | 'done'>('idle');
  const [error, setError] = useState('');
  const recognition = useRef<Recognition | null>(null);
  useEffect(() => () => recognition.current?.abort(), []);

  function toggle() {
    if (!Recognizer) return;
    if (recognition.current) {
      recognition.current.stop();
      return;
    }
    const current = new Recognizer();
    recognition.current = current;
    let heard = false;
    let failed = false;
    current.lang = 'en-IN';
    current.interimResults = true;
    current.onresult = ({ results }) => {
      const transcript = Array.from(results, (result) => result[0].transcript).join('').trim();
      if (!transcript) return;
      heard = true;
      onTranscript(transcript);
    };
    current.onerror = ({ error: code }) => {
      if (code === 'aborted') return;
      failed = true;
      setError(messages[code] ?? 'Voice input stopped working. Type your question instead.');
    };
    current.onend = () => {
      recognition.current = null;
      setStatus(heard ? 'done' : 'idle');
      if (!heard && !failed) setError(messages['no-speech']);
    };
    setError('');
    setStatus('listening');
    try {
      current.start();
    } catch {
      recognition.current = null;
      setStatus('idle');
      setError('Voice input couldn’t start. Type your question instead.');
    }
  }

  return { supported: Boolean(Recognizer), status, error, toggle, reset: () => setStatus('idle') };
}
