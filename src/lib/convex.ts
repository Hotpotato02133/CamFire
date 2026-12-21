import { ConvexReactClient } from 'convex/react';
import { anyApi } from 'convex/server';

const convexUrl = import.meta.env.VITE_CONVEX_URL as string | undefined;

export const isConvexConfigured = Boolean(
  convexUrl && !convexUrl.includes('your-deployment.convex.cloud'),
);

export const convexClient: ConvexReactClient | null = isConvexConfigured
  ? new ConvexReactClient(convexUrl!)
  : null;

/**
 * Typed reference helper using anyApi so the app builds cleanly even before
 * `npx convex dev` generates `convex/_generated/api`.
 */
export const roomsApi = {
  getRoomState: anyApi.rooms.getRoomState,
  createRoom: anyApi.rooms.createRoom,
  joinRoom: anyApi.rooms.joinRoom,
  startMatch: anyApi.rooms.startMatch,
  kickPlayer: anyApi.rooms.kickPlayer,
  updatePlayerState: anyApi.rooms.updatePlayerState,
  fireShot: anyApi.rooms.fireShot,
  recordHit: anyApi.rooms.recordHit,
  respawnPlayer: anyApi.rooms.respawnPlayer,
  leaveRoom: anyApi.rooms.leaveRoom,
  setPlayerCalibration: anyApi.rooms.setPlayerCalibration,
  requestRecalibrate: anyApi.rooms.requestRecalibrate,
};
