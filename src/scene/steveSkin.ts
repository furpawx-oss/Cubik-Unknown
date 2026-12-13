import * as THREE from 'three';

export type SkinPartId =
  | 'head'
  | 'hat'
  | 'torso'
  | 'jacket'
  | 'rightArm'
  | 'rightSleeve'
  | 'leftArm'
  | 'leftSleeve'
  | 'rightArmSlim'
  | 'rightSleeveSlim'
  | 'leftArmSlim'
  | 'leftSleeveSlim'
  | 'rightLeg'
  | 'rightPants'
  | 'leftLeg'
  | 'leftPants';

export interface AtlasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PartDefinition {
  id: SkinPartId;
  pw: number;
  ph: number;
  pd: number;
  ox: number;
  oy: number;
  isOverlay: boolean;
}

export const ATLAS_SIZE = 1024;
const ATLAS_PX = 8; // 8 atlas pixels per 1 Minecraft skin pixel
const ATLAS_PAD = 6; // 6px edge-extruded gutter prevents MSAA UV boundary cracks
const ATLAS_GAP = 2;

export const SKIN_PARTS: PartDefinition[] = [
  { id: 'head', pw: 8, ph: 8, pd: 8, ox: 0, oy: 0, isOverlay: false },
  { id: 'hat', pw: 8, ph: 8, pd: 8, ox: 32, oy: 0, isOverlay: true },
  { id: 'torso', pw: 8, ph: 12, pd: 4, ox: 16, oy: 16, isOverlay: false },
  { id: 'jacket', pw: 8, ph: 12, pd: 4, ox: 16, oy: 32, isOverlay: true },
  { id: 'rightArm', pw: 4, ph: 12, pd: 4, ox: 40, oy: 16, isOverlay: false },
  { id: 'rightSleeve', pw: 4, ph: 12, pd: 4, ox: 40, oy: 32, isOverlay: true },
  { id: 'leftArm', pw: 4, ph: 12, pd: 4, ox: 32, oy: 48, isOverlay: false },
  { id: 'leftSleeve', pw: 4, ph: 12, pd: 4, ox: 48, oy: 48, isOverlay: true },
  { id: 'rightArmSlim', pw: 3, ph: 12, pd: 4, ox: 40, oy: 16, isOverlay: false },
  { id: 'rightSleeveSlim', pw: 3, ph: 12, pd: 4, ox: 40, oy: 32, isOverlay: true },
  { id: 'leftArmSlim', pw: 3, ph: 12, pd: 4, ox: 32, oy: 48, isOverlay: false },
  { id: 'leftSleeveSlim', pw: 3, ph: 12, pd: 4, ox: 48, oy: 48, isOverlay: true },
  { id: 'rightLeg', pw: 4, ph: 12, pd: 4, ox: 0, oy: 16, isOverlay: false },
  { id: 'rightPants', pw: 4, ph: 12, pd: 4, ox: 0, oy: 32, isOverlay: true },
  { id: 'leftLeg', pw: 4, ph: 12, pd: 4, ox: 16, oy: 48, isOverlay: false },
  { id: 'leftPants', pw: 4, ph: 12, pd: 4, ox: 0, oy: 48, isOverlay: true },
];

export interface FaceSlot {
  partId: SkinPartId;
  faceIndex: number; // 0:+X, 1:-X, 2:+Y, 3:-Y, 4:+Z, 5:-Z
  src: AtlasRect; // in 64x64 Minecraft pixel coords
  dst: AtlasRect; // inner rect in 1024x1024 atlas coords
  isOverlay: boolean;
}

function buildAtlasLayout(): {
  slots: FaceSlot[];
  byPart: Record<SkinPartId, AtlasRect[]>;
} {
  const slots: FaceSlot[] = [];
  const byPart = {} as Record<SkinPartId, AtlasRect[]>;

  let cursorX = ATLAS_GAP;
  let cursorY = ATLAS_GAP;
  let rowHeight = 0;

  for (const part of SKIN_PARTS) {
    const { id, pw, ph, pd, ox, oy, isOverlay } = part;
    const faceSrcs: AtlasRect[] = [
      { x: ox, y: oy + pd, w: pd, h: ph }, // 0: +X (Steve Right)
      { x: ox + pd + pw, y: oy + pd, w: pd, h: ph }, // 1: -X (Steve Left)
      { x: ox + pd, y: oy, w: pw, h: pd }, // 2: +Y (Top)
      { x: ox + pd + pw, y: oy, w: pw, h: pd }, // 3: -Y (Bottom)
      { x: ox + pd + pw + pd, y: oy + pd, w: pw, h: ph }, // 4: +Z (Back)
      { x: ox + pd, y: oy + pd, w: pw, h: ph }, // 5: -Z (Front)
    ];

    byPart[id] = [];

    for (let f = 0; f < 6; f++) {
      const src = faceSrcs[f];
      const innerW = src.w * ATLAS_PX;
      const innerH = src.h * ATLAS_PX;
      const cellW = innerW + ATLAS_PAD * 2;
      const cellH = innerH + ATLAS_PAD * 2;

      if (cursorX + cellW + ATLAS_GAP > ATLAS_SIZE) {
        cursorX = ATLAS_GAP;
        cursorY += rowHeight + ATLAS_GAP;
        rowHeight = 0;
      }

      const dst: AtlasRect = {
        x: cursorX + ATLAS_PAD,
        y: cursorY + ATLAS_PAD,
        w: innerW,
        h: innerH,
      };

      slots.push({ partId: id, faceIndex: f, src, dst, isOverlay });
      byPart[id][f] = dst;

      cursorX += cellW + ATLAS_GAP;
      if (cellH > rowHeight) rowHeight = cellH;
    }
  }

  return { slots, byPart };
}

export const ATLAS_LAYOUT = buildAtlasLayout();

// Guaranteed empty transparent pixel center in bottom-right corner of 1024x1024 atlas
// Used by internal split-limb overlay seam caps so overlays never draw cap plates mid-limb.
export const ATLAS_TRANSPARENT_UV = {
  u: (ATLAS_SIZE - 8) / ATLAS_SIZE,
  v: 8 / ATLAS_SIZE,
} as const;

export interface SkinTextureInfo {
  width: number;
  height: number;
  isSlimArms: boolean;
  hasOverlayLayer: boolean;
}

export function detectSkinTextureInfo(canvas: HTMLCanvasElement): SkinTextureInfo {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  if (!ctx || w < 64 || h < 64) {
    return { width: w, height: h, isSlimArms: false, hasOverlayLayer: false };
  }

  const { data } = ctx.getImageData(0, 0, w, h);
  const scaleX = w / 64;
  const scaleY = h / 64;
  const overlayRegions: Array<[number, number, number, number]> = [
    [32, 0, 32, 16], // hat
    [16, 32, 24, 16], // jacket
    [40, 32, 16, 16], // right sleeve
    [0, 32, 16, 16], // right pants
    [0, 48, 16, 16], // left pants
    [48, 48, 16, 16], // left sleeve
  ];

  let hasOverlayLayer = false;
  outer: for (const [rx, ry, rw, rh] of overlayRegions) {
    const x0 = Math.floor(rx * scaleX);
    const y0 = Math.floor(ry * scaleY);
    const x1 = Math.min(w, Math.ceil((rx + rw) * scaleX));
    const y1 = Math.min(h, Math.ceil((ry + rh) * scaleY));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (data[(y * w + x) * 4 + 3] > 24) {
          hasOverlayLayer = true;
          break outer;
        }
      }
    }
  }

  return {
    width: w,
    height: h,
    isSlimArms: detectSlimArms(canvas),
    hasOverlayLayer,
  };
}

/**
 * Generates an authentic 64x64 procedural Minecraft Steve skin on an HTMLCanvasElement.
 * Zero external image dependencies.
 */
export function createDefaultSteveCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);

  const fillRect = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

  const fillTextured = (
    ox: number,
    oy: number,
    w: number,
    h: number,
    palette: string[],
    seedOffset = 0,
  ) => {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const hash = Math.abs(
          Math.sin((ox + dx + seedOffset) * 12.9898 + (oy + dy) * 78.233) * 43758.5453,
        );
        const idx = Math.floor((hash - Math.floor(hash)) * palette.length);
        ctx.fillStyle = palette[idx];
        ctx.fillRect(ox + dx, oy + dy, 1, 1);
      }
    }
  };

  const skinPalette = ['#b88363', '#bd8969', '#b07b5c', '#c38f6e'];
  const hairPalette = ['#2f1f14', '#382518', '#291a10', '#412b1c'];
  const shirtPalette = ['#00a6a6', '#009c9c', '#00b0b0', '#009393'];
  const pantsPalette = ['#2b2b8c', '#323299', '#25257d', '#3838a3'];
  const shoePalette = ['#4b4b4b', '#565656', '#3f3f3f', '#5c5c5c'];

  // === HEAD (8x8x8 at 0,0) ===
  fillTextured(8, 0, 8, 8, hairPalette, 1);
  fillTextured(24, 8, 8, 8, hairPalette, 2);
  fillTextured(0, 8, 8, 8, hairPalette, 3);
  fillTextured(16, 8, 8, 8, hairPalette, 4);
  fillTextured(16, 0, 8, 8, skinPalette, 5);
  fillTextured(8, 8, 8, 8, skinPalette, 6);
  fillTextured(8, 8, 8, 2, hairPalette, 7);
  fillRect(8, 10, 1, 1, '#382518');
  fillRect(15, 10, 1, 1, '#382518');
  fillTextured(0, 10, 8, 6, skinPalette, 8);
  fillTextured(0, 10, 4, 2, hairPalette, 9);
  fillRect(0, 12, 2, 1, '#382518');
  fillTextured(16, 10, 8, 6, skinPalette, 10);
  fillTextured(20, 10, 4, 2, hairPalette, 11);
  fillRect(22, 12, 2, 1, '#382518');
  fillRect(9, 12, 1, 1, '#ffffff');
  fillRect(10, 12, 1, 1, '#4c46b8');
  fillRect(13, 12, 1, 1, '#4c46b8');
  fillRect(14, 12, 1, 1, '#ffffff');
  fillRect(11, 13, 2, 1, '#9e664b');
  fillRect(10, 14, 4, 1, '#4a2b18');
  fillRect(10, 15, 1, 1, '#4a2b18');
  fillRect(13, 15, 1, 1, '#4a2b18');
  fillRect(11, 15, 2, 1, '#8c533c');

  // === TORSO (8x12x4 at 16,16) ===
  fillTextured(20, 16, 8, 4, shirtPalette, 12);
  fillTextured(28, 16, 8, 4, shirtPalette, 13);
  fillTextured(16, 20, 4, 12, shirtPalette, 14);
  fillTextured(20, 20, 8, 12, shirtPalette, 15);
  fillTextured(28, 20, 4, 12, shirtPalette, 16);
  fillTextured(32, 20, 8, 12, shirtPalette, 17);
  fillRect(22, 20, 4, 1, '#b88363');
  fillRect(23, 21, 2, 1, '#b07b5c');
  fillTextured(20, 31, 8, 1, ['#007f7f', '#008787'], 18);

  // === RIGHT ARM (4x12x4 at 40,16) ===
  fillTextured(44, 16, 4, 4, shirtPalette, 19);
  fillTextured(48, 16, 4, 4, skinPalette, 20);
  fillTextured(40, 20, 16, 4, shirtPalette, 21);
  fillTextured(40, 24, 16, 8, skinPalette, 22);

  // === LEFT ARM (4x12x4 at 32,48) ===
  fillTextured(36, 48, 4, 4, shirtPalette, 23);
  fillTextured(40, 48, 4, 4, skinPalette, 24);
  fillTextured(32, 52, 16, 4, shirtPalette, 25);
  fillTextured(32, 56, 16, 8, skinPalette, 26);

  // === RIGHT LEG (4x12x4 at 0,16) ===
  fillTextured(4, 16, 4, 4, pantsPalette, 27);
  fillTextured(8, 16, 4, 4, shoePalette, 28);
  fillTextured(0, 20, 16, 10, pantsPalette, 29);
  fillTextured(0, 30, 16, 2, shoePalette, 30);

  // === LEFT LEG (4x12x4 at 16,48) ===
  fillTextured(20, 48, 4, 4, pantsPalette, 31);
  fillTextured(24, 48, 4, 4, shoePalette, 32);
  fillTextured(16, 52, 16, 10, pantsPalette, 33);
  fillTextured(16, 62, 16, 2, shoePalette, 34);

  return canvas;
}

/**
 * Normalizes any uploaded Minecraft skin image (64x64, 64x32 legacy, or HD 128x128 / 128x64)
 * into a clean square texture canvas with nearest-neighbor crispness.
 */
export function normalizeMinecraftSkinImage(img: HTMLImageElement): HTMLCanvasElement {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;

  // Legacy 2:1 format (e.g. 64x32) -> expand to 1:1 (64x64) and mirror limbs
  if (w > 0 && h > 0 && Math.abs(w / h - 2) < 0.05) {
    const scale = w / 64;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = w;
    const ctx = out.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, w, w);

    ctx.drawImage(img, 0, 0, w, h);

    const copy = (sx: number, sy: number, sw: number, sh: number, dx: number, dy: number) => {
      ctx.drawImage(
        img,
        sx * scale,
        sy * scale,
        sw * scale,
        sh * scale,
        dx * scale,
        dy * scale,
        sw * scale,
        sh * scale,
      );
    };

    // Mirror Right Leg (0,16) -> Left Leg (16,48)
    copy(4, 16, 4, 4, 20, 48);
    copy(8, 16, 4, 4, 24, 48);
    copy(0, 20, 4, 12, 24, 52);
    copy(4, 20, 4, 12, 20, 52);
    copy(8, 20, 4, 12, 16, 52);
    copy(12, 20, 4, 12, 28, 52);

    // Mirror Right Arm (40,16) -> Left Arm (32,48)
    copy(44, 16, 4, 4, 36, 48);
    copy(48, 16, 4, 4, 40, 48);
    copy(40, 20, 4, 12, 40, 52);
    copy(44, 20, 4, 12, 36, 52);
    copy(48, 20, 4, 12, 32, 52);
    copy(52, 20, 4, 12, 44, 52);

    return out;
  }

  const out = document.createElement('canvas');
  out.width = w || 64;
  out.height = h || 64;
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, out.width, out.height);
  return out;
}

/**
 * Detects whether a normalized square Minecraft skin uses slim 3px-wide (Alex) arms
 * by checking if the 2px columns unused by 3px arms are transparent while the 3px arm has pixels.
 */
export function detectSlimArms(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width < 64 || canvas.height < 64) return false;

  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const scaleX = width / 64;
  const scaleY = height / 64;

  const isRectTransparent = (rx: number, ry: number, rw: number, rh: number): boolean => {
    const x0 = Math.floor(rx * scaleX);
    const y0 = Math.floor(ry * scaleY);
    const x1 = Math.min(width, Math.ceil((rx + rw) * scaleX));
    const y1 = Math.min(height, Math.ceil((ry + rh) * scaleY));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (data[(y * width + x) * 4 + 3] > 16) {
          return false;
        }
      }
    }
    return true;
  };

  const hasOpaquePixels = (rx: number, ry: number, rw: number, rh: number): boolean => {
    const x0 = Math.floor(rx * scaleX);
    const y0 = Math.floor(ry * scaleY);
    const x1 = Math.min(width, Math.ceil((rx + rw) * scaleX));
    const y1 = Math.min(height, Math.ceil((ry + rh) * scaleY));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (data[(y * width + x) * 4 + 3] > 16) {
          return true;
        }
      }
    }
    return false;
  };

  const hasRightArmPixels = hasOpaquePixels(44, 20, 3, 12);
  const hasLeftArmPixels = hasOpaquePixels(36, 52, 3, 12);
  if (!hasRightArmPixels && !hasLeftArmPixels) return false;

  const rightUnusedTransparent =
    isRectTransparent(54, 20, 2, 12) && isRectTransparent(50, 16, 2, 4);
  const leftUnusedTransparent =
    isRectTransparent(46, 52, 2, 12) && isRectTransparent(42, 48, 2, 4);

  return rightUnusedTransparent && leftUnusedTransparent;
}

/**
 * Packs a canonical 64x64 (or HD square) Minecraft skin into an edge-padded 1024x1024
 * texture atlas so every box face has a 6px clamped edge bleed and zero MSAA seam cracks.
 */
export function createMinecraftSkinTexture(source: HTMLCanvasElement): THREE.CanvasTexture {
  const atlas = document.createElement('canvas');
  atlas.width = ATLAS_SIZE;
  atlas.height = ATLAS_SIZE;
  const ctx = atlas.getContext('2d')!;
  const atlasImg = ctx.createImageData(ATLAS_SIZE, ATLAS_SIZE);
  const dstData = new Uint32Array(atlasImg.data.buffer);

  const srcW = Math.max(1, source.width);
  const srcH = Math.max(1, source.height);
  const srcCtx = source.getContext('2d');
  let srcBytes: Uint8ClampedArray | null = null;
  if (srcCtx) {
    srcBytes = srcCtx.getImageData(0, 0, srcW, srcH).data;
  } else {
    const tmp = document.createElement('canvas');
    tmp.width = srcW;
    tmp.height = srcH;
    const tCtx = tmp.getContext('2d')!;
    tCtx.drawImage(source, 0, 0, srcW, srcH);
    srcBytes = tCtx.getImageData(0, 0, srcW, srcH).data;
  }

  // Detect endianness once so packed 32-bit RGBA writes match Uint8ClampedArray byte order
  const endianProbe = new ArrayBuffer(4);
  new Uint32Array(endianProbe)[0] = 0x0a0b0c0d;
  const isLittleEndian = new Uint8Array(endianProbe)[0] === 0x0d;

  const packRgba = (r: number, g: number, b: number, a: number): number =>
    isLittleEndian
      ? ((a & 0xff) << 24) | ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff)
      : ((r & 0xff) << 24) | ((g & 0xff) << 16) | ((b & 0xff) << 8) | (a & 0xff);

  const skinScaleX = srcW / 64;
  const skinScaleY = srcH / 64;

  for (const slot of ATLAS_LAYOUT.slots) {
    const { x: dx, y: dy, w: dw, h: dh } = slot.dst;
    const sx0 = slot.src.x * skinScaleX;
    const sy0 = slot.src.y * skinScaleY;
    const sw = slot.src.w * skinScaleX;
    const sh = slot.src.h * skinScaleY;

    const minX = Math.max(0, dx - ATLAS_PAD);
    const maxX = Math.min(ATLAS_SIZE - 1, dx + dw + ATLAS_PAD - 1);
    const minY = Math.max(0, dy - ATLAS_PAD);
    const maxY = Math.min(ATLAS_SIZE - 1, dy + dh + ATLAS_PAD - 1);

    for (let py = minY; py <= maxY; py++) {
      const cy = py < dy ? dy : py >= dy + dh ? dy + dh - 1 : py;
      const srcY = Math.min(srcH - 1, Math.max(0, Math.floor(sy0 + ((cy - dy) / dh) * sh)));
      const dstRowOffset = py * ATLAS_SIZE;
      const srcRowOffset = srcY * srcW;

      for (let px = minX; px <= maxX; px++) {
        const cx = px < dx ? dx : px >= dx + dw ? dx + dw - 1 : px;
        const srcX = Math.min(srcW - 1, Math.max(0, Math.floor(sx0 + ((cx - dx) / dw) * sw)));
        const sIdx = (srcRowOffset + srcX) * 4;
        const r = srcBytes[sIdx];
        const g = srcBytes[sIdx + 1];
        const b = srcBytes[sIdx + 2];
        const a = srcBytes[sIdx + 3];

        if (!slot.isOverlay) {
          if (a === 255) {
            dstData[dstRowOffset + px] = packRgba(r, g, b, 255);
          } else if (a === 0) {
            dstData[dstRowOffset + px] = packRgba(0, 0, 0, 255);
          } else {
            const alphaNorm = a / 255;
            dstData[dstRowOffset + px] = packRgba(
              Math.round(r * alphaNorm),
              Math.round(g * alphaNorm),
              Math.round(b * alphaNorm),
              255,
            );
          }
        } else {
          dstData[dstRowOffset + px] = packRgba(r, g, b, a);
        }
      }
    }
  }

  // Ensure the bottom-right transparent UV corner stays completely clear (alpha = 0)
  for (let py = ATLAS_SIZE - 16; py < ATLAS_SIZE; py++) {
    const row = py * ATLAS_SIZE;
    for (let px = ATLAS_SIZE - 16; px < ATLAS_SIZE; px++) {
      dstData[row + px] = 0;
    }
  }

  ctx.putImageData(atlasImg, 0, 0);

  const tex = new THREE.CanvasTexture(atlas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Extracts a crisp 32x32 front-facing head + hat-layer icon from a Minecraft skin canvas.
 */
export function extractHeadFaceDataUrl(source: HTMLCanvasElement): string {
  const icon = document.createElement('canvas');
  icon.width = 32;
  icon.height = 32;
  const ctx = icon.getContext('2d');
  if (!ctx) return '';
  ctx.imageSmoothingEnabled = false;
  const s = source.width / 64;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 32, 32);
  // Base head front: (8, 8, 8, 8)
  ctx.drawImage(source, 8 * s, 8 * s, 8 * s, 8 * s, 0, 0, 32, 32);
  // Hat overlay front: (40, 8, 8, 8)
  ctx.drawImage(source, 40 * s, 8 * s, 8 * s, 8 * s, 0, 0, 32, 32);
  return icon.toDataURL('image/png');
}

