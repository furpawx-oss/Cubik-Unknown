import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCrawlAndHands } from './crawlMath';

test('legless player crawls instead of fainting when pain and shock are within tolerance', () => {
  const res = evaluateCrawlAndHands({
    isDead: false,
    shock: 6,
    perceivedPain: 72,
    consciousness: 85,
    leftLegLoss: 'full',
    rightLegLoss: 'distal',
    leftArmLoss: 'none',
    rightArmLoss: 'none',
  });

  assert.equal(res.bothLegsLost, true);
  assert.equal(res.shouldFaint, false);
  assert.equal(res.isCrawling, true);
  assert.equal(res.canStandUp, false);
  assert.equal(res.crawlSpeedMultiplier, 0.25);
});

test('legless player faints if pain exceeds limit or shock spikes', () => {
  const res = evaluateCrawlAndHands({
    isDead: false,
    shock: 14,
    perceivedPain: 100,
    consciousness: 60,
    leftLegLoss: 'full',
    rightLegLoss: 'full',
    leftArmLoss: 'none',
    rightArmLoss: 'none',
  });

  assert.equal(res.shouldFaint, true);
  assert.equal(res.isCrawling, false);
});

test('missing hand disables holding item on that side only, losing both disables both', () => {
  const oneLost = evaluateCrawlAndHands({
    isDead: false,
    shock: 0,
    perceivedPain: 20,
    consciousness: 100,
    leftLegLoss: 'none',
    rightLegLoss: 'none',
    leftArmLoss: 'none',
    rightArmLoss: 'distal',
  });
  assert.equal(oneLost.canHoldLeftHand, true);
  assert.equal(oneLost.canHoldRightHand, false);
  assert.equal(oneLost.canHoldAnyHand, true);

  const bothLost = evaluateCrawlAndHands({
    isDead: false,
    shock: 0,
    perceivedPain: 20,
    consciousness: 100,
    leftLegLoss: 'none',
    rightLegLoss: 'none',
    leftArmLoss: 'full',
    rightArmLoss: 'distal',
  });
  assert.equal(bothLost.canHoldLeftHand, false);
  assert.equal(bothLost.canHoldRightHand, false);
  assert.equal(bothLost.canHoldAnyHand, false);
});
