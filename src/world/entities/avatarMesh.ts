import * as THREE from 'three';
import { GEAR_BY_ID, type GearId } from '../../shared/gear';
import {
  CLOTHING_COLORS,
  HAIR_COLORS,
  SKIN_TONES,
  type AvatarConfig,
  type EquippedGear,
  type HairStyle,
} from '../../shared/profile';
import { addInkOutline, createBlobShadow, disposeObjectTree, INK_COLOR, toonMat } from '../engine/toonMaterials';

export type AvatarAnimState = 'idle' | 'walk' | 'jump' | 'celebrate' | 'carry';

function buildHairGroup(style: HairStyle, hairColorHex: string): THREE.Group {
  const g = new THREE.Group();
  const mat = toonMat(hairColorHex);

  // Base cap (sits cleanly above the eyes!)
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.515, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.43), mat);
  cap.position.y = 0.13;
  cap.castShadow = true;
  addInkOutline(cap, 1.04);
  g.add(cap);

  // Back hair shell so rear view stays full without covering face
  const backCap = new THREE.Mesh(new THREE.SphereGeometry(0.505, 14, 10, Math.PI * 0.55, Math.PI * 0.9, Math.PI * 0.28, Math.PI * 0.5), mat);
  backCap.rotation.y = Math.PI / 2;
  g.add(backCap);

  // Cute high fringe above the eyes
  const fringe = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), mat);
  fringe.scale.set(1.55, 0.36, 0.55);
  fringe.position.set(0, 0.31, 0.34);
  g.add(fringe);

  if (style === 'bob') {
    for (const side of [-1, 1]) {
      const sideHair = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.42, 6, 8), mat);
      sideHair.position.set(side * 0.42, -0.08, -0.04);
      g.add(sideHair);
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.52, 0.3), mat);
    back.position.set(0, -0.04, -0.34);
    g.add(back);
  } else if (style === 'long') {
    const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.62, 8, 10), mat);
    back.scale.set(1.1, 1.0, 0.55);
    back.position.set(0, -0.26, -0.28);
    back.castShadow = true;
    g.add(back);
    for (const side of [-1, 1]) {
      const strand = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.55, 6, 8), mat);
      strand.position.set(side * 0.42, -0.2, 0.02);
      g.add(strand);
    }
  } else if (style === 'ponytail') {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.045, 6, 10), toonMat(0xff6b6b));
    band.position.set(0, 0.14, -0.5);
    band.rotation.x = Math.PI * 0.35;
    g.add(band);
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.48, 6, 8), mat);
    tail.position.set(0, -0.06, -0.62);
    tail.rotation.x = 0.55;
    tail.castShadow = true;
    addInkOutline(tail, 1.05);
    g.add(tail);
  } else if (style === 'pigtails') {
    for (const side of [-1, 1]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.04, 6, 8), toonMat(0xffd23f));
      band.position.set(side * 0.49, 0.12, -0.08);
      band.rotation.y = Math.PI / 2;
      g.add(band);
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.21, 8, 8), mat);
      puff.position.set(side * 0.64, 0.08, -0.1);
      puff.castShadow = true;
      g.add(puff);
      const drop = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.25, 6, 8), mat);
      drop.position.set(side * 0.66, -0.14, -0.1);
      g.add(drop);
    }
  } else if (style === 'braids') {
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const bead = new THREE.Mesh(new THREE.SphereGeometry(0.13 - k * 0.015, 8, 8), mat);
        bead.position.set(side * (0.44 + k * 0.04), -0.05 - k * 0.2, -0.08);
        g.add(bead);
      }
      const tie = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), toonMat(0xff6b6b));
      tie.position.set(side * 0.54, -0.58, -0.08);
      g.add(tie);
    }
  } else if (style === 'curly') {
    const offsets: [number, number, number][] = [
      [0, 0.48, 0],
      [-0.36, 0.36, 0.1],
      [0.36, 0.36, 0.1],
      [-0.42, 0.16, -0.14],
      [0.42, 0.16, -0.14],
      [-0.24, 0.22, -0.4],
      [0.24, 0.22, -0.4],
      [0, 0.24, -0.46],
    ];
    for (const [ox, oy, oz] of offsets) {
      const curl = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), mat);
      curl.position.set(ox, oy, oz);
      curl.castShadow = true;
      g.add(curl);
    }
  } else if (style === 'spiky') {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 6), mat);
      spike.position.set(Math.cos(a) * 0.24, 0.5, Math.sin(a) * 0.22 - 0.04);
      spike.rotation.z = -Math.cos(a) * 0.5;
      spike.rotation.x = Math.sin(a) * 0.45;
      spike.castShadow = true;
      g.add(spike);
    }
  }

  return g;
}

function buildGearMesh(id: GearId): THREE.Group {
  const item = GEAR_BY_ID[id];
  const g = new THREE.Group();
  const main = toonMat(item.primaryColor);
  const accent = toonMat(item.accentColor);

  switch (id) {
    case 'merchant-hat':
    case 'explorer-hat':
    case 'detective-hat': {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.76, 0.09, 14), main);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.46, 0.36, 12), main);
      crown.position.y = 0.2;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.455, 0.465, 0.1, 12), accent);
      band.position.y = 0.09;
      g.add(brim, crown, band);
      break;
    }
    case 'captain-hat': {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.6, 0.18, 3), main);
      brim.rotation.y = Math.PI / 6;
      const crest = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), accent);
      crest.position.set(0, 0.14, 0.26);
      g.add(brim, crest);
      break;
    }
    case 'artist-beret': {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.56, 14, 10), main);
      dome.scale.set(1.12, 0.34, 1.05);
      dome.position.set(0.06, 0.08, -0.04);
      dome.rotation.z = -0.18;
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.16, 6), accent);
      tip.position.set(0.08, 0.25, -0.04);
      g.add(dome, tip);
      break;
    }
    case 'chef-hat': {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.28, 12), main);
      band.position.y = 0.08;
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 10), main);
      puff.position.y = 0.38;
      puff.scale.set(1.05, 0.78, 1.05);
      const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.03, 6, 16), accent);
      stripe.rotation.x = Math.PI / 2;
      stripe.position.y = 0.04;
      g.add(band, puff, stripe);
      break;
    }
    case 'conductor-cap': {
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.44, 0.28, 12), main);
      crown.position.y = 0.1;
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.07, 0.38), toonMat(INK_COLOR));
      visor.position.set(0, -0.01, 0.36);
      const badge = new THREE.Mesh(new THREE.CircleGeometry(0.1, 8), accent);
      badge.position.set(0, 0.16, 0.47);
      g.add(crown, visor, badge);
      break;
    }
    case 'owl-wizard-hat': {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.74, 0.08, 14), main);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.92, 10), main);
      cone.position.y = 0.46;
      cone.rotation.z = -0.14;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.12), accent);
      star.position.set(0.14, 0.88, 0.02);
      g.add(brim, cone, star);
      break;
    }
    case 'flower-crown': {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.055, 6, 16), toonMat(0x2f9e44));
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
      const blossomColors = [0xff6b6b, 0xffd23f, 0xff9ecb, 0xffffff, 0x5b3df5];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const fl = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), toonMat(blossomColors[i % blossomColors.length]));
        fl.position.set(Math.cos(a) * 0.48, 0.05, Math.sin(a) * 0.48);
        const core = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), accent);
        core.position.set(0, 0.08, 0.04);
        fl.add(core);
        g.add(fl);
      }
      break;
    }
    case 'wicker-basket':
    case 'star-backpack': {
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.64, 0.34), main);
      pack.position.set(0, 0, -0.12);
      addInkOutline(pack, 1.04);
      const emblem = new THREE.Mesh(
        id === 'star-backpack'
          ? new THREE.OctahedronGeometry(0.16)
          : new THREE.SphereGeometry(0.14, 8, 8),
        accent,
      );
      emblem.position.set(0, 0.14, -0.32);
      g.add(pack, emblem);
      break;
    }
    case 'wooden-spoon': {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.35, 8), main);
      handle.rotation.z = 0.45;
      const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), accent);
      bowl.scale.set(0.85, 1.25, 0.35);
      bowl.position.set(-0.32, 0.66, 0);
      bowl.rotation.z = 0.45;
      g.add(handle, bowl);
      break;
    }
    case 'berry-cape':
    case 'sleuth-cape': {
      const cape = new THREE.Mesh(new THREE.ConeGeometry(0.56, 1.05, 8, 1, true, Math.PI * 0.65, Math.PI * 0.7), main);
      cape.position.set(0, -0.22, -0.02);
      cape.rotation.y = Math.PI;
      cape.material.side = THREE.DoubleSide;
      const clasp = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), accent);
      clasp.position.set(0, 0.28, -0.06);
      g.add(cape, clasp);
      break;
    }
    case 'spell-book': {
      const book = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.72, 0.22), main);
      book.rotation.z = -0.15;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.26), accent);
      trim.position.set(0, 0, -0.02);
      trim.rotation.z = Math.PI / 4;
      g.add(book, trim);
      break;
    }
    case 'bee-wings': {
      const wingMat = toonMat(item.primaryColor, { transparent: true, opacity: 0.78, side: THREE.DoubleSide });
      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), wingMat);
        wing.scale.set(1.3, 0.75, 0.14);
        wing.position.set(side * 0.48, 0.16, -0.16);
        wing.rotation.z = side * 0.28;
        wing.userData.isWing = true;
        wing.userData.side = side;
        g.add(wing);
      }
      break;
    }
    case 'spyglass': {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.68, 10), main);
      tube.rotation.x = Math.PI / 2;
      tube.position.z = 0.18;
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.1, 10), accent);
      ring.rotation.x = Math.PI / 2;
      ring.position.z = 0.46;
      g.add(tube, ring);
      break;
    }
    case 'paint-wand': {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.85, 8), main);
      stick.rotation.x = 0.35;
      stick.position.y = 0.28;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.28, 8), accent);
      tip.position.set(0, 0.72, 0.16);
      tip.rotation.x = 0.35;
      g.add(stick, tip);
      break;
    }
    case 'train-whistle': {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.38, 8), main);
      body.rotation.x = Math.PI / 2;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.025, 6, 10), accent);
      ring.position.z = 0.12;
      g.add(body, ring);
      break;
    }
    case 'magnifying-glass': {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.42, 8), accent);
      handle.position.y = 0.12;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 6, 14), accent);
      rim.position.y = 0.48;
      const lens = new THREE.Mesh(
        new THREE.CircleGeometry(0.2, 14),
        toonMat(0xbdeff7, { transparent: true, opacity: 0.65, side: THREE.DoubleSide }),
      );
      lens.position.y = 0.48;
      g.add(handle, rim, lens);
      break;
    }
    case 'magic-quill': {
      const feather = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.82, 6), main);
      feather.scale.set(0.4, 1, 1);
      feather.position.y = 0.36;
      const nib = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.18, 6), accent);
      nib.rotation.x = Math.PI;
      nib.position.y = -0.02;
      g.add(feather, nib);
      break;
    }
    case 'watering-can': {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.32, 10), main);
      const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.07, 0.34, 8), main);
      spout.position.set(0, 0.05, 0.26);
      spout.rotation.x = 0.9;
      const rose = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), accent);
      rose.position.set(0, 0.14, 0.4);
      g.add(pot, spout, rose);
      break;
    }
    case 'firefly-lantern': {
      const glow = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 10, 10),
        toonMat(0xffd23f, { emissive: 0xffd23f, emissiveIntensity: 1.2 }),
      );
      glow.position.y = -0.18;
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.16, 8), accent);
      top.position.y = 0.06;
      g.add(glow, top);
      break;
    }
    case 'market-apron': {
      const apron = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.62, 0.12), main);
      apron.position.set(0, -0.22, 0.33);
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.22, 0.08), accent);
      pocket.position.set(0, -0.32, 0.4);
      g.add(apron, pocket);
      break;
    }
    case 'compass-belt':
    case 'pocket-watch': {
      const belt = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.055, 6, 16), accent);
      belt.rotation.x = Math.PI / 2;
      belt.position.y = -0.28;
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.07, 12), main);
      dial.rotation.x = Math.PI / 2;
      dial.position.set(0.08, -0.28, 0.42);
      g.add(belt, dial);
      break;
    }
    case 'rainbow-scarf': {
      const colors = [0xff6b6b, 0xffd23f, 0x2f9e44, 0x0e7490, 0x5b3df5];
      colors.forEach((c, idx) => {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.055, 6, 14), toonMat(c));
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.32 - idx * 0.04;
        g.add(ring);
      });
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.48, 0.07), toonMat(0xff6b6b));
      tail.position.set(0.24, 0.02, 0.3);
      tail.rotation.z = -0.2;
      g.add(tail);
      break;
    }
    case 'coral-headphones': {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 8, 16, Math.PI), main);
      band.position.y = -0.42;
      g.add(band);
      for (const side of [-1, 1]) {
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.14, 12), accent);
        cup.rotation.z = Math.PI / 2;
        cup.position.set(side * 0.52, -0.42, 0);
        g.add(cup);
      }
      break;
    }
    case 'maraca-wand': {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.48, 8), toonMat(0x9a6539));
      handle.position.y = 0.14;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 10), main);
      bulb.scale.set(0.95, 1.25, 0.95);
      bulb.position.y = 0.52;
      const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.035, 6, 12), accent);
      stripe.rotation.x = Math.PI / 2;
      stripe.position.y = 0.52;
      g.add(handle, bulb, stripe);
      break;
    }
    case 'shell-cape':
    case 'cosmos-cape': {
      const cape = new THREE.Mesh(new THREE.ConeGeometry(0.58, 1.08, 8, 1, true, Math.PI * 0.65, Math.PI * 0.7), main);
      cape.position.set(0, -0.22, -0.02);
      cape.rotation.y = Math.PI;
      cape.material.side = THREE.DoubleSide;
      const clasp = new THREE.Mesh(
        id === 'cosmos-cape' ? new THREE.OctahedronGeometry(0.12) : new THREE.SphereGeometry(0.11, 8, 8),
        accent,
      );
      clasp.position.set(0, 0.28, -0.06);
      g.add(cape, clasp);
      break;
    }
    case 'builder-helmet': {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.54, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), main);
      dome.position.y = -0.02;
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.6, 0.07, 14), main);
      brim.position.y = -0.02;
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.62), accent);
      crest.position.y = 0.36;
      g.add(dome, brim, crest);
      break;
    }
    case 'golden-wrench': {
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.68, 0.06), main);
      shaft.position.y = 0.28;
      const jaw = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.05, 6, 12, Math.PI * 1.4), main);
      jaw.position.y = 0.66;
      jaw.rotation.z = Math.PI * 0.8;
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.24, 8), accent);
      grip.position.y = 0.08;
      g.add(shaft, jaw, grip);
      break;
    }
    case 'gear-pack': {
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.58, 0.26), main);
      pack.position.set(0, 0, -0.1);
      const gear = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.06, 6, 12), accent);
      gear.position.set(0, 0.04, -0.26);
      g.add(pack, gear);
      break;
    }
    case 'astro-visor': {
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.525, 0.038, 6, 16), main);
      strap.rotation.x = Math.PI / 2;
      strap.position.y = 0.02;
      const visor = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.2, 0.14),
        toonMat(0x38bdf8, { emissive: 0x38bdf8, emissiveIntensity: 0.35, transparent: true, opacity: 0.72 }),
      );
      visor.position.set(0, 0.02, 0.48);
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.07), accent);
      star.position.set(0.32, 0.1, 0.48);
      g.add(strap, visor, star);
      break;
    }
    case 'star-wand': {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.82, 8), accent);
      stick.position.y = 0.32;
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.2),
        toonMat(0xffd23f, { emissive: 0xffd23f, emissiveIntensity: 0.55 }),
      );
      star.position.y = 0.78;
      g.add(stick, star);
      break;
    }
    case 'mosaic-visor': {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.18, 12), main);
      band.position.y = 0.04;
      const bill = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.07, 0.36), accent);
      bill.position.set(0, 0.0, 0.38);
      g.add(band, bill);
      break;
    }
    case 'tile-trowel': {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.32, 8), toonMat(0x9a6539));
      handle.position.y = 0.12;
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.42, 4), main);
      blade.scale.set(1, 1, 0.25);
      blade.position.y = 0.46;
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), accent);
      gem.position.set(0, 0.42, 0.08);
      g.add(handle, blade, gem);
      break;
    }
    case 'turtle-shell-pack': {
      const shell = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), main);
      shell.rotation.x = -Math.PI / 2;
      shell.position.set(0, 0.04, 0.02);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.06, 6, 14), accent);
      rim.position.set(0, 0.04, -0.02);
      g.add(shell, rim);
      break;
    }
  }

  g.traverse((obj) => {
    if (obj instanceof THREE.Mesh) obj.castShadow = true;
  });
  return g;
}

export class AvatarRig {
  readonly root = new THREE.Group();
  readonly bodyPivot = new THREE.Group();
  readonly headGroup = new THREE.Group();
  readonly leftArm = new THREE.Group();
  readonly rightArm = new THREE.Group();
  readonly leftLeg = new THREE.Group();
  readonly rightLeg = new THREE.Group();

  private readonly headAnchor = new THREE.Group();
  private readonly faceAnchor = new THREE.Group();
  private readonly backAnchor = new THREE.Group();
  private readonly handAnchor = new THREE.Group();
  private readonly accessoryAnchor = new THREE.Group();
  private readonly hairContainer = new THREE.Group();
  private readonly glassesGroup = new THREE.Group();
  private readonly carryParcel = new THREE.Group();
  private readonly eyes: THREE.Mesh[] = [];

  private currentEquipped: EquippedGear = { hat: null, back: null, hand: null, accessory: null };
  private shirtMat = toonMat(CLOTHING_COLORS[2]);
  private pantsMat = toonMat(CLOTHING_COLORS[4]);
  private skinMat = toonMat(SKIN_TONES[1]);
  private skirtMesh: THREE.Mesh | null = null;
  private strapsGroup = new THREE.Group();
  private blinkTimer = 2.4;
  private animTime = 0;

  constructor(avatar: AvatarConfig, equipped: EquippedGear) {
    this.root.add(createBlobShadow(0.75));
    this.root.add(this.bodyPivot);

    // Legs
    const shoeMat = toonMat(0x1f1b3d);
    for (const [leg, side] of [[this.leftLeg, -1], [this.rightLeg, 1]] as const) {
      leg.position.set(side * 0.2, 0.65, 0);
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.32, 6, 8), this.pantsMat);
      upper.position.y = -0.22;
      upper.castShadow = true;
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.34), shoeMat);
      shoe.position.set(0, -0.5, 0.06);
      shoe.castShadow = true;
      leg.add(upper, shoe);
      this.bodyPivot.add(leg);
    }

    // Torso
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.42, 8, 12), this.shirtMat);
    torso.position.y = 1.05;
    torso.castShadow = true;
    addInkOutline(torso, 1.045);
    this.bodyPivot.add(torso);

    // Optional skirt for 'dress' outfit
    const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.56, 0.52, 12), this.shirtMat);
    skirt.position.y = 0.72;
    skirt.castShadow = true;
    this.skirtMesh = skirt;
    this.bodyPivot.add(skirt);

    // Optional overall straps + full shorts hip cover
    for (const side of [-1, 1]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.56, 0.68), this.pantsMat);
      strap.position.set(side * 0.18, 1.06, 0);
      this.strapsGroup.add(strap);
    }
    const bib = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.4, 0.46, 12), this.pantsMat);
    bib.position.y = 0.78;
    const hips = new THREE.Mesh(new THREE.SphereGeometry(0.39, 12, 8), this.pantsMat);
    hips.scale.set(1.0, 0.62, 0.96);
    hips.position.y = 0.64;
    this.strapsGroup.add(bib, hips);
    this.bodyPivot.add(this.strapsGroup);

    // Anchors on body
    this.backAnchor.position.set(0, 1.12, -0.34);
    this.accessoryAnchor.position.set(0, 1.05, 0);
    this.bodyPivot.add(this.backAnchor, this.accessoryAnchor);

    // Arms with smooth rounded shoulder join
    for (const [arm, side] of [[this.leftArm, -1], [this.rightArm, 1]] as const) {
      arm.position.set(side * 0.42, 1.24, 0);
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), this.shirtMat);
      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.32, 6, 8), this.shirtMat);
      sleeve.position.y = -0.18;
      sleeve.castShadow = true;
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.125, 8, 8), this.skinMat);
      hand.position.y = -0.4;
      hand.castShadow = true;
      arm.add(shoulder, sleeve, hand);
      this.bodyPivot.add(arm);
    }
    this.handAnchor.position.set(0, -0.42, 0.12);
    this.rightArm.add(this.handAnchor);

    // Delivery parcel (shown during 'carry' state)
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.36, 0.4), toonMat(0xffd23f));
    const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.08, 0.42), toonMat(0xff6b6b));
    this.carryParcel.add(box, ribbon);
    this.carryParcel.position.set(0, 1.05, 0.62);
    this.carryParcel.visible = false;
    this.bodyPivot.add(this.carryParcel);

    // Head
    this.headGroup.position.set(0, 1.88, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.48, 16, 14), this.skinMat);
    head.castShadow = true;
    addInkOutline(head, 1.045);
    this.headGroup.add(head);

    // Eyes & cheeks
    const eyeMat = toonMat(INK_COLOR);
    const cheekMat = toonMat(0xff9ecb, { transparent: true, opacity: 0.72 });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 8), eyeMat);
      eye.position.set(side * 0.17, 0.02, 0.43);
      eye.scale.set(0.95, 1.25, 0.5);
      this.eyes.push(eye);
      this.headGroup.add(eye);

      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), cheekMat);
      cheek.position.set(side * 0.27, -0.1, 0.38);
      cheek.scale.set(1.2, 0.7, 0.4);
      this.headGroup.add(cheek);
    }

    // Friendly smile
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.022, 6, 10, Math.PI), toonMat(INK_COLOR));
    smile.position.set(0, -0.11, 0.435);
    smile.rotation.z = Math.PI;
    this.headGroup.add(smile);

    // Glasses
    const glassMat = toonMat(INK_COLOR);
    for (const side of [-1, 1]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.022, 6, 12), glassMat);
      rim.position.set(side * 0.17, 0.02, 0.465);
      this.glassesGroup.add(rim);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.026, 0.026), glassMat);
    bridge.position.set(0, 0.03, 0.465);
    this.glassesGroup.add(bridge);
    this.headGroup.add(this.glassesGroup);

    // Hair, Hat & Face-accessory anchors
    this.headAnchor.position.set(0, 0.42, 0);
    this.headGroup.add(this.hairContainer, this.headAnchor, this.faceAnchor);
    this.bodyPivot.add(this.headGroup);

    this.applyAppearance(avatar, equipped);
  }

  applyAppearance(avatar: AvatarConfig, equipped: EquippedGear): void {
    this.skinMat.color.set(SKIN_TONES[avatar.skinTone] ?? SKIN_TONES[1]);
    this.shirtMat.color.set(CLOTHING_COLORS[avatar.shirtColor] ?? CLOTHING_COLORS[2]);
    this.pantsMat.color.set(CLOTHING_COLORS[avatar.pantsColor] ?? CLOTHING_COLORS[4]);
    this.glassesGroup.visible = avatar.glasses;

    if (this.skirtMesh) {
      this.skirtMesh.visible = avatar.outfitStyle === 'dress';
    }
    this.strapsGroup.visible = avatar.outfitStyle === 'overalls';

    // Rebuild hair cleanly
    for (const child of [...this.hairContainer.children]) {
      disposeObjectTree(child);
      this.hairContainer.remove(child);
    }
    const hairColor = HAIR_COLORS[avatar.hairColor] ?? HAIR_COLORS[1];
    this.hairContainer.add(buildHairGroup(avatar.hairStyle, hairColor));

    // Update equipped gear anchors only if changed
    const slots: ['hat', 'back', 'hand', 'accessory'] = ['hat', 'back', 'hand', 'accessory'];
    for (const slot of slots) {
      const nextId = equipped[slot];
      if (nextId === this.currentEquipped[slot]) continue;
      this.currentEquipped[slot] = nextId;
      const anchorsToClear = slot === 'hat'
        ? [this.headAnchor]
        : slot === 'back'
          ? [this.backAnchor]
          : slot === 'hand'
            ? [this.handAnchor]
            : [this.accessoryAnchor, this.faceAnchor];
      for (const a of anchorsToClear) {
        for (const child of [...a.children]) {
          disposeObjectTree(child);
          a.remove(child);
        }
      }
      if (nextId) {
        const targetAnchor = slot === 'accessory' && nextId === 'astro-visor'
          ? this.faceAnchor
          : anchorsToClear[0];
        targetAnchor.add(buildGearMesh(nextId));
      }
    }
  }

  hasFlair(flair: 'sparkleJump' | 'flutterJump' | 'whistleToot'): boolean {
    const equippedIds = Object.values(this.currentEquipped).filter((v): v is GearId => Boolean(v));
    return equippedIds.some((id) => GEAR_BY_ID[id].flair === flair);
  }

  update(dt: number, state: AvatarAnimState, speedFactor = 1): void {
    this.animTime += dt;

    // Gentle blinking
    this.blinkTimer -= dt;
    const isBlinking = this.blinkTimer < 0.12;
    if (this.blinkTimer <= 0) this.blinkTimer = 2.6 + Math.random() * 2.2;
    for (const eye of this.eyes) {
      eye.scale.y = isBlinking ? 0.18 : 1.25;
    }

    this.carryParcel.visible = state === 'carry';

    // Animate bee wings if equipped
    this.backAnchor.traverse((obj) => {
      if (obj.userData.isWing) {
        const side = Number(obj.userData.side || 1);
        const flapFreq = state === 'jump' ? 28 : 9;
        obj.rotation.y = side * (0.28 + Math.sin(this.animTime * flapFreq) * (state === 'jump' ? 0.45 : 0.18));
      }
    });

    if (state === 'walk' || state === 'carry') {
      const freq = 10.5 * Math.max(0.5, speedFactor);
      const swing = Math.sin(this.animTime * freq);
      this.leftLeg.rotation.x = swing * 0.65;
      this.rightLeg.rotation.x = -swing * 0.65;
      if (state === 'carry') {
        this.leftArm.rotation.x = -0.95;
        this.rightArm.rotation.x = -0.95;
      } else {
        this.leftArm.rotation.x = -swing * 0.55;
        this.rightArm.rotation.x = swing * 0.55;
      }
      this.bodyPivot.position.y = Math.abs(Math.sin(this.animTime * freq)) * 0.14;
      this.headGroup.rotation.z = swing * 0.04;
      this.bodyPivot.scale.set(1, 1, 1);
    } else if (state === 'jump') {
      this.leftLeg.rotation.x = 0.45;
      this.rightLeg.rotation.x = -0.35;
      this.leftArm.rotation.x = -0.8;
      this.rightArm.rotation.x = -0.8;
      this.bodyPivot.position.y = 0;
      this.bodyPivot.scale.set(0.94, 1.08, 0.94);
    } else if (state === 'celebrate') {
      const bounce = Math.abs(Math.sin(this.animTime * 9));
      this.bodyPivot.position.y = bounce * 0.48;
      this.bodyPivot.rotation.y = Math.sin(this.animTime * 6) * 0.35;
      this.leftArm.rotation.x = -2.4;
      this.rightArm.rotation.x = -2.4;
      this.leftLeg.rotation.x = bounce * 0.3;
      this.rightLeg.rotation.x = -bounce * 0.3;
      this.bodyPivot.scale.set(1, 1, 1);
    } else {
      const breath = Math.sin(this.animTime * 2.4);
      this.bodyPivot.position.y = breath * 0.04;
      this.bodyPivot.rotation.y *= 0.85;
      this.leftLeg.rotation.x *= 0.8;
      this.rightLeg.rotation.x *= 0.8;
      this.leftArm.rotation.x = breath * 0.05;
      this.rightArm.rotation.x = -breath * 0.05;
      this.headGroup.rotation.z = Math.sin(this.animTime * 1.1) * 0.03;
      this.bodyPivot.scale.set(1, 1, 1);
    }
  }
}
