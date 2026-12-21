import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { WeaponId } from './weapons';

export type MatchMode = 'skirmish' | 'quickdraw' | 'ffa';

export interface RoomRecord {
  id: string;
  code: string;
  host_id: string;
  status: 'lobby' | 'active' | 'ended';
  mode: MatchMode;
  max_players: number;
}

export interface RoomPlayerRecord {
  room_id: string;
  user_id: string;
  callsign: string;
  weapon_id: WeaponId;
  hp: number;
  kills: number;
  deaths: number;
  is_in_cover: boolean;
  is_alive: boolean;
  yaw_offset_deg: number;
}

export interface PeerLiveState {
  userId: string;
  callsign: string;
  weaponId: WeaponId;
  yawDeg: number;
  pitchDeg: number;
  inCover: boolean;
  hp: number;
  alive: boolean;
  kills: number;
  deaths: number;
  sectorBearingDeg: number;
  lastSeenTs: number;
}

export interface FirePayload {
  shotId: string;
  userId: string;
  weaponId: WeaponId;
  yawDeg: number;
  pitchDeg: number;
  ts: number;
}

export interface HitConfirmPayload {
  shotId: string;
  shooterId: string;
  targetId: string;
  damage: number;
  nextHp: number;
  isKill: boolean;
  zone: 'center' | 'body';
}

export interface HitBlockedPayload {
  shotId: string;
  shooterId: string;
  targetId: string;
}

export interface PlayerStatePayload {
  userId: string;
  callsign: string;
  weaponId: WeaponId;
  yawDeg: number;
  pitchDeg: number;
  inCover: boolean;
  hp: number;
  alive: boolean;
  ts: number;
}

export interface ReloadPayload {
  userId: string;
  weaponId: WeaponId;
  ts: number;
}

export interface RespawnPayload {
  userId: string;
  hp: number;
  ts: number;
}

export interface MatchControlPayload {
  action: 'start' | 'end' | 'kick' | 'recalibrate';
  targetId?: string;
}

export function generateRoomCode(length = 4): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function createShotId(userId: string): string {
  return `${userId.slice(0, 6)}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

export async function ensureAnonymousUser(): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured. Add .env keys first.');

  const { data: sessionData } = await supabase.auth.getSession();
  if (sessionData.session?.user?.id) {
    return sessionData.session.user.id;
  }

  const { data, error } = await supabase.auth.signInAnonymously();
  if (error || !data.user) {
    throw new Error(error?.message ?? 'Anonymous sign-in failed. Enable Anonymous Auth in Supabase.');
  }
  return data.user.id;
}

export async function createRoom(
  hostId: string,
  callsign: string,
  weaponId: WeaponId,
  mode: MatchMode,
): Promise<{ room: RoomRecord; player: RoomPlayerRecord }> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const code = generateRoomCode(4);
  const { data: room, error: roomErr } = await supabase
    .from('rooms')
    .insert({ code, host_id: hostId, mode, status: 'lobby' })
    .select('*')
    .single<RoomRecord>();

  if (roomErr || !room) {
    throw new Error(roomErr?.message ?? 'Failed to create room.');
  }

  const { data: player, error: playerErr } = await supabase
    .from('room_players')
    .upsert({
      room_id: room.id,
      user_id: hostId,
      callsign: callsign.trim().slice(0, 16),
      weapon_id: weaponId,
      hp: 100,
      is_alive: true,
      is_in_cover: false,
    })
    .select('*')
    .single<RoomPlayerRecord>();

  if (playerErr || !player) {
    throw new Error(playerErr?.message ?? 'Failed to join created room.');
  }

  return { room, player };
}

export async function joinRoomByCode(
  userId: string,
  codeInput: string,
  callsign: string,
  weaponId: WeaponId,
): Promise<{ room: RoomRecord; player: RoomPlayerRecord }> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const code = codeInput.trim().toUpperCase();
  const { data: room, error: roomErr } = await supabase
    .from('rooms')
    .select('*')
    .eq('code', code)
    .maybeSingle<RoomRecord>();

  if (roomErr || !room) {
    throw new Error(`Room "${code}" not found.`);
  }
  if (room.status === 'ended') {
    throw new Error('This match has already ended.');
  }

  const { data: player, error: playerErr } = await supabase
    .from('room_players')
    .upsert({
      room_id: room.id,
      user_id: userId,
      callsign: callsign.trim().slice(0, 16),
      weapon_id: weaponId,
      hp: 100,
      is_alive: true,
      is_in_cover: false,
    })
    .select('*')
    .single<RoomPlayerRecord>();

  if (playerErr || !player) {
    throw new Error(playerErr?.message ?? 'Failed to join room.');
  }

  return { room, player };
}

export async function fetchRoomPlayers(roomId: string): Promise<RoomPlayerRecord[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from('room_players')
    .select('*')
    .eq('room_id', roomId)
    .order('joined_at', { ascending: true });
  return (data ?? []) as RoomPlayerRecord[];
}

export async function kickPlayer(roomId: string, targetUserId: string): Promise<void> {
  if (!supabase) return;
  await supabase.from('room_players').delete().eq('room_id', roomId).eq('user_id', targetUserId);
}

export async function setRoomStatus(roomId: string, status: RoomRecord['status']): Promise<void> {
  if (!supabase) return;
  await supabase.from('rooms').update({ status }).eq('id', roomId);
}

export function createRoomChannel(roomCode: string): RealtimeChannel | null {
  if (!supabase) return null;
  return supabase.channel(`room:${roomCode.toUpperCase()}`, {
    config: {
      broadcast: { self: false },
    },
  });
}

export function assignSectorBearings(players: RoomPlayerRecord[], selfId: string): Record<string, number> {
  const others = players.filter((p) => p.user_id !== selfId);
  const map: Record<string, number> = {};
  if (others.length === 0) return map;

  // Evenly space opponents around the forward/room arc for Fixed-Duel/Sector baseline
  if (others.length === 1) {
    map[others[0].user_id] = 0;
    return map;
  }
  const step = 360 / others.length;
  others.forEach((p, idx) => {
    map[p.user_id] = (idx * step) % 360;
  });
  return map;
}
