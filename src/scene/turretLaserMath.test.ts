import assert from 'node:assert/strict';
import test from 'node:test';
import { intersectTurretLaserWithTarget } from './turretLaserMath';

test('intersectTurretLaserWithTarget hits player standing directly in laser path', () => {
  const origin = { x: 0, y: 1.0, z: -5 };
  const dir = { x: 0, y: 0, z: 1 };
  const maxDistance = 15;
  const target = {
    feetPos: { x: 0, y: 0, z: 0 },
    radius: 0.4,
    height: 1.8,
  };

  const hit = intersectTurretLaserWithTarget(origin, dir, maxDistance, target);
  assert.ok(hit !== null, 'Should hit player capsule');
  assert.equal(hit.hit, true);
  // Distance from z = -5 to cylinder front boundary z = -0.4 is 4.6m
  assert.ok(Math.abs(hit.distance - 4.6) < 0.05, `Expected distance around 4.6, got ${hit.distance}`);
  assert.ok(Math.abs(hit.relativeY - 1.0) < 0.05, `Expected relativeY around 1.0, got ${hit.relativeY}`);
  assert.ok(Math.abs(hit.hitPoint.z - (-0.4)) < 0.05);
});

test('intersectTurretLaserWithTarget returns null when laser points away or misses horizontally', () => {
  const origin = { x: 0, y: 1.0, z: -5 };
  const dir = { x: 0, y: 0, z: -1 }; // pointing away
  const maxDistance = 15;
  const target = {
    feetPos: { x: 0, y: 0, z: 0 },
    radius: 0.4,
    height: 1.8,
  };

  assert.equal(intersectTurretLaserWithTarget(origin, dir, maxDistance, target), null);

  // Offset along X by 2m (outside radius 0.4)
  const missedSide = intersectTurretLaserWithTarget(
    { x: 2.0, y: 1.0, z: -5 },
    { x: 0, y: 0, z: 1 },
    maxDistance,
    target,
  );
  assert.equal(missedSide, null);
});

test('intersectTurretLaserWithTarget returns null when laser passes above head or below feet', () => {
  const target = {
    feetPos: { x: 0, y: 0, z: 0 },
    radius: 0.4,
    height: 1.8,
  };

  // Above head (y = 2.5, height is 1.8)
  const above = intersectTurretLaserWithTarget(
    { x: 0, y: 2.5, z: -5 },
    { x: 0, y: 0, z: 1 },
    15,
    target,
  );
  assert.equal(above, null);

  // Below feet (y = -0.5, feet at y = 0)
  const below = intersectTurretLaserWithTarget(
    { x: 0, y: -0.5, z: -5 },
    { x: 0, y: 0, z: 1 },
    15,
    target,
  );
  assert.equal(below, null);
});

test('intersectTurretLaserWithTarget returns null when player is out of range', () => {
  const target = {
    feetPos: { x: 0, y: 0, z: 10 },
    radius: 0.4,
    height: 1.8,
  };
  // Laser range is only 5m, player is at 10m
  const outOfRange = intersectTurretLaserWithTarget(
    { x: 0, y: 1.0, z: 0 },
    { x: 0, y: 0, z: 1 },
    5.0,
    target,
  );
  assert.equal(outOfRange, null);
});
