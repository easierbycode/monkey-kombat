import constants from './config/constants.js';
import GameScene from './scenes/game.js';
import Parabomb from './scenes/game2-parabomb.js';
import Animus from './scenes/game3-animus.js';
import LiuKang from './scenes/game4-liu-kang.js';
import RainbowDash from './scenes/game4-rainbow-dash.js';
import BowserAndPeach from './scenes/game6-bowser-and-peach.js';
import MikeTyson from './scenes/game7-tyson.js';
import Beavis from './scenes/game8-beavis.js';
import Scorpion from './scenes/game9-scorpion.js';
import Santa from './scenes/game10-santa.js';
import Game11 from './scenes/game11-sonic.js';
import Game12 from './scenes/game12-cat.js';
import Game13 from './scenes/game13-pokemon.js';
import Game14 from './scenes/game13-nemesis.js';
import Game15 from './scenes/game15-naruto.js';
import Game16 from './scenes/game16-sabin.js';
import Game17 from './scenes/game17-suzie.js';
import Game18 from './scenes/game18-trump.js';
import PacMan from './scenes/game14-pacman.js';
import MsPacMan from './scenes/game19-ms-pacman.js';
import Game20 from './scenes/game20-envy.js';
import Game21 from './scenes/game21-goofy.js';
import Game22 from './scenes/game22-calculator.js';
import Game23 from './scenes/game23-envy-masked.js';
import Game24Ryu from './scenes/game22-ryu.js';
import Game25SonicBoom from './scenes/game25-sonic-boom.js';
import Game26Cammy from './scenes/game26-cammy.js';
import Game27MegaManX from './scenes/game27-megaman-x.js';

window.Phaser = Phaser;

const scenes = [
  GameScene,
  Parabomb,
  Animus,
  LiuKang,
  RainbowDash,
  BowserAndPeach,
  MikeTyson,
  Beavis,
  Scorpion,
  Santa,
  Game11,
  Game12,
  Game13,
  Game14,
  Game15,
  Game16,
  Game17,
  Game18,
  PacMan,
  MsPacMan,
  Game20,
  Game21,
  Game22,
  Game23,
  Game24Ryu,
  Game25SonicBoom,
  Game26Cammy,
  Game27MegaManX,
];

let gameInstance = null;
let resizeHandler = null;
let sceneInitPatched = false;
let appliedSize = null;
let holdCanvas = null;
let resizeRaf = 0;
let resizeTimer = 0;
let viewportBound = false;

function resolveSceneIndex(preferredIndex) {
  const numberFromPreferred = Number.parseInt(preferredIndex, 10);

  if (!Number.isNaN(numberFromPreferred) && scenes[numberFromPreferred]) {
    return numberFromPreferred;
  }

  const params = new URL(window.location.href).searchParams;
  const fromParams = Number.parseInt(params.get('scene'), 10);

  if (!Number.isNaN(fromParams) && scenes[fromParams]) {
    return fromParams;
  }

  return 9;
}

function resolveDebugFlag(debugOverride) {
  if (typeof debugOverride === 'boolean') {
    return debugOverride;
  }

  const params = new URL(window.location.href).searchParams;
  return params.get('debug') === '1';
}

function viewportSize() {
  const vv = window.visualViewport;
  const w = Math.round((vv && vv.width) || window.innerWidth || 1);
  const h = Math.round((vv && vv.height) || window.innerHeight || 1);
  return { w: Math.max(1, w), h: Math.max(1, h) };
}

// The scenes are laid out for a 384x216 world. Make the world fill the
// window, but never let it be smaller than that design size: on big screens
// scale the canvas up by whole pixels; on phones that are narrower or shorter
// than the design (portrait, or landscape with a short viewport) keep the
// design size and shrink the canvas to fit instead of cropping the scene.
function computeDimensions() {
  const { w, h } = viewportSize();
  const fit = Math.min(w / constants.WIDTH, h / constants.HEIGHT);
  const scale = fit >= 1 ? Math.floor(fit) : fit;

  return {
    width: Math.ceil(w / scale),
    height: Math.ceil(h / scale),
    scale,
  };
}

function parentElement(game) {
  const parent = game?.config?.parent;
  if (!parent) {
    return document.getElementById('gameRoot') || document.body;
  }
  return typeof parent === 'string' ? document.getElementById(parent) : parent;
}

function ensureHoldCanvas(game) {
  if (holdCanvas && holdCanvas.isConnected) {
    return holdCanvas;
  }

  holdCanvas = document.createElement('canvas');
  holdCanvas.id = 'frameHold';
  holdCanvas.setAttribute('aria-hidden', 'true');
  const root = parentElement(game);
  if (root) {
    root.appendChild(holdCanvas);
  }
  return holdCanvas;
}

function showHoldFrame(game) {
  const source = game?.canvas;
  if (!source || !source.width || !source.height) {
    return;
  }

  const hold = ensureHoldCanvas(game);
  hold.width = source.width;
  hold.height = source.height;
  hold.style.transform = 'none';
  hold.style.transformOrigin = 'left top';
  hold.style.imageRendering = source.style.imageRendering || 'pixelated';
  hold.style.width = '100%';
  hold.style.height = '100%';

  try {
    const ctx = hold.getContext('2d');
    ctx.drawImage(source, 0, 0);
    hold.style.display = 'block';
  } catch (_) {
    hold.style.display = 'none';
  }
}

function hideHoldFrame() {
  if (holdCanvas) {
    holdCanvas.style.display = 'none';
  }
}

function syncCanvasStyle(game, scale) {
  const canvas = game.canvas;
  canvas.style.transform = `scale(${scale})`;
  canvas.style.transformOrigin = 'left top';
  canvas.style.width = '';
  canvas.style.height = '';
  // whole-number upscales stay crisp; a fractional downscale with
  // nearest-neighbour would drop pixel rows, so smooth it instead
  canvas.style.imageRendering = scale >= 1 ? 'pixelated' : 'auto';
}

function sceneIsRunning(scene) {
  const status = scene?.sys?.settings?.status;
  if (typeof Phaser !== 'undefined' && Phaser.Scenes && typeof status === 'number') {
    return status === Phaser.Scenes.RUNNING;
  }
  if (scene?.scene && typeof scene.scene.isActive === 'function') {
    return scene.scene.isActive();
  }
  return !!scene?.sys?.settings?.active;
}

function coverViewport(game) {
  const { w, h } = viewportSize();
  const canvas = game?.canvas;
  if (canvas) {
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    canvas.style.transform = 'none';
  }
  if (holdCanvas && holdCanvas.style.display !== 'none') {
    holdCanvas.style.width = w + 'px';
    holdCanvas.style.height = h + 'px';
    holdCanvas.style.transform = 'none';
  }
}

function hideHoldWhenRepainted(game) {
  let hidden = false;
  const hide = () => {
    if (hidden) {
      return;
    }
    hidden = true;
    hideHoldFrame();
  };

  const waitForPaint = () => {
    game.events.once('postrender', hide);
  };

  const scenes = activeScenes(game);
  let pending = 0;
  scenes.forEach((scene) => {
    pending += 1;
    const onCreate = () => {
      pending -= 1;
      if (pending <= 0) {
        waitForPaint();
      }
    };
    scene.events.once('create', onCreate);
  });

  if (pending === 0) {
    waitForPaint();
  }

  window.setTimeout(hide, 800);
}

function activeScenes(game) {
  return (game.scene?.scenes || []).filter((scene) => {
    if (scene?.scene && typeof scene.scene.isActive === 'function') {
      return scene.scene.isActive();
    }
    return !!scene?.sys?.settings?.active;
  });
}

function restartActiveScenes(game) {
  activeScenes(game).forEach((scene) => {
    try {
      scene.scene.restart();
    } catch (_) {
      // A scene that is mid-boot can ignore a restart; the next resize retries.
    }
  });
}

function applyResize(game, { allowRestart = true } = {}) {
  if (!game || !game.canvas) {
    return;
  }

  const { width, height, scale } = computeDimensions();
  const sizeChanged = !appliedSize || appliedSize.width !== width || appliedSize.height !== height;
  if (!sizeChanged) {
    syncCanvasStyle(game, scale);
    return;
  }

  const shouldRestart = allowRestart && appliedSize && activeScenes(game).length > 0;
  if (shouldRestart) {
    showHoldFrame(game);
    hideHoldWhenRepainted(game);
  }

  game.config.width = width;
  game.config.height = height;
  game.scale.setGameSize(width, height);

  game.scene.scenes.forEach((scene) => {
    if (scene?.cameras?.main) {
      scene.cameras.main.setViewport(0, 0, width, height);
    }
  });

  syncCanvasStyle(game, scale);
  appliedSize = { width, height };

  if (shouldRestart) {
    restartActiveScenes(game);
  }
}

function scheduleResize() {
  if (!gameInstance) {
    return;
  }

  // Stretch the current frame to the new viewport immediately so an
  // orientation flip never exposes an uncovered strip before the next paint.
  coverViewport(gameInstance);

  if (resizeRaf) {
    cancelAnimationFrame(resizeRaf);
  }
  if (resizeTimer) {
    clearTimeout(resizeTimer);
  }

  resizeRaf = requestAnimationFrame(() => {
    resizeRaf = 0;
    applyResize(gameInstance);
  });

  // Orientation changes on mobile often settle a beat after the first resize.
  resizeTimer = window.setTimeout(() => {
    resizeTimer = 0;
    applyResize(gameInstance);
  }, 120);
}

function bindViewportListeners() {
  if (viewportBound || !resizeHandler) {
    return;
  }

  window.addEventListener('resize', resizeHandler, { passive: true });
  window.addEventListener('orientationchange', resizeHandler, { passive: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', resizeHandler, { passive: true });
  }
  viewportBound = true;
}

function unbindViewportListeners() {
  if (!viewportBound || !resizeHandler) {
    viewportBound = false;
    return;
  }

  window.removeEventListener('resize', resizeHandler);
  window.removeEventListener('orientationchange', resizeHandler);
  if (window.visualViewport) {
    window.visualViewport.removeEventListener('resize', resizeHandler);
  }
  viewportBound = false;
}

function patchSceneInitOnce() {
  if (sceneInitPatched) {
    return;
  }

  const originalSceneInit = Phaser.Scene.prototype.init;
  Phaser.Scene.prototype.init = function patchedSceneInit() {
    window.gameScene = this;
    console.log('Scene assigned to window.gameScene:', this.constructor.name);
    if (originalSceneInit) {
      originalSceneInit.apply(this, arguments);
    }
  };

  sceneInitPatched = true;
}

export function whenScenePainted() {
  const game = gameInstance;
  if (!game) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    let settled = false;
    let watching = false;
    const finish = () => {
      if (settled) {
        return;
      }
      settled = true;
      resolve();
    };

    const waitForPaint = () => {
      if (settled) {
        return;
      }
      game.events.once('postrender', finish);
    };

    const watch = () => {
      if (settled) {
        return;
      }

      const scene = game.scene?.scenes?.[0];
      if (sceneIsRunning(scene)) {
        waitForPaint();
        return;
      }

      if (scene?.events) {
        if (!watching) {
          watching = true;
          scene.events.once('create', waitForPaint);
        }
        if (sceneIsRunning(scene)) {
          waitForPaint();
        }
        return;
      }

      game.events.once('ready', watch);
      requestAnimationFrame(watch);
    };

    watch();
    window.setTimeout(finish, 4000);
  });
}

export function destroyGame() {
  unbindViewportListeners();

  if (resizeRaf) {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = 0;
  }
  if (resizeTimer) {
    clearTimeout(resizeTimer);
    resizeTimer = 0;
  }

  resizeHandler = null;
  appliedSize = null;
  hideHoldFrame();
  if (holdCanvas) {
    holdCanvas.remove();
    holdCanvas = null;
  }

  if (gameInstance) {
    gameInstance.destroy(true);
    gameInstance = null;
    delete window.game;
  }
}

export function startGame({ sceneIndex, debug, parent } = {}) {
  patchSceneInitOnce();

  destroyGame();

  const resolvedSceneIndex = resolveSceneIndex(sceneIndex);
  const resolvedDebugFlag = resolveDebugFlag(debug);
  const { width, height } = computeDimensions();

  const config = {
    type: Phaser.WEBGL,
    width,
    height,
    backgroundColor: '#111111',
    physics: {
      default: 'arcade',
      arcade: {
        debug: resolvedDebugFlag,
      },
    },
    scene: scenes[resolvedSceneIndex],
    pixelArt: true,
    antialias: false,
    render: {
      preserveDrawingBuffer: true,
      antialias: false,
      pixelArt: true,
    },
  };

  if (parent) {
    config.parent = parent;
  }

  gameInstance = new Phaser.Game(config);
  window.game = globalThis.__PHASER_GAME__ = gameInstance;
  appliedSize = { width, height };

  resizeHandler = scheduleResize;

  if (gameInstance.isBooted) {
    applyResize(gameInstance, { allowRestart: false });
  } else {
    gameInstance.events.once('boot', () => applyResize(gameInstance, { allowRestart: false }));
  }

  bindViewportListeners();

  return gameInstance;
}
