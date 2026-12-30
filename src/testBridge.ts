import type { GameBridge } from './types/replay';

export function installGameBridge(bridge: GameBridge): () => void {
  window.__GAME_BRIDGE__ = bridge;
  return () => {
    if (window.__GAME_BRIDGE__ === bridge) {
      delete window.__GAME_BRIDGE__;
    }
  };
}
