export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface LaserCylinderTarget {
  feetPos: Vec3Like;
  radius: number;
  height: number;
}

export interface LaserTripHit {
  hit: boolean;
  distance: number;
  hitPoint: Vec3Like;
  relativeY: number;
}

/**
 * Exact ray-segment vs vertical player capsule/cylinder intersection for the
 * turret's near-invisible tripwire laser beam.
 */
export function intersectTurretLaserWithTarget(
  origin: Vec3Like,
  dir: Vec3Like,
  maxDistance: number,
  target: LaserCylinderTarget,
): LaserTripHit | null {
  if (maxDistance <= 0.05) return null;

  const dx = dir.x;
  const dy = dir.y;
  const dz = dir.z;
  const dirLenSq = dx * dx + dy * dy + dz * dz;
  if (dirLenSq < 1e-8) return null;

  const invLen = 1 / Math.sqrt(dirLenSq);
  const ndx = dx * invLen;
  const ndy = dy * invLen;
  const ndz = dz * invLen;

  const ox = origin.x - target.feetPos.x;
  const oz = origin.z - target.feetPos.z;
  const r = Math.max(0.15, target.radius);

  const a = ndx * ndx + ndz * ndz;
  const minY = target.feetPos.y - 0.05;
  const maxY = target.feetPos.y + Math.max(0.4, target.height);

  // Nearly vertical laser
  if (a < 1e-6) {
    if (ox * ox + oz * oz > r * r) return null;
    if (Math.abs(ndy) < 1e-6) return null;
    const t0 = (minY - origin.y) / ndy;
    const t1 = (maxY - origin.y) / ndy;
    const tEnter = Math.max(0, Math.min(t0, t1));
    const tExit = Math.min(maxDistance, Math.max(t0, t1));
    if (tEnter > tExit) return null;
    const py = origin.y + ndy * tEnter;
    return {
      hit: true,
      distance: tEnter,
      hitPoint: {
        x: origin.x + ndx * tEnter,
        y: py,
        z: origin.z + ndz * tEnter,
      },
      relativeY: py - target.feetPos.y,
    };
  }

  const b = 2 * (ox * ndx + oz * ndz);
  const c = ox * ox + oz * oz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const sqrtDisc = Math.sqrt(disc);
  const tMinXZ = (-b - sqrtDisc) / (2 * a);
  const tMaxXZ = (-b + sqrtDisc) / (2 * a);

  if (tMaxXZ < 0 || tMinXZ > maxDistance) return null;

  const tStart = Math.max(0, tMinXZ);
  const tEnd = Math.min(maxDistance, tMaxXZ);

  // Check if Y interval overlaps [minY, maxY] inside [tStart, tEnd]
  let tEnter = tStart;
  let tExit = tEnd;
  if (Math.abs(ndy) < 1e-6) {
    if (origin.y < minY || origin.y > maxY) return null;
  } else {
    const ty0 = (minY - origin.y) / ndy;
    const ty1 = (maxY - origin.y) / ndy;
    tEnter = Math.max(tEnter, Math.min(ty0, ty1));
    tExit = Math.min(tExit, Math.max(ty0, ty1));
  }

  if (tEnter > tExit || tEnter > maxDistance || tExit < 0) return null;

  const hitDist = Math.max(0, tEnter);
  const py = origin.y + ndy * hitDist;
  return {
    hit: true,
    distance: hitDist,
    hitPoint: {
      x: origin.x + ndx * hitDist,
      y: py,
      z: origin.z + ndz * hitDist,
    },
    relativeY: py - target.feetPos.y,
  };
}
