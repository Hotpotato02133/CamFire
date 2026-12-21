import type { WeaponSpec } from './weapons';

export interface AimState {
  rawYawDeg: number;
  yawDeg: number;
  pitchDeg: number;
  inCover: boolean;
  hasSensor: boolean;
  timestamp: number;
}

export interface TargetState {
  id: string;
  label: string;
  bearingDeg: number;
  pitchDeg: number;
  hp: number;
  maxHp: number;
  inCover: boolean;
  alive: boolean;
}

export interface HitResult {
  hit: boolean;
  blocked: boolean;
  zone: 'center' | 'body' | 'miss';
  damage: number;
  angularErrorDeg: number;
}

export interface AimLockDiagnostics {
  target: TargetState;
  dYawDeg: number;
  dPitchDeg: number;
  angularErrorDeg: number;
  status: 'center' | 'in_cone' | 'blocked' | 'out_of_cone';
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function normalize360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function shortestAngleDeg(a: number, b: number): number {
  return ((b - a + 540) % 360) - 180;
}

/**
 * Wraparound-safe low-pass smoothing for indoor magnetometer jitter.
 */
export function smoothAngleDeg(prevDeg: number, nextDeg: number, alpha = 0.28): number {
  const delta = shortestAngleDeg(prevDeg, nextDeg);
  return normalize360(prevDeg + delta * alpha);
}

export function smoothLinear(prev: number, next: number, alpha = 0.28): number {
  return prev + (next - prev) * alpha;
}

/**
 * Gimbal-lock-free orientation conversion for rear-facing smartphone camera.
 * Converts DeviceOrientationEvent Euler angles (Z-X'-Y'') into a world rotation
 * matrix, projects the camera forward vector (0, 0, -1), and extracts yaw/pitch.
 */
export function orientationToYawPitch(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
  screenAngleDeg: number,
): { rawYawDeg: number; pitchDeg: number } {
  const a = alphaDeg * DEG_TO_RAD;
  const b = betaDeg * DEG_TO_RAD;
  const g = gammaDeg * DEG_TO_RAD;

  const cA = Math.cos(a);
  const sA = Math.sin(a);
  const cB = Math.cos(b);
  const sB = Math.sin(b);
  const cG = Math.cos(g);
  const sG = Math.sin(g);

  // Device-to-world rotation matrix R = Rz(alpha) * Rx(beta) * Ry(gamma)
  // Camera forward vector in device coords is (0, 0, -1) -> negative 3rd column of R
  const fx = -(sA * sB * cG - cA * sG);
  const fy = -(cA * sB * cG + sA * sG);
  const fz = -(cB * cG);

  void screenAngleDeg;

  const rawYawDeg = normalize360(Math.atan2(fx, fy) * RAD_TO_DEG);
  const pitchDeg = Math.max(-90, Math.min(90, Math.asin(Math.max(-1, Math.min(1, fz))) * RAD_TO_DEG));

  return { rawYawDeg, pitchDeg };
}

export function applyYawCalibration(rawYawDeg: number, yawOffsetDeg: number): number {
  return normalize360(rawYawDeg - yawOffsetDeg);
}

/**
 * Evaluates a shot against a target using pure calibrated angular sensor math.
 */
export function evaluateShot(
  shooterYawDeg: number,
  shooterPitchDeg: number,
  target: TargetState,
  weapon: WeaponSpec,
): HitResult {
  const dYaw = Math.abs(shortestAngleDeg(shooterYawDeg, target.bearingDeg));
  const dPitch = Math.abs(shooterPitchDeg - target.pitchDeg);
  const angularErrorDeg = Math.hypot(dYaw, dPitch);

  if (!target.alive || angularErrorDeg > weapon.hitConeDeg) {
    return {
      hit: false,
      blocked: false,
      zone: 'miss',
      damage: 0,
      angularErrorDeg,
    };
  }

  if (target.inCover) {
    return {
      hit: false,
      blocked: true,
      zone: 'miss',
      damage: 0,
      angularErrorDeg,
    };
  }

  const isCenter = angularErrorDeg <= weapon.hitConeDeg * 0.35;
  const damage = isCenter ? Math.round(weapon.damage * 1.25) : weapon.damage;

  return {
    hit: true,
    blocked: false,
    zone: isCenter ? 'center' : 'body',
    damage,
    angularErrorDeg,
  };
}

/**
 * Finds the closest living target to the current crosshair vector for HUD lock cues.
 */
export function getClosestTargetLock(
  shooterYawDeg: number,
  shooterPitchDeg: number,
  targets: TargetState[],
  weapon: WeaponSpec,
): AimLockDiagnostics | null {
  let best: AimLockDiagnostics | null = null;

  for (const target of targets) {
    if (!target.alive) continue;
    const dYawDeg = shortestAngleDeg(shooterYawDeg, target.bearingDeg);
    const dPitchDeg = target.pitchDeg - shooterPitchDeg;
    const angularErrorDeg = Math.hypot(dYawDeg, dPitchDeg);

    if (!best || angularErrorDeg < best.angularErrorDeg) {
      let status: AimLockDiagnostics['status'] = 'out_of_cone';
      if (angularErrorDeg <= weapon.hitConeDeg) {
        if (target.inCover) {
          status = 'blocked';
        } else if (angularErrorDeg <= weapon.hitConeDeg * 0.35) {
          status = 'center';
        } else {
          status = 'in_cone';
        }
      }
      best = { target, dYawDeg, dPitchDeg, angularErrorDeg, status };
    }
  }

  return best;
}
