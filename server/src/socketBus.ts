import type { Server } from 'socket.io';

/**
 * Module-level singleton so non-socket code (controllers, services) can
 * fan out room events without threading the `io` handle through every
 * layer. `setSocketBus` is called exactly once, at app startup.
 */
let bus: Server | null = null;

export function setSocketBus(io: Server): void {
  bus = io;
}

export function getSocketBus(): Server | null {
  return bus;
}
