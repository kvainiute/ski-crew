export const INVALID_JSON_EVENT = 'internal:invalid_json';
export const UNKNOWN_TYPE_EVENT = 'internal:unknown_type';

const CLIENT_TYPES = new Set(['hello', 'points']);

type Frame = string | Buffer | ArrayBuffer | Buffer[];

function frameToText(data: Frame): string {
  if (typeof data === 'string') return data;
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  return Buffer.from(data).toString('utf8');
}

// Maps protocol messages ({ type, ... }) onto the { event, data } shape Nest's WsAdapter routes on,
// and turns bad frames into events of their own so they get an error reply instead of being dropped.
export function parseClientFrame(data: Frame): { event: string; data: unknown } {
  let message: unknown;
  try {
    message = JSON.parse(frameToText(data));
  } catch {
    return { event: INVALID_JSON_EVENT, data: null };
  }
  const type =
    typeof message === 'object' && message !== null && 'type' in message ? message.type : undefined;
  if (typeof type === 'string' && CLIENT_TYPES.has(type)) {
    return { event: type, data: message };
  }
  return { event: UNKNOWN_TYPE_EVENT, data: null };
}
