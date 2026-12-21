import { Compass, Shield, Target, X } from 'lucide-react';

interface CalibrationOverlayProps {
  rawYawDeg: number;
  pitchDeg: number;
  hasSensor: boolean;
  isMultiplayer: boolean;
  onLockForward: () => void;
  onRequestRoomRecal?: () => void;
  onClose: () => void;
}

export function CalibrationOverlay({
  rawYawDeg,
  pitchDeg,
  hasSensor,
  isMultiplayer,
  onLockForward,
  onRequestRoomRecal,
  onClose,
}: CalibrationOverlayProps) {
  const isLevel = Math.abs(pitchDeg) <= 15;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-neutral-950/95 p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Compass className="h-5 w-5 text-amber-400" />
            <h2 className="text-sm font-black uppercase tracking-widest text-white">
              Indoor Sensor Calibration
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1 text-neutral-400 hover:bg-neutral-900 hover:text-white"
            aria-label="Close calibration"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ol className="mb-4 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-neutral-300">
          <li>
            Face the <strong>same reference wall/landmark</strong> (e.g., TV or doorway) as all other players.
          </li>
          <li>Hold your phone upright in landscape, pointing straight ahead at eye level.</li>
          <li>Tap <strong>Lock Forward (0°)</strong> to zero out indoor magnetic drift.</li>
        </ol>

        <div className="mb-4 grid grid-cols-2 gap-2 font-mono text-xs">
          <div className="rounded-xl border border-neutral-800 bg-neutral-900/70 p-2.5 text-center">
            <div className="text-[10px] uppercase tracking-wider text-neutral-500">Raw Yaw</div>
            <div className="mt-0.5 text-lg font-black text-lime-400">
              {rawYawDeg.toFixed(0).padStart(3, '0')}°
            </div>
          </div>
          <div className="rounded-xl border border-neutral-800 bg-neutral-900/70 p-2.5 text-center">
            <div className="text-[10px] uppercase tracking-wider text-neutral-500">Pitch</div>
            <div className={`mt-0.5 text-lg font-black ${isLevel ? 'text-emerald-400' : 'text-amber-400'}`}>
              {pitchDeg >= 0 ? '+' : ''}
              {pitchDeg.toFixed(0)}°
            </div>
          </div>
        </div>

        {!hasSensor && (
          <div className="mb-3 rounded-xl border border-neutral-800 bg-neutral-900/60 px-3 py-2 text-[11px] text-neutral-400">
            Desktop / no gyroscope detected: drag-to-aim is active. Locking sets your current drag angle to 0°.
          </div>
        )}

        <div className="mb-4 flex items-center gap-2 rounded-xl border border-sky-500/25 bg-sky-950/20 px-3 py-2 text-[11px] text-sky-200/90">
          <Shield className="h-4 w-4 shrink-0 text-sky-400" />
          <span>
            <strong>Cover reminder:</strong> hold <strong>COVER</strong> (or pitch down ≤ −40°) to hide and block incoming damage.
          </span>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onLockForward}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-xs font-black uppercase tracking-widest text-neutral-950 hover:bg-amber-400 active:scale-[0.99]"
          >
            <Target className="h-4 w-4" />
            Lock Forward (0°)
          </button>

          {isMultiplayer && onRequestRoomRecal && (
            <button
              type="button"
              onClick={onRequestRoomRecal}
              className="w-full cursor-pointer rounded-xl border border-neutral-700 bg-neutral-900 px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-neutral-300 hover:bg-neutral-800"
            >
              Prompt All Players to Recalibrate
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
