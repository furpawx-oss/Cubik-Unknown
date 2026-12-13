import { BlockId } from './blockTypes';

export const enum BiomeType {
  PLAINS = 0,
  HILLS = 1,
  FOREST = 2,
  DENSE_FOREST = 3,
  MOUNTAINS = 4,
  VALLEY = 5,
}

export interface BiomeConfig {
  type: BiomeType;
  name: string;
  surfaceBlock: BlockId;
  subsurfaceBlock: BlockId;
  deepBlock: BlockId;
  baseHeight: number;
  heightVariation: number;
  treeDensity: number; // expected tree count per chunk
}

export const BIOMES: Record<BiomeType, BiomeConfig> = {
  [BiomeType.PLAINS]: {
    type: BiomeType.PLAINS,
    name: 'Planícies',
    surfaceBlock: BlockId.GRASS,
    subsurfaceBlock: BlockId.DIRT,
    deepBlock: BlockId.STONE,
    baseHeight: 28,
    heightVariation: 6,
    treeDensity: 1.2,
  },
  [BiomeType.HILLS]: {
    type: BiomeType.HILLS,
    name: 'Colinas',
    surfaceBlock: BlockId.GRASS,
    subsurfaceBlock: BlockId.DIRT,
    deepBlock: BlockId.STONE,
    baseHeight: 33,
    heightVariation: 10,
    treeDensity: 2.5,
  },
  [BiomeType.FOREST]: {
    type: BiomeType.FOREST,
    name: 'Floresta',
    surfaceBlock: BlockId.GRASS,
    subsurfaceBlock: BlockId.DIRT,
    deepBlock: BlockId.STONE,
    baseHeight: 31,
    heightVariation: 8,
    treeDensity: 5.8,
  },
  [BiomeType.DENSE_FOREST]: {
    type: BiomeType.DENSE_FOREST,
    name: 'Floresta Densa',
    surfaceBlock: BlockId.GRASS,
    subsurfaceBlock: BlockId.DIRT,
    deepBlock: BlockId.STONE,
    baseHeight: 32,
    heightVariation: 9,
    treeDensity: 9.5,
  },
  [BiomeType.MOUNTAINS]: {
    type: BiomeType.MOUNTAINS,
    name: 'Montanhas',
    surfaceBlock: BlockId.STONE,
    subsurfaceBlock: BlockId.STONE,
    deepBlock: BlockId.STONE,
    baseHeight: 52,
    heightVariation: 26,
    treeDensity: 1.0,
  },
  [BiomeType.VALLEY]: {
    type: BiomeType.VALLEY,
    name: 'Vales',
    surfaceBlock: BlockId.GRASS,
    subsurfaceBlock: BlockId.DIRT,
    deepBlock: BlockId.STONE,
    baseHeight: 24,
    heightVariation: 4,
    treeDensity: 2.0,
  },
};

export function determineBiome(temperature: number, moisture: number, continentalness: number): BiomeConfig {
  if (continentalness > 0.42) {
    return BIOMES[BiomeType.MOUNTAINS];
  }
  if (continentalness < -0.25) {
    return BIOMES[BiomeType.VALLEY];
  }
  if (moisture > 0.35) {
    return BIOMES[BiomeType.DENSE_FOREST];
  }
  if (moisture > 0.05) {
    return BIOMES[BiomeType.FOREST];
  }
  if (temperature > 0.2) {
    return BIOMES[BiomeType.HILLS];
  }
  return BIOMES[BiomeType.PLAINS];
}
