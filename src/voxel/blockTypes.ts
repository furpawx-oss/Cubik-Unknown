export const enum BlockId {
  AIR = 0,
  GRASS = 1,     // Terra com grama
  DIRT = 2,      // Terra
  STONE = 3,     // Pedra
  WOOD_LOG = 4,  // Tronco
  LEAVES = 5,    // Folhas (see-through)
}

export type BlockFace = 'top' | 'bottom' | 'side';

export interface BlockConfig {
  id: BlockId;
  name: string;
  isSolid: boolean;
  isTransparent: boolean;
  isCutout: boolean;
  topTile: number;
  bottomTile: number;
  sideTile: number;
}

export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 8;

export const TILE_GRASS_TOP = 0;
export const TILE_GRASS_SIDE = 1;
export const TILE_DIRT = 2;
export const TILE_STONE = 3;
export const TILE_LOG_SIDE = 4;
export const TILE_LOG_TOP = 5;
export const TILE_LEAVES = 6;

export const BLOCK_DEFS: Record<BlockId, BlockConfig> = {
  [BlockId.AIR]: {
    id: BlockId.AIR,
    name: 'Air',
    isSolid: false,
    isTransparent: true,
    isCutout: false,
    topTile: 0,
    bottomTile: 0,
    sideTile: 0,
  },
  [BlockId.GRASS]: {
    id: BlockId.GRASS,
    name: 'Terra com Grama',
    isSolid: true,
    isTransparent: false,
    isCutout: false,
    topTile: TILE_GRASS_TOP,
    bottomTile: TILE_DIRT,
    sideTile: TILE_GRASS_SIDE,
  },
  [BlockId.DIRT]: {
    id: BlockId.DIRT,
    name: 'Terra',
    isSolid: true,
    isTransparent: false,
    isCutout: false,
    topTile: TILE_DIRT,
    bottomTile: TILE_DIRT,
    sideTile: TILE_DIRT,
  },
  [BlockId.STONE]: {
    id: BlockId.STONE,
    name: 'Pedra',
    isSolid: true,
    isTransparent: false,
    isCutout: false,
    topTile: TILE_STONE,
    bottomTile: TILE_STONE,
    sideTile: TILE_STONE,
  },
  [BlockId.WOOD_LOG]: {
    id: BlockId.WOOD_LOG,
    name: 'Tronco',
    isSolid: true,
    isTransparent: false,
    isCutout: false,
    topTile: TILE_LOG_TOP,
    bottomTile: TILE_LOG_TOP,
    sideTile: TILE_LOG_SIDE,
  },
  [BlockId.LEAVES]: {
    id: BlockId.LEAVES,
    name: 'Folhas',
    isSolid: true,
    isTransparent: true,
    isCutout: true,
    topTile: TILE_LEAVES,
    bottomTile: TILE_LEAVES,
    sideTile: TILE_LEAVES,
  },
};

export function isBlockSolid(id: BlockId): boolean {
  return id !== BlockId.AIR;
}

export function isBlockCutout(id: BlockId): boolean {
  return id === BlockId.LEAVES;
}

export function isBlockTransparent(id: BlockId): boolean {
  return id === BlockId.AIR || id === BlockId.LEAVES;
}

export function getBlockTileIndex(id: BlockId, face: BlockFace): number {
  const def = BLOCK_DEFS[id] ?? BLOCK_DEFS[BlockId.STONE];
  if (face === 'top') return def.topTile;
  if (face === 'bottom') return def.bottomTile;
  return def.sideTile;
}
