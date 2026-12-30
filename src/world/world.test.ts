import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { InputController } from './engine/inputController';
import { isWebGLAvailable } from './engine/sceneManager';
import { resetWebGLCacheForTest } from './engine/webgl';
import { CollisionWorld, getTerrainHeight, LANDMARK_PADS } from './engine/terrain';
import { LivingIsland } from './entities/livingIsland';
import { worldPage } from './worldPage';

describe('Isla Lingua 3D world', () => {
  beforeEach(() => {
    localStorage.clear();
    resetWebGLCacheForTest();
    document.body.innerHTML = '';
  });

  it('detects lack of WebGL2 safely and falls back to classic landing page without app--world', () => {
    expect(isWebGLAvailable()).toBe(false);
    const app = document.createElement('div');
    app.id = 'app';
    app.classList.add('app--world');
    const root = document.createElement('main');
    app.append(root);
    document.body.append(app);
    const cleanup = worldPage({ root, refresh: () => {} });
    expect(root.textContent).toContain('Lingua Play');
    expect(root.textContent).toContain('Market Quest');
    expect(app.classList.contains('app--world')).toBe(false);
    if (typeof cleanup === 'function') cleanup();
  });

  it('rejects WebGL1-only contexts and releases WebGL2 probe context', () => {
    const loseContext = vi.fn();
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    try {
      HTMLCanvasElement.prototype.getContext = vi.fn((type: string) => {
        if (type === 'webgl') return {} as RenderingContext;
        return null;
      }) as typeof HTMLCanvasElement.prototype.getContext;
      expect(isWebGLAvailable()).toBe(false);

      resetWebGLCacheForTest();
      HTMLCanvasElement.prototype.getContext = vi.fn((type: string) => {
        if (type === 'webgl2') {
          return { getExtension: () => ({ loseContext }) } as unknown as RenderingContext;
        }
        return null;
      }) as typeof HTMLCanvasElement.prototype.getContext;
      expect(isWebGLAvailable()).toBe(true);
      expect(loseContext).toHaveBeenCalledTimes(1);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
      resetWebGLCacheForTest();
    }
  });

  it('removes InputController listeners on dispose and ignores keys on focused buttons', () => {
    const canvas = document.createElement('canvas');
    const camera = new THREE.PerspectiveCamera();
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    const onJump = vi.fn();
    const onEscape = vi.fn();
    const onInteractKey = vi.fn();
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const ctrl = new InputController(canvas, camera, ground, {
      onGroundClick: () => {},
      onInteractableClick: () => {},
      onHoverChange: () => {},
      onJump,
      onInteractKey,
      onToggleMap: () => {},
      onEscape,
      onOrbitDelta: () => {},
      onZoomDelta: () => {},
      onStationPointerClick: () => false,
      onStationPointerMove: () => null,
      onStationPointerDrag: () => false,
      isStationActive: () => false,
      isModalOpen: () => false,
    });

    const btn = document.createElement('button');
    document.body.append(btn);
    btn.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }));
    btn.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
    expect(onInteractKey).not.toHaveBeenCalled();
    expect(onJump).not.toHaveBeenCalled();

    btn.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
    expect(onEscape).toHaveBeenCalledTimes(1);

    ctrl.dispose();
    const removedEvents = removeSpy.mock.calls.map(([ev]) => ev);
    expect(removedEvents).toContain('keydown');
    expect(removedEvents).toContain('keyup');
    expect(removedEvents).toContain('pointermove');
    expect(removedEvents).toContain('pointerup');
    expect(removedEvents).toContain('pointercancel');
    expect(removedEvents).toContain('blur');
    removeSpy.mockRestore();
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

  it('brakes the island train when the player stands on the rails ahead and prevents walking through carriages', () => {
    const living = new LivingIsland();
    const curveLen = living.trainCurve.getLength();
    const aheadT = (0.02 + 3.2 / curveLen) % 1;
    const playerOnTrack = living.trainCurve.getPointAt(aheadT);

    // Step several frames with player standing on the rails right in front of the locomotive
    for (let i = 0; i < 15; i++) {
      living.update(0.05, i * 0.05, playerOnTrack, false, true);
    }
    expect(living.isTrainWaitingForPlayer()).toBe(true);
    const stoppedPos = living.trainGroup.position.clone();
    living.update(0.1, 1.0, playerOnTrack, false, true);
    expect(living.trainGroup.position.distanceTo(stoppedPos)).toBeLessThan(0.01);

    // Walking into the locomotive side pushes player gently outside the train body
    const pushed = living.resolvePlayerTrainCollision(stoppedPos.x + 0.3, stoppedPos.z, stoppedPos.y);
    expect(pushed.collided).toBe(true);
    expect(Math.hypot(pushed.x - stoppedPos.x, pushed.z - stoppedPos.z)).toBeGreaterThanOrEqual(1.95);

    // Jumping high above the train clears the collision envelope
    const jumped = living.resolvePlayerTrainCollision(stoppedPos.x + 0.3, stoppedPos.z, stoppedPos.y + 2.2);
    expect(jumped.collided).toBe(false);

    // Reduced-motion mode keeps the train idle without entering waiting state
    living.update(0.1, 1.5, playerOnTrack, true, true);
    expect(living.isTrainWaitingForPlayer()).toBe(false);

    // Once player steps away from the rails, the train resumes moving smoothly
    const farPlayer = new THREE.Vector3(0, 2.2, 0);
    for (let i = 0; i < 10; i++) {
      living.update(0.1, 2 + i * 0.1, farPlayer, false, true);
    }
    expect(living.isTrainWaitingForPlayer()).toBe(false);
    expect(living.trainGroup.position.distanceTo(stoppedPos)).toBeGreaterThan(0.5);

    // whistleBoost gives a temporary speed boost while remaining in loop (never parking)
    const beforeWhistle = living.trainGroup.position.clone();
    living.whistleBoost();
    living.update(0.2, 4.0, farPlayer, false, true);
    expect(living.trainGroup.position.distanceTo(beforeWhistle)).toBeGreaterThan(0.8);
  });

  it('guards station drags against secondary pointers and emits cancel on pointercancel or resetStationDrag', () => {
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, x: 0, y: 0, toJSON: () => ({}),
    });
    const camera = new THREE.PerspectiveCamera();
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    const phases: string[] = [];

    const ctrl = new InputController(canvas, camera, ground, {
      onGroundClick: () => {},
      onInteractableClick: () => {},
      onHoverChange: () => {},
      onJump: () => {},
      onInteractKey: () => {},
      onToggleMap: () => {},
      onEscape: () => {},
      onOrbitDelta: () => {},
      onZoomDelta: () => {},
      onStationPointerClick: () => false,
      onStationPointerMove: () => null,
      onStationPointerDrag: (_ray, phase) => {
        phases.push(phase);
        return true;
      },
      isStationActive: () => true,
      isModalOpen: () => false,
    });

    const ptr = (type: string, pointerId: number, x: number, y: number) =>
      Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }), {
        pointerId,
        pointerType: 'touch',
      });

    // Start primary touch drag (pointerId 1)
    canvas.dispatchEvent(ptr('pointerdown', 1, 200, 150));
    // Secondary palm/finger down + move (pointerId 2) must be ignored
    canvas.dispatchEvent(ptr('pointerdown', 2, 100, 100));
    window.dispatchEvent(ptr('pointermove', 2, 120, 120));
    // Primary move is forwarded
    window.dispatchEvent(ptr('pointermove', 1, 210, 155));
    // pointercancel emits 'cancel'
    window.dispatchEvent(ptr('pointercancel', 1, 210, 155));
    expect(phases).toEqual(['start', 'move', 'cancel']);

    // resetStationDrag also cancels an active drag cleanly
    phases.length = 0;
    canvas.dispatchEvent(ptr('pointerdown', 3, 200, 150));
    ctrl.resetStationDrag();
    expect(phases).toEqual(['start', 'cancel']);

    ctrl.dispose();

    // Secondary touch during a non-drag tap must not overwrite primary downX/downY and drop the tap
    const onStationPointerClick = vi.fn(() => true);
    const tapCtrl = new InputController(canvas, camera, ground, {
      onGroundClick: () => {},
      onInteractableClick: () => {},
      onHoverChange: () => {},
      onJump: () => {},
      onInteractKey: () => {},
      onToggleMap: () => {},
      onEscape: () => {},
      onOrbitDelta: () => {},
      onZoomDelta: () => {},
      onStationPointerClick,
      onStationPointerMove: () => null,
      onStationPointerDrag: () => false,
      isStationActive: () => true,
      isModalOpen: () => false,
    });
    canvas.dispatchEvent(ptr('pointerdown', 10, 200, 150));
    canvas.dispatchEvent(ptr('pointerdown', 11, 20, 20));
    window.dispatchEvent(ptr('pointermove', 11, 40, 40));
    window.dispatchEvent(ptr('pointerup', 10, 201, 151));
    expect(onStationPointerClick).toHaveBeenCalledTimes(1);
    tapCtrl.dispose();
  });
});
