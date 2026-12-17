import { EventEmitter } from 'events';
import type { SharedFolderRealtimeEvent } from '../types/app';

declare global {
  var __saasSharedFolderBus: EventEmitter | undefined;
}

export function getSharedFolderEventBus(): EventEmitter {
  if (!globalThis.__saasSharedFolderBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(500);
    globalThis.__saasSharedFolderBus = emitter;
  }
  return globalThis.__saasSharedFolderBus;
}

export function publishSharedFolderEvent(
  event: SharedFolderRealtimeEvent
): void {
  const bus = getSharedFolderEventBus();
  bus.emit('change', event);
}
