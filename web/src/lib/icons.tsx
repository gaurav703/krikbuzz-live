const shapes = {
  bell: <path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20h4" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1-5 4-7 8-7s7 2 8 7" /></>,
  match: <><rect x="3" y="5" width="18" height="14" rx="1.5" /><path d="M9 5v14M15 5v14" /></>,
  predict: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /></>,
  chat: <path d="M4 5h16v11H10l-5 4v-4H4z" />,
  ask: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.1.9-1.1 1.8M12 17h.01" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
  send: <path d="M5 12h14M13 6l6 6-6 6" />,
  stop: <rect x="7" y="7" width="10" height="10" fill="currentColor" />,
  lock: <><rect x="5" y="11" width="14" height="9" rx="1.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  admin: <><circle cx="9" cy="15" r="5.5" /><path d="M6.5 10.5c2 2.5 3 5.5 2.5 10M15 5h6M18 2v6" /></>,
  back: <path d="M15 5l-7 7 7 7" />,
};

export function Icon({ name, size = 24 }: { name: keyof typeof shapes; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shapes[name]}</svg>
  );
}
