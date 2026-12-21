import { useState } from 'react';
import { AgeGate } from './components/AgeGate';
import { Lobby, type ActiveMatchSession } from './components/Lobby';
import { FpsHud } from './components/FpsHud';
import { soundEngine } from './lib/audio';

interface DeviceOrientationEventWithPermission extends DeviceOrientationEvent {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export function App() {
  const [ageVerified, setAgeVerified] = useState(false);
  const [session, setSession] = useState<ActiveMatchSession | null>(null);

  const handleConfirmAge = async () => {
    soundEngine.unlock();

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
      // Ignore if unsupported
    }

    const orientCtor = DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
    if (typeof orientCtor.requestPermission === 'function') {
      try {
        await orientCtor.requestPermission();
      } catch {
        // Proceed with fallback aiming
      }
    }

    setAgeVerified(true);
  };

  if (!ageVerified) {
    return <AgeGate onConfirm={() => void handleConfirmAge()} />;
  }

  if (!session) {
    return <Lobby onEnterMatch={setSession} />;
  }

  return <FpsHud session={session} onExitToLobby={() => setSession(null)} />;
}

export default App;
