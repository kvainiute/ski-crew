export const MEMBER_COLOURS = [
  '#E4572E',
  '#3E8EDE',
  '#2BB673',
  '#F2A541',
  '#9B5DE5',
  '#F15BB5',
  '#00BBF9',
  '#8AC926',
  '#FF924C',
  '#6A4C93',
  '#1982C4',
  '#C5283D',
] as const;

export function pickColour(taken: readonly string[]): string {
  const free = MEMBER_COLOURS.find((colour) => !taken.includes(colour));
  return free ?? MEMBER_COLOURS[taken.length % MEMBER_COLOURS.length] ?? MEMBER_COLOURS[0];
}
