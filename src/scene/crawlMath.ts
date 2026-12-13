export type LimbLossStage = 'none' | 'distal' | 'full';

export interface CrawlStateInput {
  isDead: boolean;
  shock: number;
  perceivedPain: number;
  consciousness: number;
  leftLegLoss: LimbLossStage;
  rightLegLoss: LimbLossStage;
  leftArmLoss: LimbLossStage;
  rightArmLoss: LimbLossStage;
}

export interface CrawlStateResult {
  bothLegsLost: boolean;
  isCrawling: boolean;
  shouldFaint: boolean;
  canStandUp: boolean;
  crawlSpeedMultiplier: number;
  canHoldLeftHand: boolean;
  canHoldRightHand: boolean;
  canHoldAnyHand: boolean;
}

export function evaluateCrawlAndHands(input: CrawlStateInput): CrawlStateResult {
  const bothLegsLost = input.leftLegLoss !== 'none' && input.rightLegLoss !== 'none';
  const withinPainTolerance =
    !input.isDead &&
    input.shock < 10 &&
    input.perceivedPain <= 99 &&
    input.consciousness > 18;

  // Missing legs alone NO LONGER force fainting as long as shock/pain/consciousness stay within threshold
  const shouldFaint = input.isDead || !withinPainTolerance;
  const isCrawling = bothLegsLost && withinPainTolerance;
  const canStandUp = !input.isDead && !bothLegsLost && withinPainTolerance && input.consciousness > 22;

  // Missing both arms reduces pull leverage further while crawling
  const usableArms =
    (input.leftArmLoss === 'none' ? 1 : 0) + (input.rightArmLoss === 'none' ? 1 : 0);
  const crawlSpeedMultiplier = !isCrawling
    ? 1.0
    : usableArms === 2
      ? 0.25
      : usableArms === 1
        ? 0.17
        : 0.1;

  const canHoldLeftHand = !input.isDead && input.leftArmLoss === 'none';
  const canHoldRightHand = !input.isDead && input.rightArmLoss === 'none';

  return {
    bothLegsLost,
    isCrawling,
    shouldFaint,
    canStandUp,
    crawlSpeedMultiplier,
    canHoldLeftHand,
    canHoldRightHand,
    canHoldAnyHand: canHoldLeftHand || canHoldRightHand,
  };
}
