import type { Team } from '../types';

export type Shot = { hit: boolean; hits: number; frames: number; area: number; peak: number };
export type CamError = 'DENIED' | 'NO_CAMERA' | 'UNSUPPORTED' | 'OTHER';
export type CamHandle = { fire: () => Promise<Shot>; retry: () => void };
export type CamProps = {
  /** The colour of the enemy light to look for. */
  color: Team;
  onLight: (seen: boolean) => void;
  onReady: () => void;
  onError: (code: CamError) => void;
};

export const TEAM = {
  red: { label: 'Red', hex: '#E8352C', soft: '#FFD0CC' },
  green: { label: 'Green', hex: '#27A319', soft: '#CFF8C4' },
  blue: { label: 'Blue', hex: '#1E6BFF', soft: '#CFE0FF' },
} as const;
