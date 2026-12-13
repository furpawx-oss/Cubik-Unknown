/**
 * Matemática pura de combate multiplayer e colisão física entre jogadores.
 * Usada tanto no cliente (previsão suave / detecção local) quanto no servidor/host autoritativo.
 */

import type { BodyPartId } from './medicalSystem';

// ═══════════════════════════════════════════════════════════════════════════
// CONSTANTES EDITÁVEIS DE COLISÃO E COMBATE MULTIPLAYER
// ═══════════════════════════════════════════════════════════════════════════
export const PLAYER_COLLISION_RADIUS = 0.42;
export const PLAYER_COLLISION_HEIGHT = 1.80;
export const PLAYER_PUSH_SEPARATION_FACTOR = 0.56;

export const KNIFE_MELEE_RANGE_METERS = 2.05;
export const KNIFE_MELEE_COOLDOWN_SEC = 0.44;
export const KNIFE_MELEE_MIN_FORWARD_DOT = 0.52;
export const KNIFE_MELEE_DAMAGE_HEAD = 42;
export const KNIFE_MELEE_DAMAGE_TORSO = 32;
export const KNIFE_MELEE_DAMAGE_LIMB = 26;

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface PlayerColliderSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  dead?: boolean;
  ragdoll?: boolean;
}

export function resolvePlayerCapsulePair(
  a: PlayerColliderSnapshot,
  b: PlayerColliderSnapshot,
  radius = PLAYER_COLLISION_RADIUS,
  pushStrength = PLAYER_PUSH_SEPARATION_FACTOR,
): { pushAx: number; pushAz: number; pushBx: number; pushBz: number; collided: boolean } {
  if (a.dead || b.dead) {
    return { pushAx: 0, pushAz: 0, pushBx: 0, pushBz: 0, collided: false };
  }
  const verticalGap = Math.abs(a.y - b.y);
  if (verticalGap > PLAYER_COLLISION_HEIGHT) {
    return { pushAx: 0, pushAz: 0, pushBx: 0, pushBz: 0, collided: false };
  }

  let dx = a.x - b.x;
  let dz = a.z - b.z;
  let dist = Math.hypot(dx, dz);
  const minDist = radius * 2;
  if (dist >= minDist) {
    return { pushAx: 0, pushAz: 0, pushBx: 0, pushBz: 0, collided: false };
  }

  if (dist < 0.0001) {
    dx = 1;
    dz = 0;
    dist = 1;
  }
  const nx = dx / dist;
  const nz = dz / dist;
  const overlap = (minDist - dist) * pushStrength;

  return {
    pushAx: nx * overlap,
    pushAz: nz * overlap,
    pushBx: -nx * overlap,
    pushBz: -nz * overlap,
    collided: true,
  };
}

export function resolvePlayerAgainstOthers(
  self: PlayerColliderSnapshot,
  others: readonly PlayerColliderSnapshot[],
  radius = PLAYER_COLLISION_RADIUS,
): { dx: number; dz: number; collidedWith: string[] } {
  let totalDx = 0;
  let totalDz = 0;
  const collidedWith: string[] = [];

  for (const other of others) {
    if (other.id === self.id) continue;
    const res = resolvePlayerCapsulePair(
      { ...self, x: self.x + totalDx, z: self.z + totalDz },
      other,
      radius,
      0.55,
    );
    if (res.collided) {
      totalDx += res.pushAx;
      totalDz += res.pushAz;
      collidedWith.push(other.id);
    }
  }

  return { dx: totalDx, dz: totalDz, collidedWith };
}

export function evaluateKnifeMeleeHitTarget(
  attackerOrigin: Vec3Like,
  attackerForward: Vec3Like,
  attackerYaw: number,
  attackerPitch: number,
  target: PlayerColliderSnapshot,
): { hit: boolean; distance: number; part: BodyPartId; damage: number } | null {
  if (target.dead) return null;

  // Distância horizontal até o corpo do alvo
  const targetCenterY = target.y + (target.ragdoll ? 0.35 : 1.05);
  const dx = target.x - attackerOrigin.x;
  const dy = targetCenterY - attackerOrigin.y;
  const dz = target.z - attackerOrigin.z;
  const dist = Math.hypot(dx, dy, dz);

  if (dist > KNIFE_MELEE_RANGE_METERS + 0.35 || dist < 0.05) {
    return null;
  }

  const invD = 1 / dist;
  const dirX = dx * invD;
  const dirY = dy * invD;
  const dirZ = dz * invD;

  const fwdLen = Math.hypot(attackerForward.x, attackerForward.y, attackerForward.z) || 1;
  const dot =
    (dirX * attackerForward.x + dirY * attackerForward.y + dirZ * attackerForward.z) / fwdLen;
  if (dot < KNIFE_MELEE_MIN_FORWARD_DOT) {
    return null;
  }

  // Determina qual parte do corpo foi atingida com base na inclinação vertical e lateral relativa
  let part: BodyPartId = 'tronco';
  let damage = KNIFE_MELEE_DAMAGE_TORSO;

  if (attackerPitch > 0.22 && !target.ragdoll) {
    part = 'cabeca';
    damage = KNIFE_MELEE_DAMAGE_HEAD;
  } else if (attackerPitch < -0.26) {
    const rightX = Math.cos(attackerYaw);
    const rightZ = -Math.sin(attackerYaw);
    const sideDot = dirX * rightX + dirZ * rightZ;
    part = sideDot >= 0 ? 'pernaDireita' : 'pernaEsquerda';
    damage = KNIFE_MELEE_DAMAGE_LIMB;
  } else {
    const rightX = Math.cos(attackerYaw);
    const rightZ = -Math.sin(attackerYaw);
    const sideDot = dirX * rightX + dirZ * rightZ;
    if (Math.abs(sideDot) > 0.24) {
      part = sideDot >= 0 ? 'bracoDireito' : 'bracoEsquerdo';
      damage = KNIFE_MELEE_DAMAGE_LIMB;
    }
  }

  return {
    hit: true,
    distance: Number(dist.toFixed(3)),
    part,
    damage,
  };
}
