import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canTurretFireCycle,
  computeBoneBreakPlaybackParams,
  computeBoneBreakStaggerDelayMs,
  nextTurretCycleOnReloadEnded,
  nextTurretCycleOnShotEnded,
  nextTurretCycleOnShotStart,
  pickNonRepeatingIndex,
} from './audioSelectionMath';

test('pickNonRepeatingIndex never repeats previous clip index', () => {
  for (let prev = 0; prev < 5; prev++) {
    const picked = pickNonRepeatingIndex(5, prev, () => prev / 5);
    assert.notEqual(picked, prev);
    assert.ok(picked >= 0 && picked < 5);
  }
});

test('bone break playback variance stays within 0.92..1.08 rate and 0.90..1.10 gain', () => {
  const low = computeBoneBreakPlaybackParams(() => 0);
  const high = computeBoneBreakPlaybackParams(() => 0.9999);
  assert.equal(low.playbackRate, 0.92);
  assert.equal(low.volumeScale, 0.9);
  assert.ok(high.playbackRate <= 1.08 && high.playbackRate >= 1.07);
  assert.ok(high.volumeScale <= 1.1 && high.volumeScale >= 1.09);
});

test('simultaneous bone break stagger caps at 3 and staggers 40..120ms', () => {
  assert.equal(computeBoneBreakStaggerDelayMs(0), 0);
  const d1 = computeBoneBreakStaggerDelayMs(1, () => 0.5);
  assert.ok(d1 !== null && d1 >= 40 && d1 <= 120);
  const d2 = computeBoneBreakStaggerDelayMs(2, () => 0.5);
  assert.ok(d2 !== null && d2 >= 80 && d2 <= 240);
  assert.equal(computeBoneBreakStaggerDelayMs(3), null);
});

test('turret shot -> reload -> idle cycle enforces non-overlapping sequential cadence', () => {
  let state = nextTurretCycleOnShotStart('idle');
  assert.equal(state, 'firing');
  assert.equal(canTurretFireCycle(state), false);

  state = nextTurretCycleOnShotEnded(state);
  assert.equal(state, 'reloading');
  assert.equal(canTurretFireCycle(state), false);

  state = nextTurretCycleOnReloadEnded(state);
  assert.equal(state, 'idle');
  assert.equal(canTurretFireCycle(state), true);
});
