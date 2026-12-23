import * as THREE from 'three';
import {
  basketMatches,
  basketMistake,
  changeFeedback,
  checkChange,
  COINS,
  CUSTOMERS,
  CUSTOMERS_PER_DAY,
  generateOrder,
  orderSpeech,
  paySpeech,
  PRODUCTS,
  sumCoins,
  type Basket,
  type Customer,
  type Order,
} from '../../games/market/logic';
import { diagnoseBasketMistake, diagnoseChangeMistake } from '../../shared/coach';
import { mulberry32, pick } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { speakEnglish } from '../../shared/voice';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import { LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createBlobShadow, createCanvasBadgeTexture, createSignSprite, disposeObjectTree, toonMat } from '../engine/toonMaterials';
import {
  awardStationReward,
  clearGroup,
  finishStationRound,
  makeStationSeed,
  markShared,
  pickUserData,
  renderStationHud,
  type StationContext,
  type WorldGameStation,
} from './stationBase';

interface FlyingProp {
  mesh: THREE.Object3D;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  done: () => void;
}

export class MarketStation3D implements WorldGameStation {
  readonly id = 'market' as const;
  readonly title = 'Mercado del Sol';
  readonly emoji = '🛒';
  readonly position: THREE.Vector3;
  readonly interactRadius = 7.5;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group = new THREE.Group();

  private readonly rng = mulberry32(makeStationSeed(0x1157));
  private readonly sharedCoinGeo = markShared(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 12));
  private readonly sharedCoinMat = markShared(toonMat(0xffd23f));
  private ctx: StationContext | null = null;
  private active = false;
  private phase: 'bag' | 'change' | 'done' = 'bag';
  private index = 0;
  private order: Order = generateOrder(this.rng, 0);
  private customer: Customer = CUSTOMERS[0];
  private basket: Basket = {};
  private coins: number[] = [];
  private earned: string[] = [];
  private message: string | null = null;
  private mistakes = 0;

  private readonly crateMeshes = new Map<string, THREE.Object3D>();
  private readonly coinMeshes = new Map<number, THREE.Object3D>();
  private readonly basketGroup = new THREE.Group();
  private readonly banner: THREE.Sprite;
  private readonly counterCoinsGroup = new THREE.Group();
  private readonly customerGroup = new THREE.Group();
  private customerLabel: THREE.Sprite | null = null;
  private readonly flyingProps: FlyingProp[] = [];
  private animTime = 0;

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.market;
    this.position = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.position);

    this.cameraPos = new THREE.Vector3(pad.x, pad.height + 5.2, pad.z + 12.6);
    this.cameraLookAt = new THREE.Vector3(pad.x, pad.height + 2.45, pad.z - 0.2);

    // Wooden stall base & counter
    const counter = new THREE.Mesh(new THREE.BoxGeometry(8.8, 1.3, 2.2), toonMat(0xc98e4c));
    counter.position.set(0, 0.65, 0);
    counter.castShadow = true;
    counter.receiveShadow = true;
    addInkOutline(counter, 1.025);
    this.group.add(counter);

    const topBoard = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.2, 2.6), toonMat(0xfde7b0));
    topBoard.position.set(0, 1.36, 0);
    topBoard.receiveShadow = true;
    this.group.add(topBoard);

    // Stall poles & striped awning
    for (const sx of [-4.2, 4.2]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 4.3, 6), toonMat(0x8d5b34));
      pole.position.set(sx, 2.15, -0.85);
      pole.castShadow = true;
      this.group.add(pole);
    }
    const stripeCount = 7;
    const stripeW = 9.6 / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(stripeW, 0.22, 3.6),
        toonMat(i % 2 === 0 ? 0xff6b6b : 0xfffaf0),
      );
      stripe.position.set(-4.8 + stripeW * (i + 0.5), 4.25, 0.2);
      stripe.rotation.x = 0.26;
      stripe.castShadow = true;
      this.group.add(stripe);
    }

    this.banner = createSignSprite('🛒 Mercado del Sol', {
      bg: '#ffd23f',
      fg: '#1f1b3d',
      width: 340,
      height: 80,
      fontSize: 38,
      worldWidth: 4.5,
    });
    this.banner.position.set(0, 5.2, 0.4);
    this.group.add(this.banner);

    // 8 Interactive Product Crates laid along front shelf
    PRODUCTS.forEach((p, idx) => {
      const row = idx < 4 ? 0 : 1;
      const col = idx % 4;
      const cx = -3.15 + col * 2.1;
      const cz = row === 0 ? 2.2 : 0.9;
      const cy = row === 0 ? 0 : 1.48;

      const crate = new THREE.Group();
      crate.position.set(cx, cy, cz);
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.65, 1.05), toonMat(0x9a6539));
      box.position.y = 0.32;
      box.castShadow = true;
      crate.add(box);

      const badge = new THREE.Sprite(new THREE.SpriteMaterial({
        map: createCanvasBadgeTexture(`${p.emoji} ${p.price}`, {
          bg: '#ffffff',
          fg: '#1f1b3d',
          width: 180,
          height: 84,
          fontSize: 42,
        }),
        transparent: true,
      }));
      badge.scale.set(1.25, 0.58, 1);
      badge.position.set(0, 0.98, 0.05);
      crate.add(badge);
      crate.userData.productId = p.id;
      this.crateMeshes.set(p.id, crate);
      this.group.add(crate);
    });

    // Woven basket cleanly on top of the counter, clear of crates
    const bMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.52, 0.64, 10), toonMat(0xd99b43));
    bMesh.position.set(-3.75, 1.78, -0.35);
    bMesh.castShadow = true;
    addInkOutline(bMesh, 1.05);
    this.group.add(bMesh);
    this.basketGroup.position.set(-3.75, 2.12, -0.35);
    this.group.add(this.basketGroup);

    // 5 Interactive Coin Stacks (visible during change phase)
    COINS.forEach((value, idx) => {
      const c = new THREE.Group();
      c.position.set(-2.6 + idx * 1.3, 1.52, 0.85);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.16, 14), toonMat(0xffd23f));
      disc.castShadow = true;
      addInkOutline(disc, 1.06);
      const lbl = new THREE.Sprite(new THREE.SpriteMaterial({
        map: createCanvasBadgeTexture(String(value), {
          bg: '#ffd23f',
          fg: '#1f1b3d',
          width: 128,
          height: 128,
          shape: 'circle',
          fontSize: 56,
        }),
        transparent: true,
      }));
      lbl.scale.set(0.85, 0.85, 1);
      lbl.position.y = 0.55;
      c.add(disc, lbl);
      c.visible = false;
      c.userData.coinValue = value;
      this.coinMeshes.set(value, c);
      this.group.add(c);
    });

    this.counterCoinsGroup.position.set(2.4, 1.55, -0.3);
    this.group.add(this.counterCoinsGroup);

    // Customer standing behind counter with face clearly visible above top-row crates
    this.customerGroup.position.set(0, 0, -2.2);
    this.customerGroup.add(createBlobShadow(0.85));
    const cBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 0.7, 8, 12), toonMat(0x5b3df5));
    cBody.position.y = 1.18;
    cBody.castShadow = true;
    addInkOutline(cBody, 1.04);
    const cHead = new THREE.Mesh(new THREE.SphereGeometry(0.52, 12, 10), toonMat(0xffe0c4));
    cHead.position.y = 2.22;
    cHead.castShadow = true;
    addInkOutline(cHead, 1.04);
    this.customerGroup.add(cBody, cHead);
    this.group.add(this.customerGroup);

    collisions.addCircle(pad.x, pad.z, 3.6);
  }

  enter(ctx: StationContext): void {
    this.ctx = ctx;
    this.active = true;
    this.banner.visible = false;
    this.earned = [];
    this.index = 0;
    this.startOrder();
  }

  exit(): void {
    this.active = false;
    this.banner.visible = true;
    this.ctx = null;
    while (this.flyingProps.length > 0) {
      const fp = this.flyingProps.pop()!;
      this.group.remove(fp.mesh);
      disposeObjectTree(fp.mesh);
    }
    for (const c of this.coinMeshes.values()) c.visible = false;
    for (const crate of this.crateMeshes.values()) crate.visible = true;
    clearGroup(this.basketGroup);
    clearGroup(this.counterCoinsGroup);
  }

  private startOrder(): void {
    this.phase = 'bag';
    this.order = generateOrder(this.rng, this.index);
    this.customer = pick(this.rng, CUSTOMERS);
    this.basket = {};
    this.coins = [];
    this.message = null;
    this.mistakes = 0;

    if (this.customerLabel) {
      disposeObjectTree(this.customerLabel);
      this.customerGroup.remove(this.customerLabel);
    }
    this.customerLabel = createSignSprite(this.customer.emoji, {
      bg: '#fffaf0',
      width: 128,
      height: 128,
      shape: 'circle',
      fontSize: 72,
      worldWidth: 1.5,
    });
    this.customerLabel.position.y = 3.05;
    this.customerGroup.add(this.customerLabel);

    while (this.flyingProps.length > 0) {
      const fp = this.flyingProps.pop()!;
      this.group.remove(fp.mesh);
      disposeObjectTree(fp.mesh);
    }
    clearGroup(this.basketGroup);
    clearGroup(this.counterCoinsGroup);
    for (const crate of this.crateMeshes.values()) crate.visible = true;
    for (const coin of this.coinMeshes.values()) coin.visible = false;

    speakEnglish(orderSpeech(this.order, 'en', this.customer), { mode: 'event', role: 'event' });
    this.renderHud();
  }

  private addProduct(productId: string): void {
    if (this.phase !== 'bag') return;
    const p = PRODUCTS.find((x) => x.id === productId);
    if (!p) return;
    this.basket[p.id] = (this.basket[p.id] ?? 0) + 1;
    playSfx('pop');
    speakEnglish(p.en.one, { mode: 'click' });

    const crate = this.crateMeshes.get(p.id);
    const token = new THREE.Sprite(new THREE.SpriteMaterial({
      map: createCanvasBadgeTexture(p.emoji, { bg: '#ffffff', width: 96, height: 96, shape: 'circle', fontSize: 54 }),
      transparent: true,
    }));
    token.scale.set(0.75, 0.75, 1);
    const from = crate ? crate.position.clone().add(new THREE.Vector3(0, 1.0, 0)) : new THREE.Vector3(0, 2, 1);
    const count = Object.values(this.basket).reduce((s, n) => s + n, 0);
    const to = new THREE.Vector3(
      this.basketGroup.position.x + ((count % 3) - 1) * 0.34,
      this.basketGroup.position.y + 0.1 + Math.floor(count / 3) * 0.25,
      this.basketGroup.position.z + (Math.random() - 0.5) * 0.28,
    );
    this.group.add(token);
    this.flyingProps.push({
      mesh: token,
      from,
      to,
      t: 0,
      done: () => {
        this.group.remove(token);
        token.position.sub(this.basketGroup.position);
        this.basketGroup.add(token);
      },
    });
    this.message = null;
    this.renderHud();
  }

  private clearBasket(): void {
    this.basket = {};
    while (this.flyingProps.length > 0) {
      const fp = this.flyingProps.pop()!;
      this.group.remove(fp.mesh);
      disposeObjectTree(fp.mesh);
    }
    clearGroup(this.basketGroup);
    playSfx('remove');
    this.message = null;
    this.renderHud();
  }

  private submitBag(): void {
    if (this.phase !== 'bag') return;
    if (basketMatches(this.order, this.basket)) {
      playSfx('surprise');
      this.phase = 'change';
      this.mistakes = 0;
      this.message = null;
      for (const crate of this.crateMeshes.values()) crate.visible = false;
      for (const coin of this.coinMeshes.values()) coin.visible = true;
      speakEnglish(paySpeech(this.order, 'en', this.index), { mode: 'event', role: 'event' });
    } else {
      this.mistakes += 1;
      playSfx('oops');
      const fb = basketMistake(this.order, this.basket, this.rng);
      const advice = diagnoseBasketMistake(this.order, this.basket);
      this.message = this.mistakes >= 2 ? `${fb.es} 💡` : fb.es;
      speakEnglish(this.mistakes >= 2 ? advice.hint : fb.en, { mode: 'event', role: 'event' });
    }
    this.renderHud();
  }

  private addCoin(value: number): void {
    if (this.phase !== 'change') return;
    this.coins.push(value);
    playSfx('coin');
    speakEnglish(`${value}`, { mode: 'click' });
    const disc = new THREE.Mesh(this.sharedCoinGeo, this.sharedCoinMat);
    disc.position.set((this.coins.length % 4) * 0.4 - 0.6, Math.floor(this.coins.length / 4) * 0.1, 0);
    this.counterCoinsGroup.add(disc);
    this.message = null;
    this.renderHud();
  }

  private undoCoin(): void {
    if (this.phase !== 'change' || this.coins.length === 0) return;
    this.coins.pop();
    if (this.counterCoinsGroup.children.length > 0) {
      this.counterCoinsGroup.remove(this.counterCoinsGroup.children[this.counterCoinsGroup.children.length - 1]);
    }
    playSfx('remove');
    this.renderHud();
  }

  private submitChange(): void {
    if (this.phase !== 'change' || !this.ctx) return;
    const res = checkChange(this.order, this.coins);
    if (res === 'exact') {
      playSfx('levelUp');
      const sticker = this.order.lines[0].product.emoji;
      this.earned.push(sticker);
      awardStationReward(this.ctx, (p) => {
        p.market.served += 1;
        if (!p.market.stickers.includes(sticker)) p.market.stickers.push(sticker);
      });
      this.index += 1;
      if (this.index >= CUSTOMERS_PER_DAY) {
        this.phase = 'done';
        finishStationRound(this.ctx);
      } else {
        this.startOrder();
        this.message = '🎉 ¡Cambio exacto! Siguiente cliente.';
      }
    } else {
      this.mistakes += 1;
      playSfx('oops');
      const fb = changeFeedback(res, this.rng);
      const advice = diagnoseChangeMistake(this.order, this.coins);
      this.message = fb.es;
      speakEnglish(this.mistakes >= 2 && advice ? advice.hint : fb.en, { mode: 'event', role: 'event' });
    }
    this.renderHud();
  }

  private renderHud(): void {
    if (!this.ctx || !this.active) return;
    const ctx = this.ctx;
    if (this.phase === 'done') {
      renderStationHud(ctx.hudRoot, {
        title: '🛒 Mercado del Sol',
        noun: 'Cliente',
        stationId: this.id,
        earned: this.earned,
        index: CUSTOMERS_PER_DAY,
        total: CUSTOMERS_PER_DAY,
        onExit: () => ctx.exitStation(),
        endCard: {
          title: '🎉 ¡Gran día de mercado!',
          art: h('p', { class: 'big-emoji' }, this.earned.join(' ')),
          body: `Atendiste a ${CUSTOMERS_PER_DAY} clientes felices y ganaste nuevas pegatinas.`,
          againLabel: 'Otro día de mercado',
          againVoice: 'Another market day',
          onAgain: () => {
            this.earned = [];
            this.index = 0;
            this.startOrder();
          },
          onBreakChange: () => this.renderHud(),
        },
      });
      return;
    }

    const basketSummary = Object.entries(this.basket)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => `${PRODUCTS.find((p) => p.id === id)?.emoji ?? ''}${n}`)
      .join(' ');

    renderStationHud(ctx.hudRoot, {
      title: '🛒 Mercado del Sol',
      noun: 'Cliente',
      stationId: this.id,
      earned: this.earned,
      index: this.index,
      total: CUSTOMERS_PER_DAY,
      bubble: this.phase === 'bag'
        ? {
            emoji: this.customer.emoji,
            name: this.customer.name.es,
            englishName: this.customer.name.en,
            text: orderSpeech(this.order, 'es', this.customer),
            englishText: orderSpeech(this.order, 'en', this.customer),
            extra: h('p', { class: 'st-hud__chip' }, basketSummary ? `Bolsa: ${basketSummary}` : 'Haz clic en las cajas 3D para llenar la bolsa'),
          }
        : {
            emoji: this.customer.emoji,
            name: this.customer.name.es,
            englishName: this.customer.name.en,
            text: paySpeech(this.order, 'es', this.index),
            englishText: paySpeech(this.order, 'en', this.index),
            extra: h('p', { class: 'st-hud__chip' }, `Cambio puesto: ${sumCoins(this.coins)} monedas`),
          },
      message: this.message,
      actions: this.phase === 'bag'
        ? [
            Button('🗑️ Vaciar', { variant: 'ghost', onClick: () => this.clearBasket() }),
            Button('✅ ¡Listo!', { variant: 'primary', large: true, onClick: () => this.submitBag() }),
          ]
        : [
            ...COINS.map((v) => Button(`+${v}🪙`, { variant: 'ghost', onClick: () => this.addCoin(v) })),
            Button('↩️ Quitar', { variant: 'ghost', onClick: () => this.undoCoin() }),
            Button('💰 Dar cambio', { variant: 'primary', large: true, onClick: () => this.submitChange() }),
          ],
      onExit: () => ctx.exitStation(),
    });
  }

  onPointerMove(raycaster: THREE.Raycaster): string | null {
    if (this.phase === 'bag') {
      const hits = raycaster.intersectObjects([...this.crateMeshes.values()], true);
      if (hits.length > 0) {
        const productId = pickUserData<string>(hits[0].object, 'productId');
        const p = PRODUCTS.find((x) => x.id === productId);
        if (p) return `${p.emoji} ${p.es.one} (${p.price}🪙)`;
      }
    } else if (this.phase === 'change') {
      const hits = raycaster.intersectObjects([...this.coinMeshes.values()], true);
      if (hits.length > 0) {
        const coinValue = pickUserData<number>(hits[0].object, 'coinValue');
        if (coinValue !== undefined) return `🪙 +${coinValue}`;
      }
    }
    return null;
  }

  onPointerClick(raycaster: THREE.Raycaster): boolean {
    if (this.phase === 'bag') {
      const hits = raycaster.intersectObjects([...this.crateMeshes.values()], true);
      if (hits.length > 0) {
        const productId = pickUserData<string>(hits[0].object, 'productId');
        if (productId) {
          this.addProduct(productId);
          return true;
        }
      }
    } else if (this.phase === 'change') {
      const hits = raycaster.intersectObjects([...this.coinMeshes.values()], true);
      if (hits.length > 0) {
        const coinValue = pickUserData<number>(hits[0].object, 'coinValue');
        if (coinValue !== undefined) {
          this.addCoin(coinValue);
          return true;
        }
      }
    }
    return false;
  }

  update(dt: number): void {
    this.animTime += dt;
    this.customerGroup.position.y = Math.abs(Math.sin(this.animTime * 2.5)) * 0.08;
    for (let i = this.flyingProps.length - 1; i >= 0; i--) {
      const fp = this.flyingProps[i];
      fp.t += dt * 3.8;
      if (fp.t >= 1) {
        fp.done();
        this.flyingProps.splice(i, 1);
      } else {
        fp.mesh.position.lerpVectors(fp.from, fp.to, fp.t);
        fp.mesh.position.y += Math.sin(fp.t * Math.PI) * 1.4;
      }
    }
  }
}
