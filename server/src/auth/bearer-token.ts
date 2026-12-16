import type { Request } from 'express';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function readBearerToken(request: Request): string | null {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice('Bearer '.length).trim();
  return TOKEN_PATTERN.test(token) ? token : null;
}
