export const BONE_BREAK_AUDIO_URLS = [
  '/assets/aistudio/osso_quebrando_96820bbf.mp3',
  '/assets/aistudio/osso_quebrando_1_2c3b5afb.mp3',
  '/assets/aistudio/osso_quebrando_2_4da789ad.mp3',
  '/assets/aistudio/osso_quebrando_3_42783070.mp3',
  '/assets/aistudio/osso_quebrando_4_5181111d.mp3',
] as const;

export const TURRET_SHOT_AUDIO_URL = '/assets/aistudio/tiro_c0c13f20.mp3';
export const TURRET_RELOAD_AUDIO_URL = '/assets/aistudio/turrent_recarregando_c6bce92d.mp3';

export const MINE_BEEP_AUDIO_URL = '/assets/aistudio/beep_mina_fef38e83.mp3';
export const MINE_PRESS_AUDIO_URL = '/assets/aistudio/pressionando_bot_o_da_mina_1ec978d2.mp3';
export const MINE_EXPLODE_AUDIO_URLS = [
  '/assets/aistudio/mina_16f4eed0.mp3',
  '/assets/aistudio/mina_2_3effabb0.mp3',
  '/assets/aistudio/mina_3_3ee1f238.mp3',
] as const;

export const PULSE_BEEP_AUDIO_URL = '/assets/aistudio/beep_ativado_pulsar_f6be1bd3.mp3';
export const PULSE_EXPLODE_AUDIO_URL = '/assets/aistudio/explos_o_bomba_pulsar_3342809e.mp3';

export const HEARTBEAT_AUDIO_URLS = [
  '/assets/aistudio/heart_beat_8ccf707e.mp3',
  '/assets/aistudio/heart_beat_2_b22b7026.mp3',
] as const;


export function pickNonRepeatingIndex(
  count: number,
  lastIndex: number,
  rng: () => number = Math.random,
): number {
  if (count <= 1) return 0;
  let idx = Math.floor(rng() * count) % count;
  if (idx === lastIndex) {
    idx = (idx + 1 + Math.floor(rng() * (count - 1))) % count;
  }
  return idx;
}

export function computeBoneBreakPlaybackParams(
  rng: () => number = Math.random,
): { playbackRate: number; volumeScale: number } {
  // Subtle natural variation: pitch 0.92..1.08, volume ±10% (0.90..1.10)
  const playbackRate = Number((0.92 + rng() * 0.16).toFixed(4));
  const volumeScale = Number((0.9 + rng() * 0.2).toFixed(4));
  return { playbackRate, volumeScale };
}

export function computeBoneBreakStaggerDelayMs(
  queuedAheadCount: number,
  rng: () => number = Math.random,
): number | null {
  // Max 3 simultaneous/staggered sounds at once
  if (queuedAheadCount >= 3) return null;
  if (queuedAheadCount <= 0) return 0;
  // 40..120ms stagger per simultaneous bone break
  return Math.round(queuedAheadCount * (40 + rng() * 80));
}

export type TurretAudioCycleState = 'idle' | 'firing' | 'reloading';

export type TurretAudioPhase = TurretAudioCycleState;

export function transitionTurretAudioPhase(
  state: TurretAudioCycleState,
  event: 'fire' | 'shot_ended' | 'reload_ended',
): TurretAudioCycleState {
  if (event === 'fire') return nextTurretCycleOnShotStart(state);
  if (event === 'shot_ended') return nextTurretCycleOnShotEnded(state);
  return nextTurretCycleOnReloadEnded(state);
}

export function canTurretFireCycle(state: TurretAudioCycleState): boolean {
  return state === 'idle';
}

export function nextTurretCycleOnShotStart(state: TurretAudioCycleState): TurretAudioCycleState {
  return state === 'idle' ? 'firing' : state;
}

export function nextTurretCycleOnShotEnded(state: TurretAudioCycleState): TurretAudioCycleState {
  return state === 'firing' ? 'reloading' : state;
}

export function nextTurretCycleOnReloadEnded(state: TurretAudioCycleState): TurretAudioCycleState {
  return state === 'reloading' ? 'idle' : state;
}
