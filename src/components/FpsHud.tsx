import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Compass,
  Crosshair,
  EyeOff,
  RotateCcw,
  Shield,
  Volume2,
  VolumeX,
  RefreshCw,
} from 'lucide-react';
import { WEAPON_LIST, type FireMode, type WeaponId } from '../lib/weapons';
import {
  applyYawCalibration,
  evaluateShot,
  normalize360,
  orientationToYawPitch,
  shortestAngleDeg,
  type TargetState,
} from '../lib/hitResolution';
import { soundEngine, triggerHaptics } from '../lib/audio';
import { WeaponOverlay } from './WeaponOverlay';

const INITIAL_TARGETS: TargetState[] = [
  { id: 't1', label: 'CENTER', bearingDeg: 0, pitchDeg: 0, hp: 100, maxHp: 100, inCover: false, alive: true },
  { id: 't2', label: 'FLANK-L', bearingDeg: 332, pitchDeg: 3, hp: 100, maxHp: 100, inCover: false, alive: true },
  { id: 't3', label: 'COVER-R', bearingDeg: 30, pitchDeg: -2, hp: 100, maxHp: 100, inCover: false, alive: true },
];

interface HitFeedback {
  id: number;
  kind: 'body' | 'center' | 'blocked';
  damage: number;
}

export function FpsHud() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const autoFireTimerRef = useRef<number | null>(null);
  const reloadTimerRef = useRef<number | null>(null);
  const lastShotAtRef = useRef(0);
  const dragStartRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [hasSensor, setHasSensor] = useState(false);
  const [muted, setMuted] = useState(false);
  const [stowed, setStowed] = useState(false);

  const [weaponIndex, setWeaponIndex] = useState(0);
  const weapon = WEAPON_LIST[weaponIndex];
  const [fireMode, setFireMode] = useState<FireMode>(weapon.fireMode);
  const [ammoByWeapon, setAmmoByWeapon] = useState<Record<WeaponId, number>>(() => ({
    pistol_9mm: 15,
    carbine_556: 30,
    shotgun_12g: 6,
    marksman_308: 8,
  }));
  const ammo = ammoByWeapon[weapon.id];

  const [isReloading, setIsReloading] = useState(false);
  const [reloadProgress, setReloadProgress] = useState(0);
  const [shotSeq, setShotSeq] = useState(0);
  const [shakeSeq, setShakeSeq] = useState(0);
  const [hitFeedback, setHitFeedback] = useState<HitFeedback | null>(null);

  const [manualCover, setManualCover] = useState(false);
  const [autoDuckCover, setAutoDuckCover] = useState(false);
  const inCover = manualCover || autoDuckCover;

  const [rawYawDeg, setRawYawDeg] = useState(0);
  const [yawOffsetDeg, setYawOffsetDeg] = useState(0);
  const [pitchDeg, setPitchDeg] = useState(0);
  const yawDeg = applyYawCalibration(rawYawDeg, yawOffsetDeg);

  const [targets, setTargets] = useState<TargetState[]>(INITIAL_TARGETS);
  const [score, setScore] = useState(0);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const showBanner = useCallback((msg: string) => {
    setStatusBanner(msg);
    window.setTimeout(() => {
      setStatusBanner((prev) => (prev === msg ? null : prev));
    }, 1400);
  }, []);

  // Keep ammo/fireMode synced on weapon switch
  useEffect(() => {
    setFireMode(weapon.fireMode);
  }, [weapon]);

  // Rear camera stream (720p @ 30fps cap) + Wake Lock
  useEffect(() => {
    let stream: MediaStream | null = null;
    let wakeLock: WakeLockSentinel | null = null;

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera API unavailable — drag viewport to test aiming.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30, max: 30 },
          },
          audio: false,
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraError(null);
      } catch {
        setCameraError('Camera permission denied — using tactical grid fallback.');
      }
    };

    const requestWakeLock = async () => {
      try {
        if ('wakeLock' in navigator && document.visibilityState === 'visible') {
          wakeLock = await navigator.wakeLock.request('screen');
        }
      } catch {
        // Unsupported or blocked
      }
    };

    void startCamera();
    void requestWakeLock();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stream?.getTracks().forEach((t) => t.stop());
      void wakeLock?.release().catch(() => {});
    };
  }, []);

  // Orientation sensor listener (gimbal-lock-free rotation matrix)
  useEffect(() => {
    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (e.alpha == null || e.beta == null || e.gamma == null) return;
      const angle = screen.orientation?.angle ?? 0;
      const next = orientationToYawPitch(e.alpha, e.beta, e.gamma, angle);
      setHasSensor(true);
      setRawYawDeg(next.rawYawDeg);
      setPitchDeg(next.pitchDeg);
    };

    const eventName = 'ondeviceorientationabsolute' in window
      ? 'deviceorientationabsolute'
      : 'deviceorientation';

    window.addEventListener(eventName, handleOrientation as EventListener, true);
    return () => {
      window.removeEventListener(eventName, handleOrientation as EventListener, true);
    };
  }, []);

  // Auto-duck cover gesture when phone pitches <= -40 deg for >250ms
  useEffect(() => {
    if (pitchDeg <= -40) {
      const timer = window.setTimeout(() => setAutoDuckCover(true), 250);
      return () => window.clearTimeout(timer);
    }
    setAutoDuckCover(false);
    return undefined;
  }, [pitchDeg]);

  // Periodically toggle COVER-R target in/out of cover so user can test blocking
  useEffect(() => {
    const interval = window.setInterval(() => {
      setTargets((prev) =>
        prev.map((t) => (t.id === 't3' && t.alive ? { ...t, inCover: !t.inCover } : t)),
      );
    }, 3500);
    return () => window.clearInterval(interval);
  }, []);

  // Reload progress animation
  useEffect(() => {
    if (!isReloading) {
      setReloadProgress(0);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const pct = Math.min(1, (now - start) / weapon.reloadMs);
      setReloadProgress(pct);
      if (pct < 1) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isReloading, weapon.reloadMs]);

  const stopAutoFire = useCallback(() => {
    if (autoFireTimerRef.current !== null) {
      window.clearInterval(autoFireTimerRef.current);
      autoFireTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => {
    stopAutoFire();
    if (reloadTimerRef.current !== null) window.clearTimeout(reloadTimerRef.current);
  }, [stopAutoFire]);

  const handleCalibrate = () => {
    setYawOffsetDeg(rawYawDeg);
    setPitchDeg(0);
    showBanner('YAW ZEROED TO FORWARD');
  };

  const handleReload = useCallback(() => {
    if (isReloading || stowed || ammo >= weapon.magSize) return;
    stopAutoFire();
    setIsReloading(true);
    soundEngine.playReloadStart();
    triggerHaptics([20, 40, 20]);

    reloadTimerRef.current = window.setTimeout(() => {
      setAmmoByWeapon((prev) => ({ ...prev, [weapon.id]: weapon.magSize }));
      setIsReloading(false);
      soundEngine.playReloadComplete();
      triggerHaptics([30]);
    }, weapon.reloadMs);
  }, [ammo, isReloading, stowed, stopAutoFire, weapon.id, weapon.magSize, weapon.reloadMs]);

  const fireOnce = useCallback(() => {
    if (stowed || inCover || isReloading) return;
    const cooldownMs = 60000 / weapon.rpm;
    const now = performance.now();
    if (now - lastShotAtRef.current < cooldownMs) return;

    setAmmoByWeapon((prev) => {
      const current = prev[weapon.id];
      if (current <= 0) {
        soundEngine.playEmptyClick();
        stopAutoFire();
        return prev;
      }

      lastShotAtRef.current = now;
      soundEngine.playGunshot(weapon);
      triggerHaptics(weapon.hapticPattern);
      setShotSeq((s) => s + 1);
      setShakeSeq((s) => s + 1);

      // Evaluate shot against all solo calibration targets using pure sensor math
      setTargets((currentTargets) => {
        let bestTargetIndex = -1;
        let bestError = Infinity;
        let bestEval: ReturnType<typeof evaluateShot> | null = null;

        currentTargets.forEach((t, idx) => {
          const res = evaluateShot(yawDeg, pitchDeg, t, weapon);
          if ((res.hit || res.blocked) && res.angularErrorDeg < bestError) {
            bestError = res.angularErrorDeg;
            bestTargetIndex = idx;
            bestEval = res;
          }
        });

        if (bestTargetIndex === -1 || !bestEval) return currentTargets;
        const evalResult = bestEval as ReturnType<typeof evaluateShot>;

        if (evalResult.blocked) {
          soundEngine.playBlocked();
          setHitFeedback({ id: now, kind: 'blocked', damage: 0 });
          return currentTargets;
        }

        const isCenter = evalResult.zone === 'center';
        soundEngine.playHitmarker(isCenter);
        setHitFeedback({ id: now, kind: isCenter ? 'center' : 'body', damage: evalResult.damage });
        setScore((s) => s + evalResult.damage);

        return currentTargets.map((t, idx) => {
          if (idx !== bestTargetIndex) return t;
          const nextHp = Math.max(0, t.hp - evalResult.damage);
          if (nextHp === 0) {
            window.setTimeout(() => {
              setTargets((list) =>
                list.map((item) => (item.id === t.id ? { ...item, hp: item.maxHp, alive: true, inCover: false } : item)),
              );
            }, 2500);
          }
          return { ...t, hp: nextHp, alive: nextHp > 0 };
        });
      });

      return { ...prev, [weapon.id]: current - 1 };
    });
  }, [inCover, isReloading, pitchDeg, stowed, stopAutoFire, weapon, yawDeg]);

  const handleFireDown = () => {
    soundEngine.unlock();
    fireOnce();
    if (fireMode === 'auto' && weapon.allowModeToggle) {
      stopAutoFire();
      autoFireTimerRef.current = window.setInterval(fireOnce, Math.max(65, 60000 / weapon.rpm));
    }
  };

  const handleSwapWeapon = () => {
    stopAutoFire();
    setIsReloading(false);
    if (reloadTimerRef.current !== null) window.clearTimeout(reloadTimerRef.current);
    setWeaponIndex((i) => (i + 1) % WEAPON_LIST.length);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  const resetTargets = () => {
    setTargets(INITIAL_TARGETS);
    setScore(0);
    showBanner('TARGETS RESET');
  };

  // Desktop fallback drag-to-aim
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (hasSensor || e.target !== e.currentTarget) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY, yaw: rawYawDeg, pitch: pitchDeg };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setRawYawDeg(normalize360(dragStartRef.current.yaw - dx * 0.16));
    setPitchDeg(Math.max(-60, Math.min(60, dragStartRef.current.pitch + dy * 0.14)));
  };

  const onPointerUp = () => {
    dragStartRef.current = null;
  };

  return (
    <div
      key={shakeSeq}
      className={`relative h-[100dvh] w-full overflow-hidden bg-[#090a0c] ${shakeSeq > 0 ? 'animate-hud-shake' : ''}`}
    >
      {/* Rear Camera Viewport */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        style={{ transform: `scale(${weapon.zoomScale})` }}
        className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-all duration-200 ${
          stowed ? 'opacity-20 blur-sm' : 'opacity-100'
        }`}
      />

      {/* Fallback grid when camera unavailable */}
      {cameraError && (
        <div
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:42px_42px]"
        >
          <div className="pointer-events-none flex h-full w-full items-center justify-center">
            <span className="rounded-lg border border-neutral-800 bg-neutral-950/70 px-3 py-1.5 text-[11px] text-neutral-400">
              {cameraError}
            </span>
          </div>
        </div>
      )}

      {/* Pointer drag aim surface */}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="absolute inset-0 z-10 cursor-crosshair"
      />

      {/* Solo Calibration Targets (Angular projection from yaw/pitch) */}
      {!stowed && (
        <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
          {targets.map((t) => {
            if (!t.alive) return null;
            const dYaw = shortestAngleDeg(yawDeg, t.bearingDeg);
            const dPitch = t.pitchDeg - pitchDeg;
            // ~60 deg horizontal FOV, ~40 deg vertical FOV projection
            const xPct = 50 + (dYaw / 60) * 100;
            const yPct = 50 - (dPitch / 40) * 100;
            if (xPct < -12 || xPct > 112 || yPct < -12 || yPct > 112) return null;

            return (
              <div
                key={t.id}
                style={{ left: `${xPct}%`, top: `${yPct}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 transition-transform duration-75"
              >
                <div className="mb-1 flex items-center justify-center gap-1">
                  <span className="rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white">
                    {t.label}
                  </span>
                  {t.inCover && (
                    <span className="flex items-center gap-0.5 rounded bg-sky-500/90 px-1 py-0.5 text-[9px] font-bold text-neutral-950">
                      <Shield className="h-2.5 w-2.5" /> COVER
                    </span>
                  )}
                </div>
                <div
                  className={`mx-auto flex h-16 w-12 flex-col items-center justify-center rounded-md border-2 shadow-lg transition-all ${
                    t.inCover
                      ? 'translate-y-3 border-sky-400 bg-sky-950/60 opacity-75'
                      : 'border-amber-400 bg-neutral-950/55'
                  }`}
                >
                  <div className="h-4 w-4 rounded-full border border-red-400 bg-red-500/30" />
                  <div className="mt-1 h-7 w-7 rounded-sm border border-amber-300/70 bg-amber-400/20" />
                </div>
                <div className="mt-1 h-1.5 w-14 overflow-hidden rounded-full bg-black/70">
                  <div
                    style={{ width: `${(t.hp / t.maxHp) * 100}%` }}
                    className={`h-full transition-all ${t.hp > 40 ? 'bg-emerald-400' : 'bg-red-500'}`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Cover / Shield Vignette */}
      {inCover && (
        <div className="pointer-events-none fixed inset-0 z-20 border-[6px] border-sky-400/60 bg-sky-950/20">
          <div className="absolute left-1/2 top-16 -translate-x-1/2 rounded-full border border-sky-400/50 bg-sky-950/90 px-3 py-1 text-xs font-bold uppercase tracking-widest text-sky-300">
            <Shield className="mr-1 inline h-3.5 w-3.5" />
            In Cover — Damage Blocked
          </div>
        </div>
      )}

      {/* Realistic Center Reticle + Hitmarker */}
      {!stowed && (
        <div className="pointer-events-none fixed left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2">
          <div
            style={{
              width: `${weapon.reticleSpreadPx * 2 + 10}px`,
              height: `${weapon.reticleSpreadPx * 2 + 10}px`,
            }}
            className="relative flex items-center justify-center transition-all duration-150"
          >
            <div className="h-1.5 w-1.5 rounded-full bg-lime-400 shadow-[0_0_4px_#000,0_0_8px_rgba(163,230,53,0.9)]" />
            <div className="absolute top-0 h-2.5 w-[2px] bg-white shadow-[0_0_3px_#000]" />
            <div className="absolute bottom-0 h-2.5 w-[2px] bg-white shadow-[0_0_3px_#000]" />
            <div className="absolute left-0 h-[2px] w-2.5 bg-white shadow-[0_0_3px_#000]" />
            <div className="absolute right-0 h-[2px] w-2.5 bg-white shadow-[0_0_3px_#000]" />
          </div>

          {hitFeedback && (
            <div
              key={hitFeedback.id}
              className="animate-hitmarker fixed left-1/2 top-1/2 flex flex-col items-center"
            >
              {hitFeedback.kind === 'blocked' ? (
                <Shield className="h-8 w-8 text-sky-400 drop-shadow-[0_0_6px_rgba(56,189,248,0.9)]" />
              ) : (
                <div
                  className={`text-3xl font-black leading-none drop-shadow-[0_0_4px_#000] ${
                    hitFeedback.kind === 'center' ? 'text-red-500' : 'text-white'
                  }`}
                >
                  ×
                </div>
              )}
              {hitFeedback.damage > 0 && (
                <span className="mt-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                  -{hitFeedback.damage}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Status Banner */}
      {statusBanner && (
        <div className="pointer-events-none fixed left-1/2 top-14 z-40 -translate-x-1/2 rounded-full border border-amber-500/40 bg-neutral-950/90 px-3 py-1 text-[11px] font-bold tracking-widest text-amber-400">
          {statusBanner}
        </div>
      )}

      {/* Top HUD Bar */}
      <div className="fixed inset-x-0 top-0 z-30 flex items-center justify-between gap-2 bg-gradient-to-b from-black/75 to-transparent px-3 py-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-neutral-950/80 px-2.5 py-1 text-[11px] font-bold tracking-widest text-amber-400">
            <Crosshair className="h-3.5 w-3.5" />
            <span>CAMFIRE</span>
          </div>
          <div className="rounded-lg border border-neutral-800 bg-neutral-950/80 px-2.5 py-1 text-[11px] font-semibold text-neutral-200">
            HP <span className="ml-1 text-emerald-400">100</span>
          </div>
          <div className="hidden rounded-lg border border-neutral-800 bg-neutral-950/80 px-2.5 py-1 text-[11px] font-semibold text-neutral-200 sm:block">
            SCORE <span className="ml-1 text-amber-400">{score}</span>
          </div>
        </div>

        {/* Live Sensor Readout */}
        <div className="flex items-center gap-2 rounded-lg border border-neutral-800 bg-neutral-950/80 px-2.5 py-1 font-mono text-[11px] text-neutral-300">
          <Compass className="h-3.5 w-3.5 text-lime-400" />
          <span>Y:{yawDeg.toFixed(0).padStart(3, '0')}°</span>
          <span>P:{pitchDeg >= 0 ? '+' : ''}{pitchDeg.toFixed(0)}°</span>
          {!hasSensor && <span className="hidden text-[9px] text-amber-400 sm:inline">DRAG</span>}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCalibrate}
            className="cursor-pointer rounded-lg border border-neutral-700 bg-neutral-950/85 px-2.5 py-1 text-[11px] font-bold text-neutral-200 active:scale-95"
          >
            CAL
          </button>
          <button
            type="button"
            onClick={resetTargets}
            title="Reset targets"
            className="cursor-pointer rounded-lg border border-neutral-700 bg-neutral-950/85 p-1.5 text-neutral-200 active:scale-95"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleMute}
            title="Toggle audio"
            className="cursor-pointer rounded-lg border border-neutral-700 bg-neutral-950/85 p-1.5 text-neutral-200 active:scale-95"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5 text-red-400" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              stopAutoFire();
              setStowed((s) => !s);
            }}
            className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-bold active:scale-95 ${
              stowed
                ? 'border-amber-400 bg-amber-500 text-neutral-950'
                : 'border-neutral-700 bg-neutral-950/85 text-neutral-200'
            }`}
          >
            <EyeOff className="mr-1 inline h-3 w-3" />
            {stowed ? 'RESUME' : 'STOW'}
          </button>
        </div>
      </div>

      {/* Stow Safety Overlay */}
      {stowed && (
        <div className="fixed inset-0 z-25 flex items-center justify-center bg-black/55 backdrop-blur-xs">
          <div className="rounded-xl border border-neutral-700 bg-neutral-950/90 px-5 py-4 text-center">
            <p className="text-sm font-bold uppercase tracking-widest text-amber-400">Weapon Stowed</p>
            <p className="mt-1 text-xs text-neutral-400">Tap RESUME when clear to continue.</p>
          </div>
        </div>
      )}

      {/* First-Person Realistic Weapon Overlay */}
      {!stowed && (
        <WeaponOverlay
          weapon={weapon}
          shotSeq={shotSeq}
          isReloading={isReloading}
          inCover={inCover}
        />
      )}

      {/* Left Thumb Cluster: Cover + Swap + Fire Mode */}
      {!stowed && (
        <div className="fixed bottom-4 left-4 z-30 flex flex-col gap-2">
          {weapon.allowModeToggle && (
            <button
              type="button"
              onClick={() => setFireMode((m) => (m === 'auto' ? 'semi' : 'auto'))}
              className="w-fit cursor-pointer rounded-lg border border-neutral-700 bg-neutral-950/85 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-400 active:scale-95"
            >
              {fireMode}
            </button>
          )}
          <button
            type="button"
            onClick={handleSwapWeapon}
            className="cursor-pointer rounded-xl border border-neutral-600 bg-neutral-950/85 px-3.5 py-2 text-left active:scale-95"
          >
            <div className="text-[10px] uppercase tracking-wider text-neutral-400">Swap</div>
            <div className="text-xs font-bold text-white">{weapon.shortName} • {weapon.caliber}</div>
          </button>
          <button
            type="button"
            onPointerDown={() => setManualCover(true)}
            onPointerUp={() => setManualCover(false)}
            onPointerLeave={() => setManualCover(false)}
            onPointerCancel={() => setManualCover(false)}
            className={`cursor-pointer rounded-xl border px-4 py-3 text-xs font-bold uppercase tracking-wider transition active:scale-95 ${
              inCover
                ? 'border-sky-400 bg-sky-500 text-neutral-950'
                : 'border-sky-500/50 bg-neutral-950/85 text-sky-300'
            }`}
          >
            <Shield className="mr-1.5 inline h-4 w-4" />
            Hold Cover
          </button>
        </div>
      )}

      {/* Right Thumb Cluster: Reload + Ammo + Fire */}
      {!stowed && (
        <div className="fixed bottom-4 right-4 z-30 flex flex-col items-end gap-2">
          <div className="flex items-center gap-2">
            <div className="rounded-xl border border-neutral-700 bg-neutral-950/85 px-3 py-1.5 font-mono text-right">
              <div className="text-lg font-black leading-none text-white">
                {ammo}
                <span className="text-xs font-normal text-neutral-400"> / {weapon.magSize}</span>
              </div>
              <div className="text-[9px] uppercase tracking-wider text-neutral-400">{weapon.name}</div>
            </div>
            <button
              type="button"
              onClick={handleReload}
              disabled={isReloading || ammo >= weapon.magSize}
              className="relative cursor-pointer overflow-hidden rounded-xl border border-neutral-600 bg-neutral-950/85 px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider text-neutral-200 disabled:opacity-50 active:scale-95"
            >
              {isReloading && (
                <div
                  style={{ width: `${reloadProgress * 100}%` }}
                  className="pointer-events-none absolute inset-y-0 left-0 bg-amber-500/35"
                />
              )}
              <RotateCcw className={`mr-1 inline h-3.5 w-3.5 ${isReloading ? 'animate-spin' : ''}`} />
              {isReloading ? 'Reload...' : 'Reload'}
            </button>
          </div>

          <button
            type="button"
            onPointerDown={handleFireDown}
            onPointerUp={stopAutoFire}
            onPointerLeave={stopAutoFire}
            onPointerCancel={stopAutoFire}
            disabled={inCover || isReloading}
            className="flex h-20 w-24 cursor-pointer items-center justify-center rounded-2xl border-2 border-amber-400/80 bg-amber-500/90 text-sm font-black uppercase tracking-widest text-neutral-950 shadow-[0_0_24px_rgba(245,158,11,0.35)] transition active:scale-95 disabled:border-neutral-700 disabled:bg-neutral-900/80 disabled:text-neutral-500 disabled:shadow-none"
          >
            FIRE
          </button>
        </div>
      )}
    </div>
  );
}
