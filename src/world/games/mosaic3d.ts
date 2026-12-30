import * as THREE from 'three';
import {
  anchorOriginForCell,
  canPlacePieceAtCell,
  cellKey,
  generateMosaic,
  getPlacedCells,
  isMosaicSolved,
  MOSAIC_BADGES,
  MOSAIC_LENGTH,
  mosaicMistake,
  nextRotation,
  pieceAtCell,
  placePieceAtCell,
  removePiece,
  rotateCells,
  type GridCell,
  type MosaicPlacement,
  type MosaicPuzzle,
  type Rotation,
} from '../../games/mosaic/logic';
import { diagnoseMosaicMistake } from '../../shared/coach';
import { mulberry32, shuffle } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { speakEnglish } from '../../shared/voice';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import { LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createSignSprite, INK_COLOR, toonMat } from '../engine/toonMaterials';
import {
  awardStationReward,
  clearGroup,
  finishStationRound,
  makeStationSeed,
  pickUserData,
  renderStationHud,
  type StationContext,
  type WorldGameStation,
} from './stationBase';

const TILE_STEP = 1.04;

export class MosaicStation3D implements WorldGameStation {
  readonly id = 'mosaic' as const;
  readonly title = 'Patio de Mosaicos';
  readonly emoji = '🧩';
  readonly position: THREE.Vector3;
  readonly interactRadius = 8.8;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group = new THREE.Group();

  private readonly rng = mulberry32(makeStationSeed(0x9f21));
  private ctx: StationContext | null = null;
  private active = false;
  private index = 0;
  private roundBadges: string[] = [];
  private puzzle: MosaicPuzzle = generateMosaic(this.rng, 0);
  private placements: MosaicPlacement[] = [];
  private selectedPieceId: string | null = null;
  private rotation: Rotation = 0;
  private hoverCell: GridCell | null = null;
  private done = false;
  private earned: string[] = [];
  private message: string | null = null;

  private readonly banner: THREE.Sprite;
  private readonly tableGroup = new THREE.Group();
  private readonly socketsGroup = new THREE.Group();
  private readonly placedGroup = new THREE.Group();
  private readonly ghostGroup = new THREE.Group();
  private readonly trayGroup = new THREE.Group();
  private readonly turtleGroup = new THREE.Group();
  private celebrateTimer = 0;

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.mosaic;
    this.position = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.position);
    this.cameraPos = new THREE.Vector3(pad.x, pad.height + 7.2, pad.z + 12.2);
    this.cameraLookAt = new THREE.Vector3(pad.x, pad.height + 2.25, pad.z - 0.1);

    // Sunlit Mediterranean stone courtyard terrace (wide enough for 5-piece tile tray)
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(6.3, 6.7, 0.36, 16), toonMat(0xf6dfa8));
    floor.position.set(0, 0.18, -0.2);
    floor.receiveShadow = true;
    addInkOutline(floor, 1.02);
    this.group.add(floor);

    // Terracotta pergola columns & sunny trellis behind the mosaic table
    for (const side of [-4.2, 4.2]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 4.4, 10), toonMat(0xfffaf0));
      col.position.set(side, 2.3, -2.8);
      col.castShadow = true;
      addInkOutline(col, 1.05);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.28, 0.85), toonMat(0xd97742));
      cap.position.set(side, 4.55, -2.8);
      this.group.add(col, cap);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.38, 0.72), toonMat(0xd97742));
    lintel.position.set(0, 4.82, -2.8);
    lintel.castShadow = true;
    addInkOutline(lintel, 1.03);
    this.group.add(lintel);

    this.banner = createSignSprite('🧩 Patio de Mosaicos', {
      bg: '#ffefe9',
      fg: '#9a3412',
      border: '#1f1b3d',
      width: 340,
      height: 80,
      fontSize: 34,
      worldWidth: 4.5,
    });
    this.banner.position.set(0, 5.75, -2.6);
    this.group.add(this.banner);

    // Gently angled artisan stone table so the whole mosaic grid reads clearly!
    this.tableGroup.position.set(0, 1.65, -0.65);
    this.tableGroup.rotation.x = 0.42;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.34, 5.3), toonMat(0xd97742));
    slab.castShadow = true;
    slab.receiveShadow = true;
    addInkOutline(slab, 1.03);
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.45, 1.5, 10), toonMat(0xede4d3));
    pedestal.position.set(0, -0.9, 0);
    pedestal.rotation.x = -0.42;
    this.tableGroup.add(slab, pedestal, this.socketsGroup, this.placedGroup, this.ghostGroup);
    this.group.add(this.tableGroup);

    // Interactive ceramic tile tray in front of the table
    this.trayGroup.position.set(0, 0.52, 2.75);
    this.group.add(this.trayGroup);

    // Sculpted 3D Artisan Turtle "Gala"
    this.buildTurtle();
    this.turtleGroup.position.set(-4.1, 0.36, 0.45);
    this.turtleGroup.rotation.y = 0.65;
    this.group.add(this.turtleGroup);

    collisions.addCircle(pad.x, pad.z - 0.7, 2.8);
  }

  private buildTurtle(): void {
    const shellMat = toonMat(0x2f9e44);
    const skinMat = toonMat(0x69db7c);
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.75, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), shellMat);
    shell.scale.set(1.05, 0.85, 1.2);
    shell.position.y = 0.52;
    shell.castShadow = true;
    addInkOutline(shell, 1.05);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.1, 6, 14), toonMat(0xffd23f));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.5;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), skinMat);
    head.position.set(0, 0.86, 0.92);
    head.castShadow = true;
    addInkOutline(head, 1.06);
    const beret = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), toonMat(0xff6b6b));
    beret.scale.set(1.1, 0.38, 1.0);
    beret.position.set(0, 1.2, 0.9);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 6), toonMat(INK_COLOR));
      eye.position.set(side * 0.14, 0.92, 1.22);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.38, 8), skinMat);
      foot.position.set(side * 0.48, 0.2, 0.35);
      const backFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.38, 8), skinMat);
      backFoot.position.set(side * 0.48, 0.2, -0.45);
      this.turtleGroup.add(eye, foot, backFoot);
    }
    this.turtleGroup.add(shell, rim, head, beret);
  }

  private cellToTablePos(x: number, y: number): THREE.Vector3 {
    return new THREE.Vector3(
      (x - (this.puzzle.width - 1) / 2) * TILE_STEP,
      0.24,
      (y - (this.puzzle.height - 1) / 2) * TILE_STEP,
    );
  }

  enter(ctx: StationContext): void {
    this.ctx = ctx;
    this.active = true;
    this.banner.visible = false;
    this.index = 0;
    this.done = false;
    this.earned = [];
    this.roundBadges = shuffle(this.rng, MOSAIC_BADGES).slice(0, MOSAIC_LENGTH);
    this.startPuzzle();
  }

  exit(): void {
    this.active = false;
    this.banner.visible = true;
    this.hoverCell = null;
    this.celebrateTimer = 0;
    clearGroup(this.ghostGroup);
    this.ctx = null;
  }

  private pickNextUnplaced(): void {
    const placedIds = new Set(this.placements.map((p) => p.pieceId));
    const next = this.puzzle.pieces.find((p) => !placedIds.has(p.id));
    this.selectedPieceId = next?.id ?? null;
    this.rotation = 0;
  }

  private startPuzzle(initialMessage: string | null = null): void {
    this.puzzle = generateMosaic(this.rng, this.index);
    this.placements = [];
    this.selectedPieceId = this.puzzle.pieces[0]?.id ?? null;
    this.rotation = 0;
    this.hoverCell = null;
    this.message = initialMessage;
    this.rebuildBoard();
    this.rebuildTray();
    speakEnglish(this.puzzle.instruction.en, { mode: 'event', role: 'event' });
    this.renderHud();
  }

  private rebuildBoard(): void {
    clearGroup(this.socketsGroup);
    clearGroup(this.placedGroup);
    this.rebuildGhost();

    // Cream recessed blueprint sockets
    for (const c of this.puzzle.blueprint) {
      const pos = this.cellToTablePos(c.x, c.y);
      const sock = new THREE.Mesh(
        new THREE.BoxGeometry(0.94, 0.14, 0.94),
        toonMat(0xfffaf0),
      );
      sock.position.copy(pos);
      sock.receiveShadow = true;
      sock.userData.boardCell = { x: c.x, y: c.y };
      this.socketsGroup.add(sock);
    }

    // Placed glazed 3D ceramic tiles
    for (const pl of this.placements) {
      const piece = this.puzzle.pieces.find((p) => p.id === pl.pieceId);
      if (!piece) continue;
      const mat = toonMat(piece.colorHex);
      for (const c of getPlacedCells(piece, pl)) {
        const pos = this.cellToTablePos(c.x, c.y);
        const tile = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.28, 0.92), mat);
        tile.position.set(pos.x, pos.y + 0.18, pos.z);
        tile.castShadow = true;
        addInkOutline(tile, 1.045);
        tile.userData.boardCell = { x: c.x, y: c.y };
        this.placedGroup.add(tile);
      }
    }
  }

  private rebuildGhost(): void {
    clearGroup(this.ghostGroup);
    if (!this.hoverCell || !this.selectedPieceId || this.done) return;
    if (pieceAtCell(this.puzzle, this.placements, this.hoverCell.x, this.hoverCell.y) !== null) return;
    const piece = this.puzzle.pieces.find((p) => p.id === this.selectedPieceId);
    if (!piece) return;
    const valid = canPlacePieceAtCell(
      this.puzzle,
      this.placements,
      piece.id,
      this.hoverCell.x,
      this.hoverCell.y,
      this.rotation,
    );
    const origin = anchorOriginForCell(piece, this.hoverCell.x, this.hoverCell.y, this.rotation);
    const mat = new THREE.MeshBasicMaterial({
      color: valid ? 0x2ec4b6 : 0xff6b6b,
      transparent: true,
      opacity: 0.58,
    });
    for (const c of rotateCells(piece.cells, this.rotation)) {
      const gx = origin.x + c.x;
      const gy = origin.y + c.y;
      if (gx < -1 || gx > this.puzzle.width || gy < -1 || gy > this.puzzle.height) continue;
      const pos = this.cellToTablePos(gx, gy);
      const ghost = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.22, 0.92), mat);
      ghost.position.set(pos.x, pos.y + 0.34, pos.z);
      this.ghostGroup.add(ghost);
    }
  }

  private rebuildTray(): void {
    clearGroup(this.trayGroup);
    const placedIds = new Set(this.placements.map((p) => p.pieceId));
    const count = this.puzzle.pieces.length;
    const spacing = count >= 5 ? 1.66 : 2.05;
    const baseWidth = count >= 5 ? 1.42 : 1.55;

    this.puzzle.pieces.forEach((piece, idx) => {
      const isPlaced = placedIds.has(piece.id);
      const isSelected = this.selectedPieceId === piece.id;
      const g = new THREE.Group();
      const x = (idx - (count - 1) / 2) * spacing;
      g.position.set(x, isSelected ? 0.32 : 0, 0);

      const base = new THREE.Mesh(
        new THREE.BoxGeometry(baseWidth, 0.14, 1.35),
        toonMat(isSelected ? 0xffd23f : 0xfffaf0),
      );
      addInkOutline(base, 1.04);
      g.add(base);

      if (!isPlaced) {
        const rot = isSelected ? this.rotation : 0;
        const cells = rotateCells(piece.cells, rot);
        const maxX = Math.max(...cells.map((c) => c.x));
        const maxY = Math.max(...cells.map((c) => c.y));
        const miniStep = 0.34;
        const mat = toonMat(piece.colorHex);
        for (const c of cells) {
          const sq = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.22, 0.3), mat);
          sq.position.set(
            (c.x - maxX / 2) * miniStep,
            0.22,
            (c.y - maxY / 2) * miniStep,
          );
          sq.castShadow = true;
          addInkOutline(sq, 1.08);
          g.add(sq);
        }
        g.userData.trayPieceId = piece.id;
      }

      this.trayGroup.add(g);
    });
  }

  private selectTrayPiece(pieceId: string): void {
    if (this.done) return;
    if (this.placements.some((p) => p.pieceId === pieceId)) return;
    if (this.selectedPieceId === pieceId) {
      this.rotateSelected();
      return;
    }
    this.selectedPieceId = pieceId;
    this.rotation = 0;
    const piece = this.puzzle.pieces.find((p) => p.id === pieceId);
    playSfx('step');
    if (piece) speakEnglish(piece.name.en, { mode: 'click' });
    this.rebuildTray();
    this.rebuildGhost();
    this.renderHud();
  }

  private rotateSelected(): void {
    if (this.done || !this.selectedPieceId) return;
    this.rotation = nextRotation(this.rotation);
    playSfx('tick');
    this.rebuildTray();
    this.rebuildGhost();
    this.renderHud();
  }

  private clickCell(cell: GridCell): void {
    if (this.done || !this.ctx) return;
    const existing = pieceAtCell(this.puzzle, this.placements, cell.x, cell.y);
    if (existing) {
      this.placements = removePiece(this.placements, existing);
      this.selectedPieceId = existing;
      this.rotation = 0;
      playSfx('remove');
      this.message = null;
      this.rebuildBoard();
      this.rebuildTray();
      this.renderHud();
      return;
    }

    if (!this.selectedPieceId) return;
    const nextPlacements = placePieceAtCell(
      this.puzzle,
      this.placements,
      this.selectedPieceId,
      cell.x,
      cell.y,
      this.rotation,
    );
    if (!nextPlacements) {
      playSfx('oops');
      const fb = mosaicMistake(this.rng);
      const advice = diagnoseMosaicMistake(this.puzzle, this.puzzle.pieces.length - this.placements.length);
      this.message = fb.es;
      speakEnglish(advice.hint, { mode: 'event', role: 'event' });
      this.renderHud();
      return;
    }

    this.placements = nextPlacements;
    this.hoverCell = null;
    playSfx('pop');
    this.message = null;

    if (isMosaicSolved(this.puzzle, this.placements)) {
      playSfx('levelUp');
      this.celebrateTimer = 1.25;
      const badge = this.roundBadges[this.index] ?? MOSAIC_BADGES[this.index % MOSAIC_BADGES.length];
      this.earned.push(badge);
      awardStationReward(this.ctx, (p) => {
        p.mosaic.tiled += 1;
        if (!p.mosaic.badges.includes(badge)) p.mosaic.badges.push(badge);
      });
      this.index += 1;
      if (this.index >= MOSAIC_LENGTH) {
        this.done = true;
        this.selectedPieceId = null;
        this.hoverCell = null;
        this.rebuildBoard();
        this.rebuildTray();
        finishStationRound(this.ctx);
        this.renderHud();
      } else {
        const doneTitle = this.puzzle.title.es;
        this.startPuzzle(`🧩 ¡${doneTitle} listo! Ganaste ${badge}.`);
      }
      return;
    }

    this.pickNextUnplaced();
    this.rebuildBoard();
    this.rebuildTray();
    this.renderHud();
  }

  private renderHud(): void {
    if (!this.ctx || !this.active) return;
    const ctx = this.ctx;
    if (this.done) {
      renderStationHud(ctx.hudRoot, {
        stationId: this.id,
        earned: this.earned,
        title: '🧩 Patio de Mosaicos',
        noun: 'Mosaico',
        index: MOSAIC_LENGTH,
        total: MOSAIC_LENGTH,
        onExit: () => ctx.exitStation(),
        endCard: {
          title: '🏛️ ¡Maestría en cerámica!',
          art: h('p', { class: 'big-emoji' }, this.earned.join(' ')),
          body: `¡Encajaste los ${MOSAIC_LENGTH} mosaicos del patio de Gala!`,
          againLabel: 'Crear más mosaicos',
          againVoice: 'Play again',
          onAgain: () => {
            this.index = 0;
            this.done = false;
            this.earned = [];
            this.roundBadges = shuffle(this.rng, MOSAIC_BADGES).slice(0, MOSAIC_LENGTH);
            this.startPuzzle();
          },
          onBreakChange: () => this.renderHud(),
        },
      });
      return;
    }

    const sel = this.puzzle.pieces.find((p) => p.id === this.selectedPieceId);
    const chip = sel
      ? `${this.puzzle.emoji} ${this.puzzle.title.es} · Pieza: ${sel.name.es} (${this.rotation * 90}°)`
      : `${this.puzzle.emoji} ${this.puzzle.title.es}`;
    const placedIds = new Set(this.placements.map((p) => p.pieceId));

    renderStationHud(ctx.hudRoot, {
      stationId: this.id,
      earned: this.earned,
      title: '🧩 Patio de Mosaicos',
      noun: 'Mosaico',
      index: this.index,
      total: MOSAIC_LENGTH,
      bubble: {
        emoji: '🐢',
        name: 'Gala la tortuga artesana',
        englishName: 'Gala the artisan turtle',
        text: this.puzzle.instruction.es,
        englishText: this.puzzle.instruction.en,
        extra: h('p', { class: 'st-hud__chip' }, chip),
      },
      message: this.message,
      actions: [
        ...this.puzzle.pieces.map((p) => Button(p.name.es, {
          variant: this.selectedPieceId === p.id ? 'primary' : 'ghost',
          pressed: this.selectedPieceId === p.id,
          focusKey: `mosaic-piece-${p.id}`,
          disabled: placedIds.has(p.id),
          onClick: () => this.selectTrayPiece(p.id),
        })),
        Button(`🔄 Girar ${this.rotation * 90}° (R)`, {
          variant: 'secondary',
          focusKey: 'mosaic-rotate',
          ariaLabel: `Girar pieza seleccionada, ahora a ${this.rotation * 90} grados`,
          disabled: !this.selectedPieceId,
          onClick: () => this.rotateSelected(),
        }),
        Button('🧹 Limpiar', {
          variant: 'ghost',
          focusKey: 'mosaic-clear',
          disabled: this.placements.length === 0,
          onClick: () => {
            this.placements = [];
            this.message = null;
            this.pickNextUnplaced();
            playSfx('remove');
            this.rebuildBoard();
            this.rebuildTray();
            this.renderHud();
          },
        }),
      ],
      onExit: () => ctx.exitStation(),
    });
  }

  onPointerMove(raycaster: THREE.Raycaster): string | null {
    if (this.done) return null;
    const trayHits = raycaster.intersectObjects(this.trayGroup.children, true);
    if (trayHits.length > 0) {
      const pieceId = pickUserData<string>(trayHits[0].object, 'trayPieceId');
      if (pieceId) {
        if (this.hoverCell) {
          this.hoverCell = null;
          this.rebuildGhost();
        }
        const piece = this.puzzle.pieces.find((p) => p.id === pieceId);
        return piece ? `🧩 ${piece.name.es} (clic para elegir o girar)` : null;
      }
    }

    const boardHits = raycaster.intersectObjects(
      [...this.socketsGroup.children, ...this.placedGroup.children],
      true,
    );
    if (boardHits.length > 0) {
      const cell = pickUserData<GridCell>(boardHits[0].object, 'boardCell');
      if (cell) {
        const owner = pieceAtCell(this.puzzle, this.placements, cell.x, cell.y);
        if (owner) {
          if (this.hoverCell) {
            this.hoverCell = null;
            this.rebuildGhost();
          }
          return '↩️ Clic para levantar esta baldosa';
        }
        if (!this.hoverCell || cellKey(this.hoverCell.x, this.hoverCell.y) !== cellKey(cell.x, cell.y)) {
          this.hoverCell = cell;
          this.rebuildGhost();
        }
        return '🧩 Clic para encajar la baldosa';
      }
    }
    if (this.hoverCell) {
      this.hoverCell = null;
      this.rebuildGhost();
    }
    return null;
  }

  onPointerClick(raycaster: THREE.Raycaster): boolean {
    if (this.done) return false;
    const trayHits = raycaster.intersectObjects(this.trayGroup.children, true);
    if (trayHits.length > 0) {
      const pieceId = pickUserData<string>(trayHits[0].object, 'trayPieceId');
      if (pieceId) {
        this.selectTrayPiece(pieceId);
        return true;
      }
    }
    const boardHits = raycaster.intersectObjects(
      [...this.socketsGroup.children, ...this.placedGroup.children],
      true,
    );
    if (boardHits.length > 0) {
      const cell = pickUserData<GridCell>(boardHits[0].object, 'boardCell');
      if (cell) {
        this.clickCell(cell);
        return true;
      }
    }
    return false;
  }

  onKeyDown(e: KeyboardEvent): boolean {
    if (this.done || !this.selectedPieceId) return false;
    if (e.key === 'r' || e.key === 'R') {
      this.rotateSelected();
      return true;
    }
    return false;
  }

  update(dt: number, elapsed: number, reducedMotion = false): void {
    if (this.celebrateTimer > 0) this.celebrateTimer = Math.max(0, this.celebrateTimer - dt);
    if (reducedMotion) {
      this.turtleGroup.position.y = 0.36;
      return;
    }
    const bob = this.celebrateTimer > 0 ? Math.abs(Math.sin(elapsed * 11)) * 0.4 : Math.sin(elapsed * 1.9) * 0.04;
    this.turtleGroup.position.y = 0.36 + bob;
  }
}
