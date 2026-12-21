export type WeaponId = 'pistol_9mm' | 'carbine_556' | 'shotgun_12g' | 'marksman_308';

export type FireMode = 'semi' | 'auto';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  shortName: string;
  caliber: string;
  damage: number;
  magSize: number;
  rpm: number;
  reloadMs: number;
  hitConeDeg: number;
  fireMode: FireMode;
  allowModeToggle?: boolean;
  zoomScale: number;
  /** Extra camera zoom while aiming down sights (Aim button). */
  adsZoom: number;
  recoilY: number;
  recoilRot: number;
  hapticPattern: number[];
  reticleSpreadPx: number;
  audio: {
    noiseFreq: number;
    noiseDuration: number;
    thumpStartHz: number;
    thumpEndHz: number;
    thumpDuration: number;
    tailDuration: number;
    gain: number;
  };
}

export const WEAPON_LIST: WeaponSpec[] = [
  {
    id: 'pistol_9mm',
    name: '9mm Sidearm',
    shortName: 'M9',
    caliber: '9×19mm',
    damage: 25,
    magSize: 15,
    rpm: 360,
    reloadMs: 1400,
    hitConeDeg: 10,
    fireMode: 'semi',
    zoomScale: 1,
    adsZoom: 1.2,
    recoilY: 18,
    recoilRot: -4.2,
    hapticPattern: [35],
    reticleSpreadPx: 12,
    audio: {
      noiseFreq: 1100,
      noiseDuration: 0.055,
      thumpStartHz: 180,
      thumpEndHz: 48,
      thumpDuration: 0.09,
      tailDuration: 0.14,
      gain: 0.85,
    },
  },
  {
    id: 'carbine_556',
    name: '5.56 Carbine',
    shortName: 'M4',
    caliber: '5.56 NATO',
    damage: 22,
    magSize: 30,
    rpm: 600,
    reloadMs: 2100,
    hitConeDeg: 8,
    fireMode: 'auto',
    allowModeToggle: true,
    zoomScale: 1.15,
    adsZoom: 1.5,
    recoilY: 13,
    recoilRot: -2.4,
    hapticPattern: [25],
    reticleSpreadPx: 10,
    audio: {
      noiseFreq: 1450,
      noiseDuration: 0.045,
      thumpStartHz: 165,
      thumpEndHz: 42,
      thumpDuration: 0.08,
      tailDuration: 0.17,
      gain: 0.78,
    },
  },
  {
    id: 'shotgun_12g',
    name: '12G Tactical',
    shortName: 'M870',
    caliber: '12 Gauge',
    damage: 60,
    magSize: 6,
    rpm: 75,
    reloadMs: 2600,
    hitConeDeg: 18,
    fireMode: 'semi',
    zoomScale: 1,
    adsZoom: 1.2,
    recoilY: 30,
    recoilRot: -6.5,
    hapticPattern: [70, 30, 50],
    reticleSpreadPx: 26,
    audio: {
      noiseFreq: 680,
      noiseDuration: 0.11,
      thumpStartHz: 135,
      thumpEndHz: 32,
      thumpDuration: 0.16,
      tailDuration: 0.24,
      gain: 1.0,
    },
  },
  {
    id: 'marksman_308',
    name: '.308 Marksman',
    shortName: 'M110',
    caliber: '.308 Win',
    damage: 55,
    magSize: 8,
    rpm: 120,
    reloadMs: 2400,
    hitConeDeg: 5,
    fireMode: 'semi',
    zoomScale: 2,
    adsZoom: 1.75,
    recoilY: 24,
    recoilRot: -4.8,
    hapticPattern: [60, 20],
    reticleSpreadPx: 7,
    audio: {
      noiseFreq: 950,
      noiseDuration: 0.085,
      thumpStartHz: 150,
      thumpEndHz: 34,
      thumpDuration: 0.14,
      tailDuration: 0.26,
      gain: 0.96,
    },
  },
];

export const WEAPON_MAP: Record<WeaponId, WeaponSpec> = Object.fromEntries(
  WEAPON_LIST.map((w) => [w.id, w]),
) as Record<WeaponId, WeaponSpec>;
