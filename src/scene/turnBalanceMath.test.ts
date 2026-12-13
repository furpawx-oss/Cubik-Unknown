import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateRapidCameraTurn,
  TURN_BALANCE_THRESHOLD_RAD_SEC,
  TURN_NECK_DISLOCATE_THRESHOLD_RAD_SEC,
  TURN_NECK_BREAK_THRESHOLD_RAD_SEC,
} from './turnBalanceMath';

test('evaluateRapidCameraTurn returns none under normal slow looking speed', () => {
  const normalTurn = evaluateRapidCameraTurn(5.0);
  assert.equal(normalTurn.lostBalance, false);
  assert.equal(normalTurn.neckInjury, 'none');

  const briskLook = evaluateRapidCameraTurn(18.0);
  assert.equal(briskLook.lostBalance, false);
  assert.equal(briskLook.neckInjury, 'none');
});

test('evaluateRapidCameraTurn triggers balance loss ragdoll when crossing balance threshold', () => {
  const tripTurn = evaluateRapidCameraTurn(TURN_BALANCE_THRESHOLD_RAD_SEC + 1.0);
  assert.equal(tripTurn.lostBalance, true);
  assert.equal(tripTurn.neckInjury, 'none');
});

test('evaluateRapidCameraTurn triggers cervical dislocation when crossing dislocate threshold', () => {
  const dislocateTurn = evaluateRapidCameraTurn(TURN_NECK_DISLOCATE_THRESHOLD_RAD_SEC + 1.0);
  assert.equal(dislocateTurn.lostBalance, true);
  assert.equal(dislocateTurn.neckInjury, 'dislocate');
});

test('evaluateRapidCameraTurn triggers cervical break when crossing neck break threshold', () => {
  const breakTurn = evaluateRapidCameraTurn(TURN_NECK_BREAK_THRESHOLD_RAD_SEC + 5.0);
  assert.equal(breakTurn.lostBalance, true);
  assert.equal(breakTurn.neckInjury, 'break');
});

test('evaluateRapidCameraTurn ignores when already in ragdoll or standing up', () => {
  const inRagdoll = evaluateRapidCameraTurn(100.0, { ragdollActive: true });
  assert.equal(inRagdoll.lostBalance, false);
  assert.equal(inRagdoll.neckInjury, 'none');

  const standingUp = evaluateRapidCameraTurn(100.0, { standingUp: true });
  assert.equal(standingUp.lostBalance, false);
  assert.equal(standingUp.neckInjury, 'none');
});

test('evaluateRapidCameraTurn applies dizziness scale', () => {
  // Speed 20 rad/s is normally below 24 rad/s threshold
  const sober = evaluateRapidCameraTurn(20.0, { dizzyMultiplier: 0 });
  assert.equal(sober.lostBalance, false);

  // With high dizziness multiplier (e.g. 1.0), effective speed is 20 * (1 + 0.25) = 25 rad/s >= 24
  const dizzy = evaluateRapidCameraTurn(20.0, { dizzyMultiplier: 1.0 });
  assert.equal(dizzy.lostBalance, true);
});
