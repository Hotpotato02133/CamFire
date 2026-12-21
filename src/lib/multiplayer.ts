import type { WeaponId } from './weapons';

export type MatchMode = 'skirmish' | 'quickdraw' | 'ffa';

export interface RoomRecord {
  _id: string;
  code: string;
  hostId: string;
  status: 'lobby' | 'active' | 'ended';
  mode: MatchMode;
  maxPlayers: number;
  createdAt: number;
}

export interface RoomPlayerRecord {
  _id: string;
  roomId: string;
  userId: string;
  callsign: string;
  weaponId: WeaponId;
  hp: number;
  kills: number;
  deaths: number;
  isInCover: boolean;
  isAlive: boolean;
  yawDeg: number;
  pitchDeg: number;
  yawOffsetDeg: number;
  joinedAt: number;
  lastSeenAt: number;
}

export interface MatchEventRecord {
  _id: string;
  roomId: string;
  type:
    | 'fire'
    | 'hit_confirm'
    | 'hit_blocked'
    | 'reload'
    | 'respawn'
    | 'kick'
    | 'start'
    | 'end'
    | 'recalibrate';
  shotId?: string;
  actorId: string;
  targetId?: string;
  weaponId?: WeaponId;
  yawDeg?: number;
  pitchDeg?: number;
  damage?: number;
  nextHp?: number;
  isKill?: boolean;
  zone?: 'center' | 'body';
  createdAt: number;
}

export interface RoomStateSnapshot {
  room: RoomRecord;
  players: RoomPlayerRecord[];
  events: MatchEventRecord[];
}

export interface ActiveMatchSession {
  mode: 'solo' | 'multiplayer';
  userId: string;
  callsign: string;
  weaponId: WeaponId;
  roomId?: string;
  roomCode?: string;
  players?: RoomPlayerRecord[];
}

const PLAYER_ID_KEY = 'camfire_player_id';

export function getOrCreatePlayerId(): string {
  try {
    const existing = localStorage.getItem(PLAYER_ID_KEY);
    if (existing) return existing;
    const next =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `cf-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
    localStorage.setItem(PLAYER_ID_KEY, next);
    return next;
  } catch {
    return `cf-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  }
}

export function createShotId(userId: string): string {
  return `${userId.slice(0, 6)}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

export function assignSectorBearings(
  players: RoomPlayerRecord[],
  selfId: string,
): Record<string, number> {
  const others = players.filter((p) => p.userId !== selfId);
  const map: Record<string, number> = {};
  if (others.length === 0) return map;

  if (others.length === 1) {
    map[others[0].userId] = 0;
    return map;
  }
  const step = 360 / others.length;
  others.forEach((p, idx) => {
    map[p.userId] = (idx * step) % 360;
  });
  return map;
}
