/**
 * Matemática e constantes de explosões, destrutibilidade e reações em cadeia universais.
 * Todos os parâmetros (raios, danos, tempos e massa de empurrão) são editáveis no topo.
 */

// ═══════════════════════════════════════════════════════════════════════════
// CONSTANTES EDITÁVEIS DE EXPLOSÕES E REAÇÃO EM CADEIA
// ═══════════════════════════════════════════════════════════════════════════
export const SONAR_ZONE_LEVEL2_RADIUS = 24.0;
export const MINE_CHAIN_RADIUS = 11.5;
export const MINE_CHAIN_STEP_DELAY_SEC = 0.16;

export const CHAIN_REACTION_MIN_DELAY_SEC = 0.05;
export const CHAIN_REACTION_MAX_DELAY_SEC = 0.30;

// Raios de dano & alcance de reação em cadeia por tipo
export const BLAST_RADIUS_MINA = 12.0;
export const BLAST_RADIUS_PULSO = 10.5;
export const BLAST_RADIUS_TURRET = 8.4; // Maior e mais destrutivo que antes, ainda < mina
export const BLAST_RADIUS_SOUND_CANNON = 20.5; // Muito maior que a mina

export const CHAIN_TRIGGER_RADIUS_MINA = 11.5;
export const CHAIN_TRIGGER_RADIUS_PULSO = 10.0;
export const CHAIN_TRIGGER_RADIUS_TURRET = 8.0;
export const CHAIN_TRIGGER_RADIUS_SOUND_CANNON = 19.5;

export const DEVICE_MAX_HP_MINA = 35;
export const DEVICE_MAX_HP_PULSO = 40;
export const DEVICE_MAX_HP_TURRET = 75;
export const DEVICE_MAX_HP_SOUND_CANNON = 90;

export type ExplosiveKind = 'mina' | 'pulso' | 'turret' | 'sonar';

export interface PlacedHazardNode {
  id: number;
  kind: ExplosiveKind;
  x: number;
  y: number;
  z: number;
}

export interface ScheduledChainExplosion {
  id: number;
  kind: 'mina' | 'pulso' | 'turret';
  delaySec: number;
}

export interface UniversalChainTarget {
  id: number;
  kind: ExplosiveKind;
  delaySec: number;
  distance: number;
}

export function getChainTriggerRadius(kind: ExplosiveKind): number {
  switch (kind) {
    case 'mina':
      return CHAIN_TRIGGER_RADIUS_MINA;
    case 'pulso':
      return CHAIN_TRIGGER_RADIUS_PULSO;
    case 'turret':
      return CHAIN_TRIGGER_RADIUS_TURRET;
    case 'sonar':
      return CHAIN_TRIGGER_RADIUS_SOUND_CANNON;
  }
}

export function getBlastDamageRadius(kind: ExplosiveKind): number {
  switch (kind) {
    case 'mina':
      return BLAST_RADIUS_MINA;
    case 'pulso':
      return BLAST_RADIUS_PULSO;
    case 'turret':
      return BLAST_RADIUS_TURRET;
    case 'sonar':
      return BLAST_RADIUS_SOUND_CANNON;
  }
}

export function getDeviceMaxHp(kind: ExplosiveKind): number {
  switch (kind) {
    case 'mina':
      return DEVICE_MAX_HP_MINA;
    case 'pulso':
      return DEVICE_MAX_HP_PULSO;
    case 'turret':
      return DEVICE_MAX_HP_TURRET;
    case 'sonar':
      return DEVICE_MAX_HP_SOUND_CANNON;
  }
}

/**
 * Calcula reação em cadeia universal direta a partir de uma explosão em `originPos`.
 * Garante que nenhum ID em `alreadyDetonatedIds` seja disparado duas vezes (sem loop infinito)
 * e calcula o atraso proporcional à distância entre 0.05s e 0.30s.
 */
export function planImmediateUniversalChain(
  originId: number,
  originKind: ExplosiveKind,
  originPos: { x: number; y: number; z: number },
  candidates: readonly PlacedHazardNode[],
  alreadyDetonatedIds: ReadonlySet<number>,
): UniversalChainTarget[] {
  const radius = getChainTriggerRadius(originKind);
  const targets: UniversalChainTarget[] = [];

  for (const cand of candidates) {
    if (cand.id === originId || alreadyDetonatedIds.has(cand.id)) {
      continue;
    }
    const dist = Math.hypot(
      cand.x - originPos.x,
      cand.y - originPos.y,
      cand.z - originPos.z,
    );
    if (dist <= radius) {
      const ratio = Math.min(1, Math.max(0, dist / Math.max(0.01, radius)));
      const delaySec = Number(
        (
          CHAIN_REACTION_MIN_DELAY_SEC +
          (CHAIN_REACTION_MAX_DELAY_SEC - CHAIN_REACTION_MIN_DELAY_SEC) * ratio
        ).toFixed(4),
      );
      targets.push({
        id: cand.id,
        kind: cand.kind,
        delaySec,
        distance: Number(dist.toFixed(3)),
      });
    }
  }

  targets.sort((a, b) => a.delaySec - b.delaySec || a.id - b.id);
  return targets;
}

export function planSonarZoneAndChainReactions(
  sonarPos: { x: number; y: number; z: number },
  hazards: PlacedHazardNode[],
  sonarDangerRadius = SONAR_ZONE_LEVEL2_RADIUS,
  chainRadius = MINE_CHAIN_RADIUS,
  stepDelaySec = MINE_CHAIN_STEP_DELAY_SEC,
): ScheduledChainExplosion[] {
  const triggered = new Map<number, ScheduledChainExplosion>();
  const queue: Array<{ node: PlacedHazardNode; delaySec: number }> = [];

  for (const h of hazards) {
    if (h.kind === 'sonar') continue;
    const dist = Math.hypot(h.x - sonarPos.x, h.y - sonarPos.y, h.z - sonarPos.z);
    if (dist <= sonarDangerRadius) {
      const entry: ScheduledChainExplosion = { id: h.id, kind: h.kind, delaySec: 0 };
      triggered.set(h.id, entry);
      if (h.kind === 'mina' || h.kind === 'pulso') {
        queue.push({ node: h, delaySec: 0 });
      }
    }
  }

  let head = 0;
  while (head < queue.length) {
    const current = queue[head++];
    for (const candidate of hazards) {
      if (candidate.kind !== 'mina' && candidate.kind !== 'pulso') continue;
      if (triggered.has(candidate.id)) continue;
      const dist = Math.hypot(
        candidate.x - current.node.x,
        candidate.y - current.node.y,
        candidate.z - current.node.z,
      );
      if (dist <= chainRadius) {
        const nextDelay = Number((current.delaySec + stepDelaySec).toFixed(4));
        const entry: ScheduledChainExplosion = {
          id: candidate.id,
          kind: candidate.kind,
          delaySec: nextDelay,
        };
        triggered.set(candidate.id, entry);
        queue.push({ node: candidate, delaySec: nextDelay });
      }
    }
  }

  return Array.from(triggered.values()).sort((a, b) => a.delaySec - b.delaySec || a.id - b.id);
}
