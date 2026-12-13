import * as THREE from 'three';
import { BlockId, isBlockSolid } from './blockTypes';
import { buildChunkMesh, BuiltChunkMesh } from './chunkMesher';
import { createVoxelTextureAtlas, VoxelMaterials } from './textureAtlas';
import {
  CHUNK_HEIGHT,
  CHUNK_SIZE_X,
  CHUNK_SIZE_Z,
  ChunkVoxels,
  get2DIndex,
  getVoxelIndex,
  WorldGenerator,
} from './worldGenerator';

export interface VoxelWorldOptions {
  seed?: string | number;
  renderDistance?: number;
}

interface LoadedChunk {
  cx: number;
  cz: number;
  voxels: ChunkVoxels;
  mesh: BuiltChunkMesh | null;
  meshDirty: boolean;
}

export class VoxelWorld {
  public rootGroup: THREE.Group;
  public generator: WorldGenerator;
  public materials: VoxelMaterials;
  public renderDistance: number;

  private chunks: Map<string, LoadedChunk> = new Map();
  private meshQueue: LoadedChunk[] = [];
  private lastPlayerChunkX: number = 999999;
  private lastPlayerChunkZ: number = 999999;

  constructor(scene: THREE.Scene, options: VoxelWorldOptions = {}) {
    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'VoxelWorld';
    scene.add(this.rootGroup);

    const seed = options.seed ?? 1337;
    this.generator = new WorldGenerator(seed);
    this.materials = createVoxelTextureAtlas();
    this.renderDistance = options.renderDistance ?? 3;

    this.initSpawnArea(0, 0);
  }

  private getChunkKey(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  private initSpawnArea(centerCx: number, centerCz: number) {
    const spawnRadius = 2; // 5x5 chunks around spawn
    for (let dz = -spawnRadius; dz <= spawnRadius; dz++) {
      for (let dx = -spawnRadius; dx <= spawnRadius; dx++) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        this.getOrGenerateChunk(cx, cz);
      }
    }
    for (let dz = -spawnRadius; dz <= spawnRadius; dz++) {
      for (let dx = -spawnRadius; dx <= spawnRadius; dx++) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        const chunk = this.chunks.get(this.getChunkKey(cx, cz));
        if (chunk && !chunk.mesh) {
          this.meshChunk(chunk);
        }
      }
    }
  }

  public getOrGenerateChunk(cx: number, cz: number): LoadedChunk {
    const key = this.getChunkKey(cx, cz);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      const voxels = this.generator.generateChunk(cx, cz);
      chunk = {
        cx,
        cz,
        voxels,
        mesh: null,
        meshDirty: true,
      };
      this.chunks.set(key, chunk);
      this.meshQueue.push(chunk);

      // Mark neighbors as dirty so they rebuild their boundary faces correctly
      this.markNeighborDirty(cx + 1, cz);
      this.markNeighborDirty(cx - 1, cz);
      this.markNeighborDirty(cx, cz + 1);
      this.markNeighborDirty(cx, cz - 1);
    }
    return chunk;
  }

  private markNeighborDirty(cx: number, cz: number) {
    const neighbor = this.chunks.get(this.getChunkKey(cx, cz));
    if (neighbor && !neighbor.meshDirty) {
      neighbor.meshDirty = true;
      if (!this.meshQueue.includes(neighbor)) {
        this.meshQueue.push(neighbor);
      }
    }
  }

  private meshChunk(chunk: LoadedChunk) {
    if (chunk.mesh) {
      this.rootGroup.remove(chunk.mesh.group);
      chunk.mesh.dispose();
      chunk.mesh = null;
    }

    const neighborQuery = (wx: number, y: number, wz: number): BlockId => {
      return this.getBlock(wx, y, wz);
    };

    const builtMesh = buildChunkMesh(chunk.voxels, this.materials, neighborQuery);
    chunk.mesh = builtMesh;
    chunk.meshDirty = false;
    this.rootGroup.add(builtMesh.group);
  }

  public getBlock(wx: number, y: number, wz: number): BlockId {
    if (y < 0 || y >= CHUNK_HEIGHT) return BlockId.AIR;

    const floorX = Math.floor(wx);
    const floorY = Math.floor(y);
    const floorZ = Math.floor(wz);

    const cx = Math.floor(floorX / CHUNK_SIZE_X);
    const cz = Math.floor(floorZ / CHUNK_SIZE_Z);

    const lx = ((floorX % CHUNK_SIZE_X) + CHUNK_SIZE_X) % CHUNK_SIZE_X;
    const lz = ((floorZ % CHUNK_SIZE_Z) + CHUNK_SIZE_Z) % CHUNK_SIZE_Z;

    const key = this.getChunkKey(cx, cz);
    const chunk = this.chunks.get(key);
    if (chunk) {
      return chunk.voxels.voxels[getVoxelIndex(lx, floorY, lz)];
    }

    // Fallback generator sampling for out-of-bounds neighbor queries
    const info = this.generator.getTerrainHeight(floorX, floorZ);
    if (floorY > info.height) {
      return BlockId.AIR;
    }
    if (floorY === info.height) return BlockId.GRASS;
    if (floorY >= info.height - 3) return BlockId.DIRT;
    return BlockId.STONE;
  }

  public isSolidAt(wx: number, y: number, wz: number): boolean {
    const id = this.getBlock(wx, y, wz);
    return isBlockSolid(id);
  }

  public isWaterAt(_wx: number, _y: number, _wz: number): boolean {
    return false;
  }

  public getGroundHeight(wx: number, wz: number): number {
    const floorX = Math.floor(wx);
    const floorZ = Math.floor(wz);
    const cx = Math.floor(floorX / CHUNK_SIZE_X);
    const cz = Math.floor(floorZ / CHUNK_SIZE_Z);
    const lx = ((floorX % CHUNK_SIZE_X) + CHUNK_SIZE_X) % CHUNK_SIZE_X;
    const lz = ((floorZ % CHUNK_SIZE_Z) + CHUNK_SIZE_Z) % CHUNK_SIZE_Z;

    const key = this.getChunkKey(cx, cz);
    const chunk = this.chunks.get(key);

    if (chunk) {
      const approxH = chunk.voxels.heightMap[get2DIndex(lx, lz)];
      for (let y = Math.min(CHUNK_HEIGHT - 1, approxH + 18); y >= 0; y--) {
        const id = chunk.voxels.voxels[getVoxelIndex(lx, y, lz)];
        if (isBlockSolid(id)) {
          return y + 1.0;
        }
      }
      return Math.max(1, approxH + 1.0);
    }

    const info = this.generator.getTerrainHeight(floorX, floorZ);
    return info.height + 1.0;
  }

  public update(playerPos: THREE.Vector3) {
    const playerCx = Math.floor(playerPos.x / CHUNK_SIZE_X);
    const playerCz = Math.floor(playerPos.z / CHUNK_SIZE_Z);

    if (playerCx !== this.lastPlayerChunkX || playerCz !== this.lastPlayerChunkZ) {
      this.lastPlayerChunkX = playerCx;
      this.lastPlayerChunkZ = playerCz;

      const r = this.renderDistance;
      const chunksToLoad: { cx: number; cz: number; distSq: number }[] = [];
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const cx = playerCx + dx;
          const cz = playerCz + dz;
          const distSq = dx * dx + dz * dz;
          if (distSq <= (r + 0.5) * (r + 0.5)) {
            chunksToLoad.push({ cx, cz, distSq });
          }
        }
      }

      chunksToLoad.sort((a, b) => a.distSq - b.distSq);

      for (const item of chunksToLoad) {
        const chunk = this.getOrGenerateChunk(item.cx, item.cz);
        if (chunk.meshDirty && !this.meshQueue.includes(chunk)) {
          this.meshQueue.push(chunk);
        }
      }

      const unloadDistSq = (r + 2) * (r + 2);
      for (const [key, chunk] of this.chunks.entries()) {
        const dx = chunk.cx - playerCx;
        const dz = chunk.cz - playerCz;
        if (dx * dx + dz * dz > unloadDistSq) {
          if (chunk.mesh) {
            this.rootGroup.remove(chunk.mesh.group);
            chunk.mesh.dispose();
          }
          this.chunks.delete(key);
        }
      }
    }

    let meshesDone = 0;
    while (this.meshQueue.length > 0 && meshesDone < 2) {
      const chunk = this.meshQueue.shift();
      if (chunk && this.chunks.has(this.getChunkKey(chunk.cx, chunk.cz))) {
        this.meshChunk(chunk);
        meshesDone++;
      }
    }
  }

  public dispose() {
    for (const chunk of this.chunks.values()) {
      if (chunk.mesh) {
        this.rootGroup.remove(chunk.mesh.group);
        chunk.mesh.dispose();
      }
    }
    this.chunks.clear();
    this.meshQueue = [];

    this.materials.opaqueMaterial.dispose();
    this.materials.cutoutMaterial.dispose();
    this.materials.atlasTexture.dispose();

    if (this.rootGroup.parent) {
      this.rootGroup.parent.remove(this.rootGroup);
    }
  }
}
