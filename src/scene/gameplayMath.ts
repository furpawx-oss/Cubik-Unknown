export interface BloodDripState {
  /** Normalized downward coverage from top of viewport: 0 = top edge, 0.40 = max 40% screen height */
  progress: number;
  /** Current visual opacity of the blood GIF: 0 .. ~0.58 */
  opacity: number;
}

export const MAX_BLOOD_DRIP_PROGRESS = 0.4;

/**
 * Advances the blood screen GIF descent and fade-out smoothly per frame.
 * - While bleeding: creeps slowly down from top (transparent) to at most 40% screen height,
 *   becoming progressively more opaque as it descends; speed and max opacity scale with severity.
 * - Once bleeding stops: gradually fades opacity while creeping slightly back upward until gone.
 */
export function stepBloodScreenDrip(
  current: BloodDripState,
  bleedRatio: number,
  dt: number,
): BloodDripState {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  const bleed = Math.max(0, Math.min(1, bleedRatio));

  if (bleed > 0.015) {
    const severity = Math.min(1, bleed * 1.15);
    const maxProgress = 0.24 + severity * (MAX_BLOOD_DRIP_PROGRESS - 0.24);
    const maxOpacity = 0.42 + severity * 0.36;
    const descentRate = 0.048 + severity * 0.085;

    let nextProgress = Math.max(current.progress, 0.04);
    if (nextProgress < maxProgress) {
      nextProgress = Math.min(maxProgress, nextProgress + descentRate * safeDt);
    } else {
      // Bleed severity dropped slightly: ease back gently toward updated ceiling
      nextProgress = Math.max(maxProgress, nextProgress - safeDt * 0.04);
    }

    const depthFactor = Math.min(1, nextProgress / MAX_BLOOD_DRIP_PROGRESS);
    // Starts faint/transparent at top and grows visibly richer as it creeps downward
    const targetOpacity = maxOpacity * (0.28 + 0.72 * Math.pow(depthFactor, 0.75));
    const lerpAlpha = 1 - Math.exp(-3.6 * safeDt);
    const nextOpacity = current.opacity + (targetOpacity - current.opacity) * lerpAlpha;

    return {
      progress: nextProgress,
      opacity: Math.max(0, Math.min(0.78, nextOpacity)),
    };
  }

  // Bleeding stopped: gently fade opacity while creeping slightly back up
  if (current.opacity <= 0.002 && current.progress <= 0.002) {
    return { progress: 0, opacity: 0 };
  }

  const nextOpacity = Math.max(0, current.opacity - safeDt * 0.18);
  const nextProgress = Math.max(0, current.progress - safeDt * 0.065);
  return {
    progress: nextOpacity <= 0.002 ? 0 : nextProgress,
    opacity: nextOpacity <= 0.002 ? 0 : nextOpacity,
  };
}

export interface ThrowKinematicsResult {
  isQuickDrop: boolean;
  chargeNorm: number;
  force: number;
  speed: number;
  pitchSpin: number;
  yawSpin: number;
  rollSpin: number;
}

/**
 * Pure physics kinematics for Q hold-to-throw (v = force / mass) and last-150ms mouse flick spin.
 */
export function computeThrowKinematics(
  heldDurationSec: number,
  massKg: number,
  flickX: number,
  flickY: number,
  hand: 'left' | 'right',
): ThrowKinematicsResult {
  const safeMass = Math.max(0.15, massKg);
  const isQuickDrop = heldDurationSec < 0.2;
  const chargeNorm = isQuickDrop ? 0 : Math.min(1, Math.max(0, heldDurationSec / 1.5));
  const easedCharge = 1 - Math.pow(1 - chargeNorm, 2);

  const force = isQuickDrop ? 2.2 * safeMass : 5.5 + (24.0 - 5.5) * easedCharge;
  const rawSpeed = force / safeMass;
  const speed = isQuickDrop
    ? Math.min(3.0, Math.max(1.2, rawSpeed))
    : Math.min(26.0, Math.max(2.2, rawSpeed));

  const fx = Math.max(-90, Math.min(90, flickX));
  const fy = Math.max(-90, Math.min(90, flickY));

  return {
    isQuickDrop,
    chargeNorm,
    force,
    speed,
    pitchSpin: -fy * 0.12 - (isQuickDrop ? 1.5 : 5.5),
    yawSpin: fx * 0.14,
    rollSpin: fx * 0.06 + (hand === 'right' ? -1.8 : 1.8),
  };
}
