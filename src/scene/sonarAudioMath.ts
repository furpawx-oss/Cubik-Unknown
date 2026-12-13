export const SONAR_CHARGE_AUDIO_URL =
  '/assets/aistudio/juliush-laser-cannon-science-fiction-sound-9831-2026-12-11_7cfdb3fa.mp3';
export const SONAR_SHOCKWAVE_AUDIO_URL =
  '/assets/aistudio/sdanezis-heavy-cinematic-hybrid-whoosh-amp-sub-impact-transition-4-609668_179d60aa.mp3';
export const EAR_TRAUMA_LOOP_URL =
  '/assets/aistudio/pior-som-2026-12-11_9edd25f3.mp3';

// Exact duration of juliush-laser-cannon-science-fiction-sound-9831 (3.030204s)
export const SONAR_CHARGE_DURATION_SEC = 3.03;
export const SONAR_SHOCKWAVE_DURATION_SEC = 4.032;

export interface EarTraumaAudioInput {
  earPain: number; // 0..100 (head pain)
  perceivedPain: number; // 0..100 (systemic pain)
  tinnitusLevel: number; // 0..1
  earMuffle: number; // 0..1
  earTrauma: 'none' | 'temp' | 'perm';
  isDead: boolean;
  isInWorld: boolean;
  traumaSeverityBoost?: number; // 0..1 transient spike right after acoustic impact
}

export interface EarTraumaAudioParams {
  active: boolean;
  intensity: number; // 0..1
  gain: number; // 0..0.42
  playbackRate: number;
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.min(1, Math.max(0, val));
}

export function computeEarTraumaAudioParams(input: EarTraumaAudioInput): EarTraumaAudioParams {
  if (!input.isInWorld || input.isDead) {
    return { active: false, intensity: 0, gain: 0, playbackRate: 1.0 };
  }

  const headPainNorm = clamp01(input.earPain / 100);
  const sysPainNorm = clamp01(input.perceivedPain / 100);
  const tinnitusNorm = clamp01(input.tinnitusLevel);
  const muffleNorm = clamp01(input.earMuffle);
  const boostNorm = clamp01(input.traumaSeverityBoost ?? 0);

  // Temporary hearing loss acts as an unmistakable high-pitched warning punish ("toma cuidado");
  // permanent deafness settles into a lower muffled hum unless re-spiked by fresh acoustic impact.
  const traumaBase =
    input.earTrauma === 'temp'
      ? 0.84
      : input.earTrauma === 'perm'
        ? 0.42
        : 0;

  const hasAuditorySymptom =
    input.earTrauma !== 'none' ||
    tinnitusNorm >= 0.08 ||
    muffleNorm >= 0.12 ||
    headPainNorm >= 0.15 ||
    boostNorm >= 0.08;

  if (!hasAuditorySymptom) {
    return { active: false, intensity: 0, gain: 0, playbackRate: 1.0 };
  }

  // Dynamic intensity peaks loudly during temporary deafness warning, fresh spikes, and sharp ear pain
  const intensity = clamp01(
    Math.max(
      traumaBase + headPainNorm * 0.20 + boostNorm * 0.25,
      tinnitusNorm * 0.94 + headPainNorm * 0.18 + sysPainNorm * 0.06,
      headPainNorm * 0.62,
    ),
  );

  if (intensity <= 0.03) {
    return { active: false, intensity: 0, gain: 0, playbackRate: 1.0 };
  }

  const gain = Number((0.03 + Math.pow(intensity, 1.08) * 0.39).toFixed(4));
  const playbackRate = Number((0.97 + intensity * 0.09).toFixed(4));

  return {
    active: true,
    intensity,
    gain,
    playbackRate,
  };
}
