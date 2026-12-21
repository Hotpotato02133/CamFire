import { ShieldAlert, Crosshair } from 'lucide-react';
import { APP_VERSION } from '../lib/appVersion';

interface AgeGateProps {
  onConfirm: () => void;
}

export function AgeGate({ onConfirm }: AgeGateProps) {
  return (
    <div className="flex h-[100dvh] w-full items-center justify-center bg-[radial-gradient(circle_at_top,#1c1f24_0%,#090a0c_70%)] p-5">
      <div className="w-full max-w-md rounded-2xl border border-neutral-800 bg-neutral-950/90 p-6 shadow-2xl backdrop-blur">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
            <Crosshair className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-wider text-white">CAMFIRE</h1>
            <p className="text-xs uppercase tracking-[0.2em] text-neutral-400">
              Phase 1 • Indoor Solo Prototype
            </p>
          </div>
        </div>

        <div className="mb-5 rounded-xl border border-red-500/25 bg-red-950/20 p-3.5 text-sm leading-relaxed text-neutral-300">
          <div className="mb-1.5 flex items-center gap-2 font-semibold text-red-400">
            <ShieldAlert className="h-4 w-4" />
            <span>18+ &amp; Indoor Safety Notice</span>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-xs text-neutral-300/90">
            <li>For adults <strong>18+</strong> only. Play indoors in a private, safe area.</li>
            <li>Realistic weapon overlays are rendered over your rear camera—use the <strong>STOW</strong> button whenever pausing.</li>
            <li>Never run near stairs, glass, traffic, or unaware bystanders.</li>
          </ul>
        </div>

        <button
          type="button"
          onClick={onConfirm}
          className="w-full cursor-pointer rounded-xl bg-amber-500 px-4 py-3 text-sm font-bold uppercase tracking-widest text-neutral-950 transition hover:bg-amber-400 active:scale-[0.98]"
        >
          I am 18+ — Launch Camera Range
        </button>

        <p className="mt-3 text-center text-[11px] text-neutral-500">
          Tip: On desktop without a phone gyroscope, drag the viewport to aim and test hit-cone math.
        </p>
        <p className="mt-2 text-center font-mono text-[10px] text-neutral-600">Build {APP_VERSION}</p>
      </div>
    </div>
  );
}
