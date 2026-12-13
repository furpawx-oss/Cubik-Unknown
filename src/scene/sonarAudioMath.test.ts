import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeEarTraumaAudioParams,
  SONAR_CHARGE_DURATION_SEC,
} from './sonarAudioMath';

test('SONAR_CHARGE_DURATION_SEC matches full juliush MP3 duration', () => {
  assert.ok(Math.abs(SONAR_CHARGE_DURATION_SEC - 3.03) < 0.01);
});

test('computeEarTraumaAudioParams is silent when healthy, dead, or out of world', () => {
  const healthy = computeEarTraumaAudioParams({
    earPain: 0,
    perceivedPain: 0,
    tinnitusLevel: 0,
    earMuffle: 0,
    earTrauma: 'none',
    isDead: false,
    isInWorld: true,
  });
  assert.equal(healthy.active, false);
  assert.equal(healthy.gain, 0);

  const dead = computeEarTraumaAudioParams({
    earPain: 90,
    perceivedPain: 95,
    tinnitusLevel: 0.9,
    earMuffle: 0.9,
    earTrauma: 'perm',
    isDead: true,
    isInWorld: true,
  });
  assert.equal(dead.active, false);
  assert.equal(dead.gain, 0);

  const menu = computeEarTraumaAudioParams({
    earPain: 80,
    perceivedPain: 80,
    tinnitusLevel: 0.8,
    earMuffle: 0.8,
    earTrauma: 'temp',
    isDead: false,
    isInWorld: false,
  });
  assert.equal(menu.active, false);
  assert.equal(menu.gain, 0);
});

test('computeEarTraumaAudioParams scales dynamically from ear pain to temp loss to complete deafness', () => {
  const earPainOnly = computeEarTraumaAudioParams({
    earPain: 35,
    perceivedPain: 20,
    tinnitusLevel: 0.15,
    earMuffle: 0,
    earTrauma: 'none',
    isDead: false,
    isInWorld: true,
  });
  const tempLoss = computeEarTraumaAudioParams({
    earPain: 45,
    perceivedPain: 40,
    tinnitusLevel: 0.48,
    earMuffle: 0.58,
    earTrauma: 'temp',
    isDead: false,
    isInWorld: true,
  });
  const permDeafness = computeEarTraumaAudioParams({
    earPain: 85,
    perceivedPain: 70,
    tinnitusLevel: 0.85,
    earMuffle: 0.78,
    earTrauma: 'perm',
    isDead: false,
    isInWorld: true,
    traumaSeverityBoost: 0.8,
  });

  assert.equal(earPainOnly.active, true);
  assert.equal(tempLoss.active, true);
  assert.equal(permDeafness.active, true);
  assert.ok(earPainOnly.gain < tempLoss.gain, 'temp hearing loss should be louder than mild ear pain');
  assert.ok(tempLoss.gain < permDeafness.gain, 'complete deafness + spike should be louder than temp loss');
});
