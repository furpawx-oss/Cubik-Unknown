import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateKnifeMeleeHitTarget,
  resolvePlayerAgainstOthers,
  resolvePlayerCapsulePair,
} from './multiplayerCombatMath';

test('capsule pair collision separates overlapping players horizontally and ignores dead', () => {
  const overlap = resolvePlayerCapsulePair(
    { id: 'a', x: 0, y: 0, z: 0 },
    { id: 'b', x: 0.3, y: 0, z: 0 },
  );
  assert.equal(overlap.collided, true);
  assert.ok(overlap.pushAx < 0);
  assert.ok(overlap.pushBx > 0);

  const deadSkip = resolvePlayerCapsulePair(
    { id: 'a', x: 0, y: 0, z: 0 },
    { id: 'b', x: 0.2, y: 0, z: 0, dead: true },
  );
  assert.equal(deadSkip.collided, false);
});

test('resolvePlayerAgainstOthers pushes local capsule clear of close remote players', () => {
  const res = resolvePlayerAgainstOthers(
    { id: 'local', x: 5, y: 0, z: 5 },
    [{ id: 'remote', x: 5.25, y: 0, z: 5 }],
  );
  assert.ok(res.dx < 0);
  assert.deepEqual(res.collidedWith, ['remote']);
});

test('knife melee hitbox hits target directly in front within range and rejects behind/too far', () => {
  const hitTorso = evaluateKnifeMeleeHitTarget(
    { x: 0, y: 1.5, z: 0 },
    { x: 0, y: 0, z: -1 },
    0,
    0,
    { id: 'p2', x: 0, y: 0, z: -1.35 },
  );
  assert.ok(hitTorso);
  assert.equal(hitTorso.part, 'tronco');

  const hitHead = evaluateKnifeMeleeHitTarget(
    { x: 0, y: 1.5, z: 0 },
    { x: 0, y: 0.35, z: -0.93 },
    0,
    0.35,
    { id: 'p2', x: 0, y: 0, z: -1.35 },
  );
  assert.ok(hitHead);
  assert.equal(hitHead.part, 'cabeca');

  const behind = evaluateKnifeMeleeHitTarget(
    { x: 0, y: 1.5, z: 0 },
    { x: 0, y: 0, z: -1 },
    0,
    0,
    { id: 'p2', x: 0, y: 0, z: 1.2 },
  );
  assert.equal(behind, null);
});
