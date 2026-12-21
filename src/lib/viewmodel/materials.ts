import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Shared PBR palette for the first-person viewmodels. Every weapon and both hands
 * draw from these so the whole kit reads as one consistent, lit 3D set.
 */
export interface ViewmodelMaterials {
  gunmetal: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  polymer: THREE.MeshStandardMaterial;
  fde: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  bore: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  shellRed: THREE.MeshStandardMaterial;
  glove: THREE.MeshStandardMaterial;
  glovePad: THREE.MeshStandardMaterial;
  sleeve: THREE.MeshStandardMaterial;
  sleeveCuff: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  tritium: THREE.MeshStandardMaterial;
  redDot: THREE.MeshStandardMaterial;
  bead: THREE.MeshStandardMaterial;
}

export function createMaterials(): ViewmodelMaterials {
  const std = (params: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(params);
  return {
    gunmetal: std({ color: 0x2b2f36, metalness: 0.78, roughness: 0.36 }),
    steel: std({ color: 0x737a85, metalness: 0.92, roughness: 0.24 }),
    polymer: std({ color: 0x1c1e22, metalness: 0.08, roughness: 0.72 }),
    fde: std({ color: 0x8a7556, metalness: 0.18, roughness: 0.62 }),
    rubber: std({ color: 0x141517, metalness: 0, roughness: 0.92 }),
    bore: std({ color: 0x050506, metalness: 0.2, roughness: 0.9 }),
    brass: std({ color: 0xd4a94e, metalness: 1, roughness: 0.28 }),
    shellRed: std({ color: 0x9e1b1b, metalness: 0.1, roughness: 0.55 }),
    glove: std({ color: 0x26241f, metalness: 0, roughness: 0.86 }),
    glovePad: std({ color: 0x302d28, metalness: 0.05, roughness: 0.62 }),
    sleeve: std({ color: 0x3c4536, metalness: 0, roughness: 0.95, side: THREE.DoubleSide }),
    sleeveCuff: std({ color: 0x33392e, metalness: 0, roughness: 0.95 }),
    glass: std({
      color: 0x1d3a4a,
      metalness: 0.2,
      roughness: 0.05,
      transparent: true,
      opacity: 0.45,
    }),
    tritium: std({ color: 0x9dff9a, emissive: 0x5cff6c, emissiveIntensity: 2.2, toneMapped: false }),
    redDot: std({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 4, toneMapped: false }),
    bead: std({ color: 0xffb347, emissive: 0xff8a00, emissiveIntensity: 1.6, toneMapped: false }),
  };
}

const boxCache = new Map<string, THREE.BufferGeometry>();

/** Rounded box (bevelled edges catch light, which is what sells the 3D look). */
export function rbox(w: number, h: number, d: number, radius = Math.min(w, h, d) * 0.18): THREE.BufferGeometry {
  const key = `${w}|${h}|${d}|${radius}`;
  let geo = boxCache.get(key);
  if (!geo) {
    geo = new RoundedBoxGeometry(w, h, d, 3, radius);
    boxCache.set(key, geo);
  }
  return geo;
}

/** Cylinder whose axis runs along Z (barrels, tubes, scopes). */
export function zcyl(radiusFront: number, radiusBack: number, length: number, segments = 20): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(radiusFront, radiusBack, length, segments);
  geo.rotateX(Math.PI / 2);
  return geo;
}

export function mesh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

export function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      // Cached rounded boxes are shared between rebuilds; only free one-off geometry.
      let shared = false;
      for (const g of boxCache.values()) if (g === obj.geometry) shared = true;
      if (!shared) obj.geometry.dispose();
    }
  });
}

export function disposeSharedGeometry(): void {
  boxCache.forEach((g) => g.dispose());
  boxCache.clear();
}
