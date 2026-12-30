import * as THREE from 'three';
import { landingPage } from '../pages/landing';
import type { Page } from '../pages/types';
import { ISLAND_MOODS, loadProfile, updateProfile } from '../shared/profile';
import { playSfx, cancelPendingSfx } from '../shared/sfx';
import { loadProgress } from '../shared/storage';
import { speakEnglish, stopSpeech } from '../shared/voice';
import { h } from '../ui/dom';
import { CameraController } from './engine/cameraController';
import { InputController, type Interactable } from './engine/inputController';
import { applyIslandMood, createFireflies, createWorldLights } from './engine/moods';
import { isWebGLAvailable, SceneManager } from './engine/sceneManager';
import { buildIslandTerrain, CollisionWorld, getTerrainHeight, LANDMARK_PADS, type LandmarkId } from './engine/terrain';
import { toonMat } from './engine/toonMaterials';
import { AvatarRig } from './entities/avatarMesh';
import { JumpPlaySystem } from './entities/jumpPlay';
import { LivingIsland } from './entities/livingIsland';
import { ParrotBuddy } from './entities/parrotBuddy';
import { TreehouseBase } from './entities/treehouse';
import { BalanceStation3D } from './games/balance3d';
import { ColorsStation3D } from './games/colors3d';
import { CompassStation3D } from './games/compass3d';
import { DetectiveStation3D } from './games/detective3d';
import { GardenStation3D } from './games/garden3d';
import { MarketStation3D } from './games/market3d';
import { MelodyStation3D } from './games/melody3d';
import { MosaicStation3D } from './games/mosaic3d';
import { RecipeStation3D } from './games/recipe3d';
import { StarsStation3D } from './games/stars3d';
import type { WorldGameStation } from './games/stationBase';
import { TrainStation3D } from './games/station3d';
import { WordsStation3D } from './games/words3d';
import { QuestDirector } from './quests/questDirector';
import { createAlbumModal } from './ui/albumModal';
import { BOTTOM_SHEET_MEDIA, createAvatarDrawer } from './ui/avatarModal';
import { createMapModal } from './ui/mapModal';
import { WorldHud } from './ui/worldHud';

const WALK_SPEED = 8.4;
const JUMP_VELOCITY = 8.5;
const GRAVITY = 22.0;

export const worldPage: Page = (ctx) => {
  // Safe automatic fallback when WebGL2 is unavailable (e.g. older devices or jsdom tests)
  const appEl = document.getElementById('app');
  if (!isWebGLAvailable()) {
    appEl?.classList.remove('app--world');
    return landingPage(ctx);
  }

  const stage = h('div', { class: 'world-stage' });
  const stationHudRoot = h('div', { class: 'world-station-hud', hidden: true });
  const modalRoot = h('div', { class: 'world-modal-root' });
  ctx.root.append(stage, stationHudRoot, modalRoot);

  let sceneMgr: SceneManager;
  try {
    sceneMgr = new SceneManager(stage);
  } catch {
    ctx.root.replaceChildren();
    appEl?.classList.remove('app--world');
    return landingPage(ctx);
  }
  appEl?.classList.add('app--world');
  const { scene, camera } = sceneMgr;

  const motionQuery = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let reducedMotion = motionQuery?.matches ?? false;
  const onMotionChange = (e: MediaQueryListEvent) => { reducedMotion = e.matches; };
  motionQuery?.addEventListener?.('change', onMotionChange);

  const lights = createWorldLights(scene);
  const fireflies = createFireflies(scene, 72);
  const collisions = new CollisionWorld();
  const terrain = buildIslandTerrain(collisions, lights);
  scene.add(terrain.group);

  let profile = loadProfile();
  applyIslandMood(scene, lights, profile.mood, fireflies);

  // Treehouse Home Base, Wardrobe Mirror & Cozy Hammock
  const treehouse = new TreehouseBase(collisions);
  treehouse.syncTrophies(loadProgress());
  scene.add(treehouse.group);

  // Living Island (steam train, roaming villagers, butterflies, clouds, bobbing boats)
  const living = new LivingIsland(collisions);
  scene.add(living.group);

  // Playful Jump Stars & Bouncy Mushrooms
  const jumpPlay = new JumpPlaySystem(collisions);
  scene.add(jumpPlay.group);

  // All 12 Full 3D Game Stations placed permanently across the expanded island
  const stations: WorldGameStation[] = [
    new MarketStation3D(collisions),
    new CompassStation3D(collisions),
    new ColorsStation3D(collisions),
    new RecipeStation3D(collisions),
    new TrainStation3D(collisions),
    new DetectiveStation3D(collisions),
    new WordsStation3D(collisions),
    new GardenStation3D(collisions),
    new MelodyStation3D(collisions),
    new BalanceStation3D(collisions),
    new StarsStation3D(collisions),
    new MosaicStation3D(collisions),
  ];
  for (const st of stations) scene.add(st.group);

  // Player Hero Avatar & Parrot Buddy
  const avatar = new AvatarRig(profile.avatar, profile.equipped);
  const playerPos = new THREE.Vector3(0, getTerrainHeight(0, 6), 6);
  let playerVelY = 0;
  let playerYaw = 0;
  let isGrounded = true;
  let isCarrying = false;
  let celebrateTimer = 0;
  avatar.root.position.copy(playerPos);
  scene.add(avatar.root);

  const parrot = new ParrotBuddy(profile.avatar.parrotScheme);
  parrot.group.position.set(playerPos.x + 1.2, playerPos.y + 2.6, playerPos.z);
  scene.add(parrot.group);

  // Ground click-to-walk target ring
  const walkRing = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.85, 20),
    toonMat(0xffd23f, { emissive: 0xffd23f, emissiveIntensity: 0.45, side: THREE.DoubleSide }),
  );
  walkRing.rotation.x = -Math.PI / 2;
  walkRing.visible = false;
  scene.add(walkRing);

  const camCtrl = new CameraController(camera);
  camCtrl.snapToTarget(playerPos);

  let walkTarget: THREE.Vector3 | null = null;
  let pendingInteract: Interactable | null = null;
  let walkProgressDist = Infinity;
  let walkStuckTimer = 0;
  let walkSteerTimer = 0;
  let walkSteerSign = 1;
  let activeStation: WorldGameStation | null = null;
  let modalOpen: 'none' | 'avatar' | 'map' | 'album' = 'none';
  let nearestInteract: Interactable | null = null;

  const setWalkTarget = (pt: THREE.Vector3, interact: Interactable | null = null) => {
    walkTarget = pt;
    pendingInteract = interact;
    walkProgressDist = Math.hypot(pt.x - playerPos.x, pt.z - playerPos.z);
    walkStuckTimer = 0;
    walkSteerTimer = 0;
    walkRing.position.set(pt.x, Math.max(pt.y, 0.35) + 0.14, pt.z);
    walkRing.visible = true;
  };

  // Interactive Treehouse Climb & Slide state
  let treehouseState: 'ground' | 'climbing' | 'deck' | 'sliding' = 'ground';
  let treehouseAnimT = 0;
  let climbStepPlayed = 0;
  const climbStartPos = new THREE.Vector3();
  const tmpSlideTan = new THREE.Vector3();
  let afterClimbWalkTarget: THREE.Vector3 | null = null;
  let afterSlideWalkTarget: THREE.Vector3 | null = null;
  let afterSlideInteract: Interactable | null = null;

  const resetTreehouseToGround = (snapToLadder = false) => {
    if (treehouseState !== 'ground') {
      if (snapToLadder) {
        playerPos.copy(treehouse.ladderBottomPos);
      }
      treehouseState = 'ground';
      treehouseAnimT = 0;
      playerVelY = 0;
      isGrounded = true;
      camCtrl.clearFocusTarget();
    }
    afterClimbWalkTarget = null;
    afterSlideWalkTarget = null;
    afterSlideInteract = null;
  };

  const startClimbUp = () => {
    if (treehouseState !== 'ground' || activeStation || modalOpen !== 'none') return;
    treehouseState = 'climbing';
    treehouseAnimT = 0;
    climbStepPlayed = 0;
    climbStartPos.copy(playerPos);
    walkTarget = null;
    pendingInteract = null;
    walkRing.visible = false;
    afterClimbWalkTarget = null;
    afterSlideWalkTarget = null;
    afterSlideInteract = null;
    isGrounded = false;
    playerVelY = 0;
    playerYaw = Math.PI;
    playSfx('step');
  };

  const startSlideDown = (nextWalk: THREE.Vector3 | null = null, nextInteract: Interactable | null = null) => {
    if (treehouseState !== 'deck') return;
    treehouseState = 'sliding';
    treehouseAnimT = 0;
    walkTarget = null;
    pendingInteract = null;
    walkRing.visible = false;
    afterClimbWalkTarget = null;
    afterSlideWalkTarget = nextWalk;
    afterSlideInteract = nextInteract;
    isGrounded = false;
    playerVelY = 0;
    camCtrl.clearFocusTarget();
    playSfx('surprise');
    speakEnglish('Wheee!', { mode: 'click' });
  };

  const hud = new WorldHud(
    {
      onOpenMap: () => openMap(),
      onOpenAvatar: () => openAvatarDrawer(),
      onOpenAlbum: () => openAlbum(),
      onCycleMood: () => {
        const curIdx = ISLAND_MOODS.indexOf(profile.mood);
        const nextMood = ISLAND_MOODS[(curIdx + 1) % ISLAND_MOODS.length];
        profile = updateProfile((p) => { p.mood = nextMood; });
        applyIslandMood(scene, lights, nextMood, fireflies);
        hud.setMood(nextMood);
      },
      onGuideQuest: () => {
        const q = questDirector.getActiveQuest();
        if (!q) return;
        parrot.guideToward(questDirector.getGuideTarget());
        speakEnglish(q.prompt.en, { mode: 'click' });
        hud.showToast(`⭐ ${q.prompt.es}`);
      },
      onJump: () => triggerJump(),
      onWhistle: () => {
        playSfx('surprise');
        living.whistleBoost();
        speakEnglish('All aboard! Choo-choo!', { mode: 'click' });
        hud.showToast('🚂 ¡Chú-chú! El tren saluda.');
      },
      onInteractPrompt: () => {
        if (nearestInteract && !activeStation && modalOpen === 'none') {
          nearestInteract.onInteract();
        }
      },
    },
    profile.mood,
  );
  hud.setWhistleVisible(avatar.hasFlair('whistleToot'));
  stage.append(hud.root);

  let lastFocusedBeforeModal: HTMLElement | null = null;
  const getFocusableInModal = (): HTMLElement[] => {
    return Array.from(
      modalRoot.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter(
      (el) =>
        el.getAttribute('tabindex') !== '-1' &&
        !el.closest('[aria-hidden="true"]') &&
        (el.offsetParent !== null || el === document.activeElement),
    );
  };

  const setBackgroundInert = (inert: boolean, hideTopbar = false) => {
    (stage as HTMLElement & { inert?: boolean }).inert = inert;
    (stationHudRoot as HTMLElement & { inert?: boolean }).inert = inert;
    const topbarEl = appEl?.querySelector<HTMLElement>('.topbar');
    if (topbarEl) {
      (topbarEl as HTMLElement & { inert?: boolean }).inert = hideTopbar;
    }
    appEl?.classList.toggle('app--drawer-open', hideTopbar);
  };

  const focusModalStart = () => {
    const dialog = modalRoot.querySelector<HTMLElement>('[role="dialog"]');
    const inDialog = dialog
      ? getFocusableInModal().filter((el) => dialog.contains(el))
      : getFocusableInModal();
    if (inDialog.length > 0) inDialog[0].focus();
    else dialog?.focus?.();
  };

  let avatarDrawerYaw: number | null = null;
  let modalCleanup: (() => void) | null = null;
  const isBottomSheetLayout = () =>
    typeof window.matchMedia === 'function'
      ? window.matchMedia(BOTTOM_SHEET_MEDIA).matches
      : window.innerWidth <= 720 && window.innerHeight >= 480;

  const applyAvatarDrawerCamera = (chosenYaw: number) => {
    const bottomSheet = isBottomSheetLayout();
    const camDist = bottomSheet ? 7.2 : 5.6;
    const sideOffset = bottomSheet ? 0 : 1.05;
    const camHeight = bottomSheet ? 1.8 : 1.85;
    const lookSideOffset = bottomSheet ? 0 : 0.72;
    const lookHeight = bottomSheet ? 0.55 : 1.25;

    const camDir = new THREE.Vector3(Math.sin(chosenYaw), 0, Math.cos(chosenYaw)).normalize();
    const rightDir = new THREE.Vector3(camDir.z, 0, -camDir.x);
    const camPos = new THREE.Vector3()
      .copy(playerPos)
      .addScaledVector(camDir, camDist)
      .addScaledVector(rightDir, sideOffset)
      .add(new THREE.Vector3(0, camHeight, 0));
    const lookAt = new THREE.Vector3()
      .copy(playerPos)
      .addScaledVector(rightDir, lookSideOffset)
      .add(new THREE.Vector3(0, lookHeight, 0));
    camCtrl.setFocusTarget(camPos, lookAt);
  };

  const onAvatarResize = () => {
    if (modalOpen === 'avatar' && avatarDrawerYaw !== null) {
      applyAvatarDrawerCamera(avatarDrawerYaw);
    }
  };
  window.addEventListener('resize', onAvatarResize);

  const openModalContent = (nextModal: 'avatar' | 'map' | 'album', el: HTMLElement, cleanup?: () => void) => {
    modalCleanup?.();
    modalCleanup = cleanup ?? null;
    if (modalOpen === 'none') {
      lastFocusedBeforeModal = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    modalOpen = nextModal;
    setBackgroundInert(true, nextModal === 'avatar');
    modalRoot.replaceChildren(el);
    focusModalStart();
  };

  const closeModal = () => {
    if (modalOpen === 'none' && modalRoot.childNodes.length === 0) return;
    modalCleanup?.();
    modalCleanup = null;
    modalOpen = 'none';
    avatarDrawerYaw = null;
    modalRoot.replaceChildren();
    setBackgroundInert(false, false);
    if (!activeStation) {
      hud.root.hidden = false;
      if (treehouseState === 'deck') {
        camCtrl.setFocusTarget(treehouse.lookoutCameraPos, treehouse.lookoutLookAt);
      } else {
        camCtrl.clearFocusTarget();
      }
    }
    const toRestore = lastFocusedBeforeModal;
    lastFocusedBeforeModal = null;
    if (toRestore && toRestore.isConnected) {
      toRestore.focus();
    }
  };

  const openAvatarDrawer = () => {
    if (activeStation) return;
    resetTreehouseToGround(true);
    hud.root.hidden = true;
    walkTarget = null;
    pendingInteract = null;
    walkRing.visible = false;
    // Frame player clearly from an unobstructed camera azimuth (never inside buildings/trees/mirror!)
    const nearMirror = Math.hypot(playerPos.x - treehouse.mirrorStandPos.x, playerPos.z - treehouse.mirrorStandPos.z) < 4.5;
    const candidateYaws = nearMirror
      ? [0, camCtrl.yaw, Math.PI / 2, -Math.PI / 2, Math.PI, Math.PI / 4, -Math.PI / 4]
      : [camCtrl.yaw, 0, Math.PI / 2, -Math.PI / 2, Math.PI, Math.PI / 4, -Math.PI / 4];

    const isSegmentBlocked = (ax: number, az: number, bx: number, bz: number): boolean => {
      const abx = bx - ax;
      const abz = bz - az;
      const lenSq = abx * abx + abz * abz;
      for (const c of collisions.colliders) {
        const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((c.x - ax) * abx + (c.z - az) * abz) / lenSq));
        const cx = ax + abx * t;
        const cz = az + abz * t;
        const minR = c.radius + 0.85;
        if ((cx - c.x) * (cx - c.x) + (cz - c.z) * (cz - c.z) < minR * minR) {
          return true;
        }
      }
      return false;
    };

    const bottomSheet = isBottomSheetLayout();
    const camDist = bottomSheet ? 7.2 : 5.6;
    const sideOffset = bottomSheet ? 0 : 1.05;
    const camHeight = bottomSheet ? 1.8 : 1.85;

    const camDir = new THREE.Vector3();
    const rightDir = new THREE.Vector3();
    const camPos = new THREE.Vector3();
    let chosenYaw = candidateYaws[0];
    for (const yaw of candidateYaws) {
      camDir.set(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
      rightDir.set(camDir.z, 0, -camDir.x);
      camPos.copy(playerPos)
        .addScaledVector(camDir, camDist)
        .addScaledVector(rightDir, sideOffset)
        .add(new THREE.Vector3(0, camHeight, 0));
      if (!isSegmentBlocked(playerPos.x, playerPos.z, camPos.x, camPos.z)) {
        chosenYaw = yaw;
        break;
      }
    }
    avatarDrawerYaw = chosenYaw;
    camDir.set(Math.sin(chosenYaw), 0, Math.cos(chosenYaw)).normalize();
    playerYaw = Math.atan2(camDir.x, camDir.z);
    avatar.root.rotation.y = playerYaw;
    applyAvatarDrawerCamera(chosenYaw);

    const drawer = createAvatarDrawer({
      onChange: (next) => {
        profile = next;
        avatar.applyAppearance(next.avatar, next.equipped);
        parrot.setScheme(next.avatar.parrotScheme);
        hud.setWhistleVisible(avatar.hasFlair('whistleToot'));
      },
      onSpin: (delta) => {
        playerYaw = THREE.MathUtils.euclideanModulo(playerYaw + delta + Math.PI, Math.PI * 2) - Math.PI;
        avatar.root.rotation.y = playerYaw;
      },
      onClose: () => closeModal(),
    });
    openModalContent('avatar', drawer, drawer.dispose);
  };

  const getDestinationWalkPoint = (id: LandmarkId): THREE.Vector3 => {
    if (id === 'treehouse') {
      return treehouse.ladderBottomPos.clone();
    }
    const pad = LANDMARK_PADS[id];
    const tx = pad.x;
    const tz = id === 'melody'
      ? pad.z + 6.4
      : id === 'mosaic'
        ? pad.z + 6.8
        : id === 'plaza'
          ? pad.z + 3
          : id === 'compass'
            ? pad.z
            : pad.z + 5.2;
    return new THREE.Vector3(tx, getTerrainHeight(tx, tz), tz);
  };

  const openMap = () => {
    if (activeStation) return;
    openModalContent('map', createMapModal({
      playerX: playerPos.x,
      playerZ: playerPos.z,
      activeQuest: questDirector.getActiveQuest(),
      onWalkTo: (id) => {
        closeModal();
        const pt = getDestinationWalkPoint(id);
        pendingInteract = null;
        afterClimbWalkTarget = null;
        afterSlideInteract = null;
        afterSlideWalkTarget = null;
        if (treehouseState === 'deck') {
          startSlideDown(pt, null);
        } else if (treehouseState === 'climbing') {
          afterClimbWalkTarget = pt;
        } else if (treehouseState === 'sliding') {
          afterSlideWalkTarget = pt;
        } else {
          setWalkTarget(pt, null);
        }
        parrot.guideToward(pt);
      },
      onClose: () => closeModal(),
    }));
  };

  const openAlbum = () => {
    openModalContent('album', createAlbumModal({
      onCodeLoaded: () => {
        profile = loadProfile();
        avatar.applyAppearance(profile.avatar, profile.equipped);
        parrot.setScheme(profile.avatar.parrotScheme);
        applyIslandMood(scene, lights, profile.mood, fireflies);
        hud.setMood(profile.mood);
        hud.setWhistleVisible(avatar.hasFlair('whistleToot'));
        treehouse.syncTrophies(loadProgress());
      },
      onClose: () => closeModal(),
    }));
  };

  const enterStation = (station: WorldGameStation) => {
    if (activeStation) return;
    closeModal();
    resetTreehouseToGround(true);
    activeStation = station;
    walkTarget = null;
    pendingInteract = null;
    walkRing.visible = false;
    hud.root.hidden = true;
    stationHudRoot.hidden = false;
    avatar.root.visible = false;
    parrot.group.visible = false;
    if (station.id === 'compass') terrain.foamMesh.visible = false;
    const minHalfWidth = station.id === 'recipe' ? 5.65 : station.id === 'words' ? 4.8 : 0;
    camCtrl.setFocusTarget(station.cameraPos, station.cameraLookAt, minHalfWidth);

    station.enter({
      hudRoot: stationHudRoot,
      exitStation: () => exitActiveStation(),
      onProgressUpdated: (progress, newGear) => {
        treehouse.syncTrophies(progress);
        if (newGear.length > 0) {
          celebrateTimer = 1.4;
          hud.showGearUnlocked(newGear);
          profile = loadProfile();
          speakEnglish(`New gear unlocked! ${newGear[0].name.en}`, { mode: 'event' });
        }
      },
      onTrainPark: () => living.parkTrainAtStation(),
      onTrainDispatch: () => living.dispatchTrain(),
      onTrainResume: () => living.resumeLoop(),
    });
  };

  const exitActiveStation = () => {
    if (!activeStation) return;
    input.resetStationDrag();
    activeStation.exit();
    stopSpeech();
    cancelPendingSfx();
    activeStation = null;
    stationHudRoot.hidden = true;
    stationHudRoot.replaceChildren();
    avatar.root.visible = true;
    parrot.group.visible = true;
    terrain.foamMesh.visible = true;
    hud.root.hidden = false;
    sceneMgr.canvas.style.cursor = 'default';
    camCtrl.clearFocusTarget();
    hud.setWhistleVisible(avatar.hasFlair('whistleToot'));
  };

  const triggerJump = () => {
    if (activeStation || modalOpen !== 'none') return;
    if (treehouseState === 'climbing' || treehouseState === 'sliding') return;
    if (treehouseState === 'deck') {
      // Playfully leap off the treehouse deck down to the meadow clear of the slide chute!
      treehouseState = 'ground';
      camCtrl.clearFocusTarget();
      playerPos.x = Math.min(playerPos.x, LANDMARK_PADS.treehouse.x + 0.6);
      playerPos.z = Math.max(playerPos.z, LANDMARK_PADS.treehouse.z + 3.1);
      playerVelY = 6.2;
      isGrounded = false;
      playSfx('surprise');
      return;
    }
    if (!isGrounded) return;
    playerVelY = JUMP_VELOCITY;
    isGrounded = false;
    playSfx('step');
  };

  // Dynamic Open-World Quest Engine
  const questDirector = new QuestDirector(
    living.villagers,
    {
      onQuestChanged: (q) => hud.setQuest(q),
      onQuestCompleted: (msg, newGear, progress) => {
        treehouse.syncTrophies(progress);
        celebrateTimer = 1.5;
        if (newGear.length > 0) {
          profile = loadProfile();
          hud.showGearUnlocked(newGear);
        } else {
          hud.showToast(msg);
        }
      },
      onCarryChanged: (carrying) => { isCarrying = carrying; },
      onPropsCleared: () => { pendingInteract = null; },
    },
    collisions,
    jumpPlay.mushroomSpots,
  );
  scene.add(questDirector.group);

  const hammockPos = treehouse.hammockPos;

  const ladderInteractable: Interactable = {
    id: 'treehouse-ladder',
    label: '🪜 Subir al refugio',
    object: treehouse.ladderObject,
    radius: 3.4,
    getPosition: (out?: THREE.Vector3) =>
      out ? out.copy(treehouse.ladderBottomPos) : treehouse.ladderBottomPos.clone(),
    onInteract: () => {
      if (treehouseState === 'ground') startClimbUp();
    },
  };

  const walkToLadderAndClimb = () => {
    const ladderPos = treehouse.ladderBottomPos;
    const d = Math.hypot(playerPos.x - ladderPos.x, playerPos.z - ladderPos.z);
    if (d <= ladderInteractable.radius) {
      startClimbUp();
    } else {
      setWalkTarget(ladderPos.clone(), ladderInteractable);
    }
  };

  const slideInteractable: Interactable = {
    id: 'treehouse-slide',
    get label() {
      return treehouseState === 'deck' ? '🛝 ¡Bajar por el tobogán!' : '🪜 Subir al refugio para el tobogán';
    },
    object: treehouse.slideObject,
    radius: 4.5,
    getPosition: (out?: THREE.Vector3) => {
      const src = treehouseState === 'deck' ? treehouse.slideTopPos : treehouse.slideBottomPos;
      return out ? out.copy(src) : src.clone();
    },
    onInteract: () => {
      if (treehouseState === 'deck') {
        startSlideDown();
      } else if (treehouseState === 'ground') {
        walkToLadderAndClimb();
      }
    },
  };

  // Build full list of static + roaming interactables
  const buildStaticInteractables = (): Interactable[] => {
    const items: Interactable[] = [
      ...stations.map((st) => ({
        id: `st-${st.id}`,
        label: `${st.emoji} ${st.title}`,
        object: st.group,
        radius: st.interactRadius,
        getPosition: (out?: THREE.Vector3) => (out ? out.copy(st.position) : st.position.clone()),
        onInteract: () => enterStation(st),
      })),
      ladderInteractable,
      slideInteractable,
      {
        id: 'wardrobe-mirror',
        label: '🪞 Cambiar personaje y equipo',
        object: treehouse.mirrorObject,
        radius: 3.6,
        getPosition: (out?: THREE.Vector3) => (out ? out.copy(treehouse.mirrorStandPos) : treehouse.mirrorStandPos.clone()),
        onInteract: () => openAvatarDrawer(),
      },
      {
        id: 'hammock-break',
        label: '🌳 Hamaca de descanso',
        object: treehouse.hammockObject,
        radius: 3.6,
        getPosition: (out?: THREE.Vector3) => (out ? out.copy(hammockPos) : hammockPos.clone()),
        onInteract: () => {
          playSfx('surprise');
          speakEnglish('Time to stretch and drink some water!', { mode: 'click' });
          hud.showToast('🌳 ¡Buen descanso! Estira los brazos y bebe agua.');
        },
      },
      {
        id: 'parrot-buddy',
        label: '🦜 Hablar con Loro',
        object: parrot.group,
        radius: 4.5,
        getPosition: (out?: THREE.Vector3) => (out ? out.copy(parrot.group.position) : parrot.group.position.clone()),
        onInteract: () => {
          playSfx('surprise');
          const q = questDirector.getActiveQuest();
          if (q) {
            parrot.guideToward(questDirector.getGuideTarget());
            speakEnglish(q.prompt.en, { mode: 'click' });
            hud.showToast(`🦜 ${q.prompt.es}`);
          } else {
            speakEnglish('Hello! Click anywhere to explore the island!', { mode: 'click' });
          }
        },
      },
      ...living.villagers.map((v) => ({
        id: v.id,
        label: `${v.emoji} ${v.name} (#${v.badge})`,
        object: v.group,
        radius: 3.6,
        getPosition: (out?: THREE.Vector3) => (out ? out.copy(v.group.position) : v.group.position.clone()),
        onInteract: () => {
          if (!questDirector.handleVillagerInteract(v)) {
            playSfx('pop');
            speakEnglish(`Hello! I am ${v.name}!`, { mode: 'click' });
            hud.showToast(`${v.emoji} ${v.name}: «¡Hola! ¡Qué bonito día en Isla Lingua!»`);
          }
        },
      })),
    ];
    return items;
  };
  const staticInteractables = buildStaticInteractables();

  const input = new InputController(sceneMgr.canvas, camera, terrain.groundMesh, {
    onGroundClick: (pt) => {
      if (treehouseState === 'climbing') return;
      if (treehouseState === 'sliding') {
        afterSlideWalkTarget = pt.clone();
        afterSlideInteract = null;
        return;
      }
      if (treehouseState === 'deck') {
        startSlideDown(pt.clone(), null);
        return;
      }
      setWalkTarget(pt.clone(), null);
    },
    onInteractableClick: (item) => {
      if (treehouseState === 'climbing' || treehouseState === 'sliding') return;
      if (treehouseState === 'deck') {
        if (item.id === 'treehouse-slide') {
          startSlideDown();
        } else if (item.id === 'treehouse-ladder') {
          return;
        } else {
          startSlideDown(null, item);
        }
        return;
      }
      if (item.id === 'treehouse-slide') {
        walkToLadderAndClimb();
        return;
      }
      const targetPos = item.getPosition();
      const d = Math.hypot(playerPos.x - targetPos.x, playerPos.z - targetPos.z);
      if (d <= item.radius) {
        item.onInteract();
      } else {
        setWalkTarget(targetPos, item);
      }
    },
    onHoverChange: (label, cx, cy) => hud.setHoverTip(label, cx, cy),
    onJump: () => triggerJump(),
    onInteractKey: () => {
      if (nearestInteract) nearestInteract.onInteract();
    },
    onToggleMap: () => {
      if (modalOpen === 'map') closeModal();
      else if (modalOpen === 'none') openMap();
    },
    onEscape: () => {
      if (modalOpen !== 'none') closeModal();
      else if (activeStation) exitActiveStation();
    },
    onOrbitDelta: (dYaw) => camCtrl.rotateYaw(dYaw),
    onZoomDelta: (dDist) => camCtrl.zoom(dDist),
    onStationPointerClick: (ray) => activeStation?.onPointerClick?.(ray) ?? false,
    onStationPointerMove: (ray) => activeStation?.onPointerMove?.(ray) ?? null,
    onStationPointerDrag: (ray, phase) => activeStation?.onPointerDrag?.(ray, phase) ?? false,
    onStationPointerCursor: (ray) => activeStation?.getPointerCursor?.(ray) ?? null,
    isStationActive: () => activeStation !== null,
    isModalOpen: () => modalOpen !== 'none',
  });

  const modalFocusTrap = (e: KeyboardEvent) => {
    if (modalOpen === 'none' || e.key !== 'Tab') return;
    const focusable = getFocusableInModal();
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const scope = modalRoot;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !scope.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !scope.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  };

  const stationKeyHandler = (e: KeyboardEvent) => {
    if (!activeStation || modalOpen !== 'none') return;
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as Element | null;
    if (t?.closest?.('input,textarea,select,[contenteditable]')) return;
    if (activeStation.onKeyDown?.(e)) {
      e.preventDefault();
    }
  };
  window.addEventListener('keydown', modalFocusTrap);
  window.addEventListener('keydown', stationKeyHandler);

  // Reusable per-frame scratch buffers to avoid allocations in render loop
  const allInteractables: Interactable[] = [];
  const tmpInteractPos = new THREE.Vector3();

  // Main 3D simulation loop
  sceneMgr.start((dt, elapsed) => {
    allInteractables.length = 0;
    for (const it of staticInteractables) allInteractables.push(it);
    for (const it of questDirector.getInteractables()) allInteractables.push(it);
    input.setInteractables(allInteractables);

    // Optional keyboard camera orbit
    const orbit = input.getKeyboardOrbit();
    if (orbit !== 0) camCtrl.rotateYaw(orbit * 1.9 * dt);

    let moving = false;
    if (!activeStation && modalOpen === 'none') {
      if (treehouseState === 'climbing') {
        const dur = reducedMotion ? 0.01 : 0.65;
        treehouseAnimT = Math.min(1, treehouseAnimT + dt / dur);
        const eased = 1 - Math.pow(1 - treehouseAnimT, 2);
        playerPos.lerpVectors(climbStartPos, treehouse.deckStandPos, eased);
        playerYaw = Math.PI;
        moving = true;
        if (climbStepPlayed === 0 && treehouseAnimT >= 0.42) {
          climbStepPlayed = 1;
          playSfx('step');
        } else if (climbStepPlayed === 1 && treehouseAnimT >= 0.8) {
          climbStepPlayed = 2;
          playSfx('step');
        }
        if (treehouseAnimT >= 1) {
          treehouseState = 'deck';
          walkTarget = null;
          walkRing.visible = false;
          playerPos.copy(treehouse.deckStandPos);
          playerYaw = 0;
          playerVelY = 0;
          isGrounded = true;
          const queuedWalk = afterClimbWalkTarget;
          afterClimbWalkTarget = null;
          if (queuedWalk) {
            startSlideDown(queuedWalk, null);
          } else {
            celebrateTimer = 0.7;
            playSfx('surprise');
            camCtrl.setFocusTarget(treehouse.lookoutCameraPos, treehouse.lookoutLookAt);
            parrot.guideToward(treehouse.deckStandPos.clone().add(new THREE.Vector3(1.5, 2.1, 0.3)));
            hud.showToast('🏡 ¡Vistas desde Mi Refugio! Mira tus trofeos o baja por el tobogán 🛝.');
          }
        }
        nearestInteract = null;
        hud.setInteractPrompt(null);
      } else if (treehouseState === 'sliding') {
        const dur = reducedMotion ? 0.01 : 0.78;
        treehouseAnimT = Math.min(1, treehouseAnimT + dt / dur);
        const eased = treehouseAnimT < 0.5
          ? 2 * treehouseAnimT * treehouseAnimT
          : 1 - Math.pow(-2 * treehouseAnimT + 2, 2) / 2;
        treehouse.getSlidePoint(eased, playerPos);
        treehouse.getSlideTangent(eased, tmpSlideTan);
        playerYaw = Math.atan2(tmpSlideTan.x, tmpSlideTan.z);
        if (treehouseAnimT >= 1) {
          treehouseState = 'ground';
          playerPos.copy(treehouse.slideBottomPos);
          playerVelY = 0;
          isGrounded = true;
          playSfx('pop');
          const nextIt = afterSlideInteract;
          const nextPt = afterSlideWalkTarget;
          afterSlideInteract = null;
          afterSlideWalkTarget = null;
          if (nextIt) {
            const tp = nextIt.getPosition();
            const d = Math.hypot(playerPos.x - tp.x, playerPos.z - tp.z);
            if (d <= nextIt.radius) {
              nextIt.onInteract();
            } else {
              setWalkTarget(tp, nextIt);
            }
          } else if (nextPt) {
            setWalkTarget(nextPt, null);
          }
        }
        nearestInteract = null;
        hud.setInteractPrompt(null);
      } else if (treehouseState === 'deck') {
        const kb = input.getKeyboardMoveVector(camCtrl.yaw);
        if (kb.x !== 0 || kb.z !== 0) {
          const deckSpeed = WALK_SPEED * 0.42;
          playerPos.x = Math.max(treehouse.deckMinX, Math.min(treehouse.deckMaxX, playerPos.x + kb.x * deckSpeed * dt));
          playerPos.z = Math.max(treehouse.deckMinZ, Math.min(treehouse.deckMaxZ, playerPos.z + kb.z * deckSpeed * dt));
          const desiredYaw = Math.atan2(kb.x, kb.z);
          const diff = THREE.MathUtils.euclideanModulo(desiredYaw - playerYaw + Math.PI, Math.PI * 2) - Math.PI;
          playerYaw += diff * Math.min(1, dt * 12);
          moving = true;
        }
        playerPos.y = treehouse.deckY;
        playerVelY = 0;
        isGrounded = true;
        nearestInteract = slideInteractable;
        hud.setInteractPrompt(slideInteractable.label);
      } else {
        const kb = input.getKeyboardMoveVector(camCtrl.yaw);
        let vx = 0;
        let vz = 0;

        if (kb.x !== 0 || kb.z !== 0) {
          walkTarget = null;
          pendingInteract = null;
          walkRing.visible = false;
          vx = kb.x * WALK_SPEED;
          vz = kb.z * WALK_SPEED;
          moving = true;
        } else if (walkTarget) {
          const dx = walkTarget.x - playerPos.x;
          const dz = walkTarget.z - playerPos.z;
          const dist = Math.hypot(dx, dz);
          const stopRadius = pendingInteract ? Math.max(2.2, pendingInteract.radius * 0.72) : 0.45;
          if (dist <= stopRadius) {
            walkTarget = null;
            walkRing.visible = false;
            if (pendingInteract) {
              const act = pendingInteract;
              pendingInteract = null;
              act.onInteract();
            }
          } else {
            if (dist < walkProgressDist - 0.15) {
              walkProgressDist = dist;
              walkStuckTimer = 0;
            } else {
              walkStuckTimer += dt;
            }
            if (walkStuckTimer > 2.6) {
              walkTarget = null;
              pendingInteract = null;
              walkRing.visible = false;
            } else {
              if (walkStuckTimer > 1.0 && walkSteerTimer <= 0) {
                walkSteerTimer = 0.65;
                walkSteerSign = -walkSteerSign;
              }
              let dirX = dx / dist;
              let dirZ = dz / dist;
              if (walkSteerTimer > 0) {
                walkSteerTimer -= dt;
                const perpX = -dirZ * walkSteerSign;
                const perpZ = dirX * walkSteerSign;
                const sx = dirX * 0.35 + perpX * 0.94;
                const sz = dirZ * 0.35 + perpZ * 0.94;
                const sl = Math.hypot(sx, sz) || 1;
                dirX = sx / sl;
                dirZ = sz / sl;
              }
              vx = dirX * WALK_SPEED;
              vz = dirZ * WALK_SPEED;
              moving = true;
            }
          }
        }

        if (moving && treehouseState === 'ground') {
          const resolved = collisions.resolveMovement(playerPos.x + vx * dt, playerPos.z + vz * dt);
          playerPos.x = resolved.x;
          playerPos.z = resolved.z;
          const desiredYaw = Math.atan2(vx, vz);
          const diff = THREE.MathUtils.euclideanModulo(desiredYaw - playerYaw + Math.PI, Math.PI * 2) - Math.PI;
          playerYaw += diff * Math.min(1, dt * 12);
        }

        // Prevent walking or clipping through the train locomotive/carriages while rails stay crossable
        if (treehouseState === 'ground') {
          const trainCol = living.resolvePlayerTrainCollision(playerPos.x, playerPos.z, playerPos.y);
          if (trainCol.collided) {
            const safe = collisions.resolveMovement(trainCol.x, trainCol.z);
            const recheck = living.resolvePlayerTrainCollision(safe.x, safe.z, playerPos.y);
            playerPos.x = recheck.collided ? recheck.x : safe.x;
            playerPos.z = recheck.collided ? recheck.z : safe.z;
          }
        }

        // Gravity & jump (with gentler bee-wings flutter!)
        if (treehouseState === 'ground') {
          const groundY = getTerrainHeight(playerPos.x, playerPos.z);
          const effectiveGravity = playerVelY < 0 && avatar.hasFlair('flutterJump') ? GRAVITY * 0.45 : GRAVITY;
          playerVelY -= effectiveGravity * dt;
          playerPos.y += playerVelY * dt;
          if (playerPos.y <= groundY) {
            playerPos.y = groundY;
            playerVelY = 0;
            isGrounded = true;
          }
        }

        // Find nearest interactable for contextual button prompt
        let best: Interactable | null = null;
        let bestDist = Infinity;
        for (const it of allInteractables) {
          if (it.id === 'parrot-buddy' || it.id === 'treehouse-slide') continue;
          const p = it.getPosition(tmpInteractPos);
          const d = Math.hypot(playerPos.x - p.x, playerPos.z - p.z);
          if (d <= it.radius && d < bestDist) {
            best = it;
            bestDist = d;
          }
        }
        nearestInteract = best;
        hud.setInteractPrompt(best ? best.label : null);
      }
    } else {
      nearestInteract = null;
      hud.setInteractPrompt(null);
    }

    // Playful Jump Stars & Bouncy Mushrooms
    const checkJumpPlay = !activeStation && modalOpen === 'none' && treehouseState === 'ground';
    const jp = jumpPlay.update(dt, elapsed, playerPos, playerVelY, isGrounded, checkJumpPlay, reducedMotion);
    if (jp.bounced) {
      playerVelY = jp.launchVelY;
      isGrounded = false;
      playSfx('surprise');
    }
    if (jp.starsCaught > 0) {
      playSfx('coin');
      if (jp.milestone) {
        celebrateTimer = 1.0;
        playSfx('levelUp');
        hud.showToast(`⭐ ¡${jp.totalStars} estrellas atrapadas saltando!`);
      }
    }

    // Update animated rigs & world systems
    avatar.root.position.copy(playerPos);
    avatar.root.rotation.y = playerYaw;
    if (celebrateTimer > 0) {
      celebrateTimer -= dt;
      avatar.update(dt, reducedMotion ? 'idle' : 'celebrate');
    } else if (treehouseState === 'sliding') {
      avatar.update(dt, 'jump');
    } else if (treehouseState === 'climbing') {
      avatar.update(dt, 'walk', 1.4);
    } else if (!isGrounded) {
      avatar.update(dt, 'jump');
    } else if (moving) {
      avatar.update(dt, isCarrying ? 'carry' : 'walk', 1);
    } else {
      avatar.update(dt, 'idle');
    }

    if (walkRing.visible) {
      walkRing.scale.setScalar(reducedMotion ? 1 : 1 + Math.sin(elapsed * 7) * 0.14);
    }

    terrain.update(elapsed, reducedMotion);
    fireflies.update(reducedMotion ? 0 : elapsed, profile.mood === 'evening');
    treehouse.update(reducedMotion ? 0 : elapsed);
    living.update(dt, elapsed, playerPos, reducedMotion, !activeStation && modalOpen === 'none' && treehouseState === 'ground');
    parrot.update(dt, reducedMotion ? 0 : elapsed, playerPos, playerYaw, moving);
    questDirector.update(dt, reducedMotion ? 0 : elapsed);
    for (const st of stations) st.update(dt, elapsed, reducedMotion);
    camCtrl.update(dt, playerPos, reducedMotion);
  });

  return () => {
    modalCleanup?.();
    modalCleanup = null;
    window.removeEventListener('keydown', modalFocusTrap);
    window.removeEventListener('keydown', stationKeyHandler);
    window.removeEventListener('resize', onAvatarResize);
    motionQuery?.removeEventListener?.('change', onMotionChange);
    setBackgroundInert(false, false);
    input.dispose();
    hud.dispose();
    if (activeStation) {
      activeStation.exit();
      stopSpeech();
      cancelPendingSfx();
    }
    sceneMgr.dispose();
    appEl?.classList.remove('app--world', 'app--drawer-open');
  };
};
