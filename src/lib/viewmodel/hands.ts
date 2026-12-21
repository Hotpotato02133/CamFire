import * as THREE from 'three';
import { mesh, rbox, type ViewmodelMaterials } from './materials';

/**
 * Procedural gloved hand.
 *
 * Local frame (both hands): palm centre at the origin, fingers point along -Z,
 * the thumb sits toward +Y, and the palm faces -side·X (right hand: palm faces -X).
 * `side` is +1 for the right hand, -1 for the left; the left hand is built mirrored
 * rather than negatively scaled so lighting and face winding stay correct.
 */
export type HandPose = 'grip' | 'support' | 'cup' | 'open' | 'pinch';

const FINGER_SPECS = [
  { y: 0.031, lengths: [0.042, 0.026, 0.021], radius: 0.0093 },
  { y: 0.011, lengths: [0.046, 0.029, 0.023], radius: 0.0095 },
  { y: -0.009, lengths: [0.043, 0.027, 0.022], radius: 0.0092 },
  { y: -0.028, lengths: [0.034, 0.021, 0.018], radius: 0.0082 },
];

const POSES: Record<HandPose, { fingers: [number, number, number]; thumb: [number, number] }> = {
  grip: { fingers: [0.75, 1.35, 0.95], thumb: [0.55, 0.35] },
  support: { fingers: [0.55, 1.15, 0.85], thumb: [0.35, 0.25] },
  cup: { fingers: [0.35, 0.7, 0.5], thumb: [0.2, 0.15] },
  open: { fingers: [0.12, 0.2, 0.15], thumb: [0.05, 0.05] },
  pinch: { fingers: [0.9, 1.2, 0.8], thumb: [0.9, 0.6] },
};

const capsuleCache = new Map<string, THREE.BufferGeometry>();
function segmentGeo(radius: number, length: number): THREE.BufferGeometry {
  const key = `${radius}|${length}`;
  let geo = capsuleCache.get(key);
  if (!geo) {
    geo = new THREE.CapsuleGeometry(radius, Math.max(0.001, length - radius), 4, 10);
    geo.rotateX(-Math.PI / 2); // axis +Y -> -Z
    geo.translate(0, 0, -length / 2);
    capsuleCache.set(key, geo);
  }
  return geo;
}

export class Hand {
  readonly root = new THREE.Group();
  /** Point at the back of the glove cuff, where the sleeve attaches (hand-local). */
  readonly wristLocal = new THREE.Vector3(0, -0.004, 0.072);
  private readonly fingerJoints: THREE.Group[][] = [];
  private readonly thumbJoints: THREE.Group[] = [];
  private currentCurl = { fingers: [0, 0, 0], thumb: [0, 0] };
  private targetCurl = { fingers: [0, 0, 0], thumb: [0, 0] };

  constructor(
    private readonly side: 1 | -1,
    mats: ViewmodelMaterials,
  ) {
    const s = side;

    // Palm + back-of-hand armour + knuckle guard
    this.root.add(mesh(rbox(0.03, 0.088, 0.092, 0.012), mats.glove, 0, 0, 0));
    const backPad = mesh(rbox(0.008, 0.058, 0.048, 0.004), mats.glovePad, s * 0.0145, 0.002, 0.006);
    this.root.add(backPad);
    const knuckle = mesh(rbox(0.01, 0.08, 0.018, 0.005), mats.glovePad, s * 0.012, 0.001, -0.037);
    this.root.add(knuckle);

    // Glove cuff
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.034, 0.04, 16), mats.glove);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.set(0, -0.004, 0.058);
    this.root.add(cuff);

    // Fingers: three-joint chains that curl toward the palm side
    for (const spec of FINGER_SPECS) {
      const joints: THREE.Group[] = [];
      let parent: THREE.Object3D = this.root;
      let offsetZ = 0;
      spec.lengths.forEach((len, i) => {
        const joint = new THREE.Group();
        if (i === 0) joint.position.set(-s * 0.003, spec.y, -0.044);
        else joint.position.set(0, 0, offsetZ);
        joint.add(new THREE.Mesh(segmentGeo(spec.radius * (1 - i * 0.07), len), i === 0 ? mats.glove : mats.glove));
        if (i === 0) {
          // Knuckle pad on the first segment
          const pad = mesh(rbox(0.008, spec.radius * 2, len * 0.6, 0.003), mats.glovePad, s * spec.radius * 0.8, 0, -len * 0.45);
          joint.add(pad);
        }
        parent.add(joint);
        joints.push(joint);
        parent = joint;
        offsetZ = -len;
      });
      this.fingerJoints.push(joints);
    }

    // Thumb: rooted at the inner heel of the palm, angled forward and across
    const thumbBase = new THREE.Group();
    thumbBase.position.set(-s * 0.012, 0.036, 0.016);
    thumbBase.rotation.set(-0.25, s * 0.55, 0);
    this.root.add(thumbBase);
    const thumbLens = [0.036, 0.028];
    let tParent: THREE.Object3D = thumbBase;
    let tOffset = 0;
    thumbLens.forEach((len, i) => {
      const joint = new THREE.Group();
      joint.position.set(0, 0, tOffset);
      joint.add(new THREE.Mesh(segmentGeo(0.0105 - i * 0.001, len), mats.glove));
      tParent.add(joint);
      this.thumbJoints.push(joint);
      tParent = joint;
      tOffset = -len;
    });

    this.setPose('grip', true);
  }

  setPose(pose: HandPose, immediate = false): void {
    const p = POSES[pose];
    this.targetCurl = { fingers: [...p.fingers], thumb: [...p.thumb] };
    if (immediate) this.currentCurl = { fingers: [...p.fingers], thumb: [...p.thumb] };
    this.applyCurl();
  }

  /** Eases joint curl toward the target pose; call once per frame. */
  update(dt: number): void {
    const k = 1 - Math.exp(-dt * 18);
    for (let i = 0; i < 3; i++) {
      this.currentCurl.fingers[i] += (this.targetCurl.fingers[i] - this.currentCurl.fingers[i]) * k;
    }
    for (let i = 0; i < 2; i++) {
      this.currentCurl.thumb[i] += (this.targetCurl.thumb[i] - this.currentCurl.thumb[i]) * k;
    }
    this.applyCurl();
  }

  private applyCurl(): void {
    const s = this.side;
    this.fingerJoints.forEach((joints, f) => {
      // Lower fingers wrap a little tighter, like a real grip
      const extra = f * 0.06;
      joints.forEach((joint, j) => {
        joint.rotation.y = s * (this.currentCurl.fingers[j] + (j === 0 ? extra : 0));
      });
    });
    this.thumbJoints.forEach((joint, j) => {
      joint.rotation.y = s * this.currentCurl.thumb[j];
    });
  }

  /**
   * Orients the hand so its fingers point along `fingerDir` and its palm faces `palmDir`
   * (both in the parent's space).
   */
  static orientation(side: 1 | -1, fingerDir: THREE.Vector3, palmDir: THREE.Vector3): THREE.Quaternion {
    const f = fingerDir.clone().normalize();
    const p = palmDir.clone().sub(f.clone().multiplyScalar(palmDir.dot(f))).normalize();
    // Local basis: finger = -Z, palm = -side·X, third = finger × palm
    const lf = new THREE.Vector3(0, 0, -1);
    const lp = new THREE.Vector3(-side, 0, 0);
    const lt = new THREE.Vector3().crossVectors(lf, lp);
    const wt = new THREE.Vector3().crossVectors(f, p);
    const L = new THREE.Matrix4().makeBasis(lf, lp, lt);
    const W = new THREE.Matrix4().makeBasis(f, p, wt);
    const R = W.multiply(L.transpose());
    return new THREE.Quaternion().setFromRotationMatrix(R);
  }
}

/**
 * Sleeved forearm stretched between the hand's wrist and a fixed elbow point that
 * sits off-screen, so the arm follows the hand through recoil and reload motions.
 */
export class Forearm {
  readonly root = new THREE.Group();
  private readonly sleeve: THREE.Mesh;
  private readonly cuff: THREE.Mesh;
  private readonly tmp = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(mats: ViewmodelMaterials) {
    // Unit-height cylinders along +Y, scaled to the wrist→elbow distance each frame
    const sleeveGeo = new THREE.CylinderGeometry(0.05, 0.037, 1, 18, 1, true);
    sleeveGeo.translate(0, 0.5, 0);
    this.sleeve = new THREE.Mesh(sleeveGeo, mats.sleeve);
    const cuffGeo = new THREE.CylinderGeometry(0.039, 0.04, 0.03, 18);
    cuffGeo.translate(0, 0.015, 0);
    this.cuff = new THREE.Mesh(cuffGeo, mats.sleeveCuff);
    this.root.add(this.sleeve, this.cuff);
  }

  /** wrist and elbow are in this forearm's parent space. */
  span(wrist: THREE.Vector3, elbow: THREE.Vector3): void {
    this.tmp.subVectors(wrist, elbow);
    const len = this.tmp.length();
    const q = new THREE.Quaternion().setFromUnitVectors(this.up, this.tmp.normalize());
    this.sleeve.position.copy(elbow);
    this.sleeve.quaternion.copy(q);
    this.sleeve.scale.set(1, len, 1);
    this.cuff.quaternion.copy(q);
    this.cuff.position.copy(wrist).addScaledVector(this.tmp, -0.03);
  }
}

export function disposeHandGeometry(): void {
  capsuleCache.forEach((g) => g.dispose());
  capsuleCache.clear();
}
