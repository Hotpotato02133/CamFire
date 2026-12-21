import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Play,
  Users,
  UserX,
  Copy,
  Check,
  Target,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  createRoom,
  createRoomChannel,
  ensureAnonymousUser,
  fetchRoomPlayers,
  joinRoomByCode,
  kickPlayer,
  setRoomStatus,
  type MatchControlPayload,
  type MatchMode,
  type RoomPlayerRecord,
  type RoomRecord,
} from '../lib/multiplayer';
import { WEAPON_LIST, type WeaponId } from '../lib/weapons';

export interface ActiveMatchSession {
  mode: 'solo' | 'multiplayer';
  userId: string;
  callsign: string;
  weaponId: WeaponId;
  room?: RoomRecord;
  players?: RoomPlayerRecord[];
}

interface LobbyProps {
  onEnterMatch: (session: ActiveMatchSession) => void;
}

export function Lobby({ onEnterMatch }: LobbyProps) {
  const [callsign, setCallsign] = useState('OPERATOR');
  const [weaponId, setWeaponId] = useState<WeaponId>('pistol_9mm');
  const [matchMode, setMatchMode] = useState<MatchMode>('skirmish');
  const [joinCode, setJoinCode] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [userId, setUserId] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomRecord | null>(null);
  const [players, setPlayers] = useState<RoomPlayerRecord[]>([]);
  const channelRef = useRef<RealtimeChannel | null>(null);

  const isHost = Boolean(room && userId && room.host_id === userId);

  const refreshPlayers = useCallback(async (roomId: string) => {
    const list = await fetchRoomPlayers(roomId);
    setPlayers(list);
  }, []);

  // Poll roster while in lobby and listen for host match_control events
  useEffect(() => {
    if (!room || !userId) return;

    void refreshPlayers(room.id);
    const poll = window.setInterval(() => {
      void refreshPlayers(room.id);
    }, 3000);

    const channel = createRoomChannel(room.code);
    channelRef.current = channel;
    if (channel) {
      channel
        .on('broadcast', { event: 'match_control' }, async ({ payload }) => {
          const ctrl = payload as MatchControlPayload;
          if (ctrl.action === 'start') {
            const latest = await fetchRoomPlayers(room.id);
            onEnterMatch({
              mode: 'multiplayer',
              userId,
              callsign,
              weaponId,
              room: { ...room, status: 'active' },
              players: latest,
            });
          } else if (ctrl.action === 'kick' && ctrl.targetId === userId) {
            setRoom(null);
            setPlayers([]);
            setError('You were removed from the room by the host.');
          }
        })
        .subscribe();
    }

    return () => {
      window.clearInterval(poll);
      if (channel) {
        void channel.unsubscribe();
      }
      channelRef.current = null;
    };
  }, [callsign, onEnterMatch, refreshPlayers, room, userId, weaponId]);

  const handleSolo = () => {
    onEnterMatch({
      mode: 'solo',
      userId: 'solo-local',
      callsign: callsign.trim() || 'OPERATOR',
      weaponId,
    });
  };

  const handleCreate = async () => {
    if (callsign.trim().length < 2) {
      setError('Callsign must be at least 2 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const uid = await ensureAnonymousUser();
      setUserId(uid);
      const created = await createRoom(uid, callsign, weaponId, matchMode);
      setRoom(created.room);
      setPlayers([created.player]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create room.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    if (callsign.trim().length < 2) {
      setError('Callsign must be at least 2 characters.');
      return;
    }
    if (joinCode.trim().length < 4) {
      setError('Enter a valid 4-character room code.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const uid = await ensureAnonymousUser();
      setUserId(uid);
      const joined = await joinRoomByCode(uid, joinCode, callsign, weaponId);
      setRoom(joined.room);
      const list = await fetchRoomPlayers(joined.room.id);
      setPlayers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join room.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartMatch = async () => {
    if (!room || !userId) return;
    setBusy(true);
    try {
      await setRoomStatus(room.id, 'active');
      const latest = await fetchRoomPlayers(room.id);
      await channelRef.current?.send({
        type: 'broadcast',
        event: 'match_control',
        payload: { action: 'start' } satisfies MatchControlPayload,
      });
      onEnterMatch({
        mode: 'multiplayer',
        userId,
        callsign,
        weaponId,
        room: { ...room, status: 'active' },
        players: latest,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleKick = async (targetId: string) => {
    if (!room) return;
    await kickPlayer(room.id, targetId);
    await channelRef.current?.send({
      type: 'broadcast',
      event: 'match_control',
      payload: { action: 'kick', targetId } satisfies MatchControlPayload,
    });
    await refreshPlayers(room.id);
  };

  const copyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      // Clipboard optional
    }
  };

  // Waiting Room View
  if (room && userId) {
    return (
      <div className="flex h-[100dvh] w-full items-center justify-center bg-[radial-gradient(circle_at_top,#1c1f24_0%,#090a0c_70%)] p-4">
        <div className="w-full max-w-lg rounded-2xl border border-neutral-800 bg-neutral-950/95 p-5 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-neutral-400">
                Room Code • {room.mode.toUpperCase()}
              </p>
              <div className="flex items-center gap-2">
                <span className="font-mono text-3xl font-black tracking-[0.25em] text-amber-400">
                  {room.code}
                </span>
                <button
                  type="button"
                  onClick={() => void copyCode()}
                  className="cursor-pointer rounded-lg border border-neutral-700 bg-neutral-900 p-1.5 text-neutral-300 hover:text-white"
                  title="Copy room code"
                >
                  {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setRoom(null);
                setPlayers([]);
              }}
              className="cursor-pointer rounded-lg border border-neutral-700 px-3 py-1.5 text-xs font-semibold text-neutral-300 hover:bg-neutral-900"
            >
              Leave
            </button>
          </div>

          <div className="mb-4 rounded-xl border border-neutral-800 bg-neutral-900/50 p-3">
            <div className="mb-2 flex items-center justify-between text-xs text-neutral-400">
              <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider">
                <Users className="h-3.5 w-3.5 text-amber-400" />
                Players ({players.length}/{room.max_players})
              </span>
              <span className="text-[10px]">Face same wall &amp; tap CAL inside</span>
            </div>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {players.map((p) => (
                <div
                  key={p.user_id}
                  className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-950/70 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-bold text-white">{p.callsign}</span>
                    {p.user_id === room.host_id && (
                      <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-400">
                        HOST
                      </span>
                    )}
                    {p.user_id === userId && (
                      <span className="ml-1.5 text-[10px] text-neutral-500">(You)</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] uppercase text-neutral-400">
                      {p.weapon_id.replace('_', ' ')}
                    </span>
                    {isHost && p.user_id !== userId && (
                      <button
                        type="button"
                        onClick={() => void handleKick(p.user_id)}
                        className="cursor-pointer rounded p-1 text-red-400 hover:bg-red-950/60"
                        title="Kick player"
                      >
                        <UserX className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {isHost ? (
            <button
              type="button"
              onClick={() => void handleStartMatch()}
              disabled={busy}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-black uppercase tracking-widest text-neutral-950 hover:bg-amber-400 disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              Start Match
            </button>
          ) : (
            <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 py-3 text-center text-xs text-neutral-400">
              Waiting for host to start the match…
            </div>
          )}
        </div>
      </div>
    );
  }

  // Main Lobby Entry View
  return (
    <div className="flex h-[100dvh] w-full items-center justify-center bg-[radial-gradient(circle_at_top,#1c1f24_0%,#090a0c_70%)] p-4 overflow-y-auto">
      <div className="w-full max-w-xl rounded-2xl border border-neutral-800 bg-neutral-950/95 p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
              <Crosshair className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-black tracking-widest text-white">CAMFIRE LOBBY</h1>
              <p className="text-[10px] uppercase tracking-[0.2em] text-neutral-400">
                Phase 2 • Multiplayer &amp; Solo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSolo}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-bold uppercase tracking-wider text-emerald-300 hover:bg-emerald-500/20"
          >
            <Target className="h-4 w-4" />
            Solo Range
          </button>
        </div>

        {!isSupabaseConfigured && (
          <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-950/25 p-3 text-xs text-amber-200/90">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <strong>Supabase not configured yet.</strong> Copy <code>.env.example</code> to <code>.env</code>, run{' '}
              <code>supabase/migrations/001_init.sql</code>, and enable Anonymous Auth to host multiplayer rooms.
              You can still use <strong>Solo Range</strong> right now.
            </div>
          </div>
        )}

        {error && (
          <div className="mb-3 rounded-xl border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2 mb-3">
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-neutral-400">
              Callsign
            </label>
            <input
              value={callsign}
              onChange={(e) => setCallsign(e.target.value.toUpperCase().slice(0, 16))}
              placeholder="OPERATOR"
              className="w-full rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm font-bold tracking-wider text-white outline-none focus:border-amber-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-neutral-400">
              Match Mode
            </label>
            <select
              value={matchMode}
              onChange={(e) => setMatchMode(e.target.value as MatchMode)}
              className="w-full rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm font-semibold text-white outline-none focus:border-amber-500"
            >
              <option value="skirmish">Skirmish (Respawn)</option>
              <option value="quickdraw">1v1 Quickdraw</option>
              <option value="ffa">Free-For-All</option>
            </select>
          </div>
        </div>

        <div className="mb-4">
          <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-neutral-400">
            Starting Loadout
          </label>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {WEAPON_LIST.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => setWeaponId(w.id)}
                className={`cursor-pointer rounded-xl border px-2.5 py-2 text-left transition ${
                  weaponId === w.id
                    ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                    : 'border-neutral-800 bg-neutral-900/70 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                <div className="text-xs font-bold">{w.shortName}</div>
                <div className="text-[9px] uppercase tracking-wider opacity-80">{w.caliber}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={busy || !isSupabaseConfigured}
            onClick={() => void handleCreate()}
            className="flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-xs font-black uppercase tracking-widest text-neutral-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Create Room
          </button>

          <div className="flex gap-1.5">
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
              placeholder="CODE"
              className="w-24 rounded-xl border border-neutral-800 bg-neutral-900 px-2.5 py-2 text-center font-mono text-sm font-bold tracking-widest text-white outline-none focus:border-amber-500"
            />
            <button
              type="button"
              disabled={busy || !isSupabaseConfigured}
              onClick={() => void handleJoin()}
              className="flex-1 cursor-pointer rounded-xl border border-neutral-700 bg-neutral-900 px-3 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Join
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
