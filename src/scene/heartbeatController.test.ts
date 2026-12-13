import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HEARTBEAT_BURST_BAD_SEC,
  HEARTBEAT_COOLDOWN_BAD_SEC,
  HeartbeatConditionInput,
  HeartbeatStateMachine,
} from './heartbeatController';

function baseHealthy(): HeartbeatConditionInput {
  return {
    isDead: false,
    isInWorld: true,
    stage: 'saudavel',
    bloodVolumeL: 5.0,
    bloodLossPerMin: 0,
    shock: 0,
    pain: 0,
    hasBrokenBone: false,
    hasDislocation: false,
    maxBleedAmount: 0,
    maxConcussion: 0,
    minPartHealth: 100,
    severeConditionCount: 0,
  };
}

test('healthy state keeps heartbeat silent', () => {
  const sm = new HeartbeatStateMachine();
  const d = sm.update(0.1, baseHealthy());
  assert.equal(d.severity, 0);
  assert.equal(d.active, false);
  assert.equal(d.variantToStart, null);
  assert.equal(d.targetVolume, 0);
});

test('bad injury triggers burst then fades out and waits cooldown before repeating with alternating variant', () => {
  const sm = new HeartbeatStateMachine();
  const injured: HeartbeatConditionInput = {
    ...baseHealthy(),
    stage: 'ferido',
    hasBrokenBone: true,
    pain: 58,
  };

  const first = sm.update(0.05, injured);
  assert.equal(first.severity, 1);
  assert.equal(first.variantToStart, 1);
  assert.equal(first.active, true);

  // Run through burst duration so it fades out naturally
  let decision = first;
  for (let i = 0; i < Math.ceil((HEARTBEAT_BURST_BAD_SEC + 0.5) / 0.1); i++) {
    decision = sm.update(0.1, injured);
  }
  assert.equal(decision.shouldFadeOut, true);

  // Immediately after fade-out, cooldown must prevent tight looping
  const duringCooldown = sm.update(0.1, injured);
  assert.equal(duringCooldown.variantToStart, null);

  // Wait full cooldown -> resumes with alternating variant (2 instead of 1)
  let resumedVariant: 1 | 2 | null = null;
  for (let i = 0; i < Math.ceil((HEARTBEAT_COOLDOWN_BAD_SEC + 2) / 0.2); i++) {
    const d = sm.update(0.2, injured);
    if (d.variantToStart) {
      resumedVariant = d.variantToStart;
      break;
    }
  }
  assert.equal(resumedVariant, 2);
});

test('critical condition interrupts mild burst once without restarting loop on repeated ticks', () => {
  const sm = new HeartbeatStateMachine();
  const mild: HeartbeatConditionInput = {
    ...baseHealthy(),
    stage: 'ferido',
    hasDislocation: true,
  };
  const d1 = sm.update(0.05, mild);
  assert.equal(d1.variantToStart, 1);

  const critical: HeartbeatConditionInput = {
    ...mild,
    stage: 'critico',
    bloodVolumeL: 2.5,
    shock: 68,
  };
  const d2 = sm.update(0.05, critical);
  assert.equal(d2.severity, 2);
  assert.equal(d2.variantToStart, 2);

  // Next tick in same critical state must NOT restart audio in a loop
  const d3 = sm.update(0.05, critical);
  assert.equal(d3.variantToStart, null);
});
