export const FALL_DAMAGE_MIN_SPEED = 14.8;
export const RAGDOLL_FALL_MIN_DROP_M = 3.2;

export interface RagdollFallInput {
  maxAirborneY: number;
  landingY: number;
  peakDownwardSpeed: number;
  gravity?: number;
}

export function computeEffectiveFallImpactSpeed(input: RagdollFallInput): number {
  const g = input.gravity ?? 30;
  const dropHeight = Math.max(0, input.maxAirborneY - input.landingY);
  const ballisticSpeed = dropHeight >= RAGDOLL_FALL_MIN_DROP_M ? Math.sqrt(2 * g * dropHeight) : 0;
  const effectiveSpeed = Math.max(ballisticSpeed, Math.max(0, input.peakDownwardSpeed));
  return effectiveSpeed >= FALL_DAMAGE_MIN_SPEED ? effectiveSpeed : 0;
}
