import type { Request, Response } from 'express';

// Caps requests per address in a fixed window. Each process keeps its own count.
export function createAddressLimit(limit: number, windowMs: number) {
  let windowStart = Date.now();
  let counts = new Map<string, number>();
  return (request: Request, response: Response) => {
    if (Date.now() - windowStart >= windowMs) {
      windowStart = Date.now();
      counts = new Map();
    }
    const address = request.ip ?? '';
    const used = (counts.get(address) ?? 0) + 1;
    counts.set(address, used);
    if (used <= limit) return true;
    response.set('Retry-After', String(Math.max(1, Math.ceil((windowStart + windowMs - Date.now()) / 1000))));
    response.status(429).json({ error: 'Too many requests. Try again in a minute.' });
    return false;
  };
}
