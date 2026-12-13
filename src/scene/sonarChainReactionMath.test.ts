import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLAST_RADIUS_MINA,
  BLAST_RADIUS_SOUND_CANNON,
  BLAST_RADIUS_TURRET,
  CHAIN_REACTION_MAX_DELAY_SEC,
  CHAIN_REACTION_MIN_DELAY_SEC,
  planImmediateUniversalChain,
  planSonarZoneAndChainReactions,
} from './sonarChainReactionMath';

test('sonar detonates mines and turrets strictly inside level 2 danger radius and ignores outside', () => {
  const plan = planSonarZoneAndChainReactions(
    { x: 0, y: 0, z: 0 },
    [
      { id: 1, kind: 'mina', x: 18, y: 0, z: 0 },
      { id: 2, kind: 'turret', x: -23.5, y: 0, z: 0 },
      { id: 3, kind: 'mina', x: 35, y: 0, z: 0 },
      { id: 4, kind: 'turret', x: 0, y: 0, z: 26 },
    ],
  );

  assert.deepEqual(plan, [
    { id: 1, kind: 'mina', delaySec: 0 },
    { id: 2, kind: 'turret', delaySec: 0 },
  ]);
});

test('mine chain reaction propagates outward in staggered delay waves', () => {
  const plan = planSonarZoneAndChainReactions(
    { x: 0, y: 0, z: 0 },
    [
      { id: 10, kind: 'mina', x: 20, y: 0, z: 0 },
      { id: 11, kind: 'mina', x: 29, y: 0, z: 0 },
      { id: 12, kind: 'pulso', x: 38, y: 0, z: 0 },
      { id: 13, kind: 'mina', x: 60, y: 0, z: 0 },
    ],
  );

  assert.deepEqual(plan, [
    { id: 10, kind: 'mina', delaySec: 0 },
    { id: 11, kind: 'mina', delaySec: 0.16 },
    { id: 12, kind: 'pulso', delaySec: 0.32 },
  ]);
});

test('blast radius hierarchy: turret < mina << sound cannon', () => {
  assert.ok(BLAST_RADIUS_TURRET < BLAST_RADIUS_MINA);
  assert.ok(BLAST_RADIUS_SOUND_CANNON > BLAST_RADIUS_MINA * 1.4);
});

test('universal chain triggers all explosive kinds (including sonar) once with 0.05..0.30s distance delay', () => {
  const already = new Set<number>([100, 104]);
  const targets = planImmediateUniversalChain(
    100,
    'mina',
    { x: 0, y: 0, z: 0 },
    [
      { id: 100, kind: 'mina', x: 0, y: 0, z: 0 },
      { id: 101, kind: 'sonar', x: 3.0, y: 0, z: 0 },
      { id: 102, kind: 'turret', x: 9.0, y: 0, z: 0 },
      { id: 103, kind: 'pulso', x: 25.0, y: 0, z: 0 }, // outside mina trigger radius
      { id: 104, kind: 'mina', x: 2.0, y: 0, z: 0 }, // already detonated guard
    ],
    already,
  );

  assert.equal(targets.length, 2);
  assert.equal(targets[0].id, 101);
  assert.equal(targets[0].kind, 'sonar');
  assert.equal(targets[1].id, 102);
  assert.ok(targets[0].delaySec >= CHAIN_REACTION_MIN_DELAY_SEC);
  assert.ok(targets[1].delaySec <= CHAIN_REACTION_MAX_DELAY_SEC);
  assert.ok(targets[0].delaySec < targets[1].delaySec);
});
