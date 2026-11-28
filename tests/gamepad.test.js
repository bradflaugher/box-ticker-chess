import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUTTONS,
  GamepadController,
  isValidSquare,
  squareToVisual,
  visualToSquare,
  stepSquare,
  sortSquaresVisual,
  cycleSquare,
  readDirection,
} from '../js/gamepad.js';

function makePad({ pressed = [], axes = [0, 0, 0, 0], connected = true } = {}) {
  const buttons = Array.from({ length: 16 }, (_, i) => ({
    pressed: pressed.includes(i),
    value: pressed.includes(i) ? 1 : 0,
  }));
  return { connected, buttons, axes };
}

test('squareToVisual and visualToSquare round-trip for both orientations', () => {
  for (const flipped of [false, true]) {
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const sq = (r << 4) | f;
        assert.equal(isValidSquare(sq), true);
        const [x, y] = squareToVisual(sq, flipped);
        assert.equal(visualToSquare(x, y, flipped), sq);
      }
    }
  }
  assert.equal(isValidSquare(-1), false);
  assert.equal(isValidSquare(0x08), false);
  assert.equal(isValidSquare(0x80), false);
});

test('stepSquare respects board orientation and clamps to board edges', () => {
  // e2 = (1 << 4) | 4 = 0x14
  assert.equal(stepSquare(0x14, 0, -1, false), 0x24); // visual up -> e3
  assert.equal(stepSquare(0x14, 1, 0, false), 0x15); // visual right -> f2
  assert.equal(stepSquare(0x14, -1, 1, false), 0x03); // visual down-left -> d1

  // Clamping at a1 (0x00) and h8 (0x77)
  assert.equal(stepSquare(0x00, -1, 1, false), 0x00);
  assert.equal(stepSquare(0x77, 1, -1, false), 0x77);

  // Flipped board (Black at bottom): visual up moves toward rank 1, visual right moves toward file a
  // e7 = (6 << 4) | 4 = 0x64
  assert.equal(stepSquare(0x64, 0, -1, true), 0x54); // visual up -> e6
  assert.equal(stepSquare(0x64, 1, 0, true), 0x63); // visual right -> d7
  assert.equal(stepSquare(0x64, -1, 0, true), 0x65); // visual left -> f7
});

test('sortSquaresVisual deduplicates and orders top-to-bottom, left-to-right', () => {
  // a8 (0x70), h8 (0x77), a1 (0x00), h1 (0x07)
  const list = [0x07, 0x70, 0x00, 0x77, 0x70, -1, 0x08];
  assert.deepEqual(sortSquaresVisual(list, false), [0x70, 0x77, 0x00, 0x07]);
  assert.deepEqual(sortSquaresVisual(list, true), [0x07, 0x00, 0x77, 0x70]);
});

test('cycleSquare wraps forward and backward cleanly', () => {
  const squares = [0x14, 0x24, 0x34];
  assert.equal(cycleSquare([], 0x14, 1), -1);
  assert.equal(cycleSquare(squares, 0x00, 1), 0x14);
  assert.equal(cycleSquare(squares, 0x00, -1), 0x34);
  assert.equal(cycleSquare(squares, 0x14, 1), 0x24);
  assert.equal(cycleSquare(squares, 0x34, 1), 0x14);
  assert.equal(cycleSquare(squares, 0x14, -1), 0x34);
});

test('readDirection handles D-Pad priority and analog stick deadzone', () => {
  assert.deepEqual(readDirection(makePad({ axes: [0.34, -0.34] })), { dx: 0, dy: 0 });
  assert.deepEqual(readDirection(makePad({ axes: [0.36, -0.5] })), { dx: 1, dy: -1 });
  assert.deepEqual(readDirection(makePad({ pressed: [BUTTONS.DPAD_LEFT], axes: [0.9, 0] })), { dx: -1, dy: 0 });
  assert.deepEqual(readDirection(makePad({ pressed: [BUTTONS.DPAD_UP, BUTTONS.DPAD_RIGHT] })), { dx: 1, dy: -1 });
});

test('GamepadController emits rising-edge button events without repeat', () => {
  const seen = [];
  const gp = new GamepadController({ onAction: (a) => seen.push(a) });

  gp.poll([makePad({ pressed: [BUTTONS.A, BUTTONS.RB] })], 100);
  gp.poll([makePad({ pressed: [BUTTONS.A, BUTTONS.RB] })], 200);
  gp.poll([makePad({ pressed: [] })], 300);
  gp.poll([makePad({ pressed: [BUTTONS.A, BUTTONS.Y, BUTTONS.START] })], 400);

  assert.deepEqual(seen, [
    { type: 'a' },
    { type: 'rb' },
    { type: 'a' },
    { type: 'y' },
    { type: 'start' },
  ]);
});

test('GamepadController applies initial repeat delay and repeat interval for held direction', () => {
  const gp = new GamepadController({ initialRepeatMs: 250, repeatIntervalMs: 100 });
  const padRight = [makePad({ axes: [0.8, 0] })];
  const padIdle = [makePad()];

  assert.deepEqual(gp.poll(padRight, 1000), [{ type: 'move', dx: 1, dy: 0 }]);
  assert.deepEqual(gp.poll(padRight, 1150), []);
  assert.deepEqual(gp.poll(padRight, 1249), []);
  assert.deepEqual(gp.poll(padRight, 1250), [{ type: 'move', dx: 1, dy: 0 }]);
  assert.deepEqual(gp.poll(padRight, 1340), []);
  assert.deepEqual(gp.poll(padRight, 1350), [{ type: 'move', dx: 1, dy: 0 }]);

  // Releasing resets repeat state so the next press fires immediately.
  assert.deepEqual(gp.poll(padIdle, 1360), []);
  assert.deepEqual(gp.poll(padRight, 1370), [{ type: 'move', dx: 1, dy: 0 }]);
});

test('GamepadController resets cleanly when disconnected', () => {
  const gp = new GamepadController();
  assert.deepEqual(gp.poll([makePad({ pressed: [BUTTONS.B] })], 10), [{ type: 'b' }]);
  assert.deepEqual(gp.poll([null], 20), []);
  assert.deepEqual(gp.poll([makePad({ pressed: [BUTTONS.B] })], 30), [{ type: 'b' }]);
});

test('GamepadController accepts input from whichever connected controller is active', () => {
  const gp = new GamepadController();
  const idle = makePad();

  // Controller #1 is connected but idle; controller #2 sends input.
  assert.deepEqual(gp.poll([idle, makePad({ pressed: [BUTTONS.A] })], 100), [{ type: 'a' }]);
  assert.equal(gp.activeIndex, 1);

  // Holding A on controller #2 does not repeat.
  assert.deepEqual(gp.poll([idle, makePad({ pressed: [BUTTONS.A] })], 150), []);

  // Releasing controller #2 and using controller #1 switches active controller cleanly.
  assert.deepEqual(gp.poll([idle, idle], 200), []);
  assert.deepEqual(gp.poll([makePad({ axes: [-0.8, 0] }), idle], 250), [{ type: 'move', dx: -1, dy: 0 }]);
  assert.equal(gp.activeIndex, 0);

  // Switching back to controller #2 via button press works even while controller #1 is idle.
  assert.deepEqual(gp.poll([idle, makePad({ pressed: [BUTTONS.RB] })], 300), [{ type: 'rb' }]);
  assert.equal(gp.activeIndex, 1);
});

test('GamepadController start/stop manages requestAnimationFrame loop', () => {
  const callbacks = [];
  let cancelled = null;
  let calls = 0;
  const gp = new GamepadController({
    getGamepads: () => {
      calls++;
      return [];
    },
    requestFrame: (cb) => {
      callbacks.push(cb);
      return callbacks.length;
    },
    cancelFrame: (id) => {
      cancelled = id;
    },
  });

  gp.start();
  assert.equal(callbacks.length, 1);
  callbacks[0]();
  assert.equal(calls, 1);
  assert.equal(callbacks.length, 2);

  gp.stop();
  assert.equal(cancelled, 2);
  callbacks[1]();
  assert.equal(calls, 1);
});
