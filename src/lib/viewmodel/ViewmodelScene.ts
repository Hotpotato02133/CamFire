import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { WeaponId } from '../weapons';
import { Forearm, Hand, disposeHandGeometry, type HandPose } from './hands';
import { createMaterials, disposeObject, disposeSharedGeometry, type ViewmodelMaterials } from './materials';
import { buildWeaponRig, type HandPlacement, type WeaponRig } from './weapons3d';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
/** 0→1 over [a,b] with smoothstep easing. */
const phase = (t: number, a: number, b: number) => smooth((t - a) / (b - a));
const damp = (current: number, target: number, rate: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-rate * dt));

interface HandKey {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

interface Shell {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
  alive: boolean;
}

/**
 * Self-contained three.js renderer for the first-person weapon + hands viewmodel.
 * Draws on a transparent canvas layered over the live camera feed.
 */
export class ViewmodelScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(52, 1, 0.01, 10);
  private readonly mats: ViewmodelMaterials;
  private readonly envTarget: THREE.WebGLRenderTarget;

  /** Camera-space sway layer → pose layer (hip/aim/cover/recoil) → gun. */
  private readonly sway = new THREE.Group();
  private readonly pose = new THREE.Group();
  private rig: WeaponRig | null = null;
  private readonly rightHand: Hand;
  private readonly leftHand: Hand;
  private readonly rightArm: Forearm;
  private readonly leftArm: Forearm;
  private readonly heldShell: THREE.Mesh;

  private readonly flash: THREE.Sprite;
  private readonly flashLight = new THREE.PointLight(0xffa64a, 0, 1.6, 2);
  private readonly shells: Shell[] = [];

  private raf = 0;
  private lastTime = 0;
  private running = false;

  // Animation state
  private aimTarget = false;
  private aimT = 0;
  private coverTarget = false;
  private coverT = 0;
  private drawT = 1;
  private recoilZ = 0;
  private recoilZVel = 0;
  private recoilPitch = 0;
  private recoilPitchVel = 0;
  private recoilRoll = 0;
  private flashTime = 0;
  private actionKick = 0;
  private shotgunPumpAt = -1;
  private clock = 0;
  private reload: { start: number; duration: number } | null = null;
  private lookYaw = 0;
  private lookPitch = 0;
  private lookYawPrev: number | null = null;
  private lookPitchPrev: number | null = null;
  private swayX = 0;
  private swayY = 0;

  private readonly tmpV = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
      premultipliedAlpha: true,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.mats = createMaterials();

    // Image-based lighting gives the metal parts real reflections without any asset download
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.envTarget = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.55;
    room.dispose();
    pmrem.dispose();

    this.scene.add(new THREE.HemisphereLight(0xe4ecff, 0x3b3328, 1.1));
    const key = new THREE.DirectionalLight(0xfff4e6, 2.4);
    key.position.set(1.4, 2.2, 1.2);
    const fill = new THREE.DirectionalLight(0xbcd4ff, 0.7);
    fill.position.set(-1.6, 0.4, 0.6);
    const rim = new THREE.DirectionalLight(0xffffff, 1.2);
    rim.position.set(-0.4, 1.2, -2);
    this.scene.add(key, fill, rim);

    this.scene.add(this.camera);
    this.camera.add(this.sway);
    this.sway.add(this.pose);

    this.rightHand = new Hand(1, this.mats);
    this.leftHand = new Hand(-1, this.mats);
    this.rightArm = new Forearm(this.mats);
    this.leftArm = new Forearm(this.mats);

    this.heldShell = this.makeShotshell();
    this.heldShell.visible = false;

    // Muzzle flash: additive star sprite + warm point light that lights the gun and hands
    this.flash = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: makeFlashTexture(),
        color: 0xffd38a,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    this.flash.visible = false;

    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 0.019, 10), this.mats.brass);
      m.visible = false;
      this.camera.add(m);
      this.shells.push({ mesh: m, vel: new THREE.Vector3(), spin: new THREE.Vector3(), age: 0, alive: false });
    }
  }

  private makeShotshell(): THREE.Mesh {
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.055, 14), this.mats.shellRed);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.0102, 0.0102, 0.012, 14), this.mats.brass);
    head.position.y = -0.024;
    shell.add(head);
    return shell;
  }

  setWeapon(id: WeaponId, animate = true): void {
    if (this.rig?.id === id) return;
    if (this.rig) {
      // Detach the parts that are reused across weapons before freeing the old gun
      for (const part of [this.rightHand.root, this.leftHand.root, this.rightArm.root, this.leftArm.root, this.flash, this.flashLight]) {
        part.removeFromParent();
      }
      this.pose.remove(this.rig.root);
      disposeObject(this.rig.root);
    }
    const rig = buildWeaponRig(id, this.mats);
    this.rig = rig;
    this.pose.add(rig.root);

    rig.root.add(this.rightHand.root, this.leftHand.root, this.rightArm.root, this.leftArm.root);
    this.rightHand.setPose('grip', true);
    this.leftHand.setPose(rig.kind === 'pistol' ? 'support' : 'support', true);
    this.heldShell.removeFromParent();
    this.leftHand.root.add(this.heldShell);
    this.heldShell.position.set(0.012, 0.0, -0.06);
    this.heldShell.rotation.set(Math.PI / 2, 0, 0);

    rig.muzzle.add(this.flash);
    rig.muzzle.add(this.flashLight);
    this.reload = null;
    this.shotgunPumpAt = -1;
    this.drawT = animate ? 0 : 1;
  }

  setAiming(aiming: boolean): void {
    this.aimTarget = aiming;
  }

  setCover(cover: boolean): void {
    this.coverTarget = cover;
  }

  /** Device look angles in degrees; the gun lags slightly behind fast turns. */
  setLook(yawDeg: number, pitchDeg: number): void {
    this.lookYaw = yawDeg;
    this.lookPitch = pitchDeg;
  }

  fire(): void {
    if (!this.rig || this.reload) return;
    const r = this.rig.recoil;
    const aimScale = 1 - this.aimT * 0.45;
    this.recoilZVel += r.kick * 55 * aimScale;
    this.recoilPitchVel += r.climb * 32 * aimScale;
    this.recoilRoll += (Math.random() - 0.5) * r.roll * 2;
    this.flashTime = 0.055;
    this.flash.material.rotation = Math.random() * Math.PI;
    const s = (this.rig.kind === 'shotgun' ? 0.2 : this.rig.id === 'marksman_308' ? 0.1 : 0.15) * (0.85 + Math.random() * 0.3);
    this.flash.scale.set(s, s, s);
    if (this.rig.kind === 'pistol') this.actionKick = 1;
    if (this.rig.kind === 'shotgun') this.shotgunPumpAt = this.clock + 0.18;
    else this.ejectShell();
  }

  private ejectShell(): void {
    if (!this.rig) return;
    const shell = this.shells.find((s) => !s.alive) ?? this.shells[0];
    this.rig.eject.updateWorldMatrix(true, false);
    this.camera.updateWorldMatrix(true, false);
    const p = this.rig.eject.getWorldPosition(this.tmpV);
    this.camera.worldToLocal(p);
    shell.mesh.position.copy(p);
    shell.mesh.rotation.set(Math.random(), Math.random(), Math.PI / 2);
    shell.mesh.scale.setScalar(this.rig.kind === 'shotgun' ? 1.9 : this.rig.id === 'pistol_9mm' ? 0.8 : 1.15);
    shell.mesh.material = this.rig.kind === 'shotgun' ? this.mats.shellRed : this.mats.brass;
    shell.vel.set(0.9 + Math.random() * 0.4, 0.9 + Math.random() * 0.4, 0.15 + Math.random() * 0.2);
    shell.spin.set(Math.random() * 20, Math.random() * 20, 12 + Math.random() * 10);
    shell.age = 0;
    shell.alive = true;
    shell.mesh.visible = true;
  }

  startReload(durationMs: number): void {
    if (!this.rig) return;
    this.reload = { start: this.clock, duration: Math.max(0.6, durationMs / 1000) };
    this.shotgunPumpAt = -1;
  }

  cancelReload(): void {
    this.reload = null;
  }

  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Keep the weapon a consistent size on tall and wide screens
    this.camera.fov = width / height > 1 ? 52 : 70;
    this.camera.updateProjectionMatrix();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - this.lastTime) / 1000);
      this.lastTime = now;
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /** Render a single frame at a fixed time; used for previews and tests. */
  renderAt(seconds: number, steps = 60): void {
    for (let i = 0; i < steps; i++) this.update(seconds / steps);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.stop();
    if (this.rig) disposeObject(this.rig.root);
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry) obj.geometry.dispose();
    });
    Object.values(this.mats).forEach((m) => m.dispose());
    this.flash.material.map?.dispose();
    this.flash.material.dispose();
    this.envTarget.dispose();
    disposeSharedGeometry();
    disposeHandGeometry();
    this.renderer.dispose();
  }

  // ---------------------------------------------------------------------------

  private update(dt: number): void {
    const rig = this.rig;
    if (!rig) return;
    this.clock += dt;

    const reloading = this.reload !== null;
    this.aimT = damp(this.aimT, this.aimTarget && !reloading && !this.coverTarget ? 1 : 0, 14, dt);
    this.coverT = damp(this.coverT, this.coverTarget ? 1 : 0, 10, dt);
    this.drawT = Math.min(1, this.drawT + dt / 0.38);

    // Recoil springs
    this.recoilZVel += (-this.recoilZ * 420 - this.recoilZVel * 28) * dt;
    this.recoilZ += this.recoilZVel * dt;
    this.recoilPitchVel += (-this.recoilPitch * 300 - this.recoilPitchVel * 24) * dt;
    this.recoilPitch += this.recoilPitchVel * dt;
    this.recoilRoll = damp(this.recoilRoll, 0, 10, dt);

    // Look-lag sway: the gun trails a quick turn, then settles
    if (this.lookYawPrev !== null && this.lookPitchPrev !== null) {
      let dYaw = this.lookYaw - this.lookYawPrev;
      if (dYaw > 180) dYaw -= 360;
      if (dYaw < -180) dYaw += 360;
      const dPitch = this.lookPitch - this.lookPitchPrev;
      this.swayX = THREE.MathUtils.clamp(this.swayX - dYaw * 0.0009, -0.03, 0.03);
      this.swayY = THREE.MathUtils.clamp(this.swayY - dPitch * 0.0009, -0.03, 0.03);
    }
    this.lookYawPrev = this.lookYaw;
    this.lookPitchPrev = this.lookPitch;
    this.swayX = damp(this.swayX, 0, 6, dt);
    this.swayY = damp(this.swayY, 0, 6, dt);

    const breathe = 1 - this.aimT * 0.75;
    this.sway.position.set(
      this.swayX + Math.sin(this.clock * 1.1) * 0.0022 * breathe,
      this.swayY + Math.sin(this.clock * 2.2) * 0.0016 * breathe,
      0,
    );
    this.sway.rotation.set(-this.swayY * 2, -this.swayX * 2, 0);

    // ----- Base pose: blend hip → aim, then lower for cover and the draw animation
    const hip = rig.hip;
    const aim = this.aimT;
    const aimPos = this.tmpV.set(0, -rig.sightHeight, -(rig.eyeRelief + rig.sightZ));
    this.pose.position.lerpVectors(hip.pos, aimPos, aim);
    this.pose.rotation.set(hip.rot.x * (1 - aim), hip.rot.y * (1 - aim), hip.rot.z * (1 - aim));

    // Reload adds a tilt so the magazine well / loading port turns toward the camera
    let reloadT = -1;
    if (this.reload) {
      reloadT = (this.clock - this.reload.start) / this.reload.duration;
      if (reloadT >= 1) {
        this.reload = null;
        reloadT = -1;
      }
    }
    if (reloadT >= 0) {
      const tilt = phase(reloadT, 0, 0.14) * (1 - phase(reloadT, 0.86, 1));
      // Roll the underside toward the incoming left hand and lift the gun into view
      if (rig.kind === 'shotgun') {
        this.pose.rotation.z += -0.6 * tilt;
        this.pose.rotation.y += 0.12 * tilt;
        this.pose.position.x += -0.05 * tilt;
        this.pose.position.y += 0.05 * tilt;
      } else {
        this.pose.rotation.z += -0.42 * tilt;
        this.pose.rotation.x += (rig.kind === 'pistol' ? 0.08 : 0.02) * tilt;
        this.pose.rotation.y += 0.1 * tilt;
        this.pose.position.x += -0.05 * tilt;
        this.pose.position.y += (rig.kind === 'pistol' ? 0.035 : 0.045) * tilt;
        // Push long guns out a little so the stock stays behind the camera
        if (rig.kind === 'rifle') this.pose.position.z -= 0.05 * tilt;
      }
      // Mag-seat "slap" jolt
      if (rig.kind !== 'shotgun') {
        const slap = phase(reloadT, 0.68, 0.71) * (1 - phase(reloadT, 0.71, 0.78));
        this.pose.position.y += 0.008 * slap;
        this.pose.rotation.x += 0.05 * slap;
      }
    }

    const cover = smooth(this.coverT);
    this.pose.position.y -= 0.2 * cover;
    this.pose.position.x += 0.04 * cover;
    this.pose.rotation.x -= 0.7 * cover;
    this.pose.rotation.z -= 0.25 * cover;

    const draw = 1 - smooth(this.drawT);
    this.pose.position.y -= 0.25 * draw;
    this.pose.rotation.x -= 0.9 * draw;

    this.pose.position.z += this.recoilZ;
    this.pose.rotation.x += this.recoilPitch;
    this.pose.rotation.z += this.recoilRoll;

    // ----- Action parts (slide / charging handle / pump)
    this.actionKick = Math.max(0, this.actionKick - dt / 0.07);
    let actionOffset = this.actionKick > 0 ? Math.sin(this.actionKick * Math.PI) : 0;
    if (rig.kind === 'shotgun' && this.shotgunPumpAt >= 0) {
      const p = (this.clock - this.shotgunPumpAt) / 0.34;
      if (p >= 1) this.shotgunPumpAt = -1;
      else if (p >= 0) {
        actionOffset = Math.sin(clamp01(p) * Math.PI);
        if (p > 0.35 && p - dt / 0.34 <= 0.35) this.ejectShell();
      }
    }

    // ----- Hands
    const right = this.placement(rig.rightHand, 1);
    const left = this.placement(rig.leftHand, -1);
    let leftKey: HandKey = left;
    let leftPose: HandPose = 'support';
    let magOffset: THREE.Vector3 | null = null;
    let magVisible = true;
    this.heldShell.visible = false;

    if (reloadT >= 0) {
      const res = this.reloadPose(rig, reloadT, left);
      leftKey = res.key;
      leftPose = res.pose;
      magOffset = res.magOffset;
      magVisible = res.magVisible;
      actionOffset = Math.max(actionOffset, res.action);
      this.heldShell.visible = res.shell;
    } else if (rig.kind === 'shotgun' && actionOffset > 0) {
      // The support hand rides the pump
      leftKey = { pos: left.pos.clone().add(this.tmpV.set(0, 0, rig.actionTravel * actionOffset)), quat: left.quat };
    }

    if (rig.action && rig.actionHome) {
      rig.action.position.copy(rig.actionHome);
      rig.action.position.z += rig.actionTravel * actionOffset;
    }
    if (rig.mag && rig.magHome) {
      rig.mag.position.copy(rig.magHome);
      if (magOffset) rig.mag.position.add(magOffset);
      rig.mag.visible = magVisible;
    }

    this.applyHand(this.rightHand, right, 'grip');
    this.applyHand(this.leftHand, leftKey, leftPose);
    this.rightArm.span(this.wristPoint(this.rightHand), rig.rightElbow);
    this.leftArm.span(this.wristPoint(this.leftHand), rig.leftElbow);

    // ----- Muzzle flash
    this.flashTime = Math.max(0, this.flashTime - dt);
    const flashOn = this.flashTime > 0;
    this.flash.visible = flashOn;
    this.flashLight.intensity = flashOn ? 3.5 * (this.flashTime / 0.055) : 0;

    // Scoped rifles hand over to the HUD scope overlay once fully aimed
    rig.root.visible = !(rig.hideWhenAimed && this.aimT > 0.92);
    for (const part of rig.aimHidden) part.visible = this.aimT < 0.55;

    // ----- Spent casings (camera space, gravity + spin, fade after ~0.7s)
    for (const s of this.shells) {
      if (!s.alive) continue;
      s.age += dt;
      s.vel.y -= 6.5 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.spin.x * dt;
      s.mesh.rotation.y += s.spin.y * dt;
      s.mesh.rotation.z += s.spin.z * dt;
      if (s.age > 0.7) {
        s.alive = false;
        s.mesh.visible = false;
      }
    }

    this.rightHand.update(dt);
    this.leftHand.update(dt);
  }

  /**
   * Left-hand choreography for a reload, as a function of normalised time.
   */
  private reloadPose(
    rig: WeaponRig,
    t: number,
    support: HandKey,
  ): { key: HandKey; pose: HandPose; magOffset: THREE.Vector3 | null; magVisible: boolean; action: number; shell: boolean } {
    const grab = this.placement(rig.leftReload, -1);

    if (rig.kind === 'shotgun') {
      // Three shells fed into the loading port, then a pump to chamber
      const fetchOffset = new THREE.Vector3(-0.06, -0.2, 0.08);
      if (t < 0.14) {
        return { key: lerpKey(support, grab, phase(t, 0, 0.14)), pose: 'pinch', magOffset: null, magVisible: true, action: 0, shell: false };
      }
      if (t < 0.8) {
        const cycle = ((t - 0.14) / 0.66) * 3;
        const c = cycle % 1;
        // 0–0.4 away to fetch, 0.4–0.75 push into port, 0.75–1 hold
        const away = c < 0.4 ? phase(c, 0, 0.4) : 1 - phase(c, 0.4, 0.75);
        const pos = grab.pos.clone().addScaledVector(fetchOffset, away);
        return { key: { pos, quat: grab.quat }, pose: 'pinch', magOffset: null, magVisible: true, action: 0, shell: c > 0.2 && c < 0.72 };
      }
      const back = phase(t, 0.8, 0.86);
      const key = lerpKey(grab, support, back);
      const rack = t > 0.86 ? Math.sin(phase(t, 0.86, 0.97) * Math.PI) : 0;
      key.pos.z += rig.actionTravel * rack;
      return { key, pose: 'support', magOffset: null, magVisible: true, action: rack, shell: false };
    }

    const axis = rig.magAxis ?? new THREE.Vector3(0, -1, 0);
    const out = new THREE.Vector3(-0.08, -0.26, 0.04);
    const magDrop = (d: number) => axis.clone().multiplyScalar(0.03 * d);

    // Pistol slide locks back on the empty mag and snaps home once the new one seats
    const slideLocked = rig.kind === 'pistol' && t > 0.03 && t < 0.74 ? 1 : 0;

    if (t < 0.12) {
      return { key: lerpKey(support, grab, phase(t, 0, 0.12)), pose: 'cup', magOffset: null, magVisible: true, action: slideLocked, shell: false };
    }
    if (t < 0.32) {
      // Strip the empty magazine and carry it out of frame
      const p = phase(t, 0.12, 0.32);
      const handOff = out.clone().multiplyScalar(p).add(magDrop(Math.min(1, p * 3)));
      const pos = grab.pos.clone().add(handOff);
      return { key: { pos, quat: grab.quat }, pose: 'pinch', magOffset: this.toMagSpace(rig, handOff), magVisible: true, action: slideLocked, shell: false };
    }
    if (t < 0.5) {
      return { key: { pos: grab.pos.clone().add(out), quat: grab.quat }, pose: 'pinch', magOffset: null, magVisible: false, action: slideLocked, shell: false };
    }
    if (t < 0.7) {
      // Fresh magazine comes up and seats
      const p = phase(t, 0.5, 0.7);
      const handOff = out.clone().multiplyScalar(1 - p).add(magDrop(Math.min(1, (1 - p) * 3)));
      const pos = grab.pos.clone().add(handOff);
      return { key: { pos, quat: grab.quat }, pose: 'pinch', magOffset: this.toMagSpace(rig, handOff), magVisible: true, action: slideLocked, shell: false };
    }
    // Back to the support grip
    return { key: lerpKey(grab, support, phase(t, 0.72, 0.9)), pose: t > 0.8 ? 'support' : 'cup', magOffset: null, magVisible: true, action: slideLocked, shell: false };
  }

  /** Converts a gun-space offset into the magazine parent's space. */
  private toMagSpace(rig: WeaponRig, gunOffset: THREE.Vector3): THREE.Vector3 {
    const parent = rig.mag?.parent;
    if (!parent || parent === rig.root) return gunOffset.clone();
    parent.updateMatrix();
    const inv = new THREE.Matrix4().extractRotation(parent.matrix).invert();
    return gunOffset.clone().applyMatrix4(inv);
  }

  private placement(p: HandPlacement, side: 1 | -1): HandKey {
    return { pos: p.pos.clone(), quat: Hand.orientation(side, p.fingerDir, p.palmDir) };
  }

  private applyHand(hand: Hand, key: HandKey, pose: HandPose): void {
    hand.root.position.copy(key.pos);
    hand.root.quaternion.copy(key.quat);
    hand.setPose(pose);
  }

  private wristPoint(hand: Hand): THREE.Vector3 {
    hand.root.updateMatrix();
    return hand.wristLocal.clone().applyMatrix4(hand.root.matrix);
  }
}

function lerpKey(a: HandKey, b: HandKey, t: number): HandKey {
  return {
    pos: a.pos.clone().lerp(b.pos, t),
    quat: a.quat.clone().slerp(b.quat, t),
  };
}

function makeFlashTexture(): THREE.Texture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const mid = size / 2;
    const grad = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
    grad.addColorStop(0, 'rgba(255,255,240,1)');
    grad.addColorStop(0.18, 'rgba(255,214,120,0.95)');
    grad.addColorStop(0.45, 'rgba(255,140,30,0.45)');
    grad.addColorStop(1, 'rgba(255,80,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    // Flash petals
    g.globalCompositeOperation = 'lighter';
    g.translate(mid, mid);
    for (let i = 0; i < 6; i++) {
      g.rotate((Math.PI * 2) / 6);
      const petal = g.createLinearGradient(0, 0, mid, 0);
      petal.addColorStop(0, 'rgba(255,230,160,0.9)');
      petal.addColorStop(1, 'rgba(255,120,20,0)');
      g.fillStyle = petal;
      g.beginPath();
      g.moveTo(0, -5);
      g.lineTo(mid * (0.75 + (i % 2) * 0.25), 0);
      g.lineTo(0, 5);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
