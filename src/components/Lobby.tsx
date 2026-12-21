import { useEffect, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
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
import { isConvexConfigured, roomsApi } from '../lib/convex';
import {
  getOrCreatePlayerId,
  type ActiveMatchSession,
  type MatchMode,
  type RoomStateSnapshot,
} from '../lib/multiplayer';
import { WEAPON_LIST, type WeaponId } from '../lib/weapons';

export type { ActiveMatchSession };

interface LobbyProps {
  onEnterMatch: (session: ActiveMatchSession) => void;
}

interface WaitingRoomProps {
  roomCode: string;
  userId: string;
  callsign: string;
  weaponId: WeaponId;
  onEnterMatch: (session: ActiveMatchSession) => void;
  onLeave: (reason?: string) => void;
}

function ConvexWaitingRoom({
  roomCode,
  userId,
  callsign,
  weaponId,
  onEnterMatch,
  onLeave,
}: WaitingRoomProps) {
  const snapshot = useQuery(roomsApi.getRoomState, { code: roomCode }) as
    | RoomStateSnapshot
    | null
    | undefined;
  const startMatch = useMutation(roomsApi.startMatch);
  const kickPlayer = useMutation(roomsApi.kickPlayer);
  const leaveRoom = useMutation(roomsApi.leaveRoom);

  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const room = snapshot?.room ?? null;
  const players = snapshot?.players ?? [];
  const isHost = Boolean(room && room.hostId === userId);

  useEffect(() => {
    if (!snapshot || !room) return;
    if (room.status === 'active') {
      onEnterMatch({
        mode: 'multiplayer',
        userId,
        callsign,
        weaponId,
        roomId: room._id,
        roomCode: room.code,
        players,
      });
      return;
    }
    const stillHere = players.some((p) => p.userId === userId);
    if (!stillHere) {
      onLeave('You were removed from the room by the host.');
    }
  }, [callsign, onEnterMatch, onLeave, players, room, snapshot, userId, weaponId]);

  const handleStart = async () => {
    if (!room) return;
    setBusy(true);
    try {
      await startMatch({ roomId: room._id, actorId: userId });
    } finally {
      setBusy(false);
    }
  };

  const handleKick = async (targetId: string) => {
    if (!room) return;
    await kickPlayer({ roomId: room._id, actorId: userId, targetId });
  };

  const handleLeave = async () => {
    if (room) {
      await leaveRoom({ roomId: room._id, userId }).catch(() => {});
    }
    onLeave();
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      // Optional
    }
  };

  if (!snapshot) {
    return (
      <div className="flex h-[100dvh] w-full items-center justify-center bg-[#090a0c]">
        <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] w-full items-center justify-center bg-[radial-gradient(circle_at_top,#1c1f24_0%,#090a0c_70%)] p-4">
      <div className="w-full max-w-lg rounded-2xl border border-neutral-800 bg-neutral-950/95 p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-neutral-400">
              Room Code • {room?.mode.toUpperCase()}
            </p>
            <div className="flex items-center gap-2">
              <span className="font-mono text-3xl font-black tracking-[0.25em] text-amber-400">
                {roomCode}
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
            onClick={() => void handleLeave()}
            className="cursor-pointer rounded-lg border border-neutral-700 px-3 py-1.5 text-xs font-semibold text-neutral-300 hover:bg-neutral-900"
          >
            Leave
          </button>
        </div>

        <div className="mb-4 rounded-xl border border-neutral-800 bg-neutral-900/50 p-3">
          <div className="mb-2 flex items-center justify-between text-xs text-neutral-400">
            <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider">
              <Users className="h-3.5 w-3.5 text-amber-400" />
              Players ({players.length}/{room?.maxPlayers ?? 6})
            </span>
            <span className="text-[10px]">Live via Convex • CAL inside</span>
          </div>
          <div className="max-h-40 space-y-1.5 overflow-y-auto">
            {players.map((p) => (
              <div
                key={p.userId}
                className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-950/70 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-bold text-white">{p.callsign}</span>
                  {room && p.userId === room.hostId && (
                    <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-400">
                      HOST
                    </span>
                  )}
                  {p.userId === userId && (
                    <span className="ml-1.5 text-[10px] text-neutral-500">(You)</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] uppercase text-neutral-400">
                    {p.weaponId.replace('_', ' ')}
                  </span>
                  {isHost && p.userId !== userId && (
                    <button
                      type="button"
                      onClick={() => void handleKick(p.userId)}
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
            onClick={() => void handleStart()}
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

interface ConvexRoomControlsProps {
  callsign: string;
  weaponId: WeaponId;
  matchMode: MatchMode;
  joinCode: string;
  userId: string;
  onJoinCodeChange: (code: string) => void;
  onEnteredRoom: (code: string) => void;
  onError: (msg: string | null) => void;
}

function ConvexRoomControls({
  callsign,
  weaponId,
  matchMode,
  joinCode,
  userId,
  onJoinCodeChange,
  onEnteredRoom,
  onError,
}: ConvexRoomControlsProps) {
  const createRoom = useMutation(roomsApi.createRoom);
  const joinRoom = useMutation(roomsApi.joinRoom);
  const [busy, setBusy] = useState(false);

  const handleCreate = async () => {
    if (callsign.trim().length < 2) {
      onError('Callsign must be at least 2 characters.');
      return;
    }
    setBusy(true);
    onError(null);
    try {
      const res = (await createRoom({
        hostId: userId,
        callsign,
        weaponId,
        mode: matchMode,
      })) as { roomId: string; code: string };
      onEnteredRoom(res.code);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not create room.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async () => {
    if (callsign.trim().length < 2) {
      onError('Callsign must be at least 2 characters.');
      return;
    }
    if (joinCode.trim().length < 4) {
      onError('Enter a valid 4-character room code.');
      return;
    }
    setBusy(true);
    onError(null);
    try {
      const res = (await joinRoom({
        userId,
        code: joinCode,
        callsign,
        weaponId,
      })) as { roomId: string; code: string };
      onEnteredRoom(res.code);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not join room.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleCreate()}
        className="flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-xs font-black uppercase tracking-widest text-neutral-950 hover:bg-amber-400 disabled:opacity-45"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Create Room
      </button>

      <div className="flex gap-1.5">
        <input
          value={joinCode}
          onChange={(e) => onJoinCodeChange(e.target.value.toUpperCase().slice(0, 6))}
          placeholder="CODE"
          className="w-24 rounded-xl border border-neutral-800 bg-neutral-900 px-2.5 py-2 text-center font-mono text-sm font-bold tracking-widest text-white outline-none focus:border-amber-500"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleJoin()}
          className="flex-1 cursor-pointer rounded-xl border border-neutral-700 bg-neutral-900 px-3 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-neutral-800 disabled:opacity-45"
        >
          Join
        </button>
      </div>
    </div>
  );
}

export function Lobby({ onEnterMatch }: LobbyProps) {
  const [userId] = useState(() => getOrCreatePlayerId());
  const [callsign, setCallsign] = useState('OPERATOR');
  const [weaponId, setWeaponId] = useState<WeaponId>('pistol_9mm');
  const [matchMode, setMatchMode] = useState<MatchMode>('skirmish');
  const [joinCode, setJoinCode] = useState('');
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (isConvexConfigured && activeRoomCode) {
    return (
      <ConvexWaitingRoom
        roomCode={activeRoomCode}
        userId={userId}
        callsign={callsign}
        weaponId={weaponId}
        onEnterMatch={onEnterMatch}
        onLeave={(reason) => {
          setActiveRoomCode(null);
          if (reason) setError(reason);
        }}
      />
    );
  }

  const handleSolo = () => {
    onEnterMatch({
      mode: 'solo',
      userId,
      callsign: callsign.trim() || 'OPERATOR',
      weaponId,
    });
  };

  return (
    <div className="flex h-[100dvh] w-full items-center justify-center overflow-y-auto bg-[radial-gradient(circle_at_top,#1c1f24_0%,#090a0c_70%)] p-4">
      <div className="w-full max-w-xl rounded-2xl border border-neutral-800 bg-neutral-950/95 p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
              <Crosshair className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-black tracking-widest text-white">CAMFIRE LOBBY</h1>
              <p className="text-[10px] uppercase tracking-[0.2em] text-neutral-400">
                Convex Realtime • Solo &amp; Multiplayer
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

        {!isConvexConfigured && (
          <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-950/25 p-3 text-xs text-amber-200/90">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <strong>Convex not linked yet.</strong> Run <code>npx convex dev</code> in this folder to create your
              free Convex project and populate <code>VITE_CONVEX_URL</code> in <code>.env.local</code>. You can still
              use <strong>Solo Range</strong> right now.
            </div>
          </div>
        )}

        {error && (
          <div className="mb-3 rounded-xl border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        <div className="mb-3 grid gap-3 sm:grid-cols-2">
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

        {isConvexConfigured ? (
          <ConvexRoomControls
            callsign={callsign}
            weaponId={weaponId}
            matchMode={matchMode}
            joinCode={joinCode}
            userId={userId}
            onJoinCodeChange={setJoinCode}
            onEnteredRoom={setActiveRoomCode}
            onError={setError}
          />
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              disabled
              className="rounded-xl bg-amber-500/40 px-4 py-3 text-xs font-black uppercase tracking-widest text-neutral-950/70"
            >
              Create Room
            </button>
            <div className="flex gap-1.5">
              <input
                disabled
                placeholder="CODE"
                className="w-24 rounded-xl border border-neutral-800 bg-neutral-900/60 px-2.5 py-2 text-center font-mono text-sm text-neutral-500"
              />
              <button
                type="button"
                disabled
                className="flex-1 rounded-xl border border-neutral-800 bg-neutral-900/60 px-3 py-2 text-xs font-bold uppercase tracking-wider text-neutral-500"
              >
                Join
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
