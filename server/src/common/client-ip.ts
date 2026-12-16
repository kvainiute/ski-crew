import type { IncomingMessage } from 'node:http';

export function clientIp(request: IncomingMessage, trustedProxyHops: number): string {
  const remote = request.socket.remoteAddress ?? 'unknown';
  if (trustedProxyHops === 0) {
    return remote;
  }
  const header = request.headers['x-forwarded-for'];
  const forwarded = (Array.isArray(header) ? header.join(',') : (header ?? ''))
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return forwarded[forwarded.length - trustedProxyHops] ?? remote;
}
