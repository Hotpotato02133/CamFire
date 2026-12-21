import { useEffect, useRef, useState } from 'react';
import type { WeaponSpec } from '../lib/weapons';
import { ViewmodelScene } from '../lib/viewmodel/ViewmodelScene';

interface Weapon3DProps {
  /** Hidden while stowed or eliminated; the renderer stays alive so no WebGL context churn. */
  visible: boolean;
  weapon: WeaponSpec;
  shotSeq: number;
  isReloading: boolean;
  aiming: boolean;
  inCover: boolean;
  yawDeg: number;
  pitchDeg: number;
}

/**
 * Transparent WebGL layer with the 3D weapon and gloved hands, drawn over the camera feed.
 * Never intercepts touches, so the HUD controls underneath keep working.
 */
export default function Weapon3D({ visible, weapon, shotSeq, isReloading, aiming, inCover, yawDeg, pitchDeg }: Weapon3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<ViewmodelScene | null>(null);
  const lastShotRef = useRef(shotSeq);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const [failed, setFailed] = useState(false);
  // Bumped after a lost WebGL context to rebuild the renderer on a fresh canvas
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let vm: ViewmodelScene;
    try {
      vm = new ViewmodelScene(canvas);
    } catch {
      setFailed(true);
      return;
    }
    sceneRef.current = vm;
    vm.setWeapon(weapon.id, true);

    const resize = () => vm.resize(canvas.clientWidth, canvas.clientHeight);
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const onVisibility = () =>
      document.visibilityState === 'visible' && visibleRef.current ? vm.start() : vm.stop();
    document.addEventListener('visibilitychange', onVisibility);
    const onLost = (e: Event) => {
      e.preventDefault();
      vm.stop();
      window.setTimeout(() => setGeneration((g) => g + 1), 300);
    };
    canvas.addEventListener('webglcontextlost', onLost);
    if (visibleRef.current) vm.start();

    return () => {
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onLost);
      vm.dispose();
      sceneRef.current = null;
    };
    // The renderer is created once per canvas generation; props are pushed in below.
  }, [generation]);

  useEffect(() => {
    const vm = sceneRef.current;
    if (!vm) return;
    if (visible) vm.start();
    else vm.stop();
  }, [visible, generation]);

  useEffect(() => {
    sceneRef.current?.setWeapon(weapon.id, true);
  }, [weapon.id, generation]);

  useEffect(() => {
    if (shotSeq !== lastShotRef.current) {
      lastShotRef.current = shotSeq;
      sceneRef.current?.fire();
    }
  }, [shotSeq]);

  useEffect(() => {
    if (isReloading) sceneRef.current?.startReload(weapon.reloadMs);
    else sceneRef.current?.cancelReload();
  }, [isReloading, weapon.reloadMs]);

  useEffect(() => {
    sceneRef.current?.setAiming(aiming);
  }, [aiming, generation]);

  useEffect(() => {
    sceneRef.current?.setCover(inCover);
  }, [inCover, generation]);

  useEffect(() => {
    sceneRef.current?.setLook(yawDeg, pitchDeg);
  }, [yawDeg, pitchDeg]);

  if (failed) return null;

  return (
    <canvas
      key={generation}
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-20 h-full w-full ${visible ? '' : 'invisible'}`}
    />
  );
}
