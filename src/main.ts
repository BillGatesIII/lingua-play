import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/games.css';
import './styles/world.css';
import { balancePage } from './games/balance/balance';
import { colorsPage } from './games/colors/colors';
import { compassPage } from './games/compass/compass';
import { detectivePage } from './games/detective/detective';
import { gardenPage } from './games/garden/garden';
import { marketPage } from './games/market/market';
import { melodyPage } from './games/melody/melody';
import { mosaicPage } from './games/mosaic/mosaic';
import { recipePage } from './games/recipe/recipe';
import { starsPage } from './games/stars/stars';
import { stationPage } from './games/station/station';
import { wordsPage } from './games/words/words';
import { landingPage } from './pages/landing';
import type { Page, PageCleanup } from './pages/types';
import { isWebGLAvailable } from './world/engine/webgl';
import { finishPlayBreak, loadBreakState } from './shared/playBreak';
import { bindAudioUnlock, cancelPendingSfx, playSfx } from './shared/sfx';
import { loadProgress, localDateKey, updateProgress } from './shared/storage';
import { preloadVoices, stopSpeech } from './shared/voice';
import { Button } from './ui/components';
import { h } from './ui/dom';

const lazyWorldPage: Page = (ctx) => {
  if (!isWebGLAvailable()) {
    app.classList.remove('app--world');
    return landingPage(ctx);
  }
  let cleanup: void | PageCleanup;
  let dead = false;
  import('./world/worldPage')
    .then((m) => {
      if (!dead) cleanup = m.worldPage(ctx);
    })
    .catch(() => {
      if (!dead) {
        app.classList.remove('app--world');
        ctx.root.replaceChildren();
        cleanup = landingPage(ctx);
      }
    });
  return () => {
    dead = true;
    if (typeof cleanup === 'function') cleanup();
    app.classList.remove('app--world');
  };
};

const routes: Record<string, Page> = {
  '/': lazyWorldPage,
  '/classic': landingPage,
  '/market': marketPage,
  '/compass': compassPage,
  '/colors': colorsPage,
  '/recipe': recipePage,
  '/station': stationPage,
  '/detective': detectivePage,
  '/words': wordsPage,
  '/garden': gardenPage,
  '/melody': melodyPage,
  '/balance': balancePage,
  '/stars': starsPage,
  '/mosaic': mosaicPage,
};

const app = document.getElementById('app')!;
const header = h('header', { class: 'topbar' });
const main = h('main', { id: 'main', class: 'main', tabindex: '-1' });
const versionBadge = h(
  'footer',
  { class: 'app-version', 'aria-label': `Versión ${__APP_VERSION__} (${__APP_BUILD_DATE__})` },
  `v${__APP_VERSION__} · ${__APP_BUILD_DATE__}`,
);
app.append(header, main, versionBadge);

bindAudioUnlock();
preloadVoices();

let cleanup: void | PageCleanup;
let renderedDate = localDateKey();

function drawHeader() {
  const { sound } = loadProgress().settings;
  const focusedKey = header.contains(document.activeElement)
    ? (document.activeElement as HTMLElement).dataset.focus
    : undefined;
  const toggleSound = () => {
    const today = localDateKey();
    const dayRolledOver = today !== renderedDate;
    const next = !loadProgress().settings.sound;
    updateProgress((p) => { p.settings = { sound: next }; });
    if (!next) {
      cancelPendingSfx();
      stopSpeech();
    } else {
      playSfx('pop');
    }
    if (dayRolledOver) {
      render();
      return;
    }
    drawHeader();
  };
  const path = location.hash.replace(/^#/, '') || '/';
  const isWorldRoute = (path === '/' || !Object.hasOwn(routes, path)) && isWebGLAvailable();
  header.replaceChildren(
    h('a', {
      class: 'logo',
      href: '#/',
      onclick: () => {
        if (loadBreakState().resting) finishPlayBreak();
      },
    }, h('span', { 'aria-hidden': 'true' }, '🦜 '), 'Lingua Play'),
    h('div', { class: 'toolbar' },
      !isWorldRoute
        ? Button('🏝️ Mundo 3D', {
            variant: 'ghost',
            href: '#/',
            focusKey: 'world-link',
            ariaLabel: 'Ir al mundo 3D',
            onClick: () => playSfx('step'),
          })
        : null,
      Button(sound ? '🔊 Sonido' : '🔇 Silencio', {
        variant: 'ghost',
        pressed: sound,
        focusKey: 'sound-toggle',
        ariaLabel: 'Sonido y voces',
        onClick: toggleSound,
      })),
  );
  if (focusedKey) {
    Array.from(header.querySelectorAll<HTMLElement>('[data-focus]'))
      .find((el) => el.dataset.focus === focusedKey)?.focus();
  }
}

function render() {
  const prevCleanup = cleanup;
  cleanup = undefined;
  if (typeof prevCleanup === 'function') prevCleanup();
  stopSpeech();
  renderedDate = localDateKey();
  document.documentElement.lang = 'es';
  drawHeader();
  main.replaceChildren();
  const path = location.hash.replace(/^#/, '') || '/';
  const page = Object.hasOwn(routes, path) ? routes[path] : lazyWorldPage;
  cleanup = page({ root: main, refresh: render });
}

window.addEventListener('hashchange', () => {
  render();
  main.focus();
  window.scrollTo(0, 0);
});
document.querySelector<HTMLAnchorElement>('.skip-link')?.addEventListener('click', (event) => {
  event.preventDefault();
  main.focus();
  main.scrollIntoView();
});
render();
