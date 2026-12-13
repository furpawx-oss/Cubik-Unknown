/**
 * Configuração centralizada e estrita de áudio MP3 (ZERO áudio sintetizado procedural).
 * Edite apenas as constantes abaixo para ajustar arquivos MP3, volumes, distâncias e pitches.
 * Chaves vazias ([] ou null) permanecem em silêncio absoluto.
 */

// ═══════════════════════════════════════════════════════════════════════════
// CONSTANTES EDITÁVEIS DE VOLUME, ALCANCE ESPACIAL E PITCH
// ═══════════════════════════════════════════════════════════════════════════
export const AUDIO_MASTER_VOLUME = 0.78;

export const VOLUME_MINA_EXPLOSAO = 1.0;
export const VOLUME_MINA_BEEP = 0.65;
export const VOLUME_MINA_PRESS = 0.78;
export const VOLUME_PULSO_BEEP = 0.75;
export const VOLUME_PULSO_EXPLOSAO = 1.0;
export const VOLUME_TURRET_TIRO = 0.88;
export const VOLUME_TURRET_RECARGA = 0.78;
export const VOLUME_TURRET_EXPLOSAO = 0.88;
export const VOLUME_SONAR_CARGA = 0.78;
export const VOLUME_SONAR_PULSO = 0.94;
export const VOLUME_SOUND_CANNON_EXPLOSAO = 1.25; // Mais forte que a mina
export const VOLUME_OSSO_QUEBRANDO = 0.82;
export const VOLUME_FACA_CORTE = 0.82;
export const VOLUME_ARREMESSO = 0.65;
export const VOLUME_IMPACTO = 0.62;

export const PITCH_TURRET_EXPLOSAO_MIN = 1.04;
export const PITCH_TURRET_EXPLOSAO_MAX = 1.14;
export const PITCH_SOUND_CANNON_EXPLOSAO = 0.72; // Mais grave e pesado que a mina

export const SPATIAL_REF_DISTANCE_BLAST = 7.5;
export const SPATIAL_MAX_DISTANCE_BLAST = 85.0;
export const SPATIAL_ROLLOFF_BLAST = 1.05;

export const SPATIAL_REF_DISTANCE_DEFAULT = 3.5;
export const SPATIAL_MAX_DISTANCE_DEFAULT = 45.0;
export const SPATIAL_ROLLOFF_DEFAULT = 1.15;

export type SoundKey =
  | 'osso_quebrando'
  | 'turret_tiro'
  | 'turret_recarga'
  | 'turret_explosao'
  | 'mina_beep'
  | 'mina_press'
  | 'mina_explosao'
  | 'pulso_beep'
  | 'pulso_explosao'
  | 'sonar_carga'
  | 'sonar_pulso'
  | 'sound_cannon_explosao'
  | 'heartbeat_leve'
  | 'heartbeat_critico'
  | 'ouvido_trauma'
  | 'faca_corte'
  | 'faca_acerto'
  | 'arremesso'
  | 'impacto'
  | 'passo'
  | 'gemido'
  | 'respiracao'
  | 'click'
  | 'teclado_digitando';

export const SONS: Record<SoundKey, readonly string[]> = {
  osso_quebrando: [
    '/assets/aistudio/osso_quebrando_96820bbf.mp3',
    '/assets/aistudio/osso_quebrando_1_2c3b5afb.mp3',
    '/assets/aistudio/osso_quebrando_2_4da789ad.mp3',
    '/assets/aistudio/osso_quebrando_3_42783070.mp3',
    '/assets/aistudio/osso_quebrando_4_5181111d.mp3',
  ],
  turret_tiro: ['/assets/aistudio/tiro_c0c13f20.mp3'],
  turret_recarga: ['/assets/aistudio/turrent_recarregando_c6bce92d.mp3'],
  turret_explosao: [
    '/assets/aistudio/mina_16f4eed0.mp3',
    '/assets/aistudio/mina_2_3effabb0.mp3',
    '/assets/aistudio/mina_3_3ee1f238.mp3',
  ],
  mina_beep: ['/assets/aistudio/beep_mina_fef38e83.mp3'],
  mina_press: ['/assets/aistudio/pressionando_bot_o_da_mina_1ec978d2.mp3'],
  mina_explosao: [
    '/assets/aistudio/mina_16f4eed0.mp3',
    '/assets/aistudio/mina_2_3effabb0.mp3',
    '/assets/aistudio/mina_3_3ee1f238.mp3',
  ],
  pulso_beep: ['/assets/aistudio/beep_ativado_pulsar_f6be1bd3.mp3'],
  pulso_explosao: ['/assets/aistudio/explos_o_bomba_pulsar_3342809e.mp3'],
  sonar_carga: ['/assets/aistudio/juliush-laser-cannon-science-fiction-sound-9831-2026-12-11_7cfdb3fa.mp3'],
  sonar_pulso: ['/assets/aistudio/sdanezis-heavy-cinematic-hybrid-whoosh-amp-sub-impact-transition-4-609668_179d60aa.mp3'],
  sound_cannon_explosao: [
    '/assets/aistudio/nuclear-explosion_AJfBuI6_077e6ddf.mp3',
  ],
  heartbeat_leve: ['/assets/aistudio/heartbeat.mp3'],
  heartbeat_critico: ['/assets/aistudio/heartbeat.mp3'],
  ouvido_trauma: ['/assets/aistudio/pior-som-2026-12-11_9edd25f3.mp3'],

  // Chaves sem MP3 configurado permanecem silenciosas (zero fallback sintetizado)
  faca_corte: [],
  faca_acerto: [],
  arremesso: [],
  impacto: [],
  passo: [],
  gemido: [],
  respiracao: [],
  click: ['/assets/aistudio/hud_click.mp3'],
  teclado_digitando: ['/assets/aistudio/teclado_digitando.mp3'],
};

export function getAllConfiguredAudioUrls(): string[] {
  const unique = new Set<string>();
  for (const list of Object.values(SONS)) {
    for (const url of list) {
      if (url && url.trim().length > 0) unique.add(url);
    }
  }
  return Array.from(unique);
}
