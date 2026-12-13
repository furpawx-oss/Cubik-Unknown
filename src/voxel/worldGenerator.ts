import { FastNoise } from './noise';
import { BlockId } from './blockTypes';
import { BiomeConfig, BiomeType, determineBiome } from './biomes';

export const CHUNK_SIZE_X = 16;
export const CHUNK_SIZE_Z = 16;
export const CHUNK_HEIGHT = 128;

export interface ChunkVoxels {
  cx: number;
  cz: number;
  voxels: Uint8Array;
  heightMap: Int16Array;
  biomeMap: Uint8Array;
}

export function getVoxelIndex(lx: number, y: number, lz: number): number {
  return (y * CHUNK_SIZE_Z + lz) * CHUNK_SIZE_X + lx;
}

export function get2DIndex(lx: number, lz: number): number {
  return lz * CHUNK_SIZE_X + lx;
}

/**
 * Convert a seed string or number to a 32-bit integer (deterministic hash).
 */
export function parseSeed(seedInput: string | number): number {
  if (typeof seedInput === 'number') {
    return Math.floor(seedInput) | 0;
  }
  const str = String(seedInput).trim();
  if (/^-?\d+$/.test(str)) {
    return parseInt(str, 10) | 0;
  }
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash | 0;
}

/**
 * TerraForged & Tectonic Inspired World Generator for Voxel WebGL Engine.
 * Implements multi-scale noise blending, tectonic plate folding (ridged multifractals),
 * river drainage carving, and continuous regional biomes.
 */
export class WorldGenerator {
  public seed: number;
  private continentalNoise: FastNoise; // Macro: plate tectonics & continentalness
  private tectonicNoise: FastNoise;    // Macro-Meso: mountain ranges & fault lines
  private regionalNoise: FastNoise;    // Meso: temperature & moisture
  private erosionNoise: FastNoise;     // Meso: river networks & valley carving
  private detailNoise: FastNoise;      // Micro: surface bumps & rock details
  private caveNoise: FastNoise;        // 3D: underground cave systems

  constructor(seedInput: string | number = 1337) {
    this.seed = parseSeed(seedInput);
    this.continentalNoise = new FastNoise(this.seed);
    this.tectonicNoise = new FastNoise(this.seed + 1111);
    this.regionalNoise = new FastNoise(this.seed + 2222);
    this.erosionNoise = new FastNoise(this.seed + 3333);
    this.detailNoise = new FastNoise(this.seed + 4444);
    this.caveNoise = new FastNoise(this.seed + 5555);
  }

  public getClimate(wx: number, wz: number) {
    const temperature = this.regionalNoise.fbm2(wx * 0.002, wz * 0.002, 3, 2.0, 0.5);
    const moisture = this.regionalNoise.fbm2(wx * 0.0025 + 5000, wz * 0.0025 + 5000, 3, 2.0, 0.5);
    const continentalness = this.continentalNoise.fbm2(wx * 0.0012, wz * 0.0012, 4, 2.0, 0.5);
    return { temperature, moisture, continentalness };
  }

  /**
   * TerraForged / Tectonic inspired heightmap calculation.
   * Combines continental plates, tectonic mountain folding, river valley erosion, and micro detail.
   */
  public getTerrainHeight(wx: number, wz: number): { height: number; biome: BiomeConfig } {
    const { temperature, moisture, continentalness } = this.getClimate(wx, wz);
    const biome = determineBiome(temperature, moisture, continentalness);

    // 1. Base continental elevation (sea level around y = 28)
    const baseElevation = 26 + continentalness * 18;

    // 2. Tectonic Plate Folding (Ridged multifractal mountains)
    // Tectonic noise creates dramatic mountain cordilheiras along fault lines where continentalness is high
    const tectonicFactor = Math.max(0, (continentalness - 0.2) / 0.8);
    const tectonicRidge = this.tectonicNoise.ridged2(wx * 0.0045, wz * 0.0045, 5, 2.0, 0.55);
    const mountainBoost = Math.pow(tectonicRidge, 1.3) * 52 * tectonicFactor;

    // 3. Rolling Hills (Intermediate frequency)
    const hills = this.erosionNoise.fbm2(wx * 0.012, wz * 0.012, 3, 2.0, 0.5);
    const hillVariation = hills * biome.heightVariation;

    let h = baseElevation + mountainBoost + hillVariation;

    // 4. River Valley & Drainage Carving (Tectonic erosion simulation)
    // Domain warp the coordinates to simulate organic meandering river networks
    const warpX = wx + this.erosionNoise.simplex2(wx * 0.003, wz * 0.003) * 35;
    const warpZ = wz + this.erosionNoise.simplex2(wx * 0.003 + 150, wz * 0.003 + 150) * 35;
    const riverVal = Math.abs(this.erosionNoise.simplex2(warpX * 0.005, warpZ * 0.005));
    const RIVER_THRESHOLD = 0.055;

    if (riverVal < RIVER_THRESHOLD && continentalness > -0.2) {
      const t = riverVal / RIVER_THRESHOLD; // 0 at river center, 1 at bank
      const carveDepth = Math.cos(t * Math.PI * 0.5) * 12;
      h -= carveDepth;
    }

    // 5. Micro surface roughness
    const micro = this.detailNoise.simplex2(wx * 0.05, wz * 0.05) * 1.2;
    h += micro;

    const finalHeight = Math.round(Math.max(4, Math.min(CHUNK_HEIGHT - 16, h)));
    return { height: finalHeight, biome };
  }

  public isCave(wx: number, y: number, wz: number, surfaceHeight: number): boolean {
    if (y <= 2 || y >= surfaceHeight - 6) return false;

    // 3D Simplex noise cheese & worm cave networks
    const n1 = this.caveNoise.simplex3(wx * 0.03, y * 0.04, wz * 0.03);
    const n2 = this.caveNoise.simplex3(wx * 0.03 + 400, y * 0.04 + 400, wz * 0.03 + 400);

    const tunnel = Math.abs(n1) < 0.09 && Math.abs(n2) < 0.09;
    const cavern = n1 > 0.58;

    return tunnel || cavern;
  }

  public generateChunk(cx: number, cz: number): ChunkVoxels {
    const totalVoxels = CHUNK_SIZE_X * CHUNK_SIZE_Z * CHUNK_HEIGHT;
    const voxels = new Uint8Array(totalVoxels);
    const heightMap = new Int16Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);
    const biomeMap = new Uint8Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);

    const worldStartX = cx * CHUNK_SIZE_X;
    const worldStartZ = cz * CHUNK_SIZE_Z;

    // 1. Calculate heightmap and biomes using continuous global coordinates
    for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
      const wz = worldStartZ + lz;
      for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
        const wx = worldStartX + lx;
        const info = this.getTerrainHeight(wx, wz);
        const idx2d = get2DIndex(lx, lz);
        heightMap[idx2d] = info.height;
        biomeMap[idx2d] = info.biome.type;
      }
    }

    // 2. Fill block strata with seamless boundary consistency
    for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
      const wz = worldStartZ + lz;
      for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
        const wx = worldStartX + lx;
        const idx2d = get2DIndex(lx, lz);
        const surfaceHeight = heightMap[idx2d];
        const biomeType = biomeMap[idx2d] as BiomeType;

        // Slope check for rocky cliffs
        const hE = this.getTerrainHeight(wx + 1, wz).height;
        const hW = this.getTerrainHeight(wx - 1, wz).height;
        const hN = this.getTerrainHeight(wx, wz + 1).height;
        const hS = this.getTerrainHeight(wx, wz - 1).height;
        const maxSlope = Math.max(
          Math.abs(hE - surfaceHeight),
          Math.abs(hW - surfaceHeight),
          Math.abs(hN - surfaceHeight),
          Math.abs(hS - surfaceHeight),
        );
        const isCliff = maxSlope >= 2;

        for (let y = 0; y < CHUNK_HEIGHT; y++) {
          const vIdx = getVoxelIndex(lx, y, lz);

          if (y > surfaceHeight) {
            voxels[vIdx] = BlockId.AIR;
            continue;
          }

          // 3D Caverns
          if (this.isCave(wx, y, wz, surfaceHeight)) {
            voxels[vIdx] = BlockId.AIR;
            continue;
          }

          // Surface block
          if (y === surfaceHeight) {
            if (isCliff || (biomeType === BiomeType.MOUNTAINS && surfaceHeight > 48)) {
              voxels[vIdx] = BlockId.STONE;
            } else {
              voxels[vIdx] = BlockId.GRASS;
            }
            continue;
          }

          // Subsurface layers
          if (y >= surfaceHeight - 3) {
            if (isCliff || (biomeType === BiomeType.MOUNTAINS && surfaceHeight > 48)) {
              voxels[vIdx] = BlockId.STONE;
            } else {
              voxels[vIdx] = BlockId.DIRT;
            }
            continue;
          }

          // Deep underground Stone
          voxels[vIdx] = BlockId.STONE;
        }
      }
    }

    // 3. Decorate Trees deterministically based on seed and global coordinates
    this.decorateTrees(cx, cz, voxels, heightMap, biomeMap);

    return { cx, cz, voxels, heightMap, biomeMap };
  }

  private decorateTrees(
    cx: number,
    cz: number,
    voxels: Uint8Array,
    heightMap: Int16Array,
    biomeMap: Uint8Array,
  ) {
    let rndSeed = (this.seed * 31 + cx * 7919 + cz * 104729) >>> 0;
    const nextRandom = () => {
      rndSeed = (rndSeed * 1664525 + 1013904223) >>> 0;
      return rndSeed / 4294967296;
    };

    const setVoxel = (lx: number, y: number, lz: number, id: BlockId) => {
      if (lx < 0 || lx >= CHUNK_SIZE_X || lz < 0 || lz >= CHUNK_SIZE_Z || y < 0 || y >= CHUNK_HEIGHT) return;
      const idx = getVoxelIndex(lx, y, lz);
      if (voxels[idx] === BlockId.AIR || voxels[idx] === BlockId.LEAVES) {
        voxels[idx] = id;
      }
    };

    const placeOakTree = (lx: number, baseY: number, lz: number) => {
      const trunkHeight = 5 + Math.floor(nextRandom() * 3);
      for (let y = 0; y < trunkHeight; y++) {
        setVoxel(lx, baseY + y, lz, BlockId.WOOD_LOG);
      }
      const leafTop = baseY + trunkHeight;
      for (let dy = -2; dy <= 2; dy++) {
        const radius = dy === 2 ? 1 : dy >= 0 ? 2 : 2.5;
        for (let dx = -3; dx <= 3; dx++) {
          for (let dz = -3; dz <= 3; dz++) {
            if (dx * dx + dz * dz <= radius * radius + 0.35) {
              setVoxel(lx + dx, leafTop + dy, lz + dz, BlockId.LEAVES);
            }
          }
        }
      }
    };

    const placePineTree = (lx: number, baseY: number, lz: number) => {
      const trunkHeight = 8 + Math.floor(nextRandom() * 4);
      for (let y = 0; y < trunkHeight; y++) {
        setVoxel(lx, baseY + y, lz, BlockId.WOOD_LOG);
      }
      const topY = baseY + trunkHeight;
      setVoxel(lx, topY + 1, lz, BlockId.LEAVES);
      for (let dy = 0; dy >= -6; dy--) {
        const radius = Math.floor(Math.abs(dy) * 0.45) + (dy % 2 === 0 ? 1 : 0);
        for (let dx = -radius; dx <= radius; dx++) {
          for (let dz = -radius; dz <= radius; dz++) {
            if (Math.abs(dx) + Math.abs(dz) <= radius + 1) {
              setVoxel(lx + dx, topY + dy, lz + dz, BlockId.LEAVES);
            }
          }
        }
      }
    };

    const centerIdx = get2DIndex(8, 8);
    const centerBiome = biomeMap[centerIdx] as BiomeType;
    let expectedTrees = 2;
    if (centerBiome === BiomeType.FOREST) expectedTrees = 8;
    else if (centerBiome === BiomeType.DENSE_FOREST) expectedTrees = 14;
    else if (centerBiome === BiomeType.PLAINS) expectedTrees = 1;
    else if (centerBiome === BiomeType.HILLS) expectedTrees = 4;
    else if (centerBiome === BiomeType.MOUNTAINS) expectedTrees = 1;

    const attempts = expectedTrees * 2;
    for (let i = 0; i < attempts; i++) {
      const lx = 3 + Math.floor(nextRandom() * (CHUNK_SIZE_X - 6));
      const lz = 3 + Math.floor(nextRandom() * (CHUNK_SIZE_Z - 6));
      const idx2d = get2DIndex(lx, lz);
      const groundY = heightMap[idx2d];

      if (groundY >= CHUNK_HEIGHT - 18) continue;
      const groundBlock = voxels[getVoxelIndex(lx, groundY, lz)];

      if (groundBlock === BlockId.GRASS) {
        if (nextRandom() > 0.4) {
          placeOakTree(lx, groundY + 1, lz);
        } else {
          placePineTree(lx, groundY + 1, lz);
        }
      }
    }
  }
}
