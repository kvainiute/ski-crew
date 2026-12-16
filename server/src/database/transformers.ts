import type { ValueTransformer } from 'typeorm';

// pg returns bigint as a string; seq values stay far below Number.MAX_SAFE_INTEGER.
export const bigintToNumber: ValueTransformer = {
  to: (value: number | null | undefined) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};
