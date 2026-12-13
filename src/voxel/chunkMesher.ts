import * as THREE from 'three';
import {
  BlockFace,
  BlockId,
  getBlockTileIndex,
  isBlockCutout,
  isBlockSolid,
} from './blockTypes';
import { getTileUV, VoxelMaterials } from './textureAtlas';
import { CHUNK_HEIGHT, CHUNK_SIZE_X, CHUNK_SIZE_Z, ChunkVoxels, getVoxelIndex } from './worldGenerator';

export type VoxelNeighborQuery = (wx: number, y: number, wz: number) => BlockId;

interface MeshBuffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
  indices: number[];
}

function createMeshBuffers(): MeshBuffers {
  return {
    positions: [],
    normals: [],
    uvs: [],
    colors: [],
    indices: [],
  };
}

export interface BuiltChunkMesh {
  group: THREE.Group;
  opaqueMesh: THREE.Mesh | null;
  cutoutMesh: THREE.Mesh | null;
  dispose: () => void;
}

function vertexAO(side1: boolean, side2: boolean, corner: boolean): number {
  if (side1 && side2) {
    return 0;
  }
  return 3 - ((side1 ? 1 : 0) + (side2 ? 1 : 0) + (corner ? 1 : 0));
}

const AO_CURVE = [0.55, 0.70, 0.85, 1.0];

export function buildChunkMesh(
  chunk: ChunkVoxels,
  materials: VoxelMaterials,
  getNeighborBlock: VoxelNeighborQuery,
): BuiltChunkMesh {
  const opaqueBuffers = createMeshBuffers();
  const cutoutBuffers = createMeshBuffers();

  const worldStartX = chunk.cx * CHUNK_SIZE_X;
  const worldStartZ = chunk.cz * CHUNK_SIZE_Z;

  const getBlockAt = (lx: number, y: number, lz: number): BlockId => {
    if (y < 0 || y >= CHUNK_HEIGHT) return BlockId.AIR;
    if (lx >= 0 && lx < CHUNK_SIZE_X && lz >= 0 && lz < CHUNK_SIZE_Z) {
      return chunk.voxels[getVoxelIndex(lx, y, lz)];
    }
    return getNeighborBlock(worldStartX + lx, y, worldStartZ + lz);
  };

  const isSolidOrLeaves = (id: BlockId) => isBlockSolid(id);

  const shouldRenderFace = (current: BlockId, neighbor: BlockId): boolean => {
    if (neighbor === BlockId.AIR) return true;
    if (current !== BlockId.LEAVES && neighbor === BlockId.LEAVES) return true;
    return false;
  };

  /**
   * Add a quad face with guaranteed outward Counter-Clockwise (CCW) winding.
   * v0 = bottom-left
   * v1 = bottom-right
   * v2 = top-right
   * v3 = top-left
   * Looking at the face from the OUTSIDE:
   * (v1 - v0) x (v2 - v0) points OUTWARD matching normal.
   */
  const addFace = (
    buffers: MeshBuffers,
    v0: [number, number, number],
    v1: [number, number, number],
    v2: [number, number, number],
    v3: [number, number, number],
    normal: [number, number, number],
    tileIndex: number,
    aoValues: [number, number, number, number],
    faceLight: number,
  ) => {
    const startIdx = buffers.positions.length / 3;
    const uv = getTileUV(tileIndex);

    // 4 Vertices
    buffers.positions.push(...v0, ...v1, ...v2, ...v3);
    buffers.normals.push(...normal, ...normal, ...normal, ...normal);

    // UVs: v0=(u0, v0), v1=(u1, v0), v2=(u1, v1), v3=(u0, v1)
    buffers.uvs.push(
      uv.u0, uv.v0,
      uv.u1, uv.v0,
      uv.u1, uv.v1,
      uv.u0, uv.v1,
    );

    // Apply directional lighting * ambient occlusion to vertex colors
    for (let i = 0; i < 4; i++) {
      const c = faceLight * AO_CURVE[aoValues[i]];
      buffers.colors.push(c, c, c);
    }

    // CCW triangles: (0, 1, 2) and (0, 2, 3)
    if (aoValues[0] + aoValues[2] > aoValues[1] + aoValues[3]) {
      buffers.indices.push(
        startIdx, startIdx + 1, startIdx + 2,
        startIdx, startIdx + 2, startIdx + 3,
      );
    } else {
      buffers.indices.push(
        startIdx + 1, startIdx + 2, startIdx + 3,
        startIdx + 1, startIdx + 3, startIdx,
      );
    }
  };

  // Iterate all blocks in this chunk
  for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
      for (let y = 0; y < CHUNK_HEIGHT; y++) {
        const id = chunk.voxels[getVoxelIndex(lx, y, lz)];
        if (id === BlockId.AIR) continue;

        const isCutout = isBlockCutout(id);
        const targetBuffers = isCutout ? cutoutBuffers : opaqueBuffers;

        // 1. Top Face (+Y) - Normal: (0, 1, 0)
        const bTop = getBlockAt(lx, y + 1, lz);
        if (shouldRenderFace(id, bTop)) {
          const tile = getBlockTileIndex(id, 'top');
          const n = isSolidOrLeaves(getBlockAt(lx, y + 1, lz - 1));
          const s = isSolidOrLeaves(getBlockAt(lx, y + 1, lz + 1));
          const w = isSolidOrLeaves(getBlockAt(lx - 1, y + 1, lz));
          const e = isSolidOrLeaves(getBlockAt(lx + 1, y + 1, lz));
          const nw = isSolidOrLeaves(getBlockAt(lx - 1, y + 1, lz - 1));
          const ne = isSolidOrLeaves(getBlockAt(lx + 1, y + 1, lz - 1));
          const sw = isSolidOrLeaves(getBlockAt(lx - 1, y + 1, lz + 1));
          const se = isSolidOrLeaves(getBlockAt(lx + 1, y + 1, lz + 1));

          // CCW order looking from above (+Y):
          // v0: [lx, y+1, lz+1]
          // v1: [lx+1, y+1, lz+1]
          // v2: [lx+1, y+1, lz]
          // v3: [lx, y+1, lz]
          const ao0 = vertexAO(w, s, sw);
          const ao1 = vertexAO(e, s, se);
          const ao2 = vertexAO(e, n, ne);
          const ao3 = vertexAO(w, n, nw);

          addFace(
            targetBuffers,
            [lx, y + 1, lz + 1],
            [lx + 1, y + 1, lz + 1],
            [lx + 1, y + 1, lz],
            [lx, y + 1, lz],
            [0, 1, 0],
            tile,
            [ao0, ao1, ao2, ao3],
            1.0,
          );
        }

        // 2. Bottom Face (-Y) - Normal: (0, -1, 0)
        const bBottom = getBlockAt(lx, y - 1, lz);
        if (y > 0 && shouldRenderFace(id, bBottom)) {
          const tile = getBlockTileIndex(id, 'bottom');
          const n = isSolidOrLeaves(getBlockAt(lx, y - 1, lz - 1));
          const s = isSolidOrLeaves(getBlockAt(lx, y - 1, lz + 1));
          const w = isSolidOrLeaves(getBlockAt(lx - 1, y - 1, lz));
          const e = isSolidOrLeaves(getBlockAt(lx + 1, y - 1, lz));
          const nw = isSolidOrLeaves(getBlockAt(lx - 1, y - 1, lz - 1));
          const ne = isSolidOrLeaves(getBlockAt(lx + 1, y - 1, lz - 1));
          const sw = isSolidOrLeaves(getBlockAt(lx - 1, y - 1, lz + 1));
          const se = isSolidOrLeaves(getBlockAt(lx + 1, y - 1, lz + 1));

          // CCW order looking from below (-Y):
          // v0: [lx, y, lz]
          // v1: [lx+1, y, lz]
          // v2: [lx+1, y, lz+1]
          // v3: [lx, y, lz+1]
          const ao0 = vertexAO(w, n, nw);
          const ao1 = vertexAO(e, n, ne);
          const ao2 = vertexAO(e, s, se);
          const ao3 = vertexAO(w, s, sw);

          addFace(
            targetBuffers,
            [lx, y, lz],
            [lx + 1, y, lz],
            [lx + 1, y, lz + 1],
            [lx, y, lz + 1],
            [0, -1, 0],
            tile,
            [ao0, ao1, ao2, ao3],
            0.55,
          );
        }

        // 3. North Face (+Z) - Normal: (0, 0, 1)
        const bNorth = getBlockAt(lx, y, lz + 1);
        if (shouldRenderFace(id, bNorth)) {
          const tile = getBlockTileIndex(id, 'side');
          const u = isSolidOrLeaves(getBlockAt(lx, y + 1, lz + 1));
          const d = isSolidOrLeaves(getBlockAt(lx, y - 1, lz + 1));
          const l = isSolidOrLeaves(getBlockAt(lx - 1, y, lz + 1));
          const r = isSolidOrLeaves(getBlockAt(lx + 1, y, lz + 1));
          const ul = isSolidOrLeaves(getBlockAt(lx - 1, y + 1, lz + 1));
          const ur = isSolidOrLeaves(getBlockAt(lx + 1, y + 1, lz + 1));
          const dl = isSolidOrLeaves(getBlockAt(lx - 1, y - 1, lz + 1));
          const dr = isSolidOrLeaves(getBlockAt(lx + 1, y - 1, lz + 1));

          // CCW order looking at front (+Z):
          // v0: [lx, y, lz+1] (bottom-left)
          // v1: [lx+1, y, lz+1] (bottom-right)
          // v2: [lx+1, y+1, lz+1] (top-right)
          // v3: [lx, y+1, lz+1] (top-left)
          const ao0 = vertexAO(l, d, dl);
          const ao1 = vertexAO(r, d, dr);
          const ao2 = vertexAO(r, u, ur);
          const ao3 = vertexAO(l, u, ul);

          addFace(
            targetBuffers,
            [lx, y, lz + 1],
            [lx + 1, y, lz + 1],
            [lx + 1, y + 1, lz + 1],
            [lx, y + 1, lz + 1],
            [0, 0, 1],
            tile,
            [ao0, ao1, ao2, ao3],
            0.85,
          );
        }

        // 4. South Face (-Z) - Normal: (0, 0, -1)
        const bSouth = getBlockAt(lx, y, lz - 1);
        if (shouldRenderFace(id, bSouth)) {
          const tile = getBlockTileIndex(id, 'side');
          const u = isSolidOrLeaves(getBlockAt(lx, y + 1, lz - 1));
          const d = isSolidOrLeaves(getBlockAt(lx, y - 1, lz - 1));
          const l = isSolidOrLeaves(getBlockAt(lx + 1, y, lz - 1));
          const r = isSolidOrLeaves(getBlockAt(lx - 1, y, lz - 1));
          const ul = isSolidOrLeaves(getBlockAt(lx + 1, y + 1, lz - 1));
          const ur = isSolidOrLeaves(getBlockAt(lx - 1, y + 1, lz - 1));
          const dl = isSolidOrLeaves(getBlockAt(lx + 1, y - 1, lz - 1));
          const dr = isSolidOrLeaves(getBlockAt(lx - 1, y - 1, lz - 1));

          // CCW order looking at back (-Z):
          // v0: [lx+1, y, lz] (bottom-left)
          // v1: [lx, y, lz] (bottom-right)
          // v2: [lx, y+1, lz] (top-right)
          // v3: [lx+1, y+1, lz] (top-left)
          const ao0 = vertexAO(l, d, dl);
          const ao1 = vertexAO(r, d, dr);
          const ao2 = vertexAO(r, u, ur);
          const ao3 = vertexAO(l, u, ul);

          addFace(
            targetBuffers,
            [lx + 1, y, lz],
            [lx, y, lz],
            [lx, y + 1, lz],
            [lx + 1, y + 1, lz],
            [0, 0, -1],
            tile,
            [ao0, ao1, ao2, ao3],
            0.85,
          );
        }

        // 5. West Face (-X) - Normal: (-1, 0, 0)
        const bWest = getBlockAt(lx - 1, y, lz);
        if (shouldRenderFace(id, bWest)) {
          const tile = getBlockTileIndex(id, 'side');
          const u = isSolidOrLeaves(getBlockAt(lx - 1, y + 1, lz));
          const d = isSolidOrLeaves(getBlockAt(lx - 1, y - 1, lz));
          const l = isSolidOrLeaves(getBlockAt(lx - 1, y, lz - 1));
          const r = isSolidOrLeaves(getBlockAt(lx - 1, y, lz + 1));
          const ul = isSolidOrLeaves(getBlockAt(lx - 1, y + 1, lz - 1));
          const ur = isSolidOrLeaves(getBlockAt(lx - 1, y + 1, lz + 1));
          const dl = isSolidOrLeaves(getBlockAt(lx - 1, y - 1, lz - 1));
          const dr = isSolidOrLeaves(getBlockAt(lx - 1, y - 1, lz + 1));

          // CCW order looking at left side (-X):
          // v0: [lx, y, lz] (bottom-left)
          // v1: [lx, y, lz+1] (bottom-right)
          // v2: [lx, y+1, lz+1] (top-right)
          // v3: [lx, y+1, lz] (top-left)
          const ao0 = vertexAO(l, d, dl);
          const ao1 = vertexAO(r, d, dr);
          const ao2 = vertexAO(r, u, ur);
          const ao3 = vertexAO(l, u, ul);

          addFace(
            targetBuffers,
            [lx, y, lz],
            [lx, y, lz + 1],
            [lx, y + 1, lz + 1],
            [lx, y + 1, lz],
            [-1, 0, 0],
            tile,
            [ao0, ao1, ao2, ao3],
            0.72,
          );
        }

        // 6. East Face (+X) - Normal: (1, 0, 0)
        const bEast = getBlockAt(lx + 1, y, lz);
        if (shouldRenderFace(id, bEast)) {
          const tile = getBlockTileIndex(id, 'side');
          const u = isSolidOrLeaves(getBlockAt(lx + 1, y + 1, lz));
          const d = isSolidOrLeaves(getBlockAt(lx + 1, y - 1, lz));
          const l = isSolidOrLeaves(getBlockAt(lx + 1, y, lz + 1));
          const r = isSolidOrLeaves(getBlockAt(lx + 1, y, lz - 1));
          const ul = isSolidOrLeaves(getBlockAt(lx + 1, y + 1, lz + 1));
          const ur = isSolidOrLeaves(getBlockAt(lx + 1, y + 1, lz - 1));
          const dl = isSolidOrLeaves(getBlockAt(lx + 1, y - 1, lz + 1));
          const dr = isSolidOrLeaves(getBlockAt(lx + 1, y - 1, lz - 1));

          // CCW order looking at right side (+X):
          // v0: [lx+1, y, lz+1] (bottom-left)
          // v1: [lx+1, y, lz] (bottom-right)
          // v2: [lx+1, y+1, lz] (top-right)
          // v3: [lx+1, y+1, lz+1] (top-left)
          const ao0 = vertexAO(l, d, dl);
          const ao1 = vertexAO(r, d, dr);
          const ao2 = vertexAO(r, u, ur);
          const ao3 = vertexAO(l, u, ul);

          addFace(
            targetBuffers,
            [lx + 1, y, lz + 1],
            [lx + 1, y, lz],
            [lx + 1, y + 1, lz],
            [lx + 1, y + 1, lz + 1],
            [1, 0, 0],
            tile,
            [ao0, ao1, ao2, ao3],
            0.72,
          );
        }
      }
    }
  }

  const createMeshFromBuffers = (buffers: MeshBuffers, mat: THREE.Material): THREE.Mesh | null => {
    if (buffers.positions.length === 0) return null;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(buffers.positions, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(buffers.normals, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(buffers.uvs, 2));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(buffers.colors, 3));
    geom.setIndex(buffers.indices);

    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  const opaqueMesh = createMeshFromBuffers(opaqueBuffers, materials.opaqueMaterial);
  const cutoutMesh = createMeshFromBuffers(cutoutBuffers, materials.cutoutMaterial);

  const group = new THREE.Group();
  group.position.set(worldStartX, 0, worldStartZ);

  if (opaqueMesh) group.add(opaqueMesh);
  if (cutoutMesh) group.add(cutoutMesh);

  return {
    group,
    opaqueMesh,
    cutoutMesh,
    dispose: () => {
      if (opaqueMesh) {
        opaqueMesh.geometry.dispose();
      }
      if (cutoutMesh) {
        cutoutMesh.geometry.dispose();
      }
    },
  };
}
