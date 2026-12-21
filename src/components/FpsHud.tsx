import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import {
  Crosshair,
  RotateCcw,
  Settings,
  Shield,
  Repeat,
} from 'lucide-react';
import { WEAPON_LIST, WEAPON_MAP, type FireMode, type WeaponId } from '../lib/weapons';
import {
  applyYawCalibration,
  evaluateShot,
  getClosestTargetLock,
  normalize360,
  orientationToYawPitch,
  shortestAngleDeg,
  smoothAngleDeg,
  smoothLinear,
  type TargetState,
} from '../lib/hitResolution';
import { soundEngine, triggerHaptics } from '../lib/audio';
import { isConvexConfigured, roomsApi } from '../lib/convex';
import {
  assignSectorBearings,
  createShotId,
  type ActiveMatchSession,
  type MatchEventRecord,
  type RoomPlayerRecord,
  type RoomStateSnapshot,
} from '../lib/multiplayer';
import { WeaponOverlay } from './WeaponOverlay';
import { CalibrationOverlay } from './CalibrationOverlay';
import { MatchMenuModal } from './MatchMenuModal';

const INITIAL_TARGETS: TargetState[] = [
  { id: 't1', label: 'CENTER', bearingDeg: 0, pitchDeg: 0, hp: 100, maxHp: 100, inCover: false, alive: true },
  { id: 't2', label: 'FLANK-L', bearingDeg: 332, pitchDeg: 3, hp: 100, maxHp: 100, inCover: false, alive: true },
  { id: 't3', label: 'COVER-R', bearingDeg: 30, pitchDeg: -2, hp: 100, maxHp: 100, inCover: false, alive: true },
];

// Transparent 1x1 pixel poster prevents Android WebView from showing a gray "Play" icon
const TRANSPARENT_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

interface HitFeedback {
  id: number;
  kind: 'body' | 'center' | 'blocked';
  damage: number;
}

interface FeedEntry {
  id: string;
  text: string;
  tone: 'hit' | 'block' | 'kill' | 'info';
}

interface ConvexSyncActions {
  fireShot: (args: {
    shotId: string;
    weaponId: WeaponId;
    yawDeg: number;
    pitchDeg: number;
  }) => void;
  respawn: () => void;
  saveCalibration: (yawOffsetDeg: number) => void;
  requestRecalibrate: () => Promise<void>;
}

interface ConvexMatchSyncProps {
  roomId: string;
  roomCode: string;
  userId: string;
  stateRef: React.MutableRefObject<{
    yawDeg: number;
    pitchDeg: number;
    inCover: boolean;
    hp: number;
    alive: boolean;
    weaponId: WeaponId;
  }>;
  onPlayersUpdate: (players: RoomPlayerRecord[]) => void;
  onHostUpdate: (hostId: string) => void;
  onEvent: (ev: MatchEventRecord, recordHit: (args: Record<string, unknown>) => void) => void;
  onActionsReady: (actions: ConvexSyncActions | null) => void;
}

function ConvexMatchSync({
  roomId,
  roomCode,
  userId,
  stateRef,
  onPlayersUpdate,
  onHostUpdate,
  onEvent,
  onActionsReady,
}: ConvexMatchSyncProps) {
  const snapshot = useQuery(roomsApi.getRoomState, { code: roomCode }) as
    | RoomStateSnapshot
    | null
    | undefined;
  const updatePlayerState = useMutation(roomsApi.updatePlayerState);
  const fireShot = useMutation(roomsApi.fireShot);
  const recordHit = useMutation(roomsApi.recordHit);
  const respawnPlayer = useMutation(roomsApi.respawnPlayer);
  const setPlayerCalibration = useMutation(roomsApi.setPlayerCalibration);
  const requestRecalibrate = useMutation(roomsApi.requestRecalibrate);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initialSnapshotSeenRef = useRef(false);

  useEffect(() => {
    onActionsReady({
      fireShot: (args) => {
        void fireShot({ roomId, actorId: userId, ...args });
      },
      respawn: () => {
        void respawnPlayer({ roomId, userId });
      },
      saveCalibration: (yawOffsetDeg) => {
        void setPlayerCalibration({ roomId, userId, yawOffsetDeg });
      },
      requestRecalibrate: async () => {
        await requestRecalibrate({ roomId, actorId: userId });
      },
    });
    return () => onActionsReady(null);
  }, [
    fireShot,
    onActionsReady,
    requestRecalibrate,
    respawnPlayer,
    roomId,
    setPlayerCalibration,
    userId,
  ]);

  useEffect(() => {
    if (!snapshot) return;
    onPlayersUpdate(snapshot.players);
    onHostUpdate(snapshot.room.hostId);
    const isFirstSnapshot = !initialSnapshotSeenRef.current;
    initialSnapshotSeenRef.current = true;
    snapshot.events.forEach((ev) => {
      if (seenIdsRef.current.has(ev._id)) return;
      seenIdsRef.current.add(ev._id);
      // Recalibrate requests already in the room history when we joined are stale.
      if (isFirstSnapshot && ev.type === 'recalibrate') return;
      onEvent(ev, (args) => {
        void recordHit({ roomId, ...args });
      });
    });
    // Keep memory bounded without forgetting events still in the snapshot window.
    if (seenIdsRef.current.size > 300) {
      seenIdsRef.current = new Set(snapshot.events.map((ev) => ev._id));
    }
  }, [onEvent, onHostUpdate, onPlayersUpdate, recordHit, roomId, snapshot]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const s = stateRef.current;
      void updatePlayerState({
        roomId,
        userId,
        weaponId: s.weaponId,
        yawDeg: s.yawDeg,
        pitchDeg: s.pitchDeg,
        isInCover: s.inCover,
        hp: s.hp,
        isAlive: s.alive,
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [roomId, stateRef, updatePlayerState, userId]);

  return null;
}

interface FpsHudProps {
  session: ActiveMatchSession;
  onExitToLobby: () => void;
}

export function FpsHud({ session, onExitToLobby }: FpsHudProps) {
  const isMultiplayer =
    isConvexConfigured &&
    session.mode === 'multiplayer' &&
    Boolean(session.roomId && session.roomCode);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const autoFireTimerRef = useRef<number | null>(null);
  const reloadTimerRef = useRef<number | null>(null);
  const lastShotAtRef = useRef(0);
  const dragStartRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);
  const convexActionsRef = useRef<ConvexSyncActions | null>(null);
  const smoothedYawRef = useRef(0);
  const smoothedPitchRef = useRef(0);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [hasSensor, setHasSensor] = useState(false);
  const [muted, setMuted] = useState(false);
  const [stowed, setStowed] = useState(false);
  const [autoDuckEnabled, setAutoDuckEnabled] = useState(true);
  const [showCalModal, setShowCalModal] = useState(isMultiplayer);
  const [showMenuModal, setShowMenuModal] = useState(false);
  const [feed, setFeed] = useState<FeedEntry[]>([]);

  const initialWeaponIdx = Math.max(
    0,
    WEAPON_LIST.findIndex((w) => w.id === session.weaponId),
  );
  const [weaponIndex, setWeaponIndex] = useState(initialWeaponIdx);
  const weapon = WEAPON_LIST[weaponIndex];
  const [fireMode, setFireMode] = useState<FireMode>(weapon.fireMode);
  const [ammoByWeapon, setAmmoByWeapon] = useState<Record<WeaponId, number>>(() => ({
    pistol_9mm: 15,
    carbine_556: 30,
    shotgun_12g: 6,
    marksman_308: 8,
  }));
  const ammo = ammoByWeapon[weapon.id];

  const [hp, setHp] = useState(100);
  const [alive, setAlive] = useState(true);
  const [respawnSec, setRespawnSec] = useState(0);
  const [damageFlashSeq, setDamageFlashSeq] = useState(0);

  const [isReloading, setIsReloading] = useState(false);
  const [reloadProgress, setReloadProgress] = useState(0);
  const [shotSeq, setShotSeq] = useState(0);
  const [hitFeedback, setHitFeedback] = useState<HitFeedback | null>(null);

  const [manualCover, setManualCover] = useState(false);
  const [autoDuckCover, setAutoDuckCover] = useState(false);
  const inCover = manualCover || (autoDuckEnabled && autoDuckCover);

  const [rawYawDeg, setRawYawDeg] = useState(0);
  const [yawOffsetDeg, setYawOffsetDeg] = useState(0);
  const [pitchDeg, setPitchDeg] = useState(0);
  const yawDeg = applyYawCalibration(rawYawDeg, yawOffsetDeg);

  const stateRef = useRef({ yawDeg, pitchDeg, inCover, hp, alive, weaponId: weapon.id });
  useEffect(() => {
    stateRef.current = { yawDeg, pitchDeg, inCover, hp, alive, weaponId: weapon.id };
  }, [yawDeg, pitchDeg, inCover, hp, alive, weapon.id]);

  const [targets, setTargets] = useState<TargetState[]>(INITIAL_TARGETS);
  const [peerPlayers, setPeerPlayers] = useState<RoomPlayerRecord[]>(session.players ?? []);
  const [roomHostId, setRoomHostId] = useState<string | null>(null);
  const isHost = isMultiplayer && roomHostId === session.userId;
  const [score, setScore] = useState(0);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const pushFeed = useCallback((text: string, tone: FeedEntry['tone']) => {
    const id = `${Date.now()}-${Math.random()}`;
    setFeed((prev) => [{ id, text, tone }, ...prev].slice(0, 3));
    window.setTimeout(() => {
      setFeed((prev) => prev.filter((item) => item.id !== id));
    }, 3000);
  }, []);

  const sectorMap = useMemo(
    () => assignSectorBearings(peerPlayers, session.userId),
    [peerPlayers, session.userId],
  );

  const showBanner = useCallback((msg: string) => {
    setStatusBanner(msg);
    window.setTimeout(() => {
      setStatusBanner((prev) => (prev === msg ? null : prev));
    }, 1500);
  }, []);

  useEffect(() => {
    setFireMode(weapon.fireMode);
  }, [weapon]);

  // Rear camera stream (720p @ 30fps cap) + Wake Lock. Never key-remounted!
  useEffect(() => {
    let stream: MediaStream | null = null;
    let wakeLock: WakeLockSentinel | null = null;

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera API unavailable — drag viewport to aim.');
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
        // Unsupported
      }
    };

    void startCamera();
    void requestWakeLock();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void requestWakeLock();
        if (videoRef.current?.paused && videoRef.current.srcObject) {
          void videoRef.current.play().catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stream?.getTracks().forEach((t) => t.stop());
      void wakeLock?.release().catch(() => {});
    };
  }, []);

  // Orientation sensor listener with low-pass jitter smoothing
  useEffect(() => {
    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (e.alpha == null || e.beta == null || e.gamma == null) return;
      const angle = screen.orientation?.angle ?? 0;
      const next = orientationToYawPitch(e.alpha, e.beta, e.gamma, angle);
      const nextYaw = smoothAngleDeg(smoothedYawRef.current, next.rawYawDeg, 0.3);
      const nextPitch = smoothLinear(smoothedPitchRef.current, next.pitchDeg, 0.3);
      smoothedYawRef.current = nextYaw;
      smoothedPitchRef.current = nextPitch;
      setHasSensor(true);
      setRawYawDeg(nextYaw);
      setPitchDeg(nextPitch);
    };

    const eventName =
      'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    window.addEventListener(eventName, handleOrientation as EventListener, true);
    return () => window.removeEventListener(eventName, handleOrientation as EventListener, true);
  }, []);

  // Auto-duck cover gesture when phone pitches <= -40 deg for >250ms
  useEffect(() => {
    if (autoDuckEnabled && pitchDeg <= -40) {
      const timer = window.setTimeout(() => setAutoDuckCover(true), 250);
      return () => window.clearTimeout(timer);
    }
    setAutoDuckCover(false);
    return undefined;
  }, [autoDuckEnabled, pitchDeg]);

  // Solo mode: toggle COVER-R target in/out of cover
  useEffect(() => {
    if (isMultiplayer) return;
    const interval = window.setInterval(() => {
      setTargets((prev) =>
        prev.map((t) => (t.id === 't3' && t.alive ? { ...t, inCover: !t.inCover } : t)),
      );
    }, 3500);
    return () => window.clearInterval(interval);
  }, [isMultiplayer]);

  // Respawn countdown timer
  useEffect(() => {
    if (alive || respawnSec <= 0) return;
    const t = window.setTimeout(() => {
      const next = respawnSec - 1;
      setRespawnSec(next);
      if (next === 0) {
        setHp(100);
        setAlive(true);
        showBanner('RESPAWNED');
        convexActionsRef.current?.respawn();
      }
    }, 1000);
    return () => window.clearTimeout(t);
  }, [alive, respawnSec, showBanner]);

  const handleConvexEvent = useCallback(
    (ev: MatchEventRecord, recordHit: (args: Record<string, unknown>) => void) => {
      if (ev.type === 'recalibrate') {
        setShowCalModal(true);
        pushFeed('Room recalibration requested', 'info');
        return;
      }

      if (ev.type === 'fire' && ev.actorId !== session.userId && ev.weaponId && ev.shotId) {
        const self = stateRef.current;
        if (!self.alive) return;
        const shooterWeapon = WEAPON_MAP[ev.weaponId];
        if (!shooterWeapon) return;

        const result = evaluateShot(
          ev.yawDeg ?? 0,
          ev.pitchDeg ?? 0,
          {
            id: session.userId,
            label: session.callsign,
            bearingDeg: normalize360((sectorMap[ev.actorId] ?? 0) + 180),
            pitchDeg: self.pitchDeg,
            hp: self.hp,
            maxHp: 100,
            inCover: self.inCover,
            alive: self.alive,
          },
          shooterWeapon,
        );

        if (result.blocked) {
          soundEngine.playBlocked();
          pushFeed('Incoming shot blocked by cover', 'block');
          recordHit({
            shotId: ev.shotId,
            shooterId: ev.actorId,
            targetId: session.userId,
            blocked: true,
            damage: 0,
            nextHp: self.hp,
            isKill: false,
          });
        } else if (result.hit) {
          const nextHp = Math.max(0, self.hp - result.damage);
          const isKill = nextHp === 0;
          setHp(nextHp);
          setDamageFlashSeq((s) => s + 1);
          triggerHaptics(isKill ? [100, 40, 120] : [55]);
          pushFeed(`Hit for -${result.damage} HP`, isKill ? 'kill' : 'hit');
          if (isKill) {
            setAlive(false);
            setRespawnSec(10);
            showBanner('ELIMINATED — RESPAWN IN 10s');
          }
          recordHit({
            shotId: ev.shotId,
            shooterId: ev.actorId,
            targetId: session.userId,
            blocked: false,
            damage: result.damage,
            nextHp,
            isKill,
            zone: result.zone === 'center' ? 'center' : 'body',
          });
        }
      } else if (ev.type === 'hit_confirm' && ev.actorId === session.userId) {
        const zone = ev.zone === 'center' ? 'center' : 'body';
        soundEngine.playHitmarker(zone === 'center');
        setHitFeedback({ id: ev.createdAt, kind: zone, damage: ev.damage ?? 0 });
        setScore((s) => s + (ev.damage ?? 0));
        pushFeed(
          ev.isKill ? `Eliminated target (+${ev.damage})` : `${zone.toUpperCase()} hit -${ev.damage}`,
          ev.isKill ? 'kill' : 'hit',
        );
        if (ev.isKill) showBanner('ELIMINATION!');
      } else if (ev.type === 'hit_blocked' && ev.actorId === session.userId) {
        soundEngine.playBlocked();
        setHitFeedback({ id: ev.createdAt, kind: 'blocked', damage: 0 });
        pushFeed('Shot blocked — target in cover', 'block');
      }
    },
    [pushFeed, sectorMap, session.callsign, session.userId, showBanner],
  );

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
      if (pct < 1) raf = requestAnimationFrame(tick);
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

  useEffect(
    () => () => {
      stopAutoFire();
      if (reloadTimerRef.current !== null) window.clearTimeout(reloadTimerRef.current);
    },
    [stopAutoFire],
  );

  const lockForwardCalibration = () => {
    setYawOffsetDeg(rawYawDeg);
    setPitchDeg(0);
    smoothedPitchRef.current = 0;
    setShowCalModal(false);
    convexActionsRef.current?.saveCalibration(rawYawDeg);
    showBanner('YAW ZEROED TO FORWARD');
  };

  const handleReload = useCallback(() => {
    if (isReloading || stowed || !alive || ammo >= weapon.magSize) return;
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
  }, [alive, ammo, isReloading, stowed, stopAutoFire, weapon]);

  const fireOnce = useCallback(() => {
    if (stowed || inCover || isReloading || !alive || showCalModal || showMenuModal) return;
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

      if (isMultiplayer) {
        convexActionsRef.current?.fireShot({
          shotId: createShotId(session.userId),
          weaponId: weapon.id,
          yawDeg,
          pitchDeg,
        });
      } else {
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
          const hitTarget = currentTargets[bestTargetIndex];

          if (evalResult.blocked) {
            soundEngine.playBlocked();
            setHitFeedback({ id: now, kind: 'blocked', damage: 0 });
            pushFeed(`${hitTarget.label} blocked shot`, 'block');
            return currentTargets;
          }

          const isCenter = evalResult.zone === 'center';
          soundEngine.playHitmarker(isCenter);
          setHitFeedback({ id: now, kind: isCenter ? 'center' : 'body', damage: evalResult.damage });
          setScore((s) => s + evalResult.damage);
          pushFeed(
            `${hitTarget.label} ${isCenter ? 'CENTER' : 'BODY'} -${evalResult.damage}`,
            isCenter ? 'kill' : 'hit',
          );

          return currentTargets.map((t, idx) => {
            if (idx !== bestTargetIndex) return t;
            const nextHp = Math.max(0, t.hp - evalResult.damage);
            if (nextHp === 0) {
              window.setTimeout(() => {
                setTargets((list) =>
                  list.map((item) =>
                    item.id === t.id ? { ...item, hp: item.maxHp, alive: true, inCover: false } : item,
                  ),
                );
              }, 2500);
            }
            return { ...t, hp: nextHp, alive: nextHp > 0 };
          });
        });
      }

      return { ...prev, [weapon.id]: current - 1 };
    });
  }, [
    alive,
    inCover,
    isMultiplayer,
    isReloading,
    pitchDeg,
    pushFeed,
    session.userId,
    showCalModal,
    showMenuModal,
    stowed,
    stopAutoFire,
    weapon,
    yawDeg,
  ]);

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

  const displayedTargets: TargetState[] = isMultiplayer
    ? peerPlayers
        .filter((p) => p.userId !== session.userId)
        .map((p) => ({
          id: p.userId,
          label: p.callsign,
          bearingDeg: sectorMap[p.userId] ?? 0,
          pitchDeg: p.pitchDeg,
          hp: p.hp,
          maxHp: 100,
          inCover: p.isInCover,
          alive: p.isAlive,
        }))
    : targets;

  const lockDiag = useMemo(
    () => getClosestTargetLock(yawDeg, pitchDeg, displayedTargets, weapon),
    [displayedTargets, pitchDeg, weapon, yawDeg],
  );

  const reticleToneClass =
    lockDiag?.status === 'center'
      ? 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.9)]'
      : lockDiag?.status === 'in_cone'
        ? 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)]'
        : lockDiag?.status === 'blocked'
          ? 'bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.9)]'
          : 'bg-white shadow-[0_0_3px_#000]';

  const aliveCount = isMultiplayer
    ? peerPlayers.filter((p) => p.isAlive).length
    : targets.filter((t) => t.alive).length;

  const coneDiameterPct = Math.min(36, Math.max(8, (weapon.hitConeDeg * 2) / 0.6));
  const reloadCircumference = 2 * Math.PI * 22;

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#090a0c]">
      {isMultiplayer && session.roomId && session.roomCode && (
        <ConvexMatchSync
          roomId={session.roomId}
          roomCode={session.roomCode}
          userId={session.userId}
          stateRef={stateRef}
          onPlayersUpdate={setPeerPlayers}
          onHostUpdate={setRoomHostId}
          onEvent={handleConvexEvent}
          onActionsReady={(actions) => {
            convexActionsRef.current = actions;
          }}
        />
      )}

      {/* Rear Camera Viewport (never unmounted on fire) */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        poster={TRANSPARENT_POSTER}
        style={{ transform: `scale(${weapon.zoomScale})` }}
        className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-[opacity,filter,transform] duration-200 ${
          stowed || !alive ? 'opacity-20 blur-sm' : 'opacity-100'
        }`}
      />

      {cameraError && (
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:42px_42px]">
          <div className="flex h-full w-full items-center justify-center">
            <span className="rounded-lg border border-neutral-800 bg-neutral-950/70 px-3 py-1.5 text-[11px] text-neutral-400">
              {cameraError}
            </span>
          </div>
        </div>
      )}

      {/* Drag aim surface */}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="absolute inset-0 z-10 cursor-crosshair"
      />

      {/* Incoming damage flash */}
      {damageFlashSeq > 0 && (
        <div
          key={damageFlashSeq}
          className="pointer-events-none fixed inset-0 z-20 animate-pulse border-[10px] border-red-500/70 bg-red-600/15"
        />
      )}

      {/* Angular-projected Targets / Peers */}
      {!stowed && alive && (
        <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
          {displayedTargets.map((t) => {
            if (!t.alive) return null;
            const dYaw = shortestAngleDeg(yawDeg, t.bearingDeg);
            const dPitch = t.pitchDeg - pitchDeg;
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
                  <span className="rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white">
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

      {/* Cover Vignette */}
      {inCover && alive && (
        <div className="pointer-events-none fixed inset-0 z-20 border-[6px] border-sky-400/60 bg-sky-950/20">
          <div className="absolute left-1/2 top-24 -translate-x-1/2 rounded-full border border-sky-400/50 bg-sky-950/90 px-3 py-1 text-xs font-bold uppercase tracking-widest text-sky-300">
            <Shield className="mr-1 inline h-3.5 w-3.5" />
            In Cover — Damage Blocked
          </div>
        </div>
      )}

      {/* Minimalist Top HUD (safe-area aware, zero clutter) */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-start justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        {/* Top-left: HP bar + Alive/Score */}
        <div className="flex items-center gap-2 rounded-full border border-white/10 bg-black/45 px-3 py-1.5 backdrop-blur-md">
          <div className="h-2 w-16 overflow-hidden rounded-full bg-white/15">
            <div
              style={{ width: `${hp}%` }}
              className={`h-full transition-all ${hp > 40 ? 'bg-emerald-400' : 'bg-red-500'}`}
            />
          </div>
          <span className="font-mono text-[11px] font-bold text-white">{hp}</span>
          <span className="text-[10px] text-white/40">|</span>
          <span className="font-mono text-[10px] font-bold tracking-wider text-amber-300">
            {isMultiplayer ? `${session.roomCode} • ${aliveCount}` : `PTS ${score}`}
          </span>
        </div>

        {/* Top-center: Sleek Compass Strip */}
        {!stowed && alive && (
          <div className="relative h-6 w-[min(46vw,250px)] overflow-hidden rounded-full border border-white/10 bg-black/45 backdrop-blur-md">
            <div className="absolute left-1/2 top-0 h-full w-[1.5px] -translate-x-1/2 bg-lime-400/80" />
            <span className="absolute left-2 top-1/2 -translate-y-1/2 font-mono text-[9px] text-white/40">
              {yawDeg.toFixed(0)}°
            </span>
            {displayedTargets.map((t) => {
              if (!t.alive) return null;
              const dYaw = shortestAngleDeg(yawDeg, t.bearingDeg);
              const clamped = Math.max(-85, Math.min(85, dYaw));
              const leftPct = 50 + (clamped / 90) * 44;
              return (
                <div
                  key={`blip-${t.id}`}
                  style={{ left: `${leftPct}%` }}
                  className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black ${
                    t.inCover ? 'bg-sky-400' : 'bg-amber-400'
                  }`}
                />
              );
            })}
          </div>
        )}

        {/* Top-right: Single Round Settings/Menu Button */}
        <button
          type="button"
          onClick={() => setShowMenuModal(true)}
          aria-label="Open match settings"
          className="pointer-events-auto flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md transition active:scale-90"
        >
          <Settings className="h-4 w-4" />
        </button>
      </div>

      {/* Reticle + Hit-Cone Ring + Hitmarker (shakes independently of camera) */}
      {!stowed && alive && (
        <div
          key={`reticle-${shotSeq}`}
          className={`pointer-events-none fixed left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 ${
            shotSeq > 0 ? 'animate-hud-shake' : ''
          }`}
        >
          <div
            style={{ width: `${coneDiameterPct}vmin`, height: `${coneDiameterPct}vmin` }}
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-white/15 transition-all duration-200"
          />

          <div
            style={{
              width: `${weapon.reticleSpreadPx * 2 + 10}px`,
              height: `${weapon.reticleSpreadPx * 2 + 10}px`,
            }}
            className="relative flex items-center justify-center transition-all duration-150"
          >
            <div className="h-1.5 w-1.5 rounded-full bg-lime-400 shadow-[0_0_4px_#000,0_0_8px_rgba(163,230,53,0.9)]" />
            <div className={`absolute top-0 h-2.5 w-[2px] ${reticleToneClass}`} />
            <div className={`absolute bottom-0 h-2.5 w-[2px] ${reticleToneClass}`} />
            <div className={`absolute left-0 h-[2px] w-2.5 ${reticleToneClass}`} />
            <div className={`absolute right-0 h-[2px] w-2.5 ${reticleToneClass}`} />
          </div>

          {lockDiag && lockDiag.status !== 'out_of_cone' && (
            <div className="mt-2 text-center font-mono text-[9px] font-bold uppercase tracking-widest">
              <span
                className={
                  lockDiag.status === 'center'
                    ? 'rounded-full bg-red-950/80 px-2 py-0.5 text-red-400'
                    : lockDiag.status === 'blocked'
                      ? 'rounded-full bg-sky-950/80 px-2 py-0.5 text-sky-300'
                      : 'rounded-full bg-amber-950/80 px-2 py-0.5 text-amber-300'
                }
              >
                {lockDiag.status === 'blocked' ? 'COVER' : 'LOCK'}
              </span>
            </div>
          )}

          {hitFeedback && (
            <div key={hitFeedback.id} className="animate-hitmarker fixed left-1/2 top-1/2 flex flex-col items-center">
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

      {/* Combat Feed */}
      {feed.length > 0 && (
        <div className="pointer-events-none fixed left-4 top-16 z-25 flex flex-col gap-1">
          {feed.map((entry) => (
            <div
              key={entry.id}
              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold backdrop-blur-xs ${
                entry.tone === 'kill'
                  ? 'border-red-500/40 bg-red-950/75 text-red-200'
                  : entry.tone === 'block'
                    ? 'border-sky-500/40 bg-sky-950/75 text-sky-200'
                    : entry.tone === 'hit'
                      ? 'border-amber-500/40 bg-amber-950/75 text-amber-200'
                      : 'border-neutral-700 bg-neutral-950/75 text-neutral-300'
              }`}
            >
              {entry.text}
            </div>
          ))}
        </div>
      )}

      {/* Eliminated / Respawn Overlay */}
      {!alive && (
        <div className="fixed inset-0 z-35 flex items-center justify-center bg-red-950/55 backdrop-blur-xs">
          <div className="rounded-2xl border border-red-500/50 bg-neutral-950/90 px-6 py-5 text-center">
            <p className="text-lg font-black uppercase tracking-widest text-red-400">Eliminated</p>
            <p className="mt-1 font-mono text-sm text-neutral-300">Respawning in {respawnSec}s…</p>
          </div>
        </div>
      )}

      {/* Status Banner */}
      {statusBanner && (
        <div className="pointer-events-none fixed left-1/2 top-20 z-40 -translate-x-1/2 rounded-full border border-amber-500/40 bg-neutral-950/90 px-3 py-1 text-[11px] font-bold tracking-widest text-amber-400">
          {statusBanner}
        </div>
      )}

      {/* Stow Safety Overlay */}
      {stowed && (
        <div className="fixed inset-0 z-25 flex items-center justify-center bg-black/55 backdrop-blur-xs">
          <button
            type="button"
            onClick={() => setStowed(false)}
            className="cursor-pointer rounded-2xl border border-amber-500/40 bg-neutral-950/90 px-6 py-4 text-center active:scale-95"
          >
            <p className="text-sm font-bold uppercase tracking-widest text-amber-400">Weapon Stowed</p>
            <p className="mt-1 text-xs text-neutral-300">Tap here to resume</p>
          </button>
        </div>
      )}

      {/* First-Person 3D Perspective Weapon Overlay */}
      {!stowed && alive && (
        <WeaponOverlay weapon={weapon} shotSeq={shotSeq} isReloading={isReloading} inCover={inCover} />
      )}

      {/* Bottom-Left Thumb Cluster: PUBG/CS Mobile Round Cover + Weapon Swap */}
      {!stowed && alive && (
        <div className="fixed bottom-5 left-5 z-30 flex items-end gap-3">
          <button
            type="button"
            onPointerDown={() => setManualCover(true)}
            onPointerUp={() => setManualCover(false)}
            onPointerLeave={() => setManualCover(false)}
            onPointerCancel={() => setManualCover(false)}
            aria-label="Hold Cover"
            className={`flex h-16 w-16 cursor-pointer flex-col items-center justify-center rounded-full border-2 backdrop-blur-md transition active:scale-90 ${
              inCover
                ? 'border-sky-300 bg-sky-500/80 text-neutral-950 shadow-[0_0_20px_rgba(56,189,248,0.55)]'
                : 'border-white/25 bg-black/45 text-sky-300'
            }`}
          >
            <Shield className="h-6 w-6" />
            <span className="mt-0.5 text-[8px] font-black uppercase tracking-wider">Cover</span>
          </button>

          <div className="flex flex-col gap-1.5 pb-1">
            {weapon.allowModeToggle && (
              <button
                type="button"
                onClick={() => setFireMode((m) => (m === 'auto' ? 'semi' : 'auto'))}
                className="w-fit cursor-pointer rounded-full border border-white/20 bg-black/50 px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-400 backdrop-blur-md active:scale-95"
              >
                {fireMode}
              </button>
            )}
            <button
              type="button"
              onClick={handleSwapWeapon}
              className="flex cursor-pointer items-center gap-2 rounded-full border border-white/20 bg-black/50 px-3 py-1.5 text-left backdrop-blur-md active:scale-95"
            >
              <Repeat className="h-3.5 w-3.5 text-amber-400" />
              <span className="text-[11px] font-bold tracking-wider text-white">{weapon.shortName}</span>
            </button>
          </div>
        </div>
      )}

      {/* Bottom-Right Thumb Cluster: PUBG/CS Mobile Round Fire + Reload + Ammo */}
      {!stowed && alive && (
        <div className="fixed bottom-5 right-5 z-30 flex items-end gap-3">
          {/* Compact Ammo Pill */}
          <div className="mb-1 rounded-full border border-white/15 bg-black/50 px-3 py-1 text-center font-mono backdrop-blur-md">
            <span className="text-base font-black text-white">{ammo}</span>
            <span className="text-[11px] text-white/50">/{weapon.magSize}</span>
          </div>

          {/* Round Reload Button with Circular Progress */}
          <button
            type="button"
            onClick={handleReload}
            disabled={isReloading || ammo >= weapon.magSize}
            aria-label="Reload"
            className="relative mb-2 flex h-13 w-13 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-black/50 text-white backdrop-blur-md transition active:scale-90 disabled:opacity-45"
          >
            {isReloading && (
              <svg className="pointer-events-none absolute inset-0 -rotate-90" viewBox="0 0 52 52">
                <circle
                  cx="26"
                  cy="26"
                  r="22"
                  fill="none"
                  stroke="rgba(245,158,11,0.9)"
                  strokeWidth="3"
                  strokeDasharray={reloadCircumference}
                  strokeDashoffset={reloadCircumference * (1 - reloadProgress)}
                />
              </svg>
            )}
            <RotateCcw className={`h-5 w-5 ${isReloading ? 'animate-spin text-amber-400' : ''}`} />
          </button>

          {/* PUBG / CS Mobile Style Round Fire Button */}
          <button
            type="button"
            onPointerDown={handleFireDown}
            onPointerUp={stopAutoFire}
            onPointerLeave={stopAutoFire}
            onPointerCancel={stopAutoFire}
            disabled={inCover || isReloading || showCalModal || showMenuModal}
            aria-label="Fire"
            className="flex h-20 w-20 cursor-pointer items-center justify-center rounded-full border-2 border-amber-400/80 bg-amber-500/30 text-amber-300 shadow-[0_0_24px_rgba(245,158,11,0.3)] backdrop-blur-md transition active:scale-90 active:bg-amber-500/65 disabled:border-white/15 disabled:bg-black/35 disabled:text-white/30 disabled:shadow-none"
          >
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-amber-300/60 bg-amber-500/35">
              <Crosshair className="h-7 w-7 text-white drop-shadow" />
            </div>
          </button>
        </div>
      )}

      {/* Settings / Scoreboard Modal */}
      {showMenuModal && (
        <MatchMenuModal
          isMultiplayer={isMultiplayer}
          roomCode={session.roomCode}
          muted={muted}
          stowed={stowed}
          autoDuckEnabled={autoDuckEnabled}
          peers={peerPlayers}
          onToggleMute={toggleMute}
          onToggleAutoDuck={() => setAutoDuckEnabled((v) => !v)}
          onOpenCalibration={() => setShowCalModal(true)}
          onToggleStow={() => {
            stopAutoFire();
            setStowed((s) => !s);
          }}
          onResetTargets={!isMultiplayer ? resetTargets : undefined}
          onExitToLobby={onExitToLobby}
          onClose={() => setShowMenuModal(false)}
        />
      )}

      {/* Guided Calibration Modal */}
      {showCalModal && (
        <CalibrationOverlay
          rawYawDeg={rawYawDeg}
          pitchDeg={pitchDeg}
          hasSensor={hasSensor}
          isMultiplayer={isMultiplayer}
          onLockForward={lockForwardCalibration}
          onRequestRoomRecal={
            isHost
              ? () => {
                  convexActionsRef.current
                    ?.requestRecalibrate()
                    .then(() => pushFeed('Recalibration sent to all players', 'info'))
                    .catch((err: unknown) =>
                      pushFeed(
                        err instanceof ConvexError && typeof err.data === 'string'
                          ? err.data
                          : 'Recalibration request failed',
                        'info',
                      ),
                    );
                }
              : undefined
          }
          onClose={() => setShowCalModal(false)}
        />
      )}
    </div>
  );
}
