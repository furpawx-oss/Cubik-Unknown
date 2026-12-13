import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export interface DynamicLightingRig {
  update: (elapsed: number, focusX: number, focusZ: number) => void;
  dispose: () => void;
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDirection;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDirection = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uMoonDir;
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunColor;
  uniform vec3 uMoonColor;
  uniform vec3 uCloudBaseColor;
  uniform vec3 uCloudShadowColor;
  uniform float uSunVis;
  uniform float uMoonVis;
  uniform float uTime;
  varying vec3 vWorldDirection;

  // 3D hash & noise for domain-warped fluid gas clouds and lunar surface
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
                   mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
                   mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }

  float fbm(vec3 p) {
    float f = 0.0;
    float w = 0.5;
    for (int i = 0; i < FBM_OCTAVES; i++) {
      f += w * noise(p);
      p *= 2.04;
      w *= 0.5;
    }
    return f;
  }

  void main() {
    vec3 dir = normalize(vWorldDirection);
    float y = dir.y;

    // Continuous atmospheric Rayleigh-like vertical gradient
    float skyFactor = smoothstep(0.0, 0.65, max(y, 0.0));
    vec3 sky = mix(uHorizonColor, uZenithColor, pow(skyFactor, 0.78));

    // Below horizon blends into atmospheric ground haze
    float belowFactor = smoothstep(0.0, -0.32, y);
    vec3 col = mix(sky, uGroundColor, belowFactor);

    // Sun disc, solar corona & forward Mie scattering (fades continuously as sun dips)
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float sunHalo = pow(sunDot, 14.0) * 0.45 + pow(sunDot, 120.0) * 0.90;
    float sunDisc = smoothstep(0.99945, 0.99982, sunDot) * 3.8;
    vec3 sunGlow = uSunColor * (sunHalo + sunDisc) * smoothstep(-0.04, 0.08, y) * uSunVis;
    col += sunGlow;

    // Moon disc with lunar craters & cool moonlight halo (fades continuously as moon dips)
    float moonDot = max(dot(dir, normalize(uMoonDir)), 0.0);
    float moonHalo = pow(moonDot, 24.0) * 0.24 + pow(moonDot, 96.0) * 0.38;
    float moonDisc = smoothstep(0.99955, 0.99988, moonDot);
    vec3 moonSurface = dir * 75.0;
    float maria = clamp(0.72 + 0.35 * noise(moonSurface), 0.0, 1.0);
    vec3 moonBody = uMoonColor * maria * moonDisc * 2.8;
    vec3 moonGlow = (uMoonColor * moonHalo + moonBody) * smoothstep(-0.04, 0.08, y) * uMoonVis;
    col += moonGlow;

    // Fluid, billowing gaseous clouds drifting naturally with wind & atmospheric currents
    if (y > 0.015) {
      vec2 cloudUV = dir.xz / (max(y, 0.035) + 0.15);
      vec2 wind1 = cloudUV * 0.42 + vec2(uTime * 0.018, uTime * 0.009);
      vec2 wind2 = cloudUV * 0.78 - vec2(uTime * 0.012, -uTime * 0.016);

      float cloudDensity = 0.0;
      #if SOFTWARE_GL
        cloudDensity = fbm(vec3(wind1, uTime * 0.005));
      #else
        // Domain-warped fluid curl dynamics
        float q1 = fbm(vec3(wind1, uTime * 0.006));
        float q2 = fbm(vec3(wind1 + vec2(5.2, 1.3), uTime * 0.006));
        vec2 q = vec2(q1, q2);

        float r1 = fbm(vec3(wind2 + 3.8 * q + vec2(1.7, 9.2), uTime * 0.004));
        float r2 = fbm(vec3(wind2 + 3.8 * q + vec2(8.3, 2.8), uTime * 0.004));
        vec2 r = vec2(r1, r2);

        cloudDensity = fbm(vec3(wind1 + 2.2 * r, uTime * 0.003));
      #endif

      // Thresholds: soft fair-weather puffs
      float thresholdLow = 0.40;
      float thresholdHigh = 0.80;
      float cloudMask = smoothstep(thresholdLow, thresholdHigh, cloudDensity) * smoothstep(0.015, 0.28, y);

      // Density-based 3D volume gradient from shadow belly to illuminated top
      float densityFactor = smoothstep(0.35, 0.78, cloudDensity);
      vec3 cloudBody = mix(uCloudShadowColor, uCloudBaseColor, densityFactor);

      // Forward scattering silver-lining rims from sun & moon
      float sunRim = pow(sunDot, 4.2) * 0.65 * uSunVis;
      float moonRim = pow(moonDot, 5.0) * 0.45 * uMoonVis;
      vec3 rimColor = uSunColor * sunRim + uMoonColor * moonRim;

      vec3 cloudLit = cloudBody + rimColor;

      float cloudAlpha = clamp(cloudMask * 0.88, 0.0, 1.0);
      col = mix(col, cloudLit, cloudAlpha);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Starfield custom shaders for individual twinkling and magnitudes
const STAR_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uNight;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    float twinkle = 0.5 + 0.5 * sin(uTime * aSpeed + aPhase);
    vAlpha = uNight * twinkle;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (0.8 + 0.45 * twinkle) * (360.0 / -mvPosition.z);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.01) discard;
    vec2 coord = gl_PointCoord - vec2(0.5);
    float dist = length(coord);
    if (dist > 0.5) discard;
    float intensity = pow(1.0 - dist * 2.0, 1.8);
    gl_FragColor = vec4(vColor, vAlpha * intensity);
  }
`;

// Celestial phase definition for continuous circular interpolation
interface CelestialPhase {
  centerAngle: number;
  sigma: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  cloudBase: THREE.Color;
  cloudShadow: THREE.Color;
  sunColor: THREE.Color;
  sunIntensity: number;
  moonIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  fillIntensity: number;
}

function shortestCircularDist(a: number, b: number): number {
  let diff = (a - b) % (Math.PI * 2);
  if (diff < -Math.PI) diff += Math.PI * 2;
  if (diff > Math.PI) diff -= Math.PI * 2;
  return diff;
}

export function createDynamicLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
): DynamicLightingRig {
  // 1. PMREM environment reflections
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envRenderTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRenderTarget.texture;
  scene.environmentIntensity = 0.6;
  pmremGenerator.dispose();

  // 2. Atmospheric horizon fog
  const fogColor = new THREE.Color(0xc8d8e8);
  scene.fog = new THREE.FogExp2(fogColor.getHex(), 0.0022);
  scene.background = fogColor;

  // 3. Sky dome with gaseous fluid clouds, Sun & Moon
  const skyGeo = new THREE.SphereGeometry(650, 36, 24);
  const skyUniforms = {
    uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.5).normalize() },
    uMoonDir: { value: new THREE.Vector3(-0.5, -0.6, -0.5).normalize() },
    uZenithColor: { value: new THREE.Color(0x3a6ea8) },
    uHorizonColor: { value: new THREE.Color(0xc8d8e8) },
    uGroundColor: { value: new THREE.Color(0x6b7785) },
    uSunColor: { value: new THREE.Color(0xfff1d6) },
    uMoonColor: { value: new THREE.Color(0xdce8ff) },
    uCloudBaseColor: { value: new THREE.Color(0xf6f9ff) },
    uCloudShadowColor: { value: new THREE.Color(0x9cb4cb) },
    uSunVis: { value: 1.0 },
    uMoonVis: { value: 0.0 },
    uTime: { value: 0.0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    defines: {
      FBM_OCTAVES: isSoftwareGl ? 2 : 4,
      SOFTWARE_GL: isSoftwareGl ? 1 : 0,
    },
    uniforms: skyUniforms,
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  // 4. Twinkling Starfield with diverse magnitudes, phases, speeds, and cosmic tints
  const starCount = 2800;
  const starGeo = new THREE.BufferGeometry();
  const starPositions = new Float32Array(starCount * 3);
  const starSizes = new Float32Array(starCount);
  const starPhases = new Float32Array(starCount);
  const starSpeeds = new Float32Array(starCount);
  const starColors = new Float32Array(starCount * 3);

  const starTints = [
    new THREE.Color(0xffffff), // pure white
    new THREE.Color(0xddeeff), // hot blue-white
    new THREE.Color(0xb8d4ff), // Sirius blue
    new THREE.Color(0xffeedd), // warm white
    new THREE.Color(0xffd4aa), // golden giant
  ];

  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(Math.random() * 0.95 + 0.05); // upper dome
    const r = 610;

    starPositions[i * 3 + 0] = r * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = r * Math.cos(phi);
    starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    starSizes[i] = 1.4 + Math.pow(Math.random(), 3.5) * 3.8;
    starPhases[i] = Math.random() * Math.PI * 2;
    starSpeeds[i] = 1.5 + Math.random() * 3.8;

    const tint = starTints[Math.floor(Math.random() * starTints.length)];
    starColors[i * 3 + 0] = tint.r;
    starColors[i * 3 + 1] = tint.g;
    starColors[i * 3 + 2] = tint.b;
  }

  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhases, 1));
  starGeo.setAttribute('aSpeed', new THREE.BufferAttribute(starSpeeds, 1));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(starColors, 3));

  const starUniforms = {
    uTime: { value: 0.0 },
    uNight: { value: 0.0 },
  };

  const starMat = new THREE.ShaderMaterial({
    uniforms: starUniforms,
    vertexShader: STAR_VERTEX_SHADER,
    fragmentShader: STAR_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const starField = new THREE.Points(starGeo, starMat);
  starField.frustumCulled = false;
  scene.add(starField);

  // 5. Sun directional light
  const sunLight = new THREE.DirectionalLight(0xfff4e0, 2.75);
  sunLight.castShadow = !isSoftwareGl;
  const shadowMapSize = 1024;
  const shadowHalfExtent = 32;
  sunLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 160;
  sunLight.shadow.camera.left = -shadowHalfExtent;
  sunLight.shadow.camera.right = shadowHalfExtent;
  sunLight.shadow.camera.top = shadowHalfExtent;
  sunLight.shadow.camera.bottom = -shadowHalfExtent;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.025;
  sunLight.shadow.radius = 2.2;
  sunLight.shadow.camera.layers.enable(1);
  scene.add(sunLight);
  scene.add(sunLight.target);

  // 6. Moon directional light (seamless cross-fade without popping)
  const moonLight = new THREE.DirectionalLight(0xdce8ff, 0.45);
  moonLight.castShadow = !isSoftwareGl;
  moonLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  moonLight.shadow.camera.near = 1;
  moonLight.shadow.camera.far = 160;
  moonLight.shadow.camera.left = -shadowHalfExtent;
  moonLight.shadow.camera.right = shadowHalfExtent;
  moonLight.shadow.camera.top = shadowHalfExtent;
  moonLight.shadow.camera.bottom = -shadowHalfExtent;
  moonLight.shadow.bias = -0.00035;
  moonLight.shadow.normalBias = 0.025;
  moonLight.shadow.radius = 2.5;
  moonLight.shadow.camera.layers.enable(1);
  scene.add(moonLight);
  scene.add(moonLight.target);

  // 7. Natural sky/ground hemisphere fill
  const hemiLight = new THREE.HemisphereLight(0x9ec5f0, 0x454952, 0.85);
  scene.add(hemiLight);

  // 8. Subtle atmospheric fill
  const fillLight = new THREE.DirectionalLight(0xb8d4f5, 0.42);
  scene.add(fillLight);

  // 9. Celestial 7-Phase System for 100% C-infinity continuous transitions:
  // Angle convention:
  // 0.0 = Sunrise (sun rising through horizon)
  // 0.5*PI = Midday (sun at highest peak)
  // 0.84*PI = Afternoon (warm golden afternoon light)
  // 1.0*PI = Sunset (sun setting at western horizon)
  // 1.15*PI = Dusk (velvety twilight & purple dusk)
  // 1.5*PI = Night (deep starry midnight, moon at highest peak)
  // 1.85*PI = Dawn (pre-dawn cool indigo to morning glow)
  const phases: CelestialPhase[] = [
    {
      // 0: Sunrise (Manhã / Nascer do Sol)
      centerAngle: 0.0,
      sigma: 0.32,
      zenith: new THREE.Color(0x355a8e),
      horizon: new THREE.Color(0xf69c68), // tender morning peach-rose
      cloudBase: new THREE.Color(0xffceb8), // glowing morning rose-gold
      cloudShadow: new THREE.Color(0x8a6c7c), // soft mauve-slate undertone
      sunColor: new THREE.Color(0xffb87a),
      sunIntensity: 2.2,
      moonIntensity: 0.0,
      hemiSky: new THREE.Color(0x948ea8),
      hemiGround: new THREE.Color(0x383038),
      fillIntensity: 0.35,
    },
    {
      // 1: Midday (Pleno Dia)
      centerAngle: Math.PI * 0.5,
      sigma: 0.55,
      zenith: new THREE.Color(0x2f70b0), // brilliant crisp azure
      horizon: new THREE.Color(0xc0d8ec), // luminous blue-white horizon
      cloudBase: new THREE.Color(0xf7faff), // pristine soft white clouds
      cloudShadow: new THREE.Color(0x9ab2c8), // gentle atmospheric blue-gray
      sunColor: new THREE.Color(0xfff6ea),
      sunIntensity: 2.9,
      moonIntensity: 0.0,
      hemiSky: new THREE.Color(0x9ec7f5),
      hemiGround: new THREE.Color(0x424650),
      fillIntensity: 0.42,
    },
    {
      // 2: Afternoon (Tarde Dourada)
      centerAngle: Math.PI * 0.84,
      sigma: 0.34,
      zenith: new THREE.Color(0x386294),
      horizon: new THREE.Color(0xf6cc8e), // warm golden honey horizon
      cloudBase: new THREE.Color(0xffeed6), // warm golden-cream clouds
      cloudShadow: new THREE.Color(0xb29476), // caramel-slate shadow
      sunColor: new THREE.Color(0xffdf9c),
      sunIntensity: 2.6,
      moonIntensity: 0.0,
      hemiSky: new THREE.Color(0xb5b0de),
      hemiGround: new THREE.Color(0x4a3d36),
      fillIntensity: 0.38,
    },
    {
      // 3: Sunset (Pôr do Sol)
      centerAngle: Math.PI * 1.0,
      sigma: 0.26,
      zenith: new THREE.Color(0x3c2660), // sapphire-violet twilight
      horizon: new THREE.Color(0xf65420), // fiery sunset coral-orange
      cloudBase: new THREE.Color(0xff7442), // fiery burning amber-coral clouds
      cloudShadow: new THREE.Color(0x663248), // deep crimson-magenta shadow
      sunColor: new THREE.Color(0xff6824),
      sunIntensity: 1.8,
      moonIntensity: 0.05,
      hemiSky: new THREE.Color(0xd06c4a),
      hemiGround: new THREE.Color(0x3c282a),
      fillIntensity: 0.28,
    },
    {
      // 4: Dusk (Crepúsculo)
      centerAngle: Math.PI * 1.15,
      sigma: 0.28,
      zenith: new THREE.Color(0x181a42), // deep twilight indigo
      horizon: new THREE.Color(0x7e3a68), // dusky lavender-magenta band
      cloudBase: new THREE.Color(0x523c68), // dusky violet clouds
      cloudShadow: new THREE.Color(0x221832), // slate-purple undertone
      sunColor: new THREE.Color(0xcc4424),
      sunIntensity: 0.25,
      moonIntensity: 0.18,
      hemiSky: new THREE.Color(0x422e54),
      hemiGround: new THREE.Color(0x1e1a26),
      fillIntensity: 0.16,
    },
    {
      // 5: Night (Plena Noite)
      centerAngle: Math.PI * 1.5,
      sigma: 0.55,
      zenith: new THREE.Color(0x040816), // deep midnight blue
      horizon: new THREE.Color(0x0a1428), // dark navy horizon
      cloudBase: new THREE.Color(0x1a2640), // translucent lunar silver-blue clouds
      cloudShadow: new THREE.Color(0x0a101c), // deep nocturnal belly
      sunColor: new THREE.Color(0x882010),
      sunIntensity: 0.0,
      moonIntensity: 0.46,
      hemiSky: new THREE.Color(0x121e35),
      hemiGround: new THREE.Color(0x0c121c),
      fillIntensity: 0.08,
    },
    {
      // 6: Dawn (Alvorecer / Pré-Amanhecer)
      centerAngle: Math.PI * 1.85,
      sigma: 0.28,
      zenith: new THREE.Color(0x101a36),
      horizon: new THREE.Color(0x3a406e), // cool cyan-lavender morning glow
      cloudBase: new THREE.Color(0x303a58), // soft dawn-illuminated clouds
      cloudShadow: new THREE.Color(0x141828), // cool nocturnal shadow
      sunColor: new THREE.Color(0xff985e),
      sunIntensity: 0.25,
      moonIntensity: 0.18,
      hemiSky: new THREE.Color(0x26304e),
      hemiGround: new THREE.Color(0x141824),
      fillIntensity: 0.16,
    },
  ];

  // Pre-allocated scratch objects to eliminate GC pressure at 60 FPS
  const _sunDir = new THREE.Vector3();
  const _moonDir = new THREE.Vector3();
  const _zenithBlended = new THREE.Color();
  const _horizonBlended = new THREE.Color();
  const _cloudBaseBlended = new THREE.Color();
  const _cloudShadowBlended = new THREE.Color();
  const _sunColorBlended = new THREE.Color();
  const _moonColorBlended = new THREE.Color(0xdce8ff);
  const _hemiSkyBlended = new THREE.Color();
  const _hemiGroundBlended = new THREE.Color();

  const texelWorldSize = (shadowHalfExtent * 2) / shadowMapSize;

  const update = (elapsed: number, focusX: number, focusZ: number) => {
    skyUniforms.uTime.value = elapsed;
    starUniforms.uTime.value = elapsed;

    // Continuous 360-degree celestial rotation (~96s full 24h cycle)
    const cycleSpeed = (Math.PI * 2) / 96.0;
    const celestialAngle = (elapsed * cycleSpeed) % (Math.PI * 2);

    // Continuous Sun & Moon trajectories with 22° atmospheric inclination
    const sunSin = Math.sin(celestialAngle);
    const sunCos = Math.cos(celestialAngle);
    const inclination = 0.38; // ~22 degrees

    _sunDir.set(
      -sunCos,
      sunSin * Math.cos(inclination),
      sunSin * Math.sin(inclination),
    ).normalize();

    // Moon is directly opposite across the celestial sphere
    _moonDir.copy(_sunDir).negate();

    // Compute normalized Gaussian weights across the 7 celestial phases (100% smooth, zero dry edges)
    let weightSum = 0.0;
    const weights: number[] = new Array(phases.length);

    for (let i = 0; i < phases.length; i++) {
      const p = phases[i];
      const dist = shortestCircularDist(celestialAngle, p.centerAngle);
      const w = Math.exp(-(dist * dist) / (2.0 * p.sigma * p.sigma));
      weights[i] = w;
      weightSum += w;
    }

    const invSum = 1.0 / Math.max(weightSum, 0.00001);

    // Reset accumulators
    _zenithBlended.setRGB(0, 0, 0);
    _horizonBlended.setRGB(0, 0, 0);
    _cloudBaseBlended.setRGB(0, 0, 0);
    _cloudShadowBlended.setRGB(0, 0, 0);
    _sunColorBlended.setRGB(0, 0, 0);
    _hemiSkyBlended.setRGB(0, 0, 0);
    _hemiGroundBlended.setRGB(0, 0, 0);

    let baseSunIntensity = 0.0;
    let baseMoonIntensity = 0.0;
    let baseFillIntensity = 0.0;

    for (let i = 0; i < phases.length; i++) {
      const w = weights[i] * invSum;
      const p = phases[i];

      _zenithBlended.r += p.zenith.r * w;
      _zenithBlended.g += p.zenith.g * w;
      _zenithBlended.b += p.zenith.b * w;

      _horizonBlended.r += p.horizon.r * w;
      _horizonBlended.g += p.horizon.g * w;
      _horizonBlended.b += p.horizon.b * w;

      _cloudBaseBlended.r += p.cloudBase.r * w;
      _cloudBaseBlended.g += p.cloudBase.g * w;
      _cloudBaseBlended.b += p.cloudBase.b * w;

      _cloudShadowBlended.r += p.cloudShadow.r * w;
      _cloudShadowBlended.g += p.cloudShadow.g * w;
      _cloudShadowBlended.b += p.cloudShadow.b * w;

      _sunColorBlended.r += p.sunColor.r * w;
      _sunColorBlended.g += p.sunColor.g * w;
      _sunColorBlended.b += p.sunColor.b * w;

      _hemiSkyBlended.r += p.hemiSky.r * w;
      _hemiSkyBlended.g += p.hemiSky.g * w;
      _hemiSkyBlended.b += p.hemiSky.b * w;

      _hemiGroundBlended.r += p.hemiGround.r * w;
      _hemiGroundBlended.g += p.hemiGround.g * w;
      _hemiGroundBlended.b += p.hemiGround.b * w;

      baseSunIntensity += p.sunIntensity * w;
      baseMoonIntensity += p.moonIntensity * w;
      baseFillIntensity += p.fillIntensity * w;
    }

    // Continuous celestial body visibility
    const elev = _sunDir.y;
    const sunVis = THREE.MathUtils.smoothstep(elev, -0.06, 0.12);
    const moonVis = THREE.MathUtils.smoothstep(-elev, -0.06, 0.12);

    skyUniforms.uSunDir.value.copy(_sunDir);
    skyUniforms.uMoonDir.value.copy(_moonDir);
    skyUniforms.uZenithColor.value.copy(_zenithBlended);
    skyUniforms.uHorizonColor.value.copy(_horizonBlended);
    skyUniforms.uCloudBaseColor.value.copy(_cloudBaseBlended);
    skyUniforms.uCloudShadowColor.value.copy(_cloudShadowBlended);
    skyUniforms.uSunColor.value.copy(_sunColorBlended);
    skyUniforms.uMoonColor.value.copy(_moonColorBlended);
    skyUniforms.uGroundColor.value.copy(_horizonBlended).multiplyScalar(0.55);
    skyUniforms.uSunVis.value = sunVis;
    skyUniforms.uMoonVis.value = moonVis;

    // Stars emerge gently during twilight and shine brightly at night
    const starEmergence = THREE.MathUtils.smoothstep(0.10, -0.08, elev);
    starUniforms.uNight.value = starEmergence;

    // Shadow camera snapping
    const snappedX = Math.round(focusX / texelWorldSize) * texelWorldSize;
    const snappedZ = Math.round(focusZ / texelWorldSize) * texelWorldSize;

    // Directional lighting updates:
    // Sun and Moon both track their celestial coordinates smoothly.
    // When below horizon, their intensities are 0.0, avoiding any harsh snap or pop.
    sunLight.target.position.set(snappedX, 0, snappedZ);
    sunLight.position.set(
      snappedX + _sunDir.x * 75,
      Math.max(1.0, _sunDir.y * 75),
      snappedZ + _sunDir.z * 75,
    );
    sunLight.color.copy(_sunColorBlended);
    sunLight.intensity = baseSunIntensity * sunVis;

    moonLight.target.position.set(snappedX, 0, snappedZ);
    moonLight.position.set(
      snappedX + _moonDir.x * 75,
      Math.max(1.0, _moonDir.y * 75),
      snappedZ + _moonDir.z * 75,
    );
    moonLight.color.copy(_moonColorBlended);
    moonLight.intensity = baseMoonIntensity * moonVis;

    // Subtle atmospheric fill light follows opposite sun hemisphere
    fillLight.position.set(-_sunDir.x * 40, 22, -_sunDir.z * 40);
    fillLight.intensity = baseFillIntensity;

    // Hemisphere sky/ground fill
    hemiLight.color.copy(_hemiSkyBlended);
    hemiLight.groundColor.copy(_hemiGroundBlended);
    hemiLight.intensity = 0.82 * THREE.MathUtils.lerp(0.35, 1.0, sunVis);

    // Sky dome & fog color palette update
    skyDome.position.set(focusX, 0, focusZ);
    starField.position.set(focusX, 0, focusZ);

    fogColor.copy(_horizonBlended);
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.copy(fogColor);
      scene.fog.density = 0.0022;
    }
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(fogColor);
    }
  };

  update(0, 0, 0);

  return {
    update,
    dispose: () => {
      skyGeo.dispose();
      skyMat.dispose();
      envRenderTarget.dispose();
      starGeo.dispose();
      starMat.dispose();
    },
  };
}
