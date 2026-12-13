import * as THREE from 'three';
import {
  ATLAS_COLS,
  ATLAS_ROWS,
  TILE_DIRT,
  TILE_GRASS_SIDE,
  TILE_GRASS_TOP,
  TILE_LEAVES,
  TILE_LOG_SIDE,
  TILE_LOG_TOP,
  TILE_STONE,
} from './blockTypes';

const TILE_RES = 64;
const ATLAS_WIDTH = ATLAS_COLS * TILE_RES;
const ATLAS_HEIGHT = ATLAS_ROWS * TILE_RES;

export interface VoxelMaterials {
  atlasTexture: THREE.CanvasTexture;
  opaqueMaterial: THREE.MeshLambertMaterial;
  cutoutMaterial: THREE.MeshLambertMaterial;
}

export interface AtlasUV {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

export function getTileUV(tileIndex: number): AtlasUV {
  const col = tileIndex % ATLAS_COLS;
  const row = Math.floor(tileIndex / ATLAS_COLS);

  const pad = 0.0006;
  const u0 = col / ATLAS_COLS + pad;
  const u1 = (col + 1) / ATLAS_COLS - pad;
  const v1 = 1 - row / ATLAS_ROWS - pad;
  const v0 = 1 - (row + 1) / ATLAS_ROWS + pad;

  return { u0, v0, u1, v1 };
}

function createNoisePattern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  baseColor: string,
  palette: string[],
  seed = 42,
) {
  ctx.fillStyle = baseColor;
  ctx.fillRect(x, y, w, h);

  let s = seed;
  const rnd = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  const pxSize = 4;
  for (let py = 0; py < h; py += pxSize) {
    for (let px = 0; px < w; px += pxSize) {
      if (rnd() > 0.4) {
        const color = palette[Math.floor(rnd() * palette.length)];
        ctx.fillStyle = color;
        ctx.fillRect(x + px, y + py, pxSize, pxSize);
      }
    }
  }
}

export function createVoxelTextureAtlas(): VoxelMaterials {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_WIDTH;
  canvas.height = ATLAS_HEIGHT;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Unable to create 2D canvas context for Voxel Atlas');
  }

  ctx.clearRect(0, 0, ATLAS_WIDTH, ATLAS_HEIGHT);

  const tilePos = (index: number) => {
    const col = index % ATLAS_COLS;
    const row = Math.floor(index / ATLAS_COLS);
    return { x: col * TILE_RES, y: row * TILE_RES };
  };

  const renderProceduralFallbacks = () => {
    // 0: Grass Top
    const p0 = tilePos(TILE_GRASS_TOP);
    createNoisePattern(
      ctx,
      p0.x,
      p0.y,
      TILE_RES,
      TILE_RES,
      '#629633',
      ['#55852a', '#74aa39', '#4d7624', '#6da239', '#5c8f2f'],
      101,
    );

    // 1: Grass Side
    const p1 = tilePos(TILE_GRASS_SIDE);
    createNoisePattern(
      ctx,
      p1.x,
      p1.y,
      TILE_RES,
      TILE_RES,
      '#785437',
      ['#69472d', '#8a6241', '#5a3d25'],
      102,
    );
    ctx.fillStyle = '#629633';
    ctx.fillRect(p1.x, p1.y, TILE_RES, 14);
    for (let i = 0; i < TILE_RES; i += 4) {
      const drip = (i % 8 === 0 ? 8 : 4) + ((i * 7) % 5);
      ctx.fillRect(p1.x + i, p1.y + 14, 4, drip);
    }

    // 2: Dirt
    const p2 = tilePos(TILE_DIRT);
    createNoisePattern(
      ctx,
      p2.x,
      p2.y,
      TILE_RES,
      TILE_RES,
      '#79553a',
      ['#67472e', '#8a6344', '#593c26', '#724f35'],
      103,
    );

    // 3: Stone
    const p3 = tilePos(TILE_STONE);
    createNoisePattern(
      ctx,
      p3.x,
      p3.y,
      TILE_RES,
      TILE_RES,
      '#787878',
      ['#656565', '#898989', '#555555', '#9a9a9a'],
      104,
    );

    // 4: Log Side
    const p4 = tilePos(TILE_LOG_SIDE);
    ctx.fillStyle = '#563e26';
    ctx.fillRect(p4.x, p4.y, TILE_RES, TILE_RES);
    for (let px = 0; px < TILE_RES; px += 4) {
      const isBark = (px % 12 === 0) || ((px * 3) % 16 === 0);
      ctx.fillStyle = isBark ? '#3d2b1a' : (px % 8 === 0 ? '#6e5132' : '#4f3922');
      ctx.fillRect(p4.x + px, p4.y, 4, TILE_RES);
    }

    // 5: Log Rings (Top/Bottom)
    const p5 = tilePos(TILE_LOG_TOP);
    ctx.fillStyle = '#422f1c';
    ctx.fillRect(p5.x, p5.y, TILE_RES, TILE_RES);
    ctx.fillStyle = '#9e8157';
    ctx.fillRect(p5.x + 8, p5.y + 8, TILE_RES - 16, TILE_RES - 16);
    ctx.strokeStyle = '#856a43';
    ctx.lineWidth = 4;
    ctx.strokeRect(p5.x + 16, p5.y + 16, TILE_RES - 32, TILE_RES - 32);
    ctx.fillStyle = '#735a37';
    ctx.fillRect(p5.x + 28, p5.y + 28, 8, 8);

    // 6: Leaves (See-through cutout with alpha transparency)
    const p6 = tilePos(TILE_LEAVES);
    ctx.clearRect(p6.x, p6.y, TILE_RES, TILE_RES);
    const leafColors = ['#2e6417', '#3d7e1f', '#255113', '#489524'];
    let lSeed = 999;
    for (let py = 0; py < TILE_RES; py += 4) {
      for (let px = 0; px < TILE_RES; px += 4) {
        lSeed = (lSeed * 9301 + 49297) % 233280;
        const r = lSeed / 233280;
        if (r > 0.28) {
          ctx.fillStyle = leafColors[Math.floor(r * leafColors.length)];
          ctx.fillRect(p6.x + px, p6.y + py, 4, 4);
        }
      }
    }
  };

  renderProceduralFallbacks();

  const atlasTexture = new THREE.CanvasTexture(canvas);
  atlasTexture.colorSpace = THREE.SRGBColorSpace;
  atlasTexture.magFilter = THREE.NearestFilter;
  atlasTexture.minFilter = THREE.NearestFilter;
  atlasTexture.generateMipmaps = false;

  const loadUserImage = (url: string, onDraw: (img: HTMLImageElement) => void) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      onDraw(img);
      atlasTexture.needsUpdate = true;
    };
    img.src = url;
  };

  // 1. Grass Side
  loadUserImage('/assets/aistudio/image_a64b219f.png', (img) => {
    const p = tilePos(TILE_GRASS_SIDE);
    ctx.clearRect(p.x, p.y, TILE_RES, TILE_RES);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, p.x, p.y, TILE_RES, TILE_RES);

    // Also extract dirt base into TILE_DIRT
    const pDirt = tilePos(TILE_DIRT);
    ctx.drawImage(
      img,
      0,
      Math.floor(img.naturalHeight * 0.25),
      img.naturalWidth,
      Math.floor(img.naturalHeight * 0.75),
      pDirt.x,
      pDirt.y,
      TILE_RES,
      TILE_RES,
    );
  });

  // 2. Stone
  loadUserImage('/assets/aistudio/image_3803fc22.png', (img) => {
    const p = tilePos(TILE_STONE);
    ctx.clearRect(p.x, p.y, TILE_RES, TILE_RES);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, p.x, p.y, TILE_RES, TILE_RES);
  });

  // 3. Dirt block
  loadUserImage('/assets/aistudio/image_bcd816a2.png', (img) => {
    const p = tilePos(TILE_DIRT);
    ctx.clearRect(p.x, p.y, TILE_RES, TILE_RES);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, p.x, p.y, TILE_RES, TILE_RES);
  });

  // 4. Wood Log
  loadUserImage('/assets/aistudio/image_b2043efa.png', (img) => {
    const pSide = tilePos(TILE_LOG_SIDE);
    ctx.clearRect(pSide.x, pSide.y, TILE_RES, TILE_RES);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      img,
      Math.floor(img.naturalWidth * 0.1),
      Math.floor(img.naturalHeight * 0.4),
      Math.floor(img.naturalWidth * 0.8),
      Math.floor(img.naturalHeight * 0.6),
      pSide.x,
      pSide.y,
      TILE_RES,
      TILE_RES,
    );

    const pTop = tilePos(TILE_LOG_TOP);
    ctx.clearRect(pTop.x, pTop.y, TILE_RES, TILE_RES);
    ctx.drawImage(
      img,
      Math.floor(img.naturalWidth * 0.2),
      Math.floor(img.naturalHeight * 0.05),
      Math.floor(img.naturalWidth * 0.6),
      Math.floor(img.naturalHeight * 0.4),
      pTop.x,
      pTop.y,
      TILE_RES,
      TILE_RES,
    );
  });

  // 5. Leaves (transparent cutouts)
  loadUserImage('/assets/aistudio/image_6c36f9a6.png', (img) => {
    const p = tilePos(TILE_LEAVES);
    ctx.clearRect(p.x, p.y, TILE_RES, TILE_RES);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, p.x, p.y, TILE_RES, TILE_RES);
  });

  const opaqueMaterial = new THREE.MeshLambertMaterial({
    map: atlasTexture,
    side: THREE.FrontSide,
  });

  const cutoutMaterial = new THREE.MeshLambertMaterial({
    map: atlasTexture,
    alphaTest: 0.3,
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
  });

  return {
    atlasTexture,
    opaqueMaterial,
    cutoutMaterial,
  };
}
