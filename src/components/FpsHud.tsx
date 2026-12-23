import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import { Crosshair, Focus, Repeat, RotateCcw, Settings, Shield } from 'lucide-react';
import { WEAPON_LIST, type FireMode, type WeaponId, type WeaponSpec } from '../lib/weapons';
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
import { RoundButton } from './hud/RoundButton';
import { CalibrationOverlay } from './CalibrationOverlay';
import { MatchMenuModal } from './MatchMenuModal';

// three.js is only fetched once a match starts, keeping the lobby bundle small
const Weapon3D = lazy(() => import('./Weapon3D'));

const INITIAL_TARGETS: TargetState[] = [
  { id: 't1', label: 'CENTER', bearingDeg: 0, pitchDeg: 0, hp: 100, maxHp: 100, inCover: false, alive: true },
  { id: 't2', label: 'FLANK-L', bearingDeg: 332, pitchDeg: 3, hp: 100, maxHp: 100, inCover: false, alive: true },
  { id: 't3', label: 'COVER-R', bearingDeg: 30, pitchDeg: -2, hp: 100, maxHp: 100, inCover: false, alive: true },
];

// Transparent 1x1 pixel poster prevents Android WebView from showing a gray "Play" icon
const TRANSPARENT_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const RESPAWN_SECONDS = 10;

/** The target the crosshair resolves against: the closest one whose hit cone contains the shot. */
function pickShotTarget(yawDeg: number, pitchDeg: number, targets: TargetState[], weapon: WeaponSpec) {
  let best: { target: TargetState; index: number; result: ReturnType<typeof evaluateShot> } | null = null;
  targets.forEach((target, index) => {
    const result = evaluateShot(yawDeg, pitchDeg, target, weapon);
    if ((result.hit || result.blocked) && (!best || result.angularErrorDeg < best.result.angularErrorDeg)) {
      best = { target, index, result };
    }
  });
  return best as { target: TargetState; index: number; result: ReturnType<typeof evaluateShot> } | null;
}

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

/** What the server decided about one shot (see convex/rooms.ts fireShot). */
type ShotOutcome =
  | { outcome: 'miss' }
  | { outcome: 'blocked'; targetId: string }
  | {
      outcome: 'hit';
      targetId: string;
      damage: number;
      nextHp: number;
      isKill: boolean;
      zone: 'center' | 'body';
    };

interface ConvexSyncActions {
  fireShot: (args: {
    shotId: string;
    weaponId: WeaponId;
    yawDeg: number;
    pitchDeg: number;
    targetId?: string;
    zone?: 'center' | 'body';
  }) => Promise<ShotOutcome | null>;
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
  /** Pushed to the server immediately on change so incoming shots see cover right away. */
  inCover: boolean;
  onPlayersUpdate: (players: RoomPlayerRecord[]) => void;
  onHostUpdate: (hostId: string) => void;
  onEvent: (ev: MatchEventRecord) => void;
  onActionsReady: (actions: ConvexSyncActions | null) => void;
}

function ConvexMatchSync({
  roomId,
  roomCode,
  userId,
  stateRef,
  inCover,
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
  const respawnPlayer = useMutation(roomsApi.respawnPlayer);
  const setPlayerCalibration = useMutation(roomsApi.setPlayerCalibration);
  const requestRecalibrate = useMutation(roomsApi.requestRecalibrate);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initialSnapshotSeenRef = useRef(false);

  useEffect(() => {
    onActionsReady({
      fireShot: (args) =>
        (fireShot({ roomId, actorId: userId, ...args }) as Promise<ShotOutcome>).catch(() => null),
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
      // Events already in the room history when we joined (old hits, recalibrate
      // requests) are stale: don't replay them.
      if (isFirstSnapshot) return;
      onEvent(ev);
    });
    // Keep memory bounded without forgetting events still in the snapshot window.
    if (seenIdsRef.current.size > 300) {
      seenIdsRef.current = new Set(snapshot.events.map((ev) => ev._id));
    }
  }, [onEvent, onHostUpdate, onPlayersUpdate, snapshot]);

  // HP and life are owned by the server, so the heartbeat only reports aim, weapon and cover.
  const pushState = useCallback(() => {
    const s = stateRef.current;
    void updatePlayerState({
      roomId,
      userId,
      weaponId: s.weaponId,
      yawDeg: s.yawDeg,
      pitchDeg: s.pitchDeg,
      isInCover: s.inCover,
    }).catch(() => {});
  }, [roomId, stateRef, updatePlayerState, userId]);

  useEffect(() => {
    const timer = window.setInterval(pushState, 1000);
    return () => window.clearInterval(timer);
  }, [pushState]);

  // Taking or leaving cover is reported at once rather than on the next heartbeat
  useEffect(() => {
    stateRef.current = { ...stateRef.current, inCover };
    pushState();
  }, [inCover, pushState, stateRef]);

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
  const streamRef = useRef<MediaStream | null>(null);
  const restartCameraRef = useRef<(() => Promise<void>) | null>(null);
  const lastCameraRestartRef = useRef(0);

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
  const ammoRef = useRef(ammoByWeapon);
  useEffect(() => {
    ammoRef.current = ammoByWeapon;
  }, [ammoByWeapon]);

  const [hp, setHp] = useState(100);
  const [alive, setAlive] = useState(true);
  // Mirrors `alive` synchronously so server updates and events never eliminate twice
  const aliveRef = useRef(true);
  // Set while our respawn request is on its way; `deaths` tells a fresh kill from a stale record
  const respawnPendingRef = useRef<{ at: number; deaths: number } | null>(null);
  const [respawnSec, setRespawnSec] = useState(0);
  const [damageFlashSeq, setDamageFlashSeq] = useState(0);

  const [isReloading, setIsReloading] = useState(false);
  const [reloadProgress, setReloadProgress] = useState(0);
  const [shotSeq, setShotSeq] = useState(0);
  const [hitFeedback, setHitFeedback] = useState<HitFeedback | null>(null);

  const [manualCover, setManualCover] = useState(false);
  const [autoDuckCover, setAutoDuckCover] = useState(false);
  const inCover = manualCover || (autoDuckEnabled && autoDuckCover);
  const [aiming, setAiming] = useState(false);

  const [rawYawDeg, setRawYawDeg] = useState(0);
  const [yawOffsetDeg, setYawOffsetDeg] = useState(0);
  const [pitchDeg, setPitchDeg] = useState(0);
  const yawDeg = applyYawCalibration(rawYawDeg, yawOffsetDeg);

  const stateRef = useRef({ yawDeg, pitchDeg, inCover, hp, alive, weaponId: weapon.id });
  useEffect(() => {
    stateRef.current = { yawDeg, pitchDeg, inCover, hp, alive, weaponId: weapon.id };
  }, [yawDeg, pitchDeg, inCover, hp, alive, weapon.id]);

  const [targets, setTargets] = useState<TargetState[]>(INITIAL_TARGETS);
  const targetsRef = useRef(targets);
  useEffect(() => {
    targetsRef.current = targets;
  }, [targets]);
  const [peerPlayers, setPeerPlayers] = useState<RoomPlayerRecord[]>(session.players ?? []);
  const peerPlayersRef = useRef(peerPlayers);
  useEffect(() => {
    peerPlayersRef.current = peerPlayers;
  }, [peerPlayers]);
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

  const displayedTargets: TargetState[] = useMemo(
    () =>
      isMultiplayer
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
        : targets,
    [isMultiplayer, peerPlayers, sectorMap, session.userId, targets],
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

  // Aiming drops automatically while reloading, in cover, stowed or eliminated
  const canAim = alive && !stowed && !inCover && !isReloading;
  useEffect(() => {
    if (!canAim) setAiming(false);
  }, [canAim]);

  /**
   * Keeps the camera feed alive. On Android the first shot starts Web Audio output,
   * which can pause the <video> or end the camera track; without recovery the
   * viewport went black after pressing Fire. Resume a paused video, and re-open
   * the camera if its track has ended (throttled to once every 2s).
   */
  const ensureCameraPlaying = useCallback(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return;
    const track = stream.getVideoTracks()[0];
    if (!track || track.readyState === 'ended' || !stream.active) {
      const now = performance.now();
      if (now - lastCameraRestartRef.current > 2000) {
        lastCameraRestartRef.current = now;
        void restartCameraRef.current?.();
      }
      return;
    }
    if (video.srcObject !== stream) video.srcObject = stream;
    if (video.paused || video.ended) void video.play().catch(() => {});
  }, []);

  // Rear camera stream (720p @ 30fps cap) + Wake Lock. Never key-remounted!
  useEffect(() => {
    let disposed = false;
    let wakeLock: WakeLockSentinel | null = null;
    const video = videoRef.current;

    const onTrackEnded = () => ensureCameraPlaying();

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera API unavailable — drag viewport to aim.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30, max: 30 },
          },
          audio: false,
        });
        if (disposed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current?.getTracks().forEach((t) => {
          t.removeEventListener('ended', onTrackEnded);
          t.stop();
        });
        streamRef.current = stream;
        stream.getVideoTracks().forEach((t) => t.addEventListener('ended', onTrackEnded));
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraError(null);
      } catch {
        setCameraError('Camera permission denied — using tactical grid fallback.');
      }
    };
    restartCameraRef.current = startCamera;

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
        ensureCameraPlaying();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Resume immediately if anything pauses or empties the feed, plus a slow watchdog
    const onVideoInterrupted = () => {
      if (document.visibilityState === 'visible') ensureCameraPlaying();
    };
    video?.addEventListener('pause', onVideoInterrupted);
    video?.addEventListener('emptied', onVideoInterrupted);
    video?.addEventListener('ended', onVideoInterrupted);
    const watchdog = window.setInterval(onVideoInterrupted, 1500);

    return () => {
      disposed = true;
      restartCameraRef.current = null;
      window.clearInterval(watchdog);
      document.removeEventListener('visibilitychange', onVisibility);
      video?.removeEventListener('pause', onVideoInterrupted);
      video?.removeEventListener('emptied', onVideoInterrupted);
      video?.removeEventListener('ended', onVideoInterrupted);
      streamRef.current?.getTracks().forEach((t) => {
        t.removeEventListener('ended', onTrackEnded);
        t.stop();
      });
      streamRef.current = null;
      void wakeLock?.release().catch(() => {});
    };
  }, [ensureCameraPlaying]);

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
        const selfRec = peerPlayersRef.current.find((p) => p.userId === session.userId);
        if (isMultiplayer) {
          respawnPendingRef.current = { at: performance.now(), deaths: selfRec?.deaths ?? 0 };
        }
        aliveRef.current = true;
        setHp(100);
        setAlive(true);
        showBanner('RESPAWNED');
        convexActionsRef.current?.respawn();
      }
    }, 1000);
    return () => window.clearTimeout(t);
  }, [alive, isMultiplayer, respawnSec, session.userId, showBanner]);

  const eliminateSelf = useCallback(() => {
    if (!aliveRef.current) return;
    aliveRef.current = false;
    respawnPendingRef.current = null;
    setHp(0);
    setAlive(false);
    setRespawnSec(RESPAWN_SECONDS);
    showBanner(`ELIMINATED — RESPAWN IN ${RESPAWN_SECONDS}s`);
  }, [showBanner]);

  const callsignOf = useCallback(
    (userId: string) => peerPlayersRef.current.find((p) => p.userId === userId)?.callsign ?? 'Enemy',
    [],
  );

  // Damage is applied by the server; these events only drive the victim's feedback.
  const handleConvexEvent = useCallback(
    (ev: MatchEventRecord) => {
      if (ev.type === 'recalibrate') {
        setShowCalModal(true);
        pushFeed('Room recalibration requested', 'info');
        return;
      }
      if (ev.targetId !== session.userId || ev.actorId === session.userId) return;

      if (ev.type === 'hit_blocked') {
        soundEngine.playBlocked();
        pushFeed(`${callsignOf(ev.actorId)}'s shot blocked by cover`, 'block');
      } else if (ev.type === 'hit_confirm') {
        const damage = ev.damage ?? 0;
        if (typeof ev.nextHp === 'number' && aliveRef.current) setHp(ev.nextHp);
        setDamageFlashSeq((n) => n + 1);
        triggerHaptics(ev.isKill ? [100, 40, 120] : [55]);
        pushFeed(
          ev.isKill
            ? `Eliminated by ${callsignOf(ev.actorId)}`
            : `Hit by ${callsignOf(ev.actorId)} -${damage} HP`,
          ev.isKill ? 'kill' : 'hit',
        );
        if (ev.isKill) eliminateSelf();
      }
    },
    [callsignOf, eliminateSelf, pushFeed, session.userId],
  );

  // The server's record of us is the source of truth for HP and life.
  const selfRecord = isMultiplayer ? peerPlayers.find((p) => p.userId === session.userId) : undefined;
  useEffect(() => {
    if (!selfRecord) return;
    const pending = respawnPendingRef.current;
    if (pending) {
      if (selfRecord.deaths > pending.deaths) {
        // Killed again right after respawning
        respawnPendingRef.current = null;
        aliveRef.current = true;
      } else if (selfRecord.isAlive) {
        respawnPendingRef.current = null;
      } else {
        // The server has not seen our respawn yet; ask again if it got lost
        if (performance.now() - pending.at > 4000) {
          pending.at = performance.now();
          convexActionsRef.current?.respawn();
        }
        return;
      }
    }
    if (!selfRecord.isAlive) {
      eliminateSelf();
      return;
    }
    if (aliveRef.current) setHp(selfRecord.hp);
  }, [eliminateSelf, selfRecord]);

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

  /** Solo practice: resolve a shot against the local targets (no side effects inside setState). */
  const resolveSoloShot = useCallback(
    (now: number) => {
      const currentTargets = targetsRef.current;
      const picked = pickShotTarget(yawDeg, pitchDeg, currentTargets, weapon);
      if (!picked) return;
      const { result: evalResult, target: hitTarget, index: bestTargetIndex } = picked;

      if (evalResult.blocked) {
        soundEngine.playBlocked();
        setHitFeedback({ id: now, kind: 'blocked', damage: 0 });
        pushFeed(`${hitTarget.label} blocked shot`, 'block');
        return;
      }

      const isCenter = evalResult.zone === 'center';
      soundEngine.playHitmarker(isCenter);
      setHitFeedback({ id: now, kind: isCenter ? 'center' : 'body', damage: evalResult.damage });
      setScore((sc) => sc + evalResult.damage);
      pushFeed(`${hitTarget.label} ${isCenter ? 'CENTER' : 'BODY'} -${evalResult.damage}`, isCenter ? 'kill' : 'hit');

      const nextHp = Math.max(0, hitTarget.hp - evalResult.damage);
      const next = currentTargets.map((t, idx) =>
        idx === bestTargetIndex ? { ...t, hp: nextHp, alive: nextHp > 0 } : t,
      );
      targetsRef.current = next;
      setTargets(next);

      if (nextHp === 0) {
        window.setTimeout(() => {
          setTargets((list) =>
            list.map((item) =>
              item.id === hitTarget.id ? { ...item, hp: item.maxHp, alive: true, inCover: false } : item,
            ),
          );
        }, 2500);
      }
    },
    [pitchDeg, pushFeed, weapon, yawDeg],
  );

  const fireOnce = useCallback(() => {
    if (stowed || inCover || isReloading || !alive || showCalModal || showMenuModal) return;
    const cooldownMs = 60000 / weapon.rpm;
    const now = performance.now();
    if (now - lastShotAtRef.current < cooldownMs) return;
    lastShotAtRef.current = now;

    const current = ammoRef.current[weapon.id];
    if (current <= 0) {
      soundEngine.playEmptyClick();
      stopAutoFire();
      return;
    }

    const nextAmmo = { ...ammoRef.current, [weapon.id]: current - 1 };
    ammoRef.current = nextAmmo;
    setAmmoByWeapon(nextAmmo);

    soundEngine.playGunshot(weapon);
    triggerHaptics(weapon.hapticPattern);
    setShotSeq((n) => n + 1);

    if (isMultiplayer) {
      // Resolve against the opponents exactly as this player sees them on screen;
      // the server applies the damage (or blocks it if the target is in cover).
      const picked = pickShotTarget(yawDeg, pitchDeg, displayedTargets, weapon);
      const pending = convexActionsRef.current?.fireShot({
        shotId: createShotId(session.userId),
        weaponId: weapon.id,
        yawDeg,
        pitchDeg,
        targetId: picked?.target.id,
        zone: picked ? (picked.result.zone === 'center' ? 'center' : 'body') : undefined,
      });
      if (picked && pending) {
        const label = picked.target.label;
        void pending.then((res) => {
          if (!res || res.outcome === 'miss') return;
          const at = Date.now();
          if (res.outcome === 'blocked') {
            soundEngine.playBlocked();
            setHitFeedback({ id: at, kind: 'blocked', damage: 0 });
            pushFeed(`${label} blocked — in cover`, 'block');
            return;
          }
          soundEngine.playHitmarker(res.zone === 'center');
          setHitFeedback({ id: at, kind: res.zone, damage: res.damage });
          setScore((sc) => sc + res.damage);
          pushFeed(
            res.isKill ? `Eliminated ${label} (+${res.damage})` : `${label} ${res.zone.toUpperCase()} -${res.damage}`,
            res.isKill ? 'kill' : 'hit',
          );
          if (res.isKill) showBanner('ELIMINATION!');
        });
      }
    } else {
      resolveSoloShot(now);
    }

    // Starting audio output can interrupt the camera on Android; make sure it keeps running
    window.setTimeout(ensureCameraPlaying, 120);
  }, [
    alive,
    displayedTargets,
    ensureCameraPlaying,
    inCover,
    isMultiplayer,
    isReloading,
    pitchDeg,
    pushFeed,
    resolveSoloShot,
    session.userId,
    showBanner,
    showCalModal,
    showMenuModal,
    stowed,
    stopAutoFire,
    weapon,
    yawDeg,
  ]);

  // Auto-fire calls through this ref so every round uses the current aim and targets,
  // not the ones captured when the trigger was first pressed.
  const fireOnceRef = useRef(fireOnce);
  useEffect(() => {
    fireOnceRef.current = fireOnce;
  }, [fireOnce]);

  const handleFireDown = () => {
    soundEngine.unlock();
    ensureCameraPlaying();
    fireOnce();
    if (fireMode === 'auto' && weapon.allowModeToggle) {
      stopAutoFire();
      autoFireTimerRef.current = window.setInterval(
        () => fireOnceRef.current(),
        Math.max(65, 60000 / weapon.rpm),
      );
    }
  };

  const handleSwapWeapon = () => {
    stopAutoFire();
    setAiming(false);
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

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#090a0c]">
      {isMultiplayer && session.roomId && session.roomCode && (
        <ConvexMatchSync
          roomId={session.roomId}
          roomCode={session.roomCode}
          userId={session.userId}
          stateRef={stateRef}
          inCover={inCover}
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
        style={{ transform: `scale(${weapon.zoomScale * (aiming ? weapon.adsZoom : 1)})` }}
        className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-200 ${
          stowed || !alive ? 'opacity-25' : 'opacity-100'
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

      {/* Minimalist Top HUD (safe-area aware, zero clutter). Sits above the eliminated
          overlay so Settings stays reachable, and keeps clear of the screen edge where
          Android's status bar / gesture area swallows taps. */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[45] flex items-start justify-between pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(1rem,env(safe-area-inset-top))]">
        {/* Top-left: HP bar + Alive/Score */}
        <div className="flex items-center gap-2 rounded-full border border-white/10 bg-black/60 px-3 py-1.5">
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

        {/* Top-right: Single Round Settings/Menu Button */}
        <button
          type="button"
          onClick={() => {
            stopAutoFire();
            setShowMenuModal(true);
          }}
          aria-label="Open match settings"
          className="pointer-events-auto flex h-11 w-11 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-full border border-white/25 bg-black/70 text-white transition active:scale-90"
        >
          <Settings className="h-5 w-5" />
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
            className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-white/15 transition-all duration-200 ${
              aiming ? 'opacity-0' : 'opacity-100'
            }`}
          />

          <div
            style={{
              width: `${weapon.reticleSpreadPx * 2 + 10}px`,
              height: `${weapon.reticleSpreadPx * 2 + 10}px`,
            }}
            className={`relative flex items-center justify-center transition-all duration-150 ${aiming ? 'scale-50 opacity-0' : 'opacity-100'}`}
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
              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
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
        <div className="fixed inset-0 z-35 flex items-center justify-center bg-red-950/55">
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
        <div className="fixed inset-0 z-25 flex items-center justify-center bg-black/65">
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

      {/* Marksman scope picture once fully aimed (the 3D rifle hands over to it) */}
      {aiming && weapon.id === 'marksman_308' && alive && !stowed && (
        <div className="pointer-events-none fixed inset-0 z-[21] bg-[radial-gradient(circle_at_center,transparent_0,transparent_37vmin,rgba(0,0,0,0.55)_37.4vmin,#000_39vmin)]">
          <div className="absolute left-1/2 top-1/2 h-[74vmin] w-[74vmin] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-black/80 shadow-[inset_0_0_40px_rgba(0,0,0,0.65)]">
            <div className="absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-black/85" />
            <div className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-black/85" />
            <div className="absolute left-[12%] top-1/2 h-[3px] w-[30%] -translate-y-1/2 bg-black" />
            <div className="absolute right-[12%] top-1/2 h-[3px] w-[30%] -translate-y-1/2 bg-black" />
            <div className="absolute bottom-[12%] left-1/2 h-[30%] w-[3px] -translate-x-1/2 bg-black" />
            <div className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.9)]" />
          </div>
        </div>
      )}

      {/* First-person 3D weapon + gloved hands (WebGL layer over the camera) */}
      <Suspense fallback={null}>
        <Weapon3D
          visible={!stowed && alive}
          weapon={weapon}
          shotSeq={shotSeq}
          isReloading={isReloading}
          aiming={aiming}
          inCover={inCover}
          yawDeg={yawDeg}
          pitchDeg={pitchDeg}
        />
      </Suspense>

      {/* Left thumb: Cover + weapon swap / fire mode */}
      {!stowed && alive && (
        <div className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-[max(1.25rem,env(safe-area-inset-left))] z-30 flex items-end gap-3">
          <RoundButton
            tone="cover"
            size="lg"
            label="Cover"
            icon={<Shield className="h-6 w-6" strokeWidth={2.25} />}
            active={inCover}
            onPointerDown={() => setManualCover(true)}
            onPointerUp={() => setManualCover(false)}
            onPointerLeave={() => setManualCover(false)}
            onPointerCancel={() => setManualCover(false)}
          />

          <div className="flex flex-col items-start gap-1.5 pb-1">
            {weapon.allowModeToggle && (
              <button
                type="button"
                onClick={() => setFireMode((m) => (m === 'auto' ? 'semi' : 'auto'))}
                className="cursor-pointer rounded-full border border-white/15 bg-black/65 px-2.5 py-0.5 text-[9px] font-black uppercase tracking-[0.16em] text-amber-300 active:scale-95"
              >
                {fireMode}
              </button>
            )}
            <button
              type="button"
              onClick={handleSwapWeapon}
              className="flex cursor-pointer items-center gap-2 rounded-full border border-white/15 bg-black/65 py-1.5 pl-2 pr-3 text-left active:scale-95"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-400/15">
                <Repeat className="h-3.5 w-3.5 text-amber-300" />
              </span>
              <span className="flex flex-col leading-none">
                <span className="text-[11px] font-black tracking-wider text-white">{weapon.shortName}</span>
                <span className="mt-0.5 text-[8px] font-semibold uppercase tracking-[0.14em] text-white/45">{weapon.caliber}</span>
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Right thumb: Fire (primary), Aim above it, Reload beside it, ammo readout */}
      {!stowed && alive && (
        <div className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-[max(1.25rem,env(safe-area-inset-right))] z-30 h-[176px] w-[190px]">
          <div className="absolute bottom-[100px] right-[104px] flex items-baseline gap-0.5 rounded-full border border-white/10 bg-black/65 px-3 py-1 font-mono">
            <span className={`text-lg font-black leading-none ${ammo === 0 ? 'text-red-400' : ammo <= Math.ceil(weapon.magSize / 4) ? 'text-amber-300' : 'text-white'}`}>
              {ammo}
            </span>
            <span className="text-[11px] leading-none text-white/45">/{weapon.magSize}</span>
          </div>

          <RoundButton
            tone="aim"
            size="md"
            label="Aim"
            className="absolute bottom-[100px] right-[15px]"
            icon={<Focus className="h-5 w-5" strokeWidth={2.25} />}
            active={aiming}
            disabled={!canAim}
            onClick={() => {
              soundEngine.unlock();
              setAiming((a) => !a);
            }}
          />

          <RoundButton
            tone="reload"
            size="md"
            label={isReloading ? `${Math.round(reloadProgress * 100)}%` : 'Reload'}
            aria-label="Reload"
            className="absolute bottom-[15px] right-[100px]"
            icon={<RotateCcw className={`h-5 w-5 ${isReloading ? 'animate-spin text-amber-300' : ''}`} strokeWidth={2.25} />}
            progress={isReloading ? reloadProgress : undefined}
            attention={ammo === 0 && !isReloading}
            disabled={isReloading || ammo >= weapon.magSize}
            onClick={handleReload}
          />

          <RoundButton
            tone="fire"
            size="xl"
            label="Fire"
            className="absolute bottom-0 right-0"
            icon={<Crosshair className="h-8 w-8" strokeWidth={2.25} />}
            disabled={inCover || isReloading || showCalModal || showMenuModal}
            onPointerDown={handleFireDown}
            onPointerUp={stopAutoFire}
            onPointerLeave={stopAutoFire}
            onPointerCancel={stopAutoFire}
          />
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
