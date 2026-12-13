/**
 * Gerenciador de estado inteligente de Heartbeat (batimentos cardíacos via MP3).
 * Alterna entre variante 1 (leve) e variante 2 (intensa), com fade in/out, duração limitada,
 * cooldown, interrupção por prioridade e espaçamento quando crítico persistente.
 */

import type { MedicalHudState } from './medicalSystem';

// ═══════════════════════════════════════════════════════════════════════════
// CONSTANTES EDITÁVEIS DE HEARTBEAT
// ═══════════════════════════════════════════════════════════════════════════
export const HEARTBEAT_VOLUME_BAD = 0.42;
export const HEARTBEAT_VOLUME_CRITICAL = 0.78;
export const HEARTBEAT_FADE_IN_SEC = 0.65;
export const HEARTBEAT_FADE_OUT_SEC = 1.45;
export const HEARTBEAT_BURST_BAD_SEC = 3.8;
export const HEARTBEAT_BURST_CRITICAL_SEC = 5.4;
export const HEARTBEAT_COOLDOWN_BAD_SEC = 8.5;
export const HEARTBEAT_COOLDOWN_CRITICAL_SEC = 5.0;

export const HEARTBEAT_BLEED_TRIGGER = 28;
export const HEARTBEAT_BLOOD_LOSS_TRIGGER = 0.42;
export const HEARTBEAT_LOW_BLOOD_L_BAD = 3.55;
export const HEARTBEAT_LOW_BLOOD_L_CRITICAL = 2.85;
export const HEARTBEAT_LOW_PART_HP_BAD = 42;
export const HEARTBEAT_LOW_PART_HP_CRITICAL = 22;
export const HEARTBEAT_SHOCK_BAD = 26;
export const HEARTBEAT_SHOCK_CRITICAL = 52;
export const HEARTBEAT_PAIN_BAD = 52;
export const HEARTBEAT_PAIN_CRITICAL = 78;
export const HEARTBEAT_CONCUSSION_SEVERE = 42;

export type HeartbeatSeverity = 0 | 1 | 2;
export type HeartbeatVariant = 1 | 2;

export interface HeartbeatConditionInput {
  isDead: boolean;
  isInWorld: boolean;
  stage: MedicalHudState['stage'];
  bloodVolumeL: number;
  bloodLossPerMin: number;
  shock: number;
  pain: number;
  hasBrokenBone: boolean;
  hasDislocation: boolean;
  maxBleedAmount: number;
  maxConcussion: number;
  minPartHealth: number;
  severeConditionCount: number;
}

export interface HeartbeatDecision {
  severity: HeartbeatSeverity;
  intensity: number; // 0..1
  targetVolume: number;
  active: boolean;
  variantToStart: HeartbeatVariant | null;
  shouldFadeOut: boolean;
  playbackRate: number;
}

export function extractHeartbeatInput(
  medical: MedicalHudState,
  isInWorld: boolean,
): HeartbeatConditionInput {
  let hasBrokenBone = false;
  let hasDislocation = false;
  let maxBleedAmount = 0;
  let maxConcussion = 0;
  let minPartHealth = 100;
  let severeConditionCount = 0;

  for (const part of Object.values(medical.parts)) {
    if (part.fracture !== 'none' && !part.splinted) {
      hasBrokenBone = true;
    } else if (part.fracture !== 'none') {
      hasBrokenBone = true;
    }
    if (part.dislocated) {
      hasDislocation = true;
    }
    if (part.bleedAmount > maxBleedAmount) {
      maxBleedAmount = part.bleedAmount;
    }
    if (part.concussion > maxConcussion) {
      maxConcussion = part.concussion;
    }
    if (part.limbLoss !== 'full' && part.health < minPartHealth) {
      minPartHealth = part.health;
    }
    for (const cond of part.conditions) {
      if (!cond.isPositive && (cond.severity >= 5 || cond.intensity >= 50)) {
        severeConditionCount += 1;
      }
    }
  }

  return {
    isDead: medical.stage === 'morto',
    isInWorld,
    stage: medical.stage,
    bloodVolumeL: medical.bloodVolumeL,
    bloodLossPerMin: medical.bloodLossPerMin,
    shock: medical.shock,
    pain: medical.pain,
    hasBrokenBone,
    hasDislocation,
    maxBleedAmount,
    maxConcussion,
    minPartHealth,
    severeConditionCount,
  };
}

export function evaluateHeartbeatNeed(input: HeartbeatConditionInput): {
  severity: HeartbeatSeverity;
  intensity: number;
} {
  if (input.isDead || !input.isInWorld) {
    return { severity: 0, intensity: 0 };
  }

  const isCriticalStage =
    input.stage === 'critico' ||
    input.stage === 'inconsciente' ||
    input.bloodVolumeL <= HEARTBEAT_LOW_BLOOD_L_CRITICAL ||
    input.shock >= HEARTBEAT_SHOCK_CRITICAL ||
    input.pain >= HEARTBEAT_PAIN_CRITICAL ||
    input.minPartHealth <= HEARTBEAT_LOW_PART_HP_CRITICAL ||
    input.maxConcussion >= 65 ||
    input.severeConditionCount >= 4;

  const isBadState =
    isCriticalStage ||
    input.stage === 'debilitado' ||
    input.hasBrokenBone ||
    input.hasDislocation ||
    input.maxBleedAmount >= HEARTBEAT_BLEED_TRIGGER ||
    input.bloodLossPerMin >= HEARTBEAT_BLOOD_LOSS_TRIGGER ||
    input.bloodVolumeL <= HEARTBEAT_LOW_BLOOD_L_BAD ||
    input.shock >= HEARTBEAT_SHOCK_BAD ||
    input.pain >= HEARTBEAT_PAIN_BAD ||
    input.maxConcussion >= HEARTBEAT_CONCUSSION_SEVERE ||
    input.minPartHealth <= HEARTBEAT_LOW_PART_HP_BAD ||
    input.severeConditionCount >= 2;

  if (!isBadState) {
    return { severity: 0, intensity: 0 };
  }

  const bloodFactor = Math.max(0, (5.0 - input.bloodVolumeL) / 2.6);
  const shockFactor = input.shock / 100;
  const painFactor = input.pain / 100;
  const concussionFactor = input.maxConcussion / 100;
  const countFactor = Math.min(1, input.severeConditionCount / 5);

  const rawIntensity = Math.min(
    1,
    Math.max(
      isCriticalStage ? 0.64 : 0.28,
      bloodFactor * 0.45 +
        shockFactor * 0.38 +
        painFactor * 0.28 +
        concussionFactor * 0.22 +
        countFactor * 0.24,
    ),
  );

  return {
    severity: isCriticalStage ? 2 : 1,
    intensity: rawIntensity,
  };
}

export class HeartbeatStateMachine {
  private active = false;
  private activeSeverity: HeartbeatSeverity = 0;
  private activeVariant: HeartbeatVariant = 1;
  private lastPlayedVariant: HeartbeatVariant | null = null;
  private burstElapsed = 0;
  private cooldownRemaining = 0;
  private fadeAlpha = 0;
  private prevEvaluatedSeverity: HeartbeatSeverity = 0;

  public reset(): void {
    this.active = false;
    this.activeSeverity = 0;
    this.burstElapsed = 0;
    this.cooldownRemaining = 0;
    this.fadeAlpha = 0;
    this.prevEvaluatedSeverity = 0;
    this.lastPlayedVariant = null;
  }

  private pickVariant(severity: 1 | 2): HeartbeatVariant {
    // Prioriza variante 1 para situação ruim e variante 2 para situação crítica,
    // mas alterna entre as duas sempre que houver repetição consecutiva.
    const preferred: HeartbeatVariant = severity === 2 ? 2 : 1;
    if (this.lastPlayedVariant === preferred) {
      return preferred === 1 ? 2 : 1;
    }
    return preferred;
  }

  public update(dt: number, input: HeartbeatConditionInput): HeartbeatDecision {
    const safeDt = Math.max(0, Math.min(0.25, dt));
    const { severity, intensity } = evaluateHeartbeatNeed(input);

    if (this.cooldownRemaining > 0) {
      this.cooldownRemaining = Math.max(0, this.cooldownRemaining - safeDt);
    }

    // Se estado normalizou ou jogador morreu/saiu do mundo -> fade out suave
    if (severity === 0) {
      this.active = false;
      this.activeSeverity = 0;
      this.burstElapsed = 0;
      this.prevEvaluatedSeverity = 0;
      if (this.fadeAlpha > 0.001) {
        this.fadeAlpha = Math.max(0, this.fadeAlpha - safeDt / Math.max(0.1, HEARTBEAT_FADE_OUT_SEC));
      } else {
        this.fadeAlpha = 0;
      }
      return {
        severity: 0,
        intensity: 0,
        targetVolume: 0,
        active: this.fadeAlpha > 0.005,
        variantToStart: null,
        shouldFadeOut: true,
        playbackRate: 1.0,
      };
    }

    let variantToStart: HeartbeatVariant | null = null;
    const escalatedToCritical = severity === 2 && this.prevEvaluatedSeverity < 2;
    const newGraveEvent = this.prevEvaluatedSeverity === 0 && severity > 0;
    this.prevEvaluatedSeverity = severity;

    // 1. Um evento crítico pode interromper um burst leve (prioridade), sem ficar reiniciando em loop
    if (this.active && escalatedToCritical && this.activeSeverity === 1) {
      this.activeSeverity = 2;
      this.burstElapsed = 0;
      this.activeVariant = this.pickVariant(2);
      this.lastPlayedVariant = this.activeVariant;
      variantToStart = this.activeVariant;
    } else if (!this.active && (newGraveEvent || escalatedToCritical || this.cooldownRemaining <= 0)) {
      this.active = true;
      this.activeSeverity = severity;
      this.burstElapsed = 0;
      this.activeVariant = this.pickVariant(severity);
      this.lastPlayedVariant = this.activeVariant;
      variantToStart = this.activeVariant;
    }

    let targetVolume = 0;
    if (this.active) {
      this.burstElapsed += safeDt;
      const burstLimit =
        this.activeSeverity === 2 ? HEARTBEAT_BURST_CRITICAL_SEC : HEARTBEAT_BURST_BAD_SEC;

      if (this.burstElapsed >= burstLimit) {
        this.active = false;
        const baseCooldown =
          severity === 2 ? HEARTBEAT_COOLDOWN_CRITICAL_SEC : HEARTBEAT_COOLDOWN_BAD_SEC;
        // Intervalo proporcional à gravidade: quanto mais grave, menor o espaçamento entre rajadas
        const scale = Math.max(0.55, 1.18 - intensity * 0.52);
        this.cooldownRemaining = baseCooldown * scale;
      }
    }

    if (this.active) {
      this.fadeAlpha = Math.min(1, this.fadeAlpha + safeDt / Math.max(0.05, HEARTBEAT_FADE_IN_SEC));
      const baseMaxVol =
        severity === 2 ? HEARTBEAT_VOLUME_CRITICAL : HEARTBEAT_VOLUME_BAD;
      targetVolume = baseMaxVol * (0.55 + 0.45 * intensity) * this.fadeAlpha;
    } else {
      this.fadeAlpha = Math.max(0, this.fadeAlpha - safeDt / Math.max(0.1, HEARTBEAT_FADE_OUT_SEC));
      const baseMaxVol =
        severity === 2 ? HEARTBEAT_VOLUME_CRITICAL : HEARTBEAT_VOLUME_BAD;
      targetVolume = baseMaxVol * (0.55 + 0.45 * intensity) * this.fadeAlpha;
    }

    return {
      severity,
      intensity,
      targetVolume: Math.max(0, Math.min(1, targetVolume)),
      active: this.fadeAlpha > 0.005 || this.active,
      variantToStart,
      shouldFadeOut: !this.active && this.fadeAlpha > 0,
      playbackRate: severity === 2 ? 1.04 + intensity * 0.14 : 0.96 + intensity * 0.08,
    };
  }
}
