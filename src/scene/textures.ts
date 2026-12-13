import * as THREE from 'three';

export interface BaseplateTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

function hash2D(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Generates seamless procedural PBR maps (albedo, tangent-space normal, roughness)
 * for a clean architectural baseplate with subtle tactile surface grain and grid seams.
 */
export function createBaseplateTextures(
  maxAnisotropy: number,
  repeatCount: number,
): BaseplateTextureSet {
  const size = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const colorCtx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = size;
  normalCanvas.height = size;
  const normalCtx = normalCanvas.getContext('2d')!;

  const colorImg = colorCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);
  const normalImg = normalCtx.createImageData(size, size);

  // Heightfield used to derive clean tangent-space normals
  const heightField = new Float32Array(size * size);

  const subCells = 4; // 4x4 sub-tiles per 4m major tile (1m minor grid)
  const subSize = size / subCells;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const pIdx = idx * 4;

      // Multi-octave tileable-ish micro-grain
      const n1 = hash2D(x % size, y % size);
      const n2 = hash2D(Math.floor(x / 2) % (size / 2), Math.floor(y / 2) % (size / 2));
      const n3 = hash2D(Math.floor(x / 8) % (size / 8), Math.floor(y / 8) % (size / 8));
      const grain = (n1 * 0.35 + n2 * 0.4 + n3 * 0.25) - 0.5;

      // Distance to major tile edge (0..size) and minor 1m grid edge
      const dxMajor = Math.min(x, size - x);
      const dyMajor = Math.min(y, size - y);
      const distMajor = Math.min(dxMajor, dyMajor);

      const lx = x % subSize;
      const ly = y % subSize;
      const dxMinor = Math.min(lx, subSize - lx);
      const dyMinor = Math.min(ly, subSize - ly);
      const distMinor = Math.min(dxMinor, dyMinor);

      // Smooth recessed bevel grooves at grid seams
      const majorGroove = distMajor < 3.0 ? Math.max(0, 1 - distMajor / 3.0) : 0;
      const minorGroove = distMinor < 1.6 ? Math.max(0, 1 - distMinor / 1.6) : 0;
      const groove = Math.max(majorGroove * 1.0, minorGroove * 0.45);

      // Subtle per-subtile tonal variation for grounded depth without clutter
      const cellX = Math.floor(x / subSize);
      const cellY = Math.floor(y / subSize);
      const tileTone = (hash2D(cellX + 17, cellY + 53) - 0.5) * 4.5;

      // Neutral architectural slate/stone matte albedo
      const baseVal = 158 + tileTone + grain * 9 - groove * 34;
      colorImg.data[pIdx] = Math.max(0, Math.min(255, baseVal - 2));
      colorImg.data[pIdx + 1] = Math.max(0, Math.min(255, baseVal));
      colorImg.data[pIdx + 2] = Math.max(0, Math.min(255, baseVal + 4));
      colorImg.data[pIdx + 3] = 255;

      // Roughness: matte architectural surface (~0.78 - 0.94), slightly rougher inside seams
      const roughVal = 204 + grain * 18 + groove * 36 - tileTone * 1.2;
      const roughByte = Math.max(120, Math.min(250, roughVal));
      roughImg.data[pIdx] = roughByte;
      roughImg.data[pIdx + 1] = roughByte;
      roughImg.data[pIdx + 2] = roughByte;
      roughImg.data[pIdx + 3] = 255;

      // Height for normal map
      heightField[idx] = 0.5 + grain * 0.08 - groove * 0.42;
    }
  }

  // Convert heightfield to tangent-space normal map with seamless wrapping
  const strength = 2.2;
  for (let y = 0; y < size; y++) {
    const yPrev = (y - 1 + size) % size;
    const yNext = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xPrev = (x - 1 + size) % size;
      const xNext = (x + 1) % size;

      const hL = heightField[y * size + xPrev];
      const hR = heightField[y * size + xNext];
      const hU = heightField[yPrev * size + x];
      const hD = heightField[yNext * size + x];

      const nx = (hL - hR) * strength;
      const ny = (hU - hD) * strength;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz);

      const pIdx = (y * size + x) * 4;
      normalImg.data[pIdx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      normalImg.data[pIdx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      normalImg.data[pIdx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      normalImg.data[pIdx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  normalCtx.putImageData(normalImg, 0, 0);

  const configureTexture = (canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatCount, repeatCount);
    tex.anisotropy = maxAnisotropy;
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.needsUpdate = true;
    return tex;
  };

  const map = configureTexture(colorCanvas, true);
  const normalMap = configureTexture(normalCanvas, false);
  const roughnessMap = configureTexture(roughCanvas, false);

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}
