// Gamepad helpers modeled on SpriteX (`spriteX/src/gamepad.ts`):
// - Prefer a standard-mapping pad, then the most recently active one
// - SNES / DirectInput pads often report mapping !== "standard", put the
//   D-pad on a hat axis instead of buttons 12-15, and only appear after a
//   button press. Detect hat axes the SpriteX way (idle reading |v| > 1.05).
// - Resync on connect / disconnect / identity change so held buttons never
//   fire as fresh presses after a scene swap or reconnect.

export const BTN = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  SELECT: 8,
  START: 9,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
};

const STICK_DEADZONE = 0.55;

const HAT_DIRS = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];

/** Compact SNES / DirectInput pads often put Select/Start at 6/7 when they
 *  expose only 8–12 buttons instead of the standard 17. */
function selectIndices(pad) {
  const idxs = [BTN.SELECT];
  if (pad.mapping !== 'standard' && pad.buttons.length <= 12) {
    idxs.push(6);
  }
  return idxs;
}

export function isPressed(pad, i) {
  const b = pad.buttons[i];
  if (!b) return false;
  return typeof b.value === 'number' ? b.value > 0.5 || b.pressed : !!b.pressed;
}

export function pickPad(pads) {
  let best = null;
  for (const p of pads) {
    if (!p || !p.connected) continue;
    if (!best) {
      best = p;
      continue;
    }
    const bestStd = best.mapping === 'standard';
    const pStd = p.mapping === 'standard';
    if (pStd !== bestStd) {
      if (pStd) best = p;
      continue;
    }
    if ((p.timestamp || 0) > (best.timestamp || 0)) best = p;
  }
  return best;
}

export function noteHatAxes(pad, hatAxes) {
  for (let i = 0; i < pad.axes.length; i++) {
    const v = pad.axes[i];
    if (Number.isFinite(v) && Math.abs(v) > 1.05) hatAxes.add(i);
  }
}

export function hatVector(pad, hatAxes) {
  let x = 0;
  let y = 0;
  for (const i of hatAxes) {
    const v = pad.axes[i];
    if (!Number.isFinite(v) || Math.abs(v) > 1.05) continue;
    const dir = HAT_DIRS[Math.round((v + 1) * 3.5)];
    if (!dir) continue;
    x += dir[0];
    y += dir[1];
  }
  return { x: Math.sign(x), y: Math.sign(y) };
}

export function readDpad(pad, hatAxes) {
  const hat = hatVector(pad, hatAxes);
  return {
    up: isPressed(pad, BTN.DPAD_UP) || hat.y < 0,
    down: isPressed(pad, BTN.DPAD_DOWN) || hat.y > 0,
    left: isPressed(pad, BTN.DPAD_LEFT) || hat.x < 0,
    right: isPressed(pad, BTN.DPAD_RIGHT) || hat.x > 0,
  };
}

export function exportJustPressed(pad, prevPressed) {
  for (const i of selectIndices(pad)) {
    if (isPressed(pad, i) && !prevPressed[i]) return true;
  }
  return false;
}

export function describeExportControl(pad) {
  if (!pad) return 'SELECT';
  if (pad.mapping === 'standard') return 'SELECT';
  if (pad.buttons.length <= 12) return 'SELECT';
  return 'SELECT';
}

function emptyEdges() {
  return {
    export: false,
    prevWall: false,
    nextWall: false,
    confirm: false,
    random: false,
    up: false,
    down: false,
    left: false,
    right: false,
    stickRight: false,
    stickLeft: false,
    stickDown: false,
    stickUp: false,
  };
}

export function createPadTracker() {
  let prevPressed = [];
  let prevDpad = { up: false, down: false, left: false, right: false };
  let axPrev = [0, 0];
  let resync = true;
  let lastPadKey = '';
  const hatAxes = new Set();
  let connected = false;

  function markResync() {
    resync = true;
    lastPadKey = '';
    hatAxes.clear();
    prevDpad = { up: false, down: false, left: false, right: false };
  }

  function bindLifecycle(onChange) {
    window.addEventListener('gamepadconnected', (e) => {
      connected = true;
      markResync();
      const pad = e.gamepad;
      console.info('[monkey-kombat] gamepad connected:', pad?.id, {
        mapping: pad?.mapping,
        axes: pad?.axes?.length,
        buttons: pad?.buttons?.length,
      });
      if (typeof onChange === 'function') onChange({ type: 'connected', pad });
    });
    window.addEventListener('gamepaddisconnected', () => {
      const pads = (navigator.getGamepads && navigator.getGamepads()) || [];
      connected = !!pickPad(pads);
      markResync();
      if (typeof onChange === 'function') onChange({ type: 'disconnected' });
    });
  }

  function snapshot(pad) {
    prevPressed = pad.buttons.map((_, i) => isPressed(pad, i));
    noteHatAxes(pad, hatAxes);
    prevDpad = readDpad(pad, hatAxes);
    const ax = hatAxes.has(0) ? 0 : pad.axes[0] || 0;
    const ay = hatAxes.has(1) ? 0 : pad.axes[1] || 0;
    axPrev = [ax, ay];
  }

  function poll() {
    const pads = (navigator.getGamepads && navigator.getGamepads()) || [];
    const gp = pickPad(pads);
    if (!gp) {
      connected = false;
      markResync();
      return null;
    }
    connected = true;

    const padKey = `${gp.index}:${gp.id}`;
    if (padKey !== lastPadKey || resync) {
      lastPadKey = padKey;
      hatAxes.clear();
      snapshot(gp);
      resync = false;
      // Swallow the frame that revealed / rebound the pad so a held Select
      // from another scene cannot fire export immediately.
      return { pad: gp, edges: emptyEdges(), skipped: true };
    }

    noteHatAxes(gp, hatAxes);
    const dpad = readDpad(gp, hatAxes);
    const ax = hatAxes.has(0) ? 0 : gp.axes[0] || 0;
    const ay = hatAxes.has(1) ? 0 : gp.axes[1] || 0;
    const prev = prevPressed;
    const edge = (i) => isPressed(gp, i) && !prev[i];

    const edges = {
      export: exportJustPressed(gp, prev),
      prevWall: edge(BTN.LB) || edge(BTN.LT),
      nextWall: edge(BTN.RB) || edge(BTN.RT),
      confirm: edge(BTN.A),
      random: edge(BTN.Y),
      up: dpad.up && !prevDpad.up,
      down: dpad.down && !prevDpad.down,
      left: dpad.left && !prevDpad.left,
      right: dpad.right && !prevDpad.right,
      stickRight: ax > STICK_DEADZONE && axPrev[0] <= STICK_DEADZONE,
      stickLeft: ax < -STICK_DEADZONE && axPrev[0] >= -STICK_DEADZONE,
      stickDown: ay > STICK_DEADZONE && axPrev[1] <= STICK_DEADZONE,
      stickUp: ay < -STICK_DEADZONE && axPrev[1] >= -STICK_DEADZONE,
    };

    axPrev = [ax, ay];
    prevDpad = dpad;
    prevPressed = gp.buttons.map((_, i) => isPressed(gp, i));

    return { pad: gp, edges, skipped: false };
  }

  return {
    bindLifecycle,
    poll,
    markResync,
    isConnected: () => connected,
  };
}
