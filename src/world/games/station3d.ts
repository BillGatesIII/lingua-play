import * as THREE from 'three';
import {
  checkClock,
  DESTINATIONS,
  dragHourHand,
  dragMinuteHand,
  generateTrain,
  pickClockHand,
  pickStartClock,
  pointerToClockAngle,
  sameTime,
  stepClock,
  timeText,
  trainSpeech,
  TRAINS_PER_ROUND,
  TRAVELLERS,
  type ClockTime,
  type Destination,
  type TrainChallenge,
} from '../../games/station/logic';
import { diagnoseClockMistake } from '../../shared/coach';
import { mulberry32, pick, shuffle } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { speakEnglish } from '../../shared/voice';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import { LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createBlobShadow, createSignSprite, disposeObjectTree, INK_COLOR, toonMat } from '../engine/toonMaterials';
import {
  awardStationReward,
  finishStationRound,
  makeStationSeed,
  renderStationHud,
  type StationContext,
  type WorldGameStation,
} from './stationBase';

const CLOCK_FACE_RADIUS = 1.9;
const HOUR_HAND_LEN = 0.96;
const MINUTE_HAND_LEN = 1.44;

export class TrainStation3D implements WorldGameStation {
  readonly id = 'station' as const;
  readonly title = 'Estación Central';
  readonly emoji = '🚂';
  readonly position: THREE.Vector3;
  readonly interactRadius = 8.0;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group = new THREE.Group();

  private readonly rng = mulberry32(makeStationSeed(0x3077));
  private ctx: StationContext | null = null;
  private active = false;
  private index = 0;
  private shiftDestinations: Destination[] = [];
  private challenge: TrainChallenge = generateTrain(this.rng, 0);
  private traveller: (typeof TRAVELLERS)[number] = TRAVELLERS[0];
  private clock: ClockTime = { hour: 12, minute: 0 };
  private done = false;
  private earned: string[] = [];
  private message: string | null = null;
  private mistakes = 0;

  private readonly clockFacePlane: THREE.Mesh;
  private readonly banner: THREE.Sprite;
  private readonly hourHand = new THREE.Group();
  private readonly minuteHand = new THREE.Group();
  private readonly hourKnob: THREE.Mesh;
  private readonly minuteKnob: THREE.Mesh;
  private dragHand: 'hour' | 'minute' | null = null;
  private readonly clockWorldPlane = new THREE.Plane();
  private readonly tmpClockPos = new THREE.Vector3();
  private readonly tmpClockNormal = new THREE.Vector3();
  private readonly tmpClockQuat = new THREE.Quaternion();
  private readonly tmpPlaneHit = new THREE.Vector3();
  private readonly travellerGroup = new THREE.Group();
  private travellerBadge: THREE.Sprite | null = null;
  private animTime = 0;

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.station;
    this.position = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.position);
    this.cameraPos = new THREE.Vector3(pad.x, pad.height + 5.2, pad.z + 12.5);
    this.cameraLookAt = new THREE.Vector3(pad.x, pad.height + 3.45, pad.z - 0.5);

    // Station platform & shelter
    const platform = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.45, 5.2), toonMat(0xe5e0d4));
    platform.position.set(0, 0.22, 0.4);
    platform.receiveShadow = true;
    this.group.add(platform);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.35, 3.6), toonMat(0x5b3df5));
    roof.position.set(0, 5.45, -0.6);
    roof.castShadow = true;
    this.group.add(roof);
    for (const sx of [-4.6, 4.6]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 5.25, 6), toonMat(0x3f25c4));
      col.position.set(sx, 2.825, -1.6);
      this.group.add(col);
    }

    this.banner = createSignSprite('🚂 Estación Central', {
      bg: '#5b3df5',
      fg: '#ffffff',
      border: '#1f1b3d',
      width: 340,
      height: 80,
      fontSize: 34,
      worldWidth: 4.5,
    });
    this.banner.position.set(0, 6.25, -0.2);
    this.group.add(this.banner);

    // Giant interactive 3D Station Clock (cleanly clear of platform and roof)
    const clockBody = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.15, 0.42, 24), toonMat(0xffd23f));
    clockBody.rotation.x = Math.PI / 2;
    clockBody.position.set(0, 2.95, -0.3);
    clockBody.castShadow = true;
    addInkOutline(clockBody, 1.045);
    this.group.add(clockBody);

    this.clockFacePlane = new THREE.Mesh(
      new THREE.CircleGeometry(CLOCK_FACE_RADIUS, 28),
      new THREE.MeshBasicMaterial({
        map: this.createClockFaceTexture(),
      }),
    );
    this.clockFacePlane.position.set(0, 2.95, -0.07);
    this.group.add(this.clockFacePlane);

    // Minute hand (long, dark ink + sun-yellow grab knob) sits behind the shorter hour hand
    this.minuteHand.position.set(0, 2.95, 0.11);
    const mBar = new THREE.Mesh(new THREE.BoxGeometry(0.13, MINUTE_HAND_LEN, 0.08), toonMat(INK_COLOR));
    mBar.position.y = MINUTE_HAND_LEN * 0.45;
    addInkOutline(mBar, 1.08);
    this.minuteKnob = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), toonMat(0xffd23f));
    this.minuteKnob.position.set(0, MINUTE_HAND_LEN, 0.06);
    addInkOutline(this.minuteKnob, 1.16);
    this.minuteHand.add(mBar, this.minuteKnob);
    this.group.add(this.minuteHand);

    // Hour hand (short, coral-red + coral grab knob) sits cleanly in front so 12:00 overlap is easy to grab
    this.hourHand.position.set(0, 2.95, 0.21);
    const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.19, HOUR_HAND_LEN, 0.09), toonMat(0xff6b6b));
    hBar.position.y = HOUR_HAND_LEN * 0.45;
    addInkOutline(hBar, 1.1);
    this.hourKnob = new THREE.Mesh(new THREE.SphereGeometry(0.185, 12, 10), toonMat(0xff6b6b));
    this.hourKnob.position.set(0, HOUR_HAND_LEN, 0.06);
    addInkOutline(this.hourKnob, 1.16);
    this.hourHand.add(hBar, this.hourKnob);
    this.group.add(this.hourHand);

    const pin = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), toonMat(0xffd23f));
    pin.position.set(0, 2.95, 0.29);
    this.group.add(pin);

    // Traveller on platform
    this.travellerGroup.position.set(-3.4, 0.45, 0.6);
    this.travellerGroup.add(createBlobShadow(0.75));
    const tBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.38, 8, 10), toonMat(0x0e7490));
    tBody.position.y = 0.68;
    addInkOutline(tBody, 1.05);
    this.travellerGroup.add(tBody);
    this.group.add(this.travellerGroup);

    collisions.addCircle(pad.x, pad.z - 0.5, 2.6);
  }

  private createClockFaceTexture(): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#fffaf0';
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size * 0.49, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1f1b3d';
      ctx.lineWidth = 10;
      ctx.stroke();

      for (let i = 0; i < 12; i++) {
        const a = ((i / 12) * Math.PI * 2) - Math.PI / 2;
        const rDot = size * 0.42;
        ctx.fillStyle = i % 3 === 0 ? '#5b3df5' : '#1f1b3d';
        ctx.beginPath();
        ctx.arc(size / 2 + Math.cos(a) * rDot, size / 2 + Math.sin(a) * rDot, i % 3 === 0 ? 10 : 6, 0, Math.PI * 2);
        ctx.fill();

        const num = i === 0 ? 12 : i;
        const rNum = size * 0.34;
        ctx.fillStyle = '#1f1b3d';
        ctx.font = '900 44px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(num), size / 2 + Math.cos(a) * rNum, size / 2 + Math.sin(a) * rNum);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private syncHands(): void {
    const minAngle = -(this.clock.minute / 60) * Math.PI * 2;
    const hrAngle = -(((this.clock.hour % 12) + this.clock.minute / 60) / 12) * Math.PI * 2;
    this.minuteHand.rotation.z = minAngle;
    this.hourHand.rotation.z = hrAngle;
  }

  enter(ctx: StationContext): void {
    this.ctx = ctx;
    this.active = true;
    this.banner.visible = false;
    this.index = 0;
    this.done = false;
    this.earned = [];
    this.shiftDestinations = shuffle(this.rng, DESTINATIONS).slice(0, TRAINS_PER_ROUND);
    ctx.onTrainPark?.();
    this.startTrain();
  }

  exit(): void {
    this.active = false;
    this.banner.visible = true;
    this.dragHand = null;
    this.syncDragHighlight();
    this.ctx?.onTrainResume?.();
    this.ctx = null;
  }

  private startTrain(): void {
    this.challenge = generateTrain(this.rng, this.index, this.shiftDestinations[this.index]);
    this.traveller = pick(this.rng, TRAVELLERS);
    this.clock = pickStartClock(this.challenge);
    this.dragHand = null;
    this.syncDragHighlight();
    this.mistakes = 0;
    this.message = null;
    this.syncHands();

    if (this.travellerBadge) {
      disposeObjectTree(this.travellerBadge);
      this.travellerGroup.remove(this.travellerBadge);
    }
    this.travellerBadge = createSignSprite(this.traveller.emoji, {
      bg: '#ffffff',
      width: 128,
      height: 128,
      shape: 'circle',
      fontSize: 70,
      worldWidth: 1.5,
    });
    this.travellerBadge.position.y = 1.98;
    this.travellerGroup.add(this.travellerBadge);

    speakEnglish(trainSpeech(this.challenge, 'en', this.index), { mode: 'event', role: 'event' });
    this.renderHud();
  }

  private adjust(deltaMin: number): void {
    this.clock = stepClock(this.clock, deltaMin);
    this.syncHands();
    playSfx('tick');
    this.message = null;
    this.renderHud();
  }

  private dispatch(): void {
    if (this.done || !this.ctx) return;
    const err = checkClock(this.challenge.target, this.clock, this.rng);
    if (!err) {
      playSfx('levelUp');
      this.ctx.onTrainDispatch?.();
      const stamp = this.challenge.destination.emoji;
      this.earned.push(stamp);
      awardStationReward(this.ctx, (p) => {
        p.station.dispatched += 1;
        if (!p.station.stamps.includes(stamp)) p.station.stamps.push(stamp);
      });
      this.index += 1;
      if (this.index >= TRAINS_PER_ROUND) {
        this.done = true;
        this.dragHand = null;
        this.syncDragHighlight();
        finishStationRound(this.ctx);
      } else {
        this.startTrain();
        this.message = `🚂 ¡En punto! Próximo tren a ${this.challenge.destination.name.es}.`;
      }
    } else {
      this.mistakes += 1;
      playSfx('oops');
      const advice = diagnoseClockMistake(this.challenge, this.clock);
      this.message = err.es;
      speakEnglish(this.mistakes >= 2 && advice ? advice.hint : err.en, { mode: 'event', role: 'event' });
    }
    this.renderHud();
  }

  private syncDragHighlight(): void {
    this.hourKnob.scale.setScalar(this.dragHand === 'hour' ? 1.32 : 1);
    this.minuteKnob.scale.setScalar(this.dragHand === 'minute' ? 1.32 : 1);
  }

  /** Intersects the infinite clock-face plane so dragging keeps tracking smoothly even outside the rim. */
  private clockLocalFromRay(raycaster: THREE.Raycaster): THREE.Vector3 | null {
    this.clockFacePlane.updateWorldMatrix(true, false);
    this.clockFacePlane.getWorldPosition(this.tmpClockPos);
    this.clockFacePlane.getWorldQuaternion(this.tmpClockQuat);
    this.tmpClockNormal.set(0, 0, 1).applyQuaternion(this.tmpClockQuat).normalize();
    this.clockWorldPlane.setFromNormalAndCoplanarPoint(this.tmpClockNormal, this.tmpClockPos);
    if (!raycaster.ray.intersectPlane(this.clockWorldPlane, this.tmpPlaneHit)) return null;
    return this.clockFacePlane.worldToLocal(this.tmpPlaneHit.clone());
  }

  onPointerDrag(raycaster: THREE.Raycaster, phase: 'start' | 'move' | 'end' | 'cancel'): boolean {
    if (!this.active || this.done) return false;
    if (phase === 'end' || phase === 'cancel') {
      const wasDragging = this.dragHand !== null;
      this.dragHand = null;
      this.syncDragHighlight();
      return wasDragging;
    }
    if (phase === 'start') {
      const local = this.clockLocalFromRay(raycaster);
      if (!local) return false;
      const distFromCenter = Math.hypot(local.x, local.y);
      // Ignore taps right on the center pin; allow generous margin past outer rim for iPad touches
      if (distFromCenter < 0.18 || distFromCenter > CLOCK_FACE_RADIUS + 0.45) return false;

      const picked = pickClockHand(local.x, -local.y, this.clock, HOUR_HAND_LEN, MINUTE_HAND_LEN);
      this.dragHand = picked.hand;
      this.syncDragHighlight();

      // If tapping empty dial far from the hand, snap immediately; if grabbing near the hand, wait for drag motion
      if (!picked.nearHand) {
        const ang = pointerToClockAngle(local.x, -local.y);
        const next = this.dragHand === 'hour'
          ? dragHourHand(this.clock, ang)
          : dragMinuteHand(this.clock, ang);
        if (!sameTime(next, this.clock)) {
          this.clock = next;
          this.syncHands();
          playSfx('tick');
          this.message = null;
          this.renderHud();
        }
      }
      return true;
    }
    if (!this.dragHand) return false;
    const local = this.clockLocalFromRay(raycaster);
    if (!local || Math.hypot(local.x, local.y) < 0.18) return true;
    const ang = pointerToClockAngle(local.x, -local.y);
    const next = this.dragHand === 'hour'
      ? dragHourHand(this.clock, ang)
      : dragMinuteHand(this.clock, ang);
    if (!sameTime(next, this.clock)) {
      this.clock = next;
      this.syncHands();
      playSfx('tick');
      this.message = null;
      this.renderHud();
    }
    return true;
  }

  onPointerMove(raycaster: THREE.Raycaster): string | null {
    if (!this.active || this.done) return null;
    const local = this.clockLocalFromRay(raycaster);
    if (!local) return null;
    const dist = Math.hypot(local.x, local.y);
    if (dist < 0.18 || dist > CLOCK_FACE_RADIUS + 0.45) return null;
    const picked = pickClockHand(local.x, -local.y, this.clock, HOUR_HAND_LEN, MINUTE_HAND_LEN);
    return picked.hand === 'hour'
      ? '🔴 Arrastra la aguja roja (horas)'
      : '🟡 Arrastra la aguja larga (minutos)';
  }

  private renderHud(): void {
    if (!this.ctx || !this.active) return;
    const ctx = this.ctx;
    if (this.done) {
      renderStationHud(ctx.hudRoot, {
        title: '🚂 Estación Central',
        noun: 'Tren',
        stationId: this.id,
        earned: this.earned,
        index: TRAINS_PER_ROUND,
        total: TRAINS_PER_ROUND,
        onExit: () => ctx.exitStation(),
        endCard: {
          title: '🎫 ¡Turno de estación completo!',
          art: h('p', { class: 'big-emoji' }, this.earned.join(' ')),
          body: `¡Despachaste ${TRAINS_PER_ROUND} trenes justo a tiempo!`,
          againLabel: 'Otro turno',
          againVoice: 'Another shift',
          onAgain: () => {
            this.index = 0;
            this.done = false;
            this.earned = [];
            this.shiftDestinations = shuffle(this.rng, DESTINATIONS).slice(0, TRAINS_PER_ROUND);
            this.startTrain();
          },
          onBreakChange: () => this.renderHud(),
        },
      });
      return;
    }

    const shown = `${this.clock.hour}:${String(this.clock.minute).padStart(2, '0')}`;
    renderStationHud(ctx.hudRoot, {
      title: '🚂 Estación Central',
      noun: 'Tren',
      stationId: this.id,
      earned: this.earned,
      index: this.index,
      total: TRAINS_PER_ROUND,
      bubble: {
        emoji: this.traveller.emoji,
        name: this.traveller.name.es,
        englishName: this.traveller.name.en,
        text: trainSpeech(this.challenge, 'es', this.index),
        englishText: trainSpeech(this.challenge, 'en', this.index),
        extra: h('p', { class: 'st-hud__chip' }, `🕒 Reloj: ${shown} · ${timeText(this.clock, 'es')}`),
      },
      message: this.message,
      actions: [
        Button('-60 min', { variant: 'ghost', onClick: () => this.adjust(-60) }),
        Button('-15 min', { variant: 'ghost', onClick: () => this.adjust(-15) }),
        Button('-5 min', { variant: 'ghost', onClick: () => this.adjust(-5) }),
        Button('+5 min', { variant: 'ghost', onClick: () => this.adjust(5) }),
        Button('+15 min', { variant: 'ghost', onClick: () => this.adjust(15) }),
        Button('+60 min', { variant: 'ghost', onClick: () => this.adjust(60) }),
        Button('🚂 ¡Salida!', { variant: 'primary', large: true, onClick: () => this.dispatch() }),
      ],
      onExit: () => ctx.exitStation(),
    });
  }

  update(dt: number): void {
    this.animTime += dt;
    this.travellerGroup.position.y = 0.45 + Math.abs(Math.sin(this.animTime * 2.8)) * 0.06;
  }
}
