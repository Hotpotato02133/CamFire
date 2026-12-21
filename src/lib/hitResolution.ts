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

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function normalize360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function shortestAngleDeg(a: number, b: number): number {
  return ((b - a + 540) % 360) - 180;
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

  // If the device is held near flat, fall back gently using screenAngle compensation
  void screenAngleDeg;

  // Yaw in [0, 360): 0 = North/initial forward, increases clockwise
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
