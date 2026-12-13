export type RagdollLieSide = 'face_down' | 'face_up' | 'side_left' | 'side_right';

export function classifyRagdollLieSide(
  chestWorldY: number,
  rightWorldY: number,
): RagdollLieSide {
  // Check lateral roll first when chest is roughly parallel to the ground
  if (Math.abs(chestWorldY) < 0.48) {
    return rightWorldY >= 0 ? 'side_right' : 'side_left';
  }
  return chestWorldY < 0 ? 'face_down' : 'face_up';
}

export function computeGroundCollisionLift(
  minBodyExtremityWorldY: number,
  groundY = 0,
  safetyMargin = 0.004,
): number {
  const targetFloor = groundY + safetyMargin;
  return minBodyExtremityWorldY < targetFloor ? targetFloor - minBodyExtremityWorldY : 0;
}
