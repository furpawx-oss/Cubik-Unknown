import test from 'node:test';
import assert from 'node:assert/strict';
import { computeEffectiveFallImpactSpeed } from './fallDamageMath';

test('low hops and ground collapses produce zero fall damage impact', () => {
  assert.equal(
    computeEffectiveFallImpactSpeed({
      maxAirborneY: 1.4,
      landingY: 0.35,
      peakDownwardSpeed: 5.5,
    }),
    0,
  );
});

test('high pulso launch drop computes damaging impact speed equivalent to falling from height', () => {
  const speed = computeEffectiveFallImpactSpeed({
    maxAirborneY: 8.5,
    landingY: 0.4,
    peakDownwardSpeed: 12.0,
    gravity: 30,
  });
  // sqrt(2 * 30 * 8.1) = sqrt(486) ≈ 22.04 m/s
  assert.ok(speed > 21.5 && speed < 22.5);
});
