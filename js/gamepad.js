// Web Gamepad API polling and pure board-cursor helpers (zero dependencies).

export const BUTTONS = Object.freeze({
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  START: 9,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
});

export const DEFAULT_DEADZONE = 0.35;
export const INITIAL_REPEAT_MS = 260;
export const REPEAT_INTERVAL_MS = 110;

const ACTION_BUTTONS = [
  ['a', BUTTONS.A],
  ['b', BUTTONS.B],
  ['x', BUTTONS.X],
  ['y', BUTTONS.Y],
  ['lb', BUTTONS.LB],
  ['rb', BUTTONS.RB],
  ['start', BUTTONS.START],
];

export function isValidSquare(sq) {
  return Number.isInteger(sq) && sq >= 0 && sq < 120 && (sq & 0x88) === 0;
}

export function squareToVisual(sq, flipped = false) {
  const f = sq & 7;
  const r = sq >> 4;
  return flipped ? [7 - f, r] : [f, 7 - r];
}

export function visualToSquare(x, y, flipped = false) {
  const cx = Math.max(0, Math.min(7, x));
  const cy = Math.max(0, Math.min(7, y));
  const f = flipped ? 7 - cx : cx;
  const r = flipped ? cy : 7 - cy;
  return (r << 4) | f;
}

export function stepSquare(sq, dx, dy, flipped = false) {
  const base = isValidSquare(sq) ? sq : visualToSquare(4, 6, flipped);
  const [x, y] = squareToVisual(base, flipped);
  return visualToSquare(x + dx, y + dy, flipped);
}

export function sortSquaresVisual(squares, flipped = false) {
  const unique = [];
  const seen = new Set();
  for (const sq of squares) {
    if (!isValidSquare(sq) || seen.has(sq)) continue;
    seen.add(sq);
    unique.push(sq);
  }
  unique.sort((a, b) => {
    const [ax, ay] = squareToVisual(a, flipped);
    const [bx, by] = squareToVisual(b, flipped);
    return ay - by || ax - bx;
  });
  return unique;
}

export function cycleSquare(squares, currentSq, dir = 1) {
  if (!squares || !squares.length) return -1;
  const step = dir < 0 ? -1 : 1;
  const idx = squares.indexOf(currentSq);
  if (idx < 0) return step > 0 ? squares[0] : squares[squares.length - 1];
  return squares[(idx + step + squares.length) % squares.length];
}

export function isButtonPressed(pad, index) {
  const btn = pad && pad.buttons && pad.buttons[index];
  if (!btn) return false;
  return Boolean(typeof btn === 'object' ? btn.pressed : btn);
}

export function readDirection(pad, deadzone = DEFAULT_DEADZONE) {
  if (!pad) return { dx: 0, dy: 0 };
  let dx = (isButtonPressed(pad, BUTTONS.DPAD_RIGHT) ? 1 : 0) - (isButtonPressed(pad, BUTTONS.DPAD_LEFT) ? 1 : 0);
  let dy = (isButtonPressed(pad, BUTTONS.DPAD_DOWN) ? 1 : 0) - (isButtonPressed(pad, BUTTONS.DPAD_UP) ? 1 : 0);

  const axes = pad.axes || [];
  if (dx === 0 && typeof axes[0] === 'number' && Math.abs(axes[0]) >= deadzone) {
    dx = axes[0] > 0 ? 1 : -1;
  }
  if (dy === 0 && typeof axes[1] === 'number' && Math.abs(axes[1]) >= deadzone) {
    dy = axes[1] > 0 ? 1 : -1;
  }
  return { dx, dy };
}

export function hasGamepadActivity(pad, deadzone = DEFAULT_DEADZONE) {
  if (!pad || pad.connected === false) return false;
  const { dx, dy } = readDirection(pad, deadzone);
  if (dx !== 0 || dy !== 0) return true;
  for (const [, index] of ACTION_BUTTONS) {
    if (isButtonPressed(pad, index)) return true;
  }
  return false;
}

export function selectActiveGamepad(pads, activeIndex = -1, deadzone = DEFAULT_DEADZONE) {
  if (!pads || !pads.length) return { pad: null, index: -1 };
  const isConnected = (pad) => Boolean(pad && pad.connected !== false);
  const current = activeIndex >= 0 && activeIndex < pads.length && isConnected(pads[activeIndex])
    ? pads[activeIndex]
    : null;

  if (current && hasGamepadActivity(current, deadzone)) {
    return { pad: current, index: activeIndex };
  }

  // Prefer any standard-mapped pad with live activity, then any connected pad with activity.
  let fallbackIdx = -1;
  for (let i = 0; i < pads.length; i++) {
    const pad = pads[i];
    if (!hasGamepadActivity(pad, deadzone)) continue;
    if (pad.mapping === 'standard' || pad.mapping === undefined) return { pad, index: i };
    if (fallbackIdx < 0) fallbackIdx = i;
  }
  if (fallbackIdx >= 0) return { pad: pads[fallbackIdx], index: fallbackIdx };

  if (current) return { pad: current, index: activeIndex };
  return { pad: null, index: -1 };
}

export class GamepadController {
  constructor({
    onAction = null,
    deadzone = DEFAULT_DEADZONE,
    initialRepeatMs = INITIAL_REPEAT_MS,
    repeatIntervalMs = REPEAT_INTERVAL_MS,
    getGamepads = () => (typeof navigator !== 'undefined' ? navigator.getGamepads?.() : null),
    requestFrame = (cb) => requestAnimationFrame(cb),
    cancelFrame = (id) => cancelAnimationFrame(id),
    now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  } = {}) {
    this.onAction = onAction;
    this.deadzone = deadzone;
    this.initialRepeatMs = initialRepeatMs;
    this.repeatIntervalMs = repeatIntervalMs;
    this.getGamepads = getGamepads;
    this.requestFrame = requestFrame;
    this.cancelFrame = cancelFrame;
    this.now = now;

    this.rafId = 0;
    this.running = false;
    this.activeIndex = -1;
    this.prevButtons = new Map();
    this.lastDx = 0;
    this.lastDy = 0;
    this.nextRepeatAt = 0;
  }

  reset() {
    this.prevButtons.clear();
    this.lastDx = 0;
    this.lastDy = 0;
    this.nextRepeatAt = 0;
  }

  poll(pads = this.getGamepads(), timestamp = this.now()) {
    const { pad, index } = selectActiveGamepad(pads, this.activeIndex, this.deadzone);
    if (!pad) {
      this.activeIndex = -1;
      this.reset();
      return [];
    }
    if (index !== this.activeIndex) {
      this.activeIndex = index;
      this.reset();
    }

    const actions = [];

    const { dx, dy } = readDirection(pad, this.deadzone);
    if (dx === 0 && dy === 0) {
      this.lastDx = 0;
      this.lastDy = 0;
      this.nextRepeatAt = 0;
    } else if (dx !== this.lastDx || dy !== this.lastDy) {
      this.lastDx = dx;
      this.lastDy = dy;
      this.nextRepeatAt = timestamp + this.initialRepeatMs;
      actions.push({ type: 'move', dx, dy });
    } else if (timestamp >= this.nextRepeatAt) {
      this.nextRepeatAt = timestamp + this.repeatIntervalMs;
      actions.push({ type: 'move', dx, dy });
    }

    for (const [name, index] of ACTION_BUTTONS) {
      const pressed = isButtonPressed(pad, index);
      const wasPressed = this.prevButtons.get(index) === true;
      this.prevButtons.set(index, pressed);
      if (pressed && !wasPressed) actions.push({ type: name });
    }

    if (this.onAction) {
      for (const action of actions) this.onAction(action);
    }
    return actions;
  }

  start() {
    if (this.running) return;
    this.running = true;
    const tick = () => {
      if (!this.running) return;
      this.poll();
      this.rafId = this.requestFrame(tick);
    };
    this.rafId = this.requestFrame(tick);
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    if (this.rafId) {
      this.cancelFrame(this.rafId);
      this.rafId = 0;
    }
    this.reset();
  }
}
