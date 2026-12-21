import * as THREE from 'three';
import type { WeaponId } from '../weapons';
import { mesh, rbox, zcyl, type ViewmodelMaterials } from './materials';

/**
 * Procedural low-poly weapon models built from bevelled primitives.
 *
 * Gun space: origin at the top of the pistol grip (where the firing hand sits),
 * barrel along -Z, +Y up, +X to the shooter's right. Units are metres.
 */
export type RigKind = 'pistol' | 'rifle' | 'shotgun';

export interface HandPlacement {
  pos: THREE.Vector3;
  fingerDir: THREE.Vector3;
  palmDir: THREE.Vector3;
}

export interface WeaponRig {
  id: WeaponId;
  kind: RigKind;
  root: THREE.Group;
  muzzle: THREE.Object3D;
  eject: THREE.Object3D;
  /** Removable magazine and its resting transform (absent on the shotgun). */
  mag?: THREE.Object3D;
  magHome?: THREE.Vector3;
  /** Direction the magazine slides out, in the magazine parent's space. */
  magAxis?: THREE.Vector3;
  /** Pistol slide, rifle charging handle or shotgun pump. */
  action?: THREE.Object3D;
  actionHome?: THREE.Vector3;
  actionTravel: number;
  sightHeight: number;
  /** Gun-space Z of the rear sight / optic eyepiece. */
  sightZ: number;
  eyeRelief: number;
  hideWhenAimed: boolean;
  /** Stock parts that would sit against the shooter's cheek; hidden once aimed in. */
  aimHidden: THREE.Object3D[];
  hip: { pos: THREE.Vector3; rot: THREE.Euler };
  rightHand: HandPlacement;
  leftHand: HandPlacement;
  /** Left hand on the magazine base, or at the loading port for the shotgun. */
  leftReload: HandPlacement;
  rightElbow: THREE.Vector3;
  leftElbow: THREE.Vector3;
  recoil: { kick: number; climb: number; roll: number };
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * Builds a raked pistol grip and returns the right-hand placement wrapped around it.
 */
function addGrip(
  gun: THREE.Group,
  mats: ViewmodelMaterials,
  opts: { z: number; rake: number; length: number; width: number; depth: number; mat: THREE.Material },
): { axis: THREE.Group; rightHand: HandPlacement } {
  const axis = new THREE.Group();
  axis.position.set(0, 0, opts.z);
  axis.rotation.x = -opts.rake;
  gun.add(axis);
  axis.add(mesh(rbox(opts.width, opts.length, opts.depth, 0.009), opts.mat, 0, -opts.length / 2 + 0.004, 0));
  // Stippled panel and finger grooves
  axis.add(mesh(rbox(opts.width + 0.0015, opts.length * 0.55, opts.depth * 0.6, 0.004), mats.rubber, 0, -opts.length * 0.5, 0.004));
  for (let i = 0; i < 3; i++) {
    axis.add(
      mesh(rbox(opts.width + 0.001, 0.006, 0.006, 0.0025), mats.rubber, 0, -0.025 - i * 0.02, -opts.depth / 2),
    );
  }

  axis.updateMatrix();
  const m = axis.matrix;
  const palm = v(opts.width / 2 + 0.015, -0.043, opts.depth * 0.5).applyMatrix4(m);
  const fingerDir = v(0, 0, -1).transformDirection(m);
  return { axis, rightHand: { pos: palm, fingerDir, palmDir: v(-1, 0, 0) } };
}

function buildPistol(mats: ViewmodelMaterials): WeaponRig {
  const gun = new THREE.Group();

  // Slide assembly (moves on fire and during the reload rack)
  const slide = new THREE.Group();
  gun.add(slide);
  slide.add(mesh(rbox(0.03, 0.031, 0.19, 0.006), mats.gunmetal, 0, 0.034, -0.062));
  slide.add(mesh(rbox(0.018, 0.004, 0.15, 0.002), mats.steel, 0, 0.05, -0.06)); // top flat
  for (let i = 0; i < 6; i++) {
    slide.add(mesh(rbox(0.0312, 0.022, 0.0022, 0.0008), mats.bore, 0, 0.033, 0.022 - i * 0.0045));
    slide.add(mesh(rbox(0.0312, 0.02, 0.0022, 0.0008), mats.bore, 0, 0.033, -0.123 - i * 0.0045));
  }
  slide.add(mesh(rbox(0.011, 0.003, 0.03, 0.001), mats.bore, 0.006, 0.0502, -0.032)); // ejection port
  // Sights with tritium dots
  slide.add(mesh(rbox(0.005, 0.008, 0.008, 0.002), mats.polymer, 0, 0.054, -0.146));
  slide.add(mesh(new THREE.SphereGeometry(0.0017, 8, 8), mats.tritium, 0, 0.0555, -0.1418));
  for (const sx of [-0.0075, 0.0075]) {
    slide.add(mesh(rbox(0.008, 0.009, 0.01, 0.002), mats.polymer, sx, 0.054, 0.022));
    slide.add(mesh(new THREE.SphereGeometry(0.0016, 8, 8), mats.tritium, sx, 0.0555, 0.0272));
  }

  // Barrel crown visible inside the slide nose
  gun.add(mesh(zcyl(0.0074, 0.0074, 0.012), mats.steel, 0, 0.036, -0.152));
  gun.add(mesh(zcyl(0.0042, 0.0042, 0.004), mats.bore, 0, 0.036, -0.1585));

  // Polymer frame, accessory rail, trigger guard and trigger
  gun.add(mesh(rbox(0.028, 0.02, 0.16, 0.005), mats.polymer, 0, 0.009, -0.064));
  gun.add(mesh(rbox(0.022, 0.009, 0.05, 0.003), mats.polymer, 0, -0.004, -0.118));
  const guardGeo = new THREE.TorusGeometry(0.017, 0.0032, 8, 22, Math.PI);
  guardGeo.rotateZ(Math.PI);
  guardGeo.rotateY(Math.PI / 2);
  gun.add(mesh(guardGeo, mats.polymer, 0, 0.0, -0.03));
  const trigger = mesh(rbox(0.006, 0.018, 0.005, 0.002), mats.steel, 0, -0.004, -0.03);
  trigger.rotation.x = 0.25;
  gun.add(trigger);
  gun.add(mesh(rbox(0.026, 0.01, 0.03, 0.004), mats.polymer, 0, 0.003, 0.03)); // beavertail

  const { axis, rightHand } = addGrip(gun, mats, {
    z: 0.012,
    rake: 0.28,
    length: 0.11,
    width: 0.031,
    depth: 0.048,
    mat: mats.polymer,
  });

  // Magazine: hidden inside the grip apart from its baseplate
  const mag = new THREE.Group();
  mag.add(mesh(rbox(0.024, 0.1, 0.034, 0.004), mats.steel, 0, -0.056, -0.004));
  mag.add(mesh(rbox(0.033, 0.011, 0.05, 0.004), mats.polymer, 0, -0.112, 0));
  axis.add(mag);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.036, -0.17);
  gun.add(muzzle);
  const eject = new THREE.Object3D();
  eject.position.set(0.01, 0.052, -0.032);
  slide.add(eject);

  axis.updateMatrix();
  const magBaseInGun = v(0, -0.118, 0).applyMatrix4(axis.matrix);

  return {
    id: 'pistol_9mm',
    kind: 'pistol',
    root: gun,
    muzzle,
    eject,
    mag,
    magHome: mag.position.clone(),
    magAxis: v(0, -1, 0),
    action: slide,
    actionHome: slide.position.clone(),
    actionTravel: 0.028,
    sightHeight: 0.0555,
    sightZ: 0.027,
    eyeRelief: 0.3,
    hideWhenAimed: false,
    aimHidden: [],
    hip: { pos: v(0.1, -0.095, -0.3), rot: new THREE.Euler(0.04, 0.09, 0.02) },
    rightHand,
    leftHand: {
      pos: v(-0.03, -0.058, 0.008),
      fingerDir: v(0.35, -0.2, -1),
      palmDir: v(1, 0.15, 0),
    },
    leftReload: { pos: magBaseInGun.clone().add(v(-0.006, -0.028, -0.004)), fingerDir: v(0.2, 0, -1), palmDir: v(0, 1, 0) },
    rightElbow: v(0.2, -0.42, 0.36),
    leftElbow: v(-0.26, -0.4, 0.3),
    recoil: { kick: 0.032, climb: 0.16, roll: 0.05 },
  };
}

function buildLongGun(
  id: 'carbine_556' | 'marksman_308',
  mats: ViewmodelMaterials,
): WeaponRig {
  const gun = new THREE.Group();
  const marksman = id === 'marksman_308';
  const furniture = marksman ? mats.polymer : mats.fde;
  const guardLen = marksman ? 0.36 : 0.3;
  const guardZ = marksman ? -0.31 : -0.28;

  // Upper and lower receiver
  gun.add(mesh(rbox(0.033, 0.046, 0.21, 0.006), mats.gunmetal, 0, 0.044, -0.04));
  gun.add(mesh(rbox(0.031, 0.032, 0.17, 0.005), furniture === mats.fde ? mats.fde : mats.gunmetal, 0, 0.009, -0.03));
  gun.add(mesh(rbox(0.036, 0.036, 0.07, 0.005), mats.gunmetal, 0, -0.005, -0.075)); // magwell
  gun.add(mesh(rbox(0.012, 0.012, 0.03, 0.003), mats.bore, 0.0165, 0.048, -0.04)); // ejection port
  // Forward assist and trigger group
  gun.add(mesh(zcyl(0.006, 0.006, 0.02), mats.steel, 0.021, 0.05, 0.02));
  const guardGeo = new THREE.TorusGeometry(0.02, 0.003, 8, 22, Math.PI);
  guardGeo.rotateZ(Math.PI);
  guardGeo.rotateY(Math.PI / 2);
  gun.add(mesh(guardGeo, mats.gunmetal, 0, -0.006, -0.025));
  const trigger = mesh(rbox(0.006, 0.018, 0.005, 0.002), mats.steel, 0, -0.01, -0.025);
  trigger.rotation.x = 0.25;
  gun.add(trigger);

  // Free-float handguard with M-LOK slots
  gun.add(mesh(rbox(0.044, 0.05, guardLen, 0.012), furniture, 0, 0.044, guardZ));
  for (let i = 0; i < 6; i++) {
    const z = guardZ + guardLen / 2 - 0.04 - i * (guardLen - 0.06) / 5;
    for (const sx of [-0.0225, 0.0225]) gun.add(mesh(rbox(0.002, 0.012, 0.03, 0.001), mats.bore, sx, 0.044, z));
    gun.add(mesh(rbox(0.016, 0.002, 0.03, 0.001), mats.bore, 0, 0.0185, z));
  }

  // Continuous top Picatinny rail
  const railLen = guardLen + 0.21;
  const railZ = guardZ + guardLen / 2 - railLen / 2 + 0.065;
  gun.add(mesh(rbox(0.022, 0.006, railLen, 0.002), mats.gunmetal, 0, 0.071, railZ));
  for (let i = 0; i < Math.floor(railLen / 0.01); i++) {
    gun.add(mesh(rbox(0.024, 0.004, 0.0045, 0.001), mats.gunmetal, 0, 0.076, railZ + railLen / 2 - 0.005 - i * 0.01));
  }

  // Barrel and muzzle device
  const barrelStart = guardZ - guardLen / 2;
  const barrelLen = marksman ? 0.14 : 0.1;
  gun.add(mesh(zcyl(0.0095, 0.0095, barrelLen), mats.gunmetal, 0, 0.044, barrelStart - barrelLen / 2));
  let muzzleZ: number;
  if (marksman) {
    const supLen = 0.17;
    const supZ = barrelStart - barrelLen + 0.02 - supLen / 2;
    gun.add(mesh(zcyl(0.019, 0.019, supLen, 24), mats.polymer, 0, 0.044, supZ));
    for (let i = 0; i < 3; i++) gun.add(mesh(zcyl(0.0195, 0.0195, 0.004, 24), mats.gunmetal, 0, 0.044, supZ + 0.06 - i * 0.06));
    gun.add(mesh(zcyl(0.007, 0.007, 0.004), mats.bore, 0, 0.044, supZ - supLen / 2));
    muzzleZ = supZ - supLen / 2 - 0.01;
  } else {
    const fhZ = barrelStart - barrelLen - 0.025;
    gun.add(mesh(zcyl(0.013, 0.013, 0.05, 16), mats.gunmetal, 0, 0.044, fhZ));
    for (let i = 0; i < 4; i++) {
      const slot = mesh(rbox(0.0035, 0.027, 0.03, 0.001), mats.bore, 0, 0.044, fhZ - 0.006);
      slot.rotation.z = (i * Math.PI) / 4;
      gun.add(slot);
    }
    gun.add(mesh(zcyl(0.0065, 0.0065, 0.004), mats.bore, 0, 0.044, fhZ - 0.025));
    muzzleZ = fhZ - 0.03;
  }

  // Charging handle (the "action" for rifles)
  const action = new THREE.Group();
  action.add(mesh(rbox(0.012, 0.008, 0.05, 0.002), mats.gunmetal, 0, 0.066, 0.05));
  action.add(mesh(rbox(0.046, 0.008, 0.012, 0.003), mats.gunmetal, 0, 0.066, 0.072));
  gun.add(action);

  // Buffer tube and stock (mostly behind the camera, but visible at the hip)
  const stock = [
    mesh(zcyl(0.015, 0.015, 0.2), mats.gunmetal, 0, 0.032, 0.16),
    mesh(rbox(0.036, 0.07, 0.15, 0.012), furniture, 0, 0.012, 0.25),
  ];
  gun.add(...stock);

  let sightHeight: number;
  let sightZ: number;
  let eyeRelief: number;
  if (marksman) {
    // Variable-power scope on a cantilever mount
    for (const mz of [-0.13, -0.02]) gun.add(mesh(rbox(0.026, 0.03, 0.018, 0.004), mats.gunmetal, 0, 0.09, mz));
    gun.add(mesh(zcyl(0.0155, 0.0155, 0.17, 24), mats.gunmetal, 0, 0.108, -0.075));
    gun.add(mesh(zcyl(0.025, 0.0155, 0.05, 24), mats.gunmetal, 0, 0.108, -0.185));
    gun.add(mesh(zcyl(0.025, 0.025, 0.03, 24), mats.gunmetal, 0, 0.108, -0.225));
    gun.add(mesh(zcyl(0.0215, 0.0215, 0.045, 24), mats.gunmetal, 0, 0.108, 0.025));
    gun.add(mesh(zcyl(0.022, 0.022, 0.003, 24), mats.glass, 0, 0.108, -0.239));
    gun.add(mesh(zcyl(0.019, 0.019, 0.003, 24), mats.glass, 0, 0.108, 0.047));
    gun.add(mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.018, 16), mats.gunmetal, 0, 0.132, -0.075));
    const windage = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.018, 16), mats.gunmetal);
    windage.rotation.z = Math.PI / 2;
    windage.position.set(0.024, 0.108, -0.075);
    gun.add(windage);
    sightHeight = 0.108;
    sightZ = 0.047;
    eyeRelief = 0.09;
  } else {
    // Red dot on a riser: an open window frame so the dot is visible when aiming
    gun.add(mesh(rbox(0.03, 0.016, 0.045, 0.004), mats.gunmetal, 0, 0.083, -0.06));
    gun.add(mesh(rbox(0.036, 0.006, 0.05, 0.002), mats.gunmetal, 0, 0.0925, -0.06)); // base
    gun.add(mesh(rbox(0.036, 0.005, 0.05, 0.002), mats.gunmetal, 0, 0.1285, -0.06)); // top
    for (const sx of [-0.0155, 0.0155]) {
      gun.add(mesh(rbox(0.005, 0.036, 0.05, 0.002), mats.gunmetal, sx, 0.1105, -0.06)); // sides
    }
    gun.add(mesh(rbox(0.026, 0.03, 0.002, 0.001), mats.glass, 0, 0.11, -0.084)); // front lens
    gun.add(mesh(new THREE.SphereGeometry(0.0015, 10, 10), mats.redDot, 0, 0.11, -0.082));
    gun.add(mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.01, 12), mats.gunmetal, 0, 0.136, -0.06));
    sightHeight = 0.11;
    sightZ = -0.033;
    eyeRelief = 0.16;
  }

  const { axis, rightHand } = addGrip(gun, mats, {
    z: 0.03,
    rake: 0.35,
    length: 0.095,
    width: 0.029,
    depth: 0.043,
    mat: mats.polymer,
  });
  void axis;

  // Magazine: curved 30-rounder for the carbine, short straight box for the DMR
  const mag = new THREE.Group();
  mag.position.set(0, -0.012, -0.075);
  mag.rotation.x = marksman ? 0.04 : 0.16;
  const magLen = marksman ? 0.1 : 0.15;
  mag.add(mesh(rbox(0.026, magLen, marksman ? 0.07 : 0.06, 0.005), marksman ? mats.gunmetal : mats.polymer, 0, -magLen / 2, 0));
  for (let i = 0; i < 4; i++) {
    mag.add(mesh(rbox(0.0275, 0.004, 0.05, 0.0015), mats.rubber, 0, -0.025 - i * (magLen - 0.04) / 3, 0));
  }
  mag.add(mesh(rbox(0.031, 0.012, marksman ? 0.074 : 0.066, 0.004), mats.polymer, 0, -magLen, 0));
  gun.add(mag);
  mag.updateMatrix();
  const magBase = v(0, -magLen - 0.03, 0).applyMatrix4(mag.matrix);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.044, muzzleZ);
  gun.add(muzzle);
  const eject = new THREE.Object3D();
  eject.position.set(0.02, 0.05, -0.04);
  gun.add(eject);

  const supportZ = guardZ - guardLen * 0.18;

  return {
    id,
    kind: 'rifle',
    root: gun,
    muzzle,
    eject,
    mag,
    magHome: mag.position.clone(),
    magAxis: v(0, -1, 0).applyEuler(mag.rotation),
    action,
    actionHome: action.position.clone(),
    actionTravel: 0.06,
    sightHeight,
    sightZ,
    eyeRelief,
    hideWhenAimed: marksman,
    aimHidden: stock,
    hip: { pos: v(0.14, -0.155, -0.34), rot: new THREE.Euler(0.03, 0.085, 0.03) },
    rightHand,
    leftHand: { pos: v(-0.012, 0.003, supportZ), fingerDir: v(1, 0.55, -0.15), palmDir: v(0.1, 1, 0) },
    leftReload: { pos: magBase.clone().add(v(-0.008, 0, 0)), fingerDir: v(0.15, 0.1, -1), palmDir: v(0, 1, 0) },
    rightElbow: v(0.2, -0.38, 0.36),
    leftElbow: v(-0.38, -0.3, supportZ + 0.3),
    recoil: marksman ? { kick: 0.05, climb: 0.13, roll: 0.03 } : { kick: 0.026, climb: 0.06, roll: 0.025 },
  };
}

function buildShotgun(mats: ViewmodelMaterials): WeaponRig {
  const gun = new THREE.Group();

  // Receiver with loading port underneath
  gun.add(mesh(rbox(0.036, 0.056, 0.2, 0.008), mats.gunmetal, 0, 0.034, -0.06));
  gun.add(mesh(rbox(0.02, 0.004, 0.07, 0.002), mats.bore, 0, 0.0055, -0.07)); // loading port
  gun.add(mesh(rbox(0.012, 0.016, 0.05, 0.003), mats.bore, 0.0185, 0.042, -0.06)); // ejection port
  gun.add(mesh(rbox(0.012, 0.004, 0.16, 0.002), mats.gunmetal, 0, 0.0605, -0.06)); // sight groove rib

  // Barrel and magazine tube
  gun.add(mesh(zcyl(0.0115, 0.0115, 0.46), mats.gunmetal, 0, 0.05, -0.39));
  gun.add(mesh(zcyl(0.0095, 0.0095, 0.004), mats.bore, 0, 0.05, -0.621));
  gun.add(mesh(zcyl(0.011, 0.011, 0.36), mats.gunmetal, 0, 0.022, -0.33));
  gun.add(mesh(zcyl(0.013, 0.013, 0.02), mats.gunmetal, 0, 0.022, -0.515));
  gun.add(mesh(rbox(0.008, 0.022, 0.02, 0.003), mats.gunmetal, 0, 0.034, -0.52)); // barrel clamp
  gun.add(mesh(new THREE.SphereGeometry(0.0035, 10, 10), mats.bead, 0, 0.0645, -0.6));

  // Trigger group
  const guardGeo = new THREE.TorusGeometry(0.02, 0.0032, 8, 22, Math.PI);
  guardGeo.rotateZ(Math.PI);
  guardGeo.rotateY(Math.PI / 2);
  gun.add(mesh(guardGeo, mats.gunmetal, 0, 0.004, -0.02));
  const trigger = mesh(rbox(0.006, 0.018, 0.005, 0.002), mats.steel, 0, 0, -0.02);
  trigger.rotation.x = 0.25;
  gun.add(trigger);

  // Ribbed pump forend (the "action")
  const pump = new THREE.Group();
  pump.add(mesh(rbox(0.048, 0.044, 0.15, 0.014), mats.polymer, 0, 0.026, -0.3));
  for (let i = 0; i < 8; i++) {
    pump.add(mesh(rbox(0.0495, 0.034, 0.005, 0.002), mats.rubber, 0, 0.024, -0.245 - i * 0.0155));
  }
  gun.add(pump);

  // Pistol grip + stock
  const { rightHand } = addGrip(gun, mats, {
    z: 0.05,
    rake: 0.38,
    length: 0.1,
    width: 0.03,
    depth: 0.045,
    mat: mats.polymer,
  });
  const stock = [
    mesh(rbox(0.032, 0.04, 0.07, 0.008), mats.polymer, 0, 0.03, 0.065),
    mesh(zcyl(0.016, 0.016, 0.2), mats.gunmetal, 0, 0.032, 0.2),
    mesh(rbox(0.038, 0.08, 0.16, 0.014), mats.polymer, 0, 0.012, 0.29),
  ];
  gun.add(...stock);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.05, -0.63);
  gun.add(muzzle);
  const eject = new THREE.Object3D();
  eject.position.set(0.022, 0.042, -0.06);
  gun.add(eject);

  return {
    id: 'shotgun_12g',
    kind: 'shotgun',
    root: gun,
    muzzle,
    eject,
    action: pump,
    actionHome: pump.position.clone(),
    actionTravel: 0.085,
    sightHeight: 0.0645,
    sightZ: 0.02,
    eyeRelief: 0.24,
    hideWhenAimed: false,
    aimHidden: stock,
    hip: { pos: v(0.14, -0.15, -0.34), rot: new THREE.Euler(0.03, 0.085, 0.03) },
    rightHand,
    leftHand: { pos: v(-0.012, -0.02, -0.29), fingerDir: v(1, 0.3, -0.1), palmDir: v(0.1, 1, 0) },
    leftReload: { pos: v(-0.004, -0.028, -0.07), fingerDir: v(0.1, 0.3, -1), palmDir: v(0, 1, 0) },
    rightElbow: v(0.2, -0.38, 0.36),
    leftElbow: v(-0.38, -0.3, 0.0),
    recoil: { kick: 0.06, climb: 0.2, roll: 0.06 },
  };
}

export function buildWeaponRig(id: WeaponId, mats: ViewmodelMaterials): WeaponRig {
  switch (id) {
    case 'pistol_9mm':
      return buildPistol(mats);
    case 'shotgun_12g':
      return buildShotgun(mats);
    case 'carbine_556':
    case 'marksman_308':
      return buildLongGun(id, mats);
  }
}
