import { beforeEach, describe, expect, it } from 'vitest';
import { isWebGLAvailable } from './engine/sceneManager';
import { CollisionWorld, getTerrainHeight, LANDMARK_PADS } from './engine/terrain';
import { worldPage } from './worldPage';

describe('Isla Lingua 3D world', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
  });

  it('detects lack of WebGL safely and falls back to classic landing page in jsdom', () => {
    expect(isWebGLAvailable()).toBe(false);
    const root = document.createElement('main');
    document.body.append(root);
    const cleanup = worldPage({ root, refresh: () => {} });
    expect(root.textContent).toContain('Lingua Play');
    expect(root.textContent).toContain('Market Quest');
    if (typeof cleanup === 'function') cleanup();
  });

  it('keeps every landmark pad flat and walkable while ocean stays below water level', () => {
    const world = new CollisionWorld();
    for (const pad of Object.values(LANDMARK_PADS)) {
      const hCenter = getTerrainHeight(pad.x, pad.z);
      const hEdge = getTerrainHeight(pad.x + pad.padRadius * 0.6, pad.z);
      expect(Math.abs(hCenter - pad.height)).toBeLessThan(0.05);
      expect(Math.abs(hEdge - pad.height)).toBeLessThan(0.05);
      expect(world.isWalkable(pad.x, pad.z)).toBe(true);
    }

    expect(getTerrainHeight(0, 62)).toBeLessThan(0);
    expect(world.isWalkable(0, 62)).toBe(false);

    world.addCircle(5, 5, 2);
    const pushed = world.resolveMovement(5.2, 5, 0.7);
    expect(Math.hypot(pushed.x - 5, pushed.z - 5)).toBeGreaterThanOrEqual(2.69);
  });
});
