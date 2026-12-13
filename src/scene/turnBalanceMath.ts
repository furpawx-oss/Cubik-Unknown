export type NeckWhipSeverity = 'none' | 'dislocate' | 'break';

export interface RapidTurnEvaluation {
  peakAngularSpeedRadSec: number;
  lostBalance: boolean;
  neckInjury: NeckWhipSeverity;
}

export const TURN_BALANCE_THRESHOLD_RAD_SEC = 24.0;
export const TURN_NECK_DISLOCATE_THRESHOLD_RAD_SEC = 46.0;
export const TURN_NECK_BREAK_THRESHOLD_RAD_SEC = 64.0;

/**
 * Evaluates whether a rapid camera turn rate (rad/s over a short movement window)
 * causes balance loss (ragdoll fall) or cervical dislocation/fracture.
 */
export function evaluateRapidCameraTurn(
  peakAngularSpeedRadSec: number,
  options?: { standingUp?: boolean; ragdollActive?: boolean; dizzyMultiplier?: number },
): RapidTurnEvaluation {
  if (
    !Number.isFinite(peakAngularSpeedRadSec) ||
    peakAngularSpeedRadSec <= 0 ||
    options?.standingUp ||
    options?.ragdollActive
  ) {
    return {
      peakAngularSpeedRadSec: 0,
      lostBalance: false,
      neckInjury: 'none',
    };
  }

  // Concussion / dizziness makes losing balance slightly easier
  const dizzyScale = 1 + Math.min(0.35, Math.max(0, options?.dizzyMultiplier ?? 0) * 0.25);
  const effectiveSpeed = peakAngularSpeedRadSec * dizzyScale;

  if (effectiveSpeed >= TURN_NECK_BREAK_THRESHOLD_RAD_SEC) {
    return {
      peakAngularSpeedRadSec: effectiveSpeed,
      lostBalance: true,
      neckInjury: 'break',
    };
  }

  if (effectiveSpeed >= TURN_NECK_DISLOCATE_THRESHOLD_RAD_SEC) {
    return {
      peakAngularSpeedRadSec: effectiveSpeed,
      lostBalance: true,
      neckInjury: 'dislocate',
    };
  }

  if (effectiveSpeed >= TURN_BALANCE_THRESHOLD_RAD_SEC) {
    return {
      peakAngularSpeedRadSec: effectiveSpeed,
      lostBalance: true,
      neckInjury: 'none',
    };
  }

  return {
    peakAngularSpeedRadSec: effectiveSpeed,
    lostBalance: false,
    neckInjury: 'none',
  };
}
