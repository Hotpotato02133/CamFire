import { useState } from 'react';
import { AgeGate } from './components/AgeGate';
import { FpsHud } from './components/FpsHud';
import { soundEngine } from './lib/audio';

interface DeviceOrientationEventWithPermission extends DeviceOrientationEvent {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export function App() {
  const [entered, setEntered] = useState(false);

  const handleConfirm = async () => {
    soundEngine.unlock();

    // Request fullscreen + landscape lock on supported Android browsers
    try {
      await document.documentElement.requestFullscreen?.();
    } catch {
      // Ignore if unsupported
    }
    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (orientation: string) => Promise<void>;
      };
      await orientation.lock?.('landscape');
    } catch {
      // Ignore if unsupported (e.g. desktop / non-fullscreen)
    }

    // Request motion permission on devices that require explicit prompt
    const orientCtor = DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
    if (typeof orientCtor.requestPermission === 'function') {
      try {
        await orientCtor.requestPermission();
      } catch {
        // Proceed with fallback aiming
      }
    }

    setEntered(true);
  };

  if (!entered) {
    return <AgeGate onConfirm={() => void handleConfirm()} />;
  }

  return <FpsHud />;
}

export default App;
