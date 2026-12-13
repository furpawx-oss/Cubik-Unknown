import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeThrowKinematics,
  MAX_BLOOD_DRIP_PROGRESS,
  stepBloodScreenDrip,
} from './gameplayMath';

test('blood screen drip creeps slowly downward, never exceeds 40%, and fades up when treated', () => {
  let state = { progress: 0, opacity: 0 };

  // Simulate 1 second of moderate bleeding
  for (let i = 0; i < 60; i++) {
    state = stepBloodScreenDrip(state, 0.5, 1 / 60);
  }
  assert.ok(state.progress > 0 && state.progress < MAX_BLOOD_DRIP_PROGRESS);
  assert.ok(state.opacity > 0.02);

  // Heavy bleeding over long duration still caps at MAX_BLOOD_DRIP_PROGRESS (40%)
  for (let i = 0; i < 1200; i++) {
    state = stepBloodScreenDrip(state, 1.0, 1 / 60);
  }
  assert.ok(state.progress <= MAX_BLOOD_DRIP_PROGRESS + 1e-6);
  const peakProgress = state.progress;
  const peakOpacity = state.opacity;

  // Stop bleeding: opacity decreases gradually while creeping upward (never instant snap)
  state = stepBloodScreenDrip(state, 0, 0.1);
  assert.ok(state.opacity > 0 && state.opacity < peakOpacity);
  assert.ok(state.progress > 0 && state.progress < peakProgress);

  // After sufficient time without bleeding, fully disappears
  for (let i = 0; i < 600; i++) {
    state = stepBloodScreenDrip(state, 0, 1 / 60);
  }
  assert.equal(state.opacity, 0);
  assert.equal(state.progress, 0);
});

test('throw kinematics computes heavier objects slower at same force and quick-drop gentle', () => {
  const drop = computeThrowKinematics(0.08, 0.45, 0, 0, 'right');
  assert.equal(drop.isQuickDrop, true);
  assert.ok(drop.speed <= 3.0);

  const knifeThrow = computeThrowKinematics(1.5, 0.45, 30, -20, 'right');
  const turretThrow = computeThrowKinematics(1.5, 6.5, 30, -20, 'right');

  assert.equal(knifeThrow.isQuickDrop, false);
  assert.equal(knifeThrow.force, 24.0);
  assert.equal(turretThrow.force, 24.0);
  assert.ok(knifeThrow.speed > turretThrow.speed, 'Lighter knife should travel faster than heavy turret');
  assert.ok(Math.abs(turretThrow.speed - 24.0 / 6.5) < 1e-5);
});
