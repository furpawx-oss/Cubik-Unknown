import * as THREE from 'three';

export interface WeaponTextureSet {
  // Turret
  turretMetalMap: THREE.CanvasTexture;
  turretMetalRoughness: THREE.CanvasTexture;
  turretBlueSteelMap: THREE.CanvasTexture;
  turretMuzzleMap: THREE.CanvasTexture;
  turretShellMap: THREE.CanvasTexture;
  // Mines
  minaMetalMap: THREE.CanvasTexture;
  minaMetalRoughness: THREE.CanvasTexture;
  minaButtonMap: THREE.CanvasTexture;
  pulsoMetalMap: THREE.CanvasTexture;
  pulsoCoreMap: THREE.CanvasTexture;
  // Sonar
  sonarBodyMap: THREE.CanvasTexture;
  sonarBodyRoughness: THREE.CanvasTexture;
  sonarGrilleMap: THREE.CanvasTexture;
  sonarGrilleBump: THREE.CanvasTexture;
  // Explosion & FX Sprites
  flashSprite: THREE.CanvasTexture;
  fireballSprite: THREE.CanvasTexture;
  smokeSprite: THREE.CanvasTexture;
  dustSprite: THREE.CanvasTexture;
  sparkSprite: THREE.CanvasTexture;
  craterDecal: THREE.CanvasTexture;
  sonarWaveSprite: THREE.CanvasTexture;
  dispose: () => void;
}

function hash2D(x: number, y: number, seed = 1337): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x: number, y: number, seed = 1337): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2D(xi, yi, seed);
  const b = hash2D(xi + 1, yi, seed);
  const c = hash2D(xi, yi + 1, seed);
  const d = hash2D(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2D(x: number, y: number, octaves = 4, seed = 1337): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, y * freq, seed + i * 71) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return sum / norm;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy = 4,
  repeat = false,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

function paintWeatheredMetal(
  size: number,
  baseRgb: [number, number, number],
  edgeWearRgb: [number, number, number],
  seed: number,
  rustTint = false,
): { colorCanvas: HTMLCanvasElement; roughCanvas: HTMLCanvasElement } {
  const [cCanvas, cCtx] = makeCanvas(size, size);
  const [rCanvas, rCtx] = makeCanvas(size, size);
  const cImg = cCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const cd = cImg.data;
  const rd = rImg.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const u = x / size;
      const v = y / size;

      const grime = fbm2D(u * 10, v * 10, 4, seed);
      const grain = fbm2D(u * 48, v * 48, 3, seed + 19);
      const streak = fbm2D(u * 6, v * 36, 3, seed + 53);

      // Edge wear near borders for crisp panel bevel look
      const edgeDist = Math.min(u, 1 - u, v, 1 - v);
      const edgeWear = Math.max(0, 1 - edgeDist / 0.065) * (0.45 + 0.55 * grain);

      // Panel seam line near border
      const isSeam =
        (u > 0.032 && u < 0.042) ||
        (u > 0.958 && u < 0.968) ||
        (v > 0.032 && v < 0.042) ||
        (v > 0.958 && v < 0.968);

      const shade = 0.8 + grime * 0.28 + (grain - 0.5) * 0.14 - (streak - 0.5) * 0.08;
      let r = baseRgb[0] * shade;
      let g = baseRgb[1] * shade;
      let b = baseRgb[2] * shade;

      r = r + (edgeWearRgb[0] - r) * edgeWear * 0.72;
      g = g + (edgeWearRgb[1] - g) * edgeWear * 0.72;
      b = b + (edgeWearRgb[2] - b) * edgeWear * 0.72;

      if (rustTint && grime > 0.62 && edgeDist < 0.14) {
        const rustAmt = (grime - 0.62) * 1.4;
        r = r + (115 - r) * rustAmt * 0.45;
        g = g + (54 - g) * rustAmt * 0.45;
        b = b + (42 - b) * rustAmt * 0.45;
      }

      if (isSeam) {
        r *= 0.56;
        g *= 0.56;
        b *= 0.56;
      }

      cd[idx] = Math.max(0, Math.min(255, Math.round(r)));
      cd[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      cd[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      cd[idx + 3] = 255;

      const roughVal = Math.max(
        45,
        Math.min(235, Math.round((0.52 + (1 - grime) * 0.24 - edgeWear * 0.28 + (grain - 0.5) * 0.12) * 255)),
      );
      rd[idx] = roughVal;
      rd[idx + 1] = roughVal;
      rd[idx + 2] = roughVal;
      rd[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  return { colorCanvas: cCanvas, roughCanvas: rCanvas };
}

function createPerforatedSonarGrille(size: number): {
  colorCanvas: HTMLCanvasElement;
  bumpCanvas: HTMLCanvasElement;
} {
  const [cCanvas, cCtx] = makeCanvas(size, size);
  const [bCanvas, bCtx] = makeCanvas(size, size);

  // Light brushed grey metallic plate background
  cCtx.fillStyle = '#aeb3b9';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#e8e8e8';
  bCtx.fillRect(0, 0, size, size);

  // Subtle radial brushed variation
  for (let i = 0; i < 420; i++) {
    const y = (i / 420) * size;
    const v = 166 + Math.round((hash2D(i, 7, 91) - 0.5) * 14);
    cCtx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
    cCtx.fillRect(0, y, size, 1.4);
  }

  // Staggered hexagonal perforated speaker holes matching reference photos
  const stepX = 10;
  const stepY = 8.66;
  const holeR = 3.25;

  cCtx.fillStyle = '#242930';
  bCtx.fillStyle = '#181818';

  for (let row = -1; row < size / stepY + 2; row++) {
    const cy = row * stepY;
    const offset = (row & 1) === 1 ? stepX * 0.5 : 0;
    for (let col = -1; col < size / stepX + 2; col++) {
      const cx = col * stepX + offset;
      // Dark recess
      cCtx.beginPath();
      cCtx.arc(cx, cy, holeR, 0, Math.PI * 2);
      cCtx.fill();

      // Subtle inner metallic rim shadow
      cCtx.strokeStyle = 'rgba(72, 78, 86, 0.55)';
      cCtx.lineWidth = 0.85;
      cCtx.stroke();

      bCtx.beginPath();
      bCtx.arc(cx, cy, holeR, 0, Math.PI * 2);
      bCtx.fill();
    }
  }

  return { colorCanvas: cCanvas, bumpCanvas: bCanvas };
}

function createFlashSpriteCanvas(size: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size, size);
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 248, 1.0)');
  grad.addColorStop(0.18, 'rgba(255, 232, 165, 0.96)');
  grad.addColorStop(0.45, 'rgba(255, 148, 52, 0.55)');
  grad.addColorStop(0.8, 'rgba(255, 80, 15, 0.12)');
  grad.addColorStop(1.0, 'rgba(255, 50, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle starburst rays
  ctx.save();
  ctx.translate(half, half);
  for (let i = 0; i < 14; i++) {
    const ang = (i / 14) * Math.PI * 2 + 0.17;
    const len = half * (0.58 + hash2D(i, 3, 41) * 0.38);
    ctx.rotate(ang);
    const rg = ctx.createLinearGradient(0, 0, len, 0);
    rg.addColorStop(0, 'rgba(255, 248, 220, 0.55)');
    rg.addColorStop(1, 'rgba(255, 160, 40, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(0, -3.5);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.rotate(-ang);
  }
  ctx.restore();
  return canvas;
}

function createOrganicFireballCanvas(size: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const half = size * 0.5;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const nx = (x - half) / half;
      const ny = (y - half) / half;
      const dist = Math.hypot(nx, ny);
      const angle = Math.atan2(ny, nx);

      const n1 = fbm2D(nx * 3.4 + 10, ny * 3.4 + 10, 4, 211);
      const n2 = fbm2D(Math.cos(angle) * 2.5 + 4, Math.sin(angle) * 2.5 + dist * 3.2, 3, 509);
      const warped = dist + (n1 - 0.5) * 0.44 + (n2 - 0.5) * 0.24;

      const alpha = Math.max(0, Math.min(1, 1 - Math.pow(Math.max(0, warped / 0.94), 2.1)));
      const detail = Math.max(0.25, Math.min(1.25, 0.72 + n1 * 0.65));

      const r = Math.min(255, Math.round(255 * detail));
      const g = Math.min(255, Math.round((215 - warped * 120) * detail));
      const b = Math.min(255, Math.round(Math.max(0, 175 - warped * 200) * detail));

      d[idx] = r;
      d[idx + 1] = Math.max(0, g);
      d[idx + 2] = Math.max(0, b);
      d[idx + 3] = Math.round(alpha * alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function createSmokePuffCanvas(size: number, contrast = 1.0): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const half = size * 0.5;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const nx = (x - half) / half;
      const ny = (y - half) / half;
      const dist = Math.hypot(nx, ny);

      const n1 = fbm2D(nx * 2.8 + 15, ny * 2.8 + 15, 4, 733);
      const n2 = fbm2D(nx * 6.5 + 3, ny * 6.5 + 3, 3, 977);
      const billow = dist + (n1 - 0.48) * 0.52 + (n2 - 0.5) * 0.2;

      const alpha = Math.max(0, Math.min(1, 1 - Math.pow(Math.max(0, billow / 0.92), 1.85)));
      // Subtle top-lit shading inside smoke cloud so particles have volumetric depth
      const topLit = 0.76 + (-ny * 0.14) + (n1 - 0.5) * 0.28 * contrast;
      const val = Math.max(120, Math.min(255, Math.round(225 * topLit)));

      d[idx] = val;
      d[idx + 1] = val;
      d[idx + 2] = val;
      d[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function createSparkCanvas(w: number, h: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(w, h);
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, h * 0.5);
  grad.addColorStop(0.0, 'rgba(255, 255, 235, 1.0)');
  grad.addColorStop(0.32, 'rgba(255, 200, 95, 0.95)');
  grad.addColorStop(0.7, 'rgba(255, 108, 24, 0.45)');
  grad.addColorStop(1.0, 'rgba(255, 50, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  return canvas;
}

function createCraterDecalCanvas(size: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const half = size * 0.5;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const nx = (x - half) / half;
      const ny = (y - half) / half;
      const dist = Math.hypot(nx, ny);
      const ang = Math.atan2(ny, nx);

      // Radial blast streaks + organic scorch noise
      const streak = fbm2D(Math.cos(ang) * 7.5 + 5, Math.sin(ang) * 7.5 + dist * 2.2, 3, 419);
      const grain = fbm2D(nx * 10 + 20, ny * 10 + 20, 4, 823);
      const rWarp = dist + (streak - 0.5) * 0.34 + (grain - 0.5) * 0.16;

      const alpha = Math.max(0, Math.min(1, 1 - Math.pow(Math.max(0, rWarp / 0.96), 2.2)));
      // Deep charred core transitioning to warm dark soot
      const coreFactor = Math.max(0, 1 - dist / 0.46);
      const rimCrack = Math.abs(dist - 0.44) < 0.06 && grain > 0.58 ? 1 : 0;

      let r = 24 + (1 - coreFactor) * 28 + grain * 18;
      let g = 21 + (1 - coreFactor) * 24 + grain * 15;
      let b = 20 + (1 - coreFactor) * 21 + grain * 14;

      if (rimCrack) {
        r *= 0.55;
        g *= 0.55;
        b *= 0.55;
      }

      d[idx] = Math.round(r);
      d[idx + 1] = Math.round(g);
      d[idx + 2] = Math.round(b);
      d[idx + 3] = Math.round(alpha * 238);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function createSonarWaveRingCanvas(size: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size, size);
  const half = size * 0.5;
  ctx.clearRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(half, half, half * 0.52, half, half, half);
  grad.addColorStop(0.0, 'rgba(200, 235, 255, 0.0)');
  grad.addColorStop(0.55, 'rgba(185, 228, 255, 0.16)');
  grad.addColorStop(0.78, 'rgba(225, 246, 255, 0.85)');
  grad.addColorStop(0.88, 'rgba(255, 255, 255, 0.98)');
  grad.addColorStop(0.95, 'rgba(170, 220, 255, 0.45)');
  grad.addColorStop(1.0, 'rgba(150, 210, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(half, half, half, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

export function createWeaponTextureSet(maxAnisotropy = 4): WeaponTextureSet {
  // 1. Turret textures matching reference photo (weathered gunmetal dark grey + blue-grey hydraulics + worn muzzle)
  const turretBody = paintWeatheredMetal(256, [66, 66, 64], [134, 130, 124], 101, true);
  const turretMetalMap = configureTexture(turretBody.colorCanvas, true, maxAnisotropy);
  const turretMetalRoughness = configureTexture(turretBody.roughCanvas, false, maxAnisotropy);

  const turretBlue = paintWeatheredMetal(128, [104, 128, 138], [156, 174, 182], 202, false);
  const turretBlueSteelMap = configureTexture(turretBlue.colorCanvas, true, maxAnisotropy);

  const turretMuzzle = paintWeatheredMetal(128, [74, 68, 66], [148, 120, 114], 303, true);
  const turretMuzzleMap = configureTexture(turretMuzzle.colorCanvas, true, maxAnisotropy);

  const [shellCanvas, shellCtx] = makeCanvas(64, 64);
  const sg = shellCtx.createLinearGradient(0, 0, 0, 64);
  sg.addColorStop(0, '#f3a43b');
  sg.addColorStop(0.22, '#bcc4cc');
  sg.addColorStop(0.74, '#929ca6');
  sg.addColorStop(0.76, '#b89a4a');
  sg.addColorStop(1, '#7c6228');
  shellCtx.fillStyle = sg;
  shellCtx.fillRect(0, 0, 64, 64);
  const turretShellMap = configureTexture(shellCanvas, true, maxAnisotropy);

  // 2. Mine textures matching olive/brownish-grey casing + red center button
  const minaBody = paintWeatheredMetal(256, [98, 86, 66], [136, 123, 98], 404, false);
  const minaMetalMap = configureTexture(minaBody.colorCanvas, true, maxAnisotropy);
  const minaMetalRoughness = configureTexture(minaBody.roughCanvas, false, maxAnisotropy);

  const [btnCanvas, btnCtx] = makeCanvas(128, 128);
  const bg = btnCtx.createRadialGradient(54, 48, 8, 64, 64, 62);
  bg.addColorStop(0, '#c83434');
  bg.addColorStop(0.55, '#9d2222');
  bg.addColorStop(1, '#6f1616');
  btnCtx.fillStyle = bg;
  btnCtx.fillRect(0, 0, 128, 128);
  const minaButtonMap = configureTexture(btnCanvas, true, maxAnisotropy);

  // Pulse Mine variant (cool dark slate steel + glowing cyan core)
  const pulsoBody = paintWeatheredMetal(256, [68, 76, 86], [122, 138, 152], 505, false);
  const pulsoMetalMap = configureTexture(pulsoBody.colorCanvas, true, maxAnisotropy);

  const [pCoreCanvas, pCoreCtx] = makeCanvas(128, 128);
  const pg = pCoreCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  pg.addColorStop(0, '#d8fbff');
  pg.addColorStop(0.35, '#46d8ff');
  pg.addColorStop(0.75, '#0b7cb8');
  pg.addColorStop(1, '#083a5c');
  pCoreCtx.fillStyle = pg;
  pCoreCtx.fillRect(0, 0, 128, 128);
  const pulsoCoreMap = configureTexture(pCoreCanvas, true, maxAnisotropy);

  // 3. Sonar textures matching the 3 LRAD reference photos
  const sonarBody = paintWeatheredMetal(256, [178, 183, 190], [216, 220, 226], 606, false);
  const sonarBodyMap = configureTexture(sonarBody.colorCanvas, true, maxAnisotropy);
  const sonarBodyRoughness = configureTexture(sonarBody.roughCanvas, false, maxAnisotropy);

  const grille = createPerforatedSonarGrille(512);
  const sonarGrilleMap = configureTexture(grille.colorCanvas, true, maxAnisotropy);
  const sonarGrilleBump = configureTexture(grille.bumpCanvas, false, maxAnisotropy);

  // 4. FX & Explosion textures
  const flashSprite = configureTexture(createFlashSpriteCanvas(128), true, 1);
  const fireballSprite = configureTexture(createOrganicFireballCanvas(128), true, 1);
  const smokeSprite = configureTexture(createSmokePuffCanvas(128, 1.0), true, 1);
  const dustSprite = configureTexture(createSmokePuffCanvas(128, 0.65), true, 1);
  const sparkSprite = configureTexture(createSparkCanvas(32, 128), true, 1);
  const craterDecal = configureTexture(createCraterDecalCanvas(256), true, maxAnisotropy);
  const sonarWaveSprite = configureTexture(createSonarWaveRingCanvas(256), true, 1);

  return {
    turretMetalMap,
    turretMetalRoughness,
    turretBlueSteelMap,
    turretMuzzleMap,
    turretShellMap,
    minaMetalMap,
    minaMetalRoughness,
    minaButtonMap,
    pulsoMetalMap,
    pulsoCoreMap,
    sonarBodyMap,
    sonarBodyRoughness,
    sonarGrilleMap,
    sonarGrilleBump,
    flashSprite,
    fireballSprite,
    smokeSprite,
    dustSprite,
    sparkSprite,
    craterDecal,
    sonarWaveSprite,
    dispose: () => {
      turretMetalMap.dispose();
      turretMetalRoughness.dispose();
      turretBlueSteelMap.dispose();
      turretMuzzleMap.dispose();
      turretShellMap.dispose();
      minaMetalMap.dispose();
      minaMetalRoughness.dispose();
      minaButtonMap.dispose();
      pulsoMetalMap.dispose();
      pulsoCoreMap.dispose();
      sonarBodyMap.dispose();
      sonarBodyRoughness.dispose();
      sonarGrilleMap.dispose();
      sonarGrilleBump.dispose();
      flashSprite.dispose();
      fireballSprite.dispose();
      smokeSprite.dispose();
      dustSprite.dispose();
      sparkSprite.dispose();
      craterDecal.dispose();
      sonarWaveSprite.dispose();
    },
  };
}
