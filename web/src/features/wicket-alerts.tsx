import { useEffect, useState } from 'react';

type State = 'checking' | 'unsupported' | 'unavailable' | 'blocked' | 'off' | 'on';
const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const path = '/api/matches/demo/push-subscriptions';

const toBase64Url = (buffer: ArrayBuffer | null) => btoa(String.fromCharCode(...new Uint8Array(buffer ?? new ArrayBuffer(0))))
  .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const toBytes = (key: string) => Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (character) => character.charCodeAt(0));

async function send(method: 'POST' | 'DELETE', body: object) {
  const response = await fetch(path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Subscription update failed');
}

export function WicketAlerts() {
  const [state, setState] = useState<State>(supported ? 'checking' : 'unsupported');
  const [publicKey, setPublicKey] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!supported) return;
    let active = true;
    async function check() {
      const response = await fetch('/api/push/key', { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('Alerts unavailable');
      const { publicKey: key } = await response.json() as { publicKey: string | null };
      const registration = await navigator.serviceWorker.getRegistration();
      let subscription = await registration?.pushManager.getSubscription() ?? null;
      if (subscription && key && toBase64Url(subscription.options.applicationServerKey) !== key) {
        // The server's key changed, so this subscription can no longer receive alerts.
        await subscription.unsubscribe();
        subscription = null;
      }
      // Register again in case the server lost or expired this subscription.
      if (subscription && key) await send('POST', subscription.toJSON());
      if (!active) return;
      setPublicKey(key ?? '');
      setState(!key ? 'unavailable' : Notification.permission === 'denied' ? 'blocked' : subscription ? 'on' : 'off');
    }
    setError('');
    check().catch(() => { if (active) setError('Couldn’t check wicket alerts.'); });
    return () => { active = false; };
  }, [reload]);

  async function change(action: () => Promise<State>) {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      setState(await action());
    } catch {
      setError('Couldn’t update wicket alerts. Try again in a moment.');
    } finally {
      setPending(false);
    }
  }

  const enable = () => change(async () => {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
    const registration = await navigator.serviceWorker.ready;
    // Chrome can wait forever here if it can't reach its push service.
    const subscription = await Promise.race([
      registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(publicKey) }),
      new Promise<never>((_resolve, reject) => { setTimeout(() => reject(new Error('Push service timed out')), 20000); }),
    ]);
    try {
      await send('POST', subscription.toJSON());
    } catch (failure) {
      await subscription.unsubscribe();
      throw failure;
    }
    return 'on';
  });

  const disable = () => change(async () => {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      await subscription.unsubscribe();
      // The server also drops it when the push service reports it as gone.
      await send('DELETE', { endpoint: subscription.endpoint }).catch(() => undefined);
    }
    return 'off';
  });

  const usable = state === 'off' || state === 'on';
  return (
    <div className="alerts">
      <header>
        <h2 id="alerts-heading">Wicket alerts</h2>
        {usable && <button type="button" className="switch" role="switch" aria-checked={state === 'on'} aria-labelledby="alerts-heading" aria-disabled={pending} onClick={state === 'off' ? enable : disable} />}
      </header>
      <p className="muted" role="status">
        {pending && 'Please wait…'}
        {!pending && state === 'checking' && !error && 'Checking this browser…'}
        {state === 'unsupported' && 'This browser doesn’t support alerts here. On iPhone or iPad, add the app to your Home Screen and open it from there.'}
        {state === 'unavailable' && 'Wicket alerts aren’t available right now.'}
        {!pending && state === 'blocked' && 'Notifications are blocked. Allow them for this site in your browser settings, then reload.'}
        {!pending && state === 'off' && 'Off. Turn this on to hear about every wicket, even with the page closed. That can be more than one a minute.'}
        {!pending && state === 'on' && 'On for this browser. You’ll hear about every wicket, even with the page closed. That can be more than one a minute.'}
      </p>
      {error && (
        <p className="error" role="alert">{error} {state === 'checking' && <button type="button" className="link" onClick={() => setReload((count) => count + 1)}>Retry</button>}</p>
      )}
    </div>
  );
}
