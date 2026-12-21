import { useState } from 'react';
import { APP_VERSION } from '../lib/appVersion';
import {
  Compass,
  EyeOff,
  LogOut,
  RefreshCw,
  Settings,
  Shield,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { RoomPlayerRecord } from '../lib/multiplayer';

interface MatchMenuModalProps {
  isMultiplayer: boolean;
  roomCode?: string;
  muted: boolean;
  stowed: boolean;
  autoDuckEnabled: boolean;
  peers: RoomPlayerRecord[];
  onToggleMute: () => void;
  onToggleAutoDuck: () => void;
  onOpenCalibration: () => void;
  onToggleStow: () => void;
  onResetTargets?: () => void;
  onExitToLobby: () => void;
  onClose: () => void;
}

export function MatchMenuModal({
  isMultiplayer,
  roomCode,
  muted,
  stowed,
  autoDuckEnabled,
  peers,
  onToggleMute,
  onToggleAutoDuck,
  onOpenCalibration,
  onToggleStow,
  onResetTargets,
  onExitToLobby,
  onClose,
}: MatchMenuModalProps) {
  const [tab, setTab] = useState<'settings' | 'scoreboard'>('settings');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="w-full max-w-md rounded-2xl border border-neutral-800 bg-neutral-950/95 p-4 shadow-2xl">
        {/* Header & Tabs */}
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-1.5 rounded-xl bg-neutral-900 p-1">
            <button
              type="button"
              onClick={() => setTab('settings')}
              className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold uppercase tracking-wider transition ${
                tab === 'settings' ? 'bg-amber-500 text-neutral-950' : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </button>
            {isMultiplayer && (
              <button
                type="button"
                onClick={() => setTab('scoreboard')}
                className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold uppercase tracking-wider transition ${
                  tab === 'scoreboard' ? 'bg-amber-500 text-neutral-950' : 'text-neutral-400 hover:text-white'
                }`}
              >
                <Trophy className="h-3.5 w-3.5" />
                Scoreboard
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-full bg-neutral-900 p-2 text-neutral-400 hover:text-white"
            aria-label="Close menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {tab === 'settings' ? (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={onToggleMute}
              className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-neutral-800 bg-neutral-900/70 px-3.5 py-2.5 text-xs font-semibold text-neutral-200 hover:bg-neutral-900"
            >
              <span className="flex items-center gap-2.5">
                {muted ? <VolumeX className="h-4 w-4 text-red-400" /> : <Volume2 className="h-4 w-4 text-emerald-400" />}
                Sound &amp; Gunshot Audio
              </span>
              <span className="font-mono text-[11px] uppercase text-neutral-400">
                {muted ? 'Muted' : 'On'}
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleAutoDuck}
              className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-neutral-800 bg-neutral-900/70 px-3.5 py-2.5 text-xs font-semibold text-neutral-200 hover:bg-neutral-900"
            >
              <span className="flex items-center gap-2.5">
                <Shield className="h-4 w-4 text-sky-400" />
                Auto-Duck Cover (Pitch ≤ −40°)
              </span>
              <span className="font-mono text-[11px] uppercase text-neutral-400">
                {autoDuckEnabled ? 'On' : 'Off'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCalibration();
              }}
              className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-neutral-800 bg-neutral-900/70 px-3.5 py-2.5 text-xs font-semibold text-neutral-200 hover:bg-neutral-900"
            >
              <span className="flex items-center gap-2.5">
                <Compass className="h-4 w-4 text-amber-400" />
                Indoor Sensor Calibration
              </span>
              <span className="text-[11px] text-amber-400">Open</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleStow();
                onClose();
              }}
              className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-neutral-800 bg-neutral-900/70 px-3.5 py-2.5 text-xs font-semibold text-neutral-200 hover:bg-neutral-900"
            >
              <span className="flex items-center gap-2.5">
                <EyeOff className="h-4 w-4 text-neutral-300" />
                {stowed ? 'Resume Camera & Weapon' : 'Stow Weapon (Safety Pause)'}
              </span>
              <span className="font-mono text-[11px] uppercase text-neutral-400">
                {stowed ? 'Stowed' : 'Active'}
              </span>
            </button>

            {!isMultiplayer && onResetTargets && (
              <button
                type="button"
                onClick={() => {
                  onResetTargets();
                  onClose();
                }}
                className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-neutral-800 bg-neutral-900/70 px-3.5 py-2.5 text-xs font-semibold text-neutral-200 hover:bg-neutral-900"
              >
                <span className="flex items-center gap-2.5">
                  <RefreshCw className="h-4 w-4 text-emerald-400" />
                  Reset Solo Range Targets
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onExitToLobby}
              className="mt-2 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-red-500/35 bg-red-950/35 px-4 py-2.5 text-xs font-bold uppercase tracking-widest text-red-300 hover:bg-red-950/55"
            >
              <LogOut className="h-4 w-4" />
              Leave Match to Lobby
            </button>
            <p className="pt-1 text-center font-mono text-[10px] text-neutral-500">CamFire build {APP_VERSION}</p>
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="mb-2 text-[11px] uppercase tracking-wider text-neutral-400">
              Room {roomCode} • Live Roster
            </div>
            {peers
              .slice()
              .sort((a, b) => b.kills - a.kills || b.hp - a.hp)
              .map((p) => (
                <div
                  key={p.userId}
                  className="flex items-center justify-between rounded-xl border border-neutral-800 bg-neutral-900/70 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-white">{p.callsign}</span>
                    {p.isInCover && <Shield className="h-3.5 w-3.5 text-sky-400" />}
                    {!p.isAlive && <span className="text-[10px] font-bold text-red-400">KO</span>}
                  </div>
                  <div className="flex items-center gap-3 font-mono text-[11px]">
                    <span className="text-emerald-400">HP {p.hp}</span>
                    <span className="text-amber-300">K {p.kills}</span>
                    <span className="text-neutral-400">D {p.deaths}</span>
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
