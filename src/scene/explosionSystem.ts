import * as THREE from 'three';
import { WeaponTextureSet } from './weaponsTextures';
import {
  EAR_TRAUMA_LOOP_URL,
  SONAR_CHARGE_AUDIO_URL,
  SONAR_SHOCKWAVE_AUDIO_URL,
  computeEarTraumaAudioParams,
} from './sonarAudioMath';
import { GameAudioManager } from './audioManager';

export type ExplosionPreset = 'mina' | 'turret' | 'pulso' | 'sonar' | 'soundCannonBlast';

interface SpriteParticle {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  drag: number;
  gravity: number;
  buoyancy: number;
  rotSpeed: number;
  fadeInFrac: number;
  kind: 'flash' | 'fire' | 'smoke' | 'dust' | 'spark';
  cStart: THREE.Color;
  cMid: THREE.Color;
  cEnd: THREE.Color;
  baseOpacity: number;
}

export interface DebrisBody {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  radius: number;
  age: number;
  maxAge: number;
  settled: boolean;
}

interface FlashLight {
  light: THREE.PointLight;
  age: number;
  maxAge: number;
  peakIntensity: number;
}

interface ExpandingShell {
  mesh: THREE.Mesh;
  mat: THREE.Material;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  baseOpacity: number;
  kind: 'shockring' | 'distortion' | 'sonarRing';
}

interface CraterDecal {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  pos: THREE.Vector3;
  radius: number;
  age: number;
  maxAge: number;
  wispDuration: number;
  wispAccum: number;
}

interface BloodParticle {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  radius: number;
  baseScale: number;
  age: number;
  maxAge: number;
  isGoreChunk: boolean;
  settled: boolean;
}

interface BloodDecal {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  baseOpacity: number;
}

import { SONS } from './soundConfig';
import type { MedicalHudState } from './medicalSystem';

export class WeaponAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muffleFilter: BiquadFilterNode | null = null;
  private muffleUntil = 0;
  private groanCooldown = 0;
  private disposed = false;
  public readonly manager = new GameAudioManager();

  private earLoopSource: AudioBufferSourceNode | null = null;
  private earLoopGain: GainNode | null = null;
  private earLoopStarting = false;
  private earTraumaBoost = 0;
  private readonly sonarCharges = new Map<
    number,
    {
      source: AudioBufferSourceNode | null;
      gain: GainNode;
      active: boolean;
      starting: boolean;
      startedAtMs: number;
    }
  >();

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined' || this.disposed) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.muffleFilter = this.ctx.createBiquadFilter();
      this.muffleFilter.type = 'lowpass';
      this.muffleFilter.frequency.value = 20000;
      this.muffleFilter.Q.value = 0.7;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.85;

      this.muffleFilter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.earLoopGain = this.ctx.createGain();
      this.earLoopGain.gain.value = 0;
      this.earLoopGain.connect(this.masterGain);

      this.manager.attachContext(this.ctx, this.muffleFilter);
      this.preloadCustomAudio();
    } else if (this.muffleFilter) {
      this.manager.attachContext(this.ctx, this.muffleFilter);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private preloadCustomAudio(): void {
    this.manager.preloadAssets();
  }

  private ensureEarLoopPlaying(): void {
    if (this.earLoopSource || this.earLoopStarting || !this.ctx || !this.earLoopGain || this.disposed) {
      return;
    }
    const url = SONS.ouvido_trauma[0] ?? EAR_TRAUMA_LOOP_URL;
    if (!url) return;

    const launch = (buf: AudioBuffer) => {
      if (!this.ctx || !this.earLoopGain || this.disposed || this.earLoopSource) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(this.earLoopGain);
      src.onended = () => {
        if (this.earLoopSource === src) {
          this.earLoopSource = null;
        }
      };
      src.start(0);
      this.earLoopSource = src;
    };

    const cached = this.manager.getCachedBuffer(url);
    if (cached) {
      launch(cached);
    } else {
      this.earLoopStarting = true;
      void this.manager.loadBuffer(url).then((buf) => {
        this.earLoopStarting = false;
        if (buf) launch(buf);
      });
    }
  }

  public unlock(): void {
    this.ensureContext();
    this.preloadCustomAudio();
  }

  public update(nowSec: number, earMuffleLevel = 0): void {
    if (!this.ctx || !this.muffleFilter) return;
    const isBlastMuffled = nowSec < this.muffleUntil;
    const traumaFreq = earMuffleLevel > 0.05 ? 2400 - earMuffleLevel * 1850 : 20000;
    const targetFreq = isBlastMuffled ? Math.min(480, traumaFreq) : traumaFreq;
    this.muffleFilter.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.14);
  }

  public updateMedicalAudio(
    dt: number,
    params: {
      medicalState?: MedicalHudState;
      tinnitusLevel: number;
      earMuffle?: number;
      headPain?: number;
      perceivedPain?: number;
      earTrauma?: 'none' | 'temp' | 'perm';
      isDead: boolean;
      isInWorld?: boolean;
    },
  ): void {
    if (this.groanCooldown > 0) {
      this.groanCooldown = Math.max(0, this.groanCooldown - dt);
    }
    if (this.earTraumaBoost > 0) {
      this.earTraumaBoost = Math.max(0, this.earTraumaBoost - dt * 0.16);
    }

    const isInWorld = params.isInWorld ?? true;
    const earParams = computeEarTraumaAudioParams({
      earPain: params.headPain ?? 0,
      perceivedPain: params.perceivedPain ?? 0,
      tinnitusLevel: params.tinnitusLevel,
      earMuffle: params.earMuffle ?? 0,
      earTrauma: params.earTrauma ?? 'none',
      isDead: params.isDead,
      isInWorld,
      traumaSeverityBoost: this.earTraumaBoost,
    });

    if (this.ctx && this.earLoopGain) {
      const t = this.ctx.currentTime;
      if (earParams.active && this.ctx.state === 'running') {
        this.ensureEarLoopPlaying();
        this.earLoopGain.gain.setTargetAtTime(earParams.gain, t, 0.12);
        if (this.earLoopSource) {
          this.earLoopSource.playbackRate.setTargetAtTime(earParams.playbackRate, t, 0.15);
        }
      } else {
        this.earLoopGain.gain.setTargetAtTime(0, t, 0.05);
      }
    }

    if (params.medicalState) {
      this.manager.updateSmartHeartbeat(dt, params.medicalState, isInWorld);
    }
  }

  public playPainGroan(severity = 0.5): void {
    if (this.groanCooldown > 0) return;
    if (!this.ensureContext()) return;
    this.groanCooldown = 0.9;
    this.manager.playSoundKey('gemido', null, 0.72 * THREE.MathUtils.clamp(severity, 0.25, 1.0), 1.0);
  }

  public playBoneBreak(
    position?: { x: number; y: number; z: number } | null,
    severity = 1,
  ): void {
    const ctx = this.ensureContext();
    const dest = this.getDest();
    if (!ctx || !dest) return;
    this.manager.attachContext(ctx, dest);
    this.manager.playBoneBreak(position, severity);
  }

  public playBoneSnap(severity = 1): void {
    this.playBoneBreak(null, severity);
  }

  public playTurretShotAudio(
    turretId: number,
    position: { x: number; y: number; z: number },
    onShotEnded: () => void,
  ): void {
    const ctx = this.ensureContext();
    const dest = this.getDest();
    if (!ctx || !dest) {
      window.setTimeout(onShotEnded, 650);
      return;
    }
    this.manager.attachContext(ctx, dest);
    this.manager.playTurretShot(turretId, position, onShotEnded);
  }

  public playTurretReloadAudio(
    turretId: number,
    position: { x: number; y: number; z: number },
    onReloadEnded: () => void,
  ): void {
    const ctx = this.ensureContext();
    const dest = this.getDest();
    if (!ctx || !dest) {
      window.setTimeout(onReloadEnded, 1150);
      return;
    }
    this.manager.attachContext(ctx, dest);
    this.manager.playTurretReload(turretId, position, onReloadEnded);
  }

  public fadeOutTurretAudio(turretId: number, fadeSec = 0.08): void {
    this.manager.fadeOutTurretAudio(turretId, fadeSec);
  }

  public updateListener(camera: THREE.Camera): void {
    if (!this.ctx) return;
    this.manager.updateListener(camera);
  }

  private getDest(): AudioNode | null {
    return this.muffleFilter;
  }

  public playClick(_pressed: boolean): void {
    if (!this.ensureContext()) return;
    this.manager.playSoundKey('click', null, 0.65, 1.0);
  }

  public playArmedBeep(_pitch = 980): void {
    if (!this.ensureContext()) return;
    this.manager.playSoundKey('mina_beep', null, 0.55, 1.0);
  }

  public updateSonarCharge(sonarId: number, attenuation = 1): void {
    const ctx = this.ensureContext();
    const dest = this.getDest();
    if (!ctx || !dest || this.disposed) return;

    const url = SONS.sonar_carga[0] ?? SONAR_CHARGE_AUDIO_URL;
    if (!url) return;

    const targetGain = Math.min(0.92, Math.max(0, 0.78 * attenuation));
    let entry = this.sonarCharges.get(sonarId);
    if (!entry) {
      const gain = ctx.createGain();
      gain.gain.value = targetGain;
      gain.connect(dest);
      entry = {
        source: null,
        gain,
        active: true,
        starting: false,
        startedAtMs: performance.now(),
      };
      this.sonarCharges.set(sonarId, entry);
    } else {
      entry.active = true;
      entry.gain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.05);
    }

    if (entry.source || entry.starting) return;

    const startWithBuffer = (buf: AudioBuffer) => {
      const current = this.sonarCharges.get(sonarId);
      if (!current || !current.active || current.source || !this.ctx || this.disposed) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = false;
      src.connect(current.gain);
      const elapsedSec = Math.max(0, (performance.now() - current.startedAtMs) / 1000);
      const offset = Math.min(Math.max(0, buf.duration - 0.15), elapsedSec);
      src.onended = () => {
        if (current.source === src) {
          current.source = null;
        }
      };
      src.start(0, offset);
      current.source = src;
    };

    const cached = this.manager.getCachedBuffer(url);
    if (cached) {
      startWithBuffer(cached);
    } else {
      entry.starting = true;
      void this.manager.loadBuffer(url).then((buf) => {
        const current = this.sonarCharges.get(sonarId);
        if (current) current.starting = false;
        if (buf) startWithBuffer(buf);
      });
    }
  }

  public stopSonarCharge(sonarId: number): void {
    const entry = this.sonarCharges.get(sonarId);
    if (!entry) return;
    entry.active = false;
    this.sonarCharges.delete(sonarId);
    if (entry.source) {
      try {
        entry.source.stop();
      } catch {
        // ignore
      }
      entry.source.disconnect();
      entry.source = null;
    }
    entry.gain.disconnect();
  }

  public stopAllSonarCharges(): void {
    for (const id of Array.from(this.sonarCharges.keys())) {
      this.stopSonarCharge(id);
    }
  }

  public playSonarShockwave(attenuation = 1, occlusionTransmission = 1): void {
    const ctx = this.ensureContext();
    const dest = this.getDest();
    if (!ctx || !dest || attenuation <= 0.02 || this.disposed) return;
    const url = SONS.sonar_pulso[0] ?? SONAR_SHOCKWAVE_AUDIO_URL;
    if (!url) return;
    const trans = THREE.MathUtils.clamp(occlusionTransmission, 0.08, 1.0);

    const startWithBuffer = (buf: AudioBuffer) => {
      if (!this.ctx || !this.muffleFilter || this.disposed) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 340 + trans * 18500;
      lp.Q.value = 0.85;

      const g = this.ctx.createGain();
      g.gain.value = Math.min(1.0, 0.92 * attenuation * (0.24 + 0.76 * trans));

      src.connect(lp);
      lp.connect(g);
      g.connect(this.muffleFilter);
      src.start(0);
    };

    const cached = this.manager.getCachedBuffer(url);
    if (cached) {
      startWithBuffer(cached);
    } else {
      void this.manager.loadBuffer(url).then((buf) => {
        if (buf) startWithBuffer(buf);
      });
    }
  }

  public playExplosion(
    preset: ExplosionPreset,
    posOrAtten: { x: number; y: number; z: number } | number = 1,
    occlusionTransmission = 1,
  ): void {
    if (!this.ensureContext()) return;
    const pos = typeof posOrAtten === 'object' && posOrAtten !== null ? posOrAtten : null;

    if (preset === 'mina') {
      this.manager.playMineExplode(pos ?? { x: 0, y: 0, z: 0 });
    } else if (preset === 'turret') {
      this.manager.playTurretExplode(pos ?? { x: 0, y: 0, z: 0 });
    } else if (preset === 'pulso') {
      this.manager.playPulseExplode(pos ?? { x: 0, y: 0, z: 0 });
    } else if (preset === 'sonar') {
      const atten = typeof posOrAtten === 'number' ? posOrAtten : 1;
      this.playSonarShockwave(atten, occlusionTransmission);
    }
  }

  public playSoundCannonDestructionExplosion(pos: { x: number; y: number; z: number }): void {
    if (!this.ensureContext()) return;
    this.manager.playSoundCannonExplode(pos);
  }

  public triggerEarTrauma(severity: 1 | 2, nowSec: number, intensityScale = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || intensityScale <= 0.15) return;
    const duration = (severity === 1 ? 5.2 : 3.4) * Math.min(1, 0.4 + 0.6 * intensityScale);
    this.muffleUntil = Math.max(this.muffleUntil, nowSec + duration);

    const spike = Math.min(1, (severity === 1 ? 1.0 : 0.68) * intensityScale);
    this.earTraumaBoost = Math.max(this.earTraumaBoost, spike);
    this.ensureEarLoopPlaying();
  }

  public dispose(): void {
    this.disposed = true;
    this.manager.dispose();
    this.stopAllSonarCharges();
    if (this.earLoopSource) {
      try {
        this.earLoopSource.stop();
      } catch {
        // already stopped
      }
      this.earLoopSource.disconnect();
      this.earLoopSource = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export class ExplosionSystem {
  private readonly scene: THREE.Scene;
  private readonly textures: WeaponTextureSet;
  private readonly root = new THREE.Group();
  private readonly sprites: SpriteParticle[] = [];
  private readonly spritePool: SpriteParticle[] = [];
  private readonly MAX_ACTIVE_SPRITES = 190;

  private readonly debris: DebrisBody[] = [];
  private readonly lights: FlashLight[] = [];
  private readonly shells: ExpandingShell[] = [];
  private readonly craters: CraterDecal[] = [];
  private readonly bloodParticles: BloodParticle[] = [];
  private readonly bloodDecals: BloodDecal[] = [];

  private readonly lightPool: Array<{
    light: THREE.PointLight;
    age: number;
    maxAge: number;
    peakIntensity: number;
    active: boolean;
  }> = [];

  private readonly distortionMat: THREE.ShaderMaterial;
  private readonly distortionPool: Array<{
    mesh: THREE.Mesh;
    mat: THREE.ShaderMaterial;
    age: number;
    maxAge: number;
    startScale: number;
    endScale: number;
    baseOpacity: number;
    active: boolean;
  }> = [];

  private readonly shockRingPool: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    age: number;
    maxAge: number;
    startScale: number;
    endScale: number;
    baseOpacity: number;
    active: boolean;
  }> = [];

  private readonly sonarRingPool: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    age: number;
    maxAge: number;
    startScale: number;
    endScale: number;
    baseOpacity: number;
    active: boolean;
  }> = [];

  // Shared geometries for pooled debris/shells/blood
  private readonly rockDebrisGeo: THREE.BufferGeometry;
  private readonly metalDebrisGeo: THREE.BufferGeometry;
  private readonly shockRingGeo: THREE.BufferGeometry;
  private readonly sphereShellGeo: THREE.BufferGeometry;
  private readonly sonarRingGeo: THREE.BufferGeometry;
  private readonly craterPlaneGeo: THREE.BufferGeometry;
  private readonly bloodDropletGeo: THREE.BufferGeometry;
  private readonly goreChunkGeo: THREE.BufferGeometry;
  private readonly gibFleshGeo: THREE.BufferGeometry;
  private readonly gibBoneGeo: THREE.BufferGeometry;
  private readonly gibMarrowGeo: THREE.BufferGeometry;

  private readonly rockMat: THREE.MeshStandardMaterial;
  private readonly metalDebrisMat: THREE.MeshStandardMaterial;
  private readonly bloodDropletMat: THREE.MeshStandardMaterial;
  private readonly goreChunkMat: THREE.MeshStandardMaterial;
  private readonly gibBoneMat: THREE.MeshStandardMaterial;
  private readonly gibMarrowMat: THREE.MeshStandardMaterial;
  private readonly bloodPuddleTex: THREE.CanvasTexture;

  private readonly _tmpDir = new THREE.Vector3();
  private readonly _tmpColor = new THREE.Color();

  constructor(scene: THREE.Scene, textures: WeaponTextureSet) {
    this.scene = scene;
    this.textures = textures;
    this.scene.add(this.root);

    this.rockDebrisGeo = new THREE.DodecahedronGeometry(0.11, 0);
    this.metalDebrisGeo = new THREE.BoxGeometry(0.16, 0.025, 0.10);
    this.shockRingGeo = new THREE.RingGeometry(0.76, 1.0, 40);
    this.shockRingGeo.rotateX(-Math.PI / 2);
    this.sphereShellGeo = new THREE.SphereGeometry(1, 24, 18);
    this.sonarRingGeo = new THREE.PlaneGeometry(2, 2);
    this.craterPlaneGeo = new THREE.PlaneGeometry(2, 2);
    this.craterPlaneGeo.rotateX(-Math.PI / 2);
    this.bloodDropletGeo = new THREE.BoxGeometry(0.042, 0.064, 0.042);
    this.goreChunkGeo = new THREE.BoxGeometry(0.088, 0.056, 0.072);
    this.gibFleshGeo = new THREE.BoxGeometry(0.17, 0.22, 0.17);
    this.gibBoneGeo = new THREE.CylinderGeometry(0.036, 0.042, 0.13, 8);
    this.gibMarrowGeo = new THREE.CylinderGeometry(0.018, 0.02, 0.135, 6);

    this.rockMat = new THREE.MeshStandardMaterial({
      color: 0x4b473f,
      roughness: 0.92,
      metalness: 0.06,
    });
    this.metalDebrisMat = new THREE.MeshStandardMaterial({
      color: 0x626870,
      roughness: 0.36,
      metalness: 0.85,
      envMapIntensity: 0.9,
    });
    this.bloodDropletMat = new THREE.MeshStandardMaterial({
      color: 0x9b0d14,
      roughness: 0.22,
      metalness: 0.06,
    });
    this.goreChunkMat = new THREE.MeshStandardMaterial({
      color: 0x5c080c,
      roughness: 0.42,
      metalness: 0.04,
    });
    this.gibBoneMat = new THREE.MeshStandardMaterial({
      color: 0xefe7d6,
      roughness: 0.35,
      metalness: 0.02,
    });
    this.gibMarrowMat = new THREE.MeshStandardMaterial({
      color: 0x7a070b,
      roughness: 0.28,
      metalness: 0.04,
    });
    this.bloodPuddleTex = this.createBloodPuddleTexture();

    // 1. Pre-allocated dynamic flash lights (zero scene tree mutations or shader recompiles)
    for (let i = 0; i < 4; i++) {
      const pl = new THREE.PointLight(0xffb55c, 0, 30, 1.65);
      pl.position.set(0, -1000, 0);
      this.root.add(pl);
      this.lightPool.push({
        light: pl,
        age: 0,
        maxAge: 0,
        peakIntensity: 0,
        active: false,
      });
    }

    // 2. Pre-compiled air distortion shader and pooled meshes
    this.distortionMat = new THREE.ShaderMaterial({
      uniforms: {
        uAlpha: { value: 0.42 },
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xdbeeff) },
      },
      vertexShader: `
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform float uAlpha;
        uniform float uTime;
        uniform vec3 uColor;
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        void main() {
          float ndotv = clamp(abs(dot(normalize(vNormalW), normalize(vViewDir))), 0.0, 1.0);
          float fresnel = pow(1.0 - ndotv, 2.4);
          float ripple = 0.72 + 0.28 * sin(ndotv * 26.0 - uTime * 28.0);
          float alpha = fresnel * ripple * uAlpha;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    for (let i = 0; i < 4; i++) {
      const mat = this.distortionMat.clone();
      const mesh = new THREE.Mesh(this.sphereShellGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.distortionPool.push({
        mesh,
        mat,
        age: 0,
        maxAge: 1,
        startScale: 0.25,
        endScale: 15,
        baseOpacity: 0.42,
        active: false,
      });
    }

    // 3. Pooled planar shock rings
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 1,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.shockRingGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.shockRingPool.push({
        mesh,
        mat,
        age: 0,
        maxAge: 1,
        startScale: 0.25,
        endScale: 10,
        baseOpacity: 1,
        active: false,
      });
    }

    // 4. Pooled directional sonar rings
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.textures.sonarWaveSprite,
        color: 0xffffff,
        transparent: true,
        opacity: 1,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.sonarRingGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.sonarRingPool.push({
        mesh,
        mat,
        age: 0,
        maxAge: 1,
        startScale: 0.35,
        endScale: 20,
        baseOpacity: 1,
        active: false,
      });
    }
  }

  private createBloodPuddleTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 64, 64);
      // Pixel-art organic blood splatter with crisp droplets
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 32; x++) {
          const dx = (x - 15.5) / 14;
          const dy = (y - 15.5) / 14;
          const ang = Math.atan2(dy, dx);
          const lobe =
            1.0 +
            0.28 * Math.sin(ang * 3 + 0.7) +
            0.18 * Math.cos(ang * 5 - 1.1) +
            0.12 * Math.sin(ang * 7 + 2.2);
          const dist = Math.hypot(dx, dy) / lobe;
          const jitter = Math.sin(x * 12.9898 + y * 78.233) * 0.5 + 0.5;
          if (dist < 0.78 || (dist < 0.96 && jitter > 0.68)) {
            const dark = dist < 0.45 ? 0 : dist < 0.7 ? 1 : 2;
            ctx.fillStyle =
              dark === 0
                ? 'rgba(82, 4, 8, 0.94)'
                : dark === 1
                  ? 'rgba(128, 10, 15, 0.88)'
                  : 'rgba(162, 16, 22, 0.76)';
            ctx.fillRect(x * 2, y * 2, 2, 2);
          }
        }
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    return tex;
  }

  private triggerFlashLight(pos: THREE.Vector3, colorHex: number, peakIntensity: number, range: number, maxAge: number): void {
    let slot = this.lightPool.find((l) => !l.active);
    if (!slot) {
      let oldestIdx = 0;
      let oldestAge = -1;
      for (let i = 0; i < this.lightPool.length; i++) {
        if (this.lightPool[i].age > oldestAge) {
          oldestAge = this.lightPool[i].age;
          oldestIdx = i;
        }
      }
      slot = this.lightPool[oldestIdx];
    }
    slot.active = true;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.peakIntensity = peakIntensity;
    slot.light.color.setHex(colorHex);
    slot.light.distance = range;
    slot.light.intensity = peakIntensity;
    slot.light.position.copy(pos);
  }

  private spawnSprite(opts: {
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    texture: THREE.Texture;
    kind: SpriteParticle['kind'];
    maxAge: number;
    startScale: number;
    endScale: number;
    drag: number;
    gravity: number;
    buoyancy: number;
    blending: THREE.Blending;
    cStart: number;
    cMid: number;
    cEnd: number;
    opacity: number;
    fadeInFrac?: number;
    rotSpeed?: number;
  }): void {
    let p: SpriteParticle;
    if (this.sprites.length >= this.MAX_ACTIVE_SPRITES) {
      p = this.sprites.shift()!;
    } else if (this.spritePool.length > 0) {
      p = this.spritePool.pop()!;
    } else {
      const mat = new THREE.SpriteMaterial({
        map: opts.texture,
        color: opts.cStart,
        transparent: true,
        opacity: opts.fadeInFrac ? 0.01 : opts.opacity,
        blending: opts.blending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      this.root.add(sprite);
      p = {
        sprite,
        mat,
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: opts.maxAge,
        startScale: opts.startScale,
        endScale: opts.endScale,
        drag: opts.drag,
        gravity: opts.gravity,
        buoyancy: opts.buoyancy,
        rotSpeed: 0,
        fadeInFrac: 0,
        kind: opts.kind,
        cStart: new THREE.Color(),
        cMid: new THREE.Color(),
        cEnd: new THREE.Color(),
        baseOpacity: opts.opacity,
      };
    }

    p.sprite.visible = true;
    p.sprite.position.copy(opts.pos);
    p.sprite.scale.set(opts.startScale, opts.startScale, 1);
    p.mat.map = opts.texture;
    p.mat.blending = opts.blending;
    p.mat.rotation = Math.random() * Math.PI * 2;
    p.mat.opacity = opts.fadeInFrac ? 0.01 : opts.opacity;
    p.mat.color.setHex(opts.cStart);

    p.vel.copy(opts.vel);
    p.age = 0;
    p.maxAge = opts.maxAge;
    p.startScale = opts.startScale;
    p.endScale = opts.endScale;
    p.drag = opts.drag;
    p.gravity = opts.gravity;
    p.buoyancy = opts.buoyancy;
    p.rotSpeed = opts.rotSpeed ?? (Math.random() - 0.5) * 1.4;
    p.fadeInFrac = opts.fadeInFrac ?? 0.08;
    p.kind = opts.kind;
    p.cStart.setHex(opts.cStart);
    p.cMid.setHex(opts.cMid);
    p.cEnd.setHex(opts.cEnd);
    p.baseOpacity = opts.opacity;

    this.sprites.push(p);
  }

  private spawnAirDistortionSphere(pos: THREE.Vector3, endRadius: number, maxAge: number, tintHex = 0xdbeeff): void {
    let slot = this.distortionPool.find((d) => !d.active);
    if (!slot) {
      let oldest = this.distortionPool[0];
      for (const d of this.distortionPool) {
        if (d.age > oldest.age) oldest = d;
      }
      slot = oldest;
    }
    slot.active = true;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.startScale = 0.25;
    slot.endScale = endRadius;
    slot.baseOpacity = 0.42;
    slot.mat.uniforms.uColor.value.setHex(tintHex);
    slot.mat.uniforms.uAlpha.value = 0.42;
    slot.mat.uniforms.uTime.value = 0;
    slot.mesh.position.copy(pos);
    slot.mesh.scale.setScalar(0.25);
    slot.mesh.visible = true;
  }

  private spawnShockRing(pos: THREE.Vector3, endRadius: number, maxAge: number, colorHex: number, opacity: number): void {
    let slot = this.shockRingPool.find((s) => !s.active);
    if (!slot) {
      let oldest = this.shockRingPool[0];
      for (const s of this.shockRingPool) {
        if (s.age > oldest.age) oldest = s;
      }
      slot = oldest;
    }
    slot.active = true;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.startScale = 0.25;
    slot.endScale = endRadius;
    slot.baseOpacity = opacity;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = opacity;
    slot.mesh.position.set(pos.x, Math.max(0.03, pos.y + 0.04), pos.z);
    slot.mesh.scale.setScalar(0.25);
    slot.mesh.visible = true;
  }

  private spawnSonarRing(
    pos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    endRadius: number,
    maxAge: number,
    colorHex: number,
    opacity: number,
  ): void {
    let slot = this.sonarRingPool.find((s) => !s.active);
    if (!slot) {
      let oldest = this.sonarRingPool[0];
      for (const s of this.sonarRingPool) {
        if (s.age > oldest.age) oldest = s;
      }
      slot = oldest;
    }
    slot.active = true;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.startScale = 0.35;
    slot.endScale = endRadius;
    slot.baseOpacity = opacity;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = opacity;
    slot.mesh.position.copy(pos);
    const lookTarget = this._tmpDir.copy(pos).add(forwardDir);
    slot.mesh.lookAt(lookTarget);
    slot.mesh.scale.setScalar(0.35);
    slot.mesh.visible = true;
  }

  private spawnCrater(pos: THREE.Vector3, radius: number): void {
    if (this.craters.length >= 8) {
      const oldest = this.craters.shift();
      if (oldest) {
        this.root.remove(oldest.mesh);
        oldest.mat.dispose();
      }
    }
    const mat = new THREE.MeshBasicMaterial({
      map: this.textures.craterDecal,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3.0,
      polygonOffsetUnits: -8.0,
    });
    const mesh = new THREE.Mesh(this.craterPlaneGeo, mat);
    mesh.position.set(pos.x, 0.008, pos.z);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    mesh.scale.setScalar(radius);
    this.root.add(mesh);

    this.craters.push({
      mesh,
      mat,
      pos: new THREE.Vector3(pos.x, 0.04, pos.z),
      radius,
      age: 0,
      maxAge: 28,
      wispDuration: 8.5,
      wispAccum: 0,
    });
  }

  private spawnDebrisChunk(pos: THREE.Vector3, vel: THREE.Vector3, isMetal: boolean, scale: number): void {
    if (this.debris.length > 36) {
      const oldest = this.debris.shift();
      if (oldest) {
        this.root.remove(oldest.mesh);
      }
    }
    const geo = isMetal ? this.metalDebrisGeo : this.rockDebrisGeo;
    const mat = isMetal ? this.metalDebrisMat : this.rockMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    mesh.scale.setScalar(scale * (0.75 + Math.random() * 0.65));
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.root.add(mesh);

    this.debris.push({
      mesh,
      vel,
      angVel: new THREE.Vector3(
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
      ),
      radius: 0.08 * scale,
      age: 0,
      maxAge: 9 + Math.random() * 4,
      settled: false,
    });
  }

  public spawnMuzzleFlash(pos: THREE.Vector3, dir: THREE.Vector3): void {
    this.triggerFlashLight(pos, 0xffb454, 8, 9, 0.09);

    this.spawnSprite({
      pos: pos.clone(),
      vel: dir.clone().multiplyScalar(1.2),
      texture: this.textures.flashSprite,
      kind: 'flash',
      maxAge: 0.08,
      startScale: 0.45,
      endScale: 0.95,
      drag: 4,
      gravity: 0,
      buoyancy: 0,
      blending: THREE.AdditiveBlending,
      cStart: 0xfff8dc,
      cMid: 0xffaa3b,
      cEnd: 0xff5a12,
      opacity: 1.0,
      fadeInFrac: 0,
    });

    for (let i = 0; i < 8; i++) {
      const sv = dir
        .clone()
        .multiplyScalar(7 + Math.random() * 8)
        .add(new THREE.Vector3((Math.random() - 0.5) * 3.5, (Math.random() - 0.5) * 3.5, (Math.random() - 0.5) * 3.5));
      this.spawnSprite({
        pos: pos.clone(),
        vel: sv,
        texture: this.textures.sparkSprite,
        kind: 'spark',
        maxAge: 0.16 + Math.random() * 0.16,
        startScale: 0.14,
        endScale: 0.04,
        drag: 2.5,
        gravity: -18,
        buoyancy: 0,
        blending: THREE.AdditiveBlending,
        cStart: 0xfff3b5,
        cMid: 0xff9e32,
        cEnd: 0xff3c00,
        opacity: 0.95,
        fadeInFrac: 0,
      });
    }
  }

  public spawnImpactSparks(pos: THREE.Vector3, normal: THREE.Vector3): void {
    for (let i = 0; i < 14; i++) {
      const rand = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.3,
        (Math.random() - 0.5) * 2,
      );
      const vel = normal.clone().multiplyScalar(4 + Math.random() * 6).addScaledVector(rand, 4.5);
      this.spawnSprite({
        pos: pos.clone(),
        vel,
        texture: this.textures.sparkSprite,
        kind: 'spark',
        maxAge: 0.25 + Math.random() * 0.25,
        startScale: 0.16,
        endScale: 0.03,
        drag: 1.8,
        gravity: -22,
        buoyancy: 0,
        blending: THREE.AdditiveBlending,
        cStart: 0xffffda,
        cMid: 0xffae3d,
        cEnd: 0xd93800,
        opacity: 1,
        fadeInFrac: 0,
      });
    }
  }

  private spawnBloodDecal(x: number, z: number, radius: number, opacity = 0.88): void {
    if (this.bloodDecals.length >= 48) {
      const oldest = this.bloodDecals.shift();
      if (oldest) {
        this.root.remove(oldest.mesh);
        oldest.mat.dispose();
      }
    }
    const mat = new THREE.MeshBasicMaterial({
      map: this.bloodPuddleTex,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4.0,
      polygonOffsetUnits: -10.0,
    });
    const mesh = new THREE.Mesh(this.craterPlaneGeo, mat);
    mesh.position.set(x, 0.012, z);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    mesh.scale.setScalar(radius);
    this.root.add(mesh);

    this.bloodDecals.push({
      mesh,
      mat,
      age: 0,
      maxAge: 28 + Math.random() * 6,
      baseOpacity: opacity,
    });
  }

  public spawnBloodBurst(
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    count = 16,
    intensity = 1,
  ): void {
    const safeDir = dir.lengthSq() > 0.001 ? dir.clone().normalize() : new THREE.Vector3(0, 1, 0);
    const total = Math.min(34, Math.max(4, Math.round(count)));
    for (let i = 0; i < total; i++) {
      if (this.bloodParticles.length > 140) {
        const oldest = this.bloodParticles.shift();
        if (oldest) {
          this.root.remove(oldest.mesh);
        }
      }
      const isGoreChunk = i % 5 === 0 && intensity >= 0.65;
      const mesh = new THREE.Mesh(
        isGoreChunk ? this.goreChunkGeo : this.bloodDropletGeo,
        isGoreChunk ? this.goreChunkMat : this.bloodDropletMat,
      );
      mesh.position.copy(pos).add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.22,
          (Math.random() - 0.5) * 0.22,
          (Math.random() - 0.5) * 0.22,
        ),
      );
      const scale = (0.7 + Math.random() * 0.75) * (0.7 + intensity * 0.55);
      mesh.scale.setScalar(scale);
      mesh.castShadow = isGoreChunk;
      this.root.add(mesh);

      const spread = isGoreChunk ? 3.8 : 5.4;
      const speed = (2.4 + Math.random() * 5.6) * (0.65 + intensity * 0.55);
      const vel = safeDir
        .clone()
        .multiplyScalar(speed)
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * spread,
            1.4 + Math.random() * 3.6 * intensity,
            (Math.random() - 0.5) * spread,
          ),
        );

      this.bloodParticles.push({
        mesh,
        vel,
        angVel: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
        ),
        radius: isGoreChunk ? 0.036 * scale : 0.024 * scale,
        baseScale: scale,
        age: 0,
        maxAge: isGoreChunk ? 7.5 + Math.random() * 3 : 2.6 + Math.random() * 1.4,
        isGoreChunk,
        settled: false,
      });
    }
  }

  public spawnSeveredLimbGib(
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    kind: 'limb_distal' | 'limb_full' | 'head' | 'torso',
    intensity = 1,
  ): void {
    const safeDir = dir.lengthSq() > 0.001 ? dir.clone().normalize() : new THREE.Vector3(0, 1, 0);
    const baseScale =
      kind === 'torso' ? 1.55 : kind === 'head' ? 1.35 : kind === 'limb_full' ? 1.15 : 0.9;
    const chunkCount = kind === 'torso' || kind === 'head' ? 3 : 2;

    for (let i = 0; i < chunkCount; i++) {
      if (this.bloodParticles.length > 140) {
        const oldest = this.bloodParticles.shift();
        if (oldest) {
          this.root.remove(oldest.mesh);
        }
      }
      const gib = new THREE.Group();
      const flesh = new THREE.Mesh(this.gibFleshGeo, this.goreChunkMat);
      flesh.castShadow = true;
      const bone = new THREE.Mesh(this.gibBoneGeo, this.gibBoneMat);
      bone.position.y = 0.11;
      bone.castShadow = true;
      const marrow = new THREE.Mesh(this.gibMarrowGeo, this.gibMarrowMat);
      marrow.position.y = 0.112;
      gib.add(flesh, bone, marrow);

      const scale = baseScale * (i === 0 ? 1.0 : 0.65);
      gib.scale.setScalar(scale);
      gib.position.copy(pos).add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.25,
          0.08 + Math.random() * 0.15,
          (Math.random() - 0.5) * 0.25,
        ),
      );
      this.root.add(gib);

      const speed = (4.0 + Math.random() * 4.5) * intensity;
      this.bloodParticles.push({
        mesh: gib,
        vel: safeDir
          .clone()
          .multiplyScalar(speed)
          .add(
            new THREE.Vector3(
              (Math.random() - 0.5) * 4.5,
              3.2 + Math.random() * 3.8,
              (Math.random() - 0.5) * 4.5,
            ),
          ),
        angVel: new THREE.Vector3(
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16,
        ),
        radius: 0.085 * scale,
        baseScale: scale,
        age: 0,
        maxAge: 10.5 + Math.random() * 3.5,
        isGoreChunk: true,
        settled: false,
      });
    }
  }

  public spawnBloodDrip(pos: THREE.Vector3, intensity = 1): void {
    if (this.bloodParticles.length > 140) {
      const oldest = this.bloodParticles.shift();
      if (oldest) {
        this.root.remove(oldest.mesh);
      }
    }
    const mesh = new THREE.Mesh(this.bloodDropletGeo, this.bloodDropletMat);
    mesh.position.copy(pos).add(
      new THREE.Vector3((Math.random() - 0.5) * 0.14, -0.04, (Math.random() - 0.5) * 0.14),
    );
    const scale = 0.65 + Math.min(0.8, intensity * 0.65);
    mesh.scale.set(scale * 0.75, scale * 1.15, scale * 0.75);
    this.root.add(mesh);

    this.bloodParticles.push({
      mesh,
      vel: new THREE.Vector3((Math.random() - 0.5) * 0.55, -0.4 - Math.random() * 0.6, (Math.random() - 0.5) * 0.55),
      angVel: new THREE.Vector3(0, 0, 0),
      radius: 0.02 * scale,
      baseScale: scale,
      age: 0,
      maxAge: 1.8,
      isGoreChunk: false,
      settled: false,
    });
  }

  /**
   * Launches any resting or airborne debris chunks away from a Pulse Mine explosion center.
   */
  public applyPulseToDebris(center: THREE.Vector3, maxRadius: number, maxImpulse: number): void {
    for (const d of this.debris) {
      const dx = d.mesh.position.x - center.x;
      const dy = d.mesh.position.y - center.y;
      const dz = d.mesh.position.z - center.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > maxRadius) continue;

      const falloff = Math.pow(Math.max(0, 1 - dist / maxRadius), 1.15);
      const horizLen = Math.max(0.001, Math.hypot(dx, dz));
      const nx = dist < 0.25 ? (Math.random() - 0.5) * 0.4 : dx / horizLen;
      const nz = dist < 0.25 ? (Math.random() - 0.5) * 0.4 : dz / horizLen;
      const upWeight = Math.max(0.55, 1.0 - Math.min(0.65, dist / maxRadius) * 0.45);
      const speed = maxImpulse * falloff;

      d.vel.x += nx * speed * 0.85;
      d.vel.y += speed * upWeight;
      d.vel.z += nz * speed * 0.85;
      d.settled = false;
    }
  }

  public playSoundCannonDestructionExplosion(pos: THREE.Vector3): void {
    this.triggerExplosion('soundCannonBlast', pos);
  }

  public triggerExplosion(
    preset: ExplosionPreset,
    origin: THREE.Vector3,
    forwardDir?: THREE.Vector3,
  ): void {
    const pos = origin.clone();

    const activeCount = this.sprites.length;
    const particleBudget = Math.max(0.35, 1 - (activeCount / 160));

    if (preset === 'mina' || preset === 'turret' || preset === 'soundCannonBlast') {
      const s =
        preset === 'soundCannonBlast' ? 2.45 : preset === 'mina' ? 1.48 : preset === 'turret' ? 1.55 : 0.94;

      // 1. Initial < 0.1s white-orange flash using pooled light
      const lightIntensity =
        preset === 'soundCannonBlast' ? 88 : preset === 'mina' ? 46 : preset === 'turret' ? 52 : 26;
      const lightRange =
        preset === 'soundCannonBlast' ? 52 : preset === 'mina' ? 30 : preset === 'turret' ? 34 : 18;
      this.triggerFlashLight(new THREE.Vector3(pos.x, pos.y + 0.75 * s, pos.z), 0xffb55c, lightIntensity, lightRange, 0.22);

      this.spawnSprite({
        pos: new THREE.Vector3(pos.x, pos.y + 0.45 * s, pos.z),
        vel: new THREE.Vector3(0, 0.2, 0),
        texture: this.textures.flashSprite,
        kind: 'flash',
        maxAge: 0.085,
        startScale: 1.5 * s,
        endScale: 5.8 * s,
        drag: 2,
        gravity: 0,
        buoyancy: 0,
        blending: THREE.AdditiveBlending,
        cStart: 0xffffff,
        cMid: 0xffd27a,
        cEnd: 0xff6b1a,
        opacity: 1.0,
        fadeInFrac: 0,
      });

      // 2. Fireball (white-yellow -> orange -> dark red, expanding & decelerating)
      const fireCount = Math.max(4, Math.round((preset === 'mina' ? 24 : preset === 'turret' ? 18 : 8) * particleBudget));
      for (let i = 0; i < fireCount; i++) {
        const theta = Math.random() * Math.PI * 2;
        const speed = (2.2 + Math.random() * 6.4) * s;
        const vy = (1.8 + Math.random() * 5.8) * s;
        this.spawnSprite({
          pos: new THREE.Vector3(
            pos.x + (Math.random() - 0.5) * 0.45 * s,
            pos.y + (0.18 + Math.random() * 0.35) * s,
            pos.z + (Math.random() - 0.5) * 0.45 * s,
          ),
          vel: new THREE.Vector3(Math.cos(theta) * speed, vy, Math.sin(theta) * speed),
          texture: this.textures.fireballSprite,
          kind: 'fire',
          maxAge: (0.40 + Math.random() * 0.36) * (0.72 + 0.28 * s),
          startScale: (0.75 + Math.random() * 0.65) * s,
          endScale: (2.8 + Math.random() * 1.6) * s,
          drag: 3.2,
          gravity: 0,
          buoyancy: 2.8,
          blending: THREE.AdditiveBlending,
          cStart: 0xfff5c0,
          cMid: 0xff7b1c,
          cEnd: 0x7d1106,
          opacity: 0.94,
          fadeInFrac: 0.08,
        });
      }

      // 3. Heavy rising smoke (dark black -> ash grey, slow buoyancy, long lived)
      const smokeCount = Math.max(4, Math.round((preset === 'mina' ? 24 : 10) * particleBudget));
      for (let i = 0; i < smokeCount; i++) {
        const theta = Math.random() * Math.PI * 2;
        const speed = (1.1 + Math.random() * 4.5) * s;
        this.spawnSprite({
          pos: new THREE.Vector3(
            pos.x + (Math.random() - 0.5) * 0.85 * s,
            pos.y + (0.25 + Math.random() * 0.6) * s,
            pos.z + (Math.random() - 0.5) * 0.85 * s,
          ),
          vel: new THREE.Vector3(Math.cos(theta) * speed, (1.7 + Math.random() * 4.2) * s, Math.sin(theta) * speed),
          texture: this.textures.smokeSprite,
          kind: 'smoke',
          maxAge: (2.4 + Math.random() * 1.8) * (0.78 + 0.22 * s),
          startScale: (0.9 + Math.random() * 0.7) * s,
          endScale: (4.0 + Math.random() * 2.3) * s,
          drag: 2.2,
          gravity: 0,
          buoyancy: 1.55,
          blending: THREE.NormalBlending,
          cStart: 0x16171a,
          cMid: 0x2c2f34,
          cEnd: 0x62676f,
          opacity: preset === 'mina' ? 0.86 : 0.68,
          fadeInFrac: 0.14,
        });
      }

      // 4. Sparks & embers (turret gets extra bright sparks!)
      const sparkCount = Math.max(6, Math.round((preset === 'turret' ? 32 : 28) * particleBudget));
      for (let i = 0; i < sparkCount; i++) {
        const theta = Math.random() * Math.PI * 2;
        const horiz = (6.5 + Math.random() * 15) * (preset === 'turret' ? 0.85 : 1.15);
        const vy = 4.5 + Math.random() * 13.5;
        this.spawnSprite({
          pos: new THREE.Vector3(pos.x, pos.y + 0.2 * s, pos.z),
          vel: new THREE.Vector3(Math.cos(theta) * horiz, vy, Math.sin(theta) * horiz),
          texture: this.textures.sparkSprite,
          kind: 'spark',
          maxAge: 0.45 + Math.random() * 0.58,
          startScale: 0.24 * (0.65 + 0.35 * s),
          endScale: 0.04,
          drag: 1.35,
          gravity: -22,
          buoyancy: 0,
          blending: THREE.AdditiveBlending,
          cStart: 0xfff8d4,
          cMid: 0xffa82e,
          cEnd: 0xb82400,
          opacity: 1.0,
          fadeInFrac: 0,
        });
      }

      // 5. Tumbling solid debris / shrapnel (metal fragments + earth/stone)
      const metalCount = Math.max(2, Math.round((preset === 'turret' ? 12 : 10) * particleBudget));
      const rockCount = Math.max(2, Math.round((preset === 'mina' ? 14 : 4) * particleBudget));
      for (let i = 0; i < metalCount; i++) {
        const theta = Math.random() * Math.PI * 2;
        const horiz = (3.5 + Math.random() * 9.5) * (0.6 + 0.4 * s);
        const vy = 5.5 + Math.random() * 10.5;
        this.spawnDebrisChunk(
          new THREE.Vector3(pos.x, pos.y + 0.18, pos.z),
          new THREE.Vector3(Math.cos(theta) * horiz, vy, Math.sin(theta) * horiz),
          true,
          0.75 + 0.35 * s,
        );
      }
      for (let i = 0; i < rockCount; i++) {
        const theta = Math.random() * Math.PI * 2;
        const horiz = (2.8 + Math.random() * 8.5) * s;
        const vy = 5.0 + Math.random() * 11.2 * s;
        this.spawnDebrisChunk(
          new THREE.Vector3(pos.x, pos.y + 0.15, pos.z),
          new THREE.Vector3(Math.cos(theta) * horiz, vy, Math.sin(theta) * horiz),
          false,
          0.8 + 0.4 * s,
        );
      }

      // 6. Shockwave, air distortion & ground dust ring
      this.spawnShockRing(pos, 8.6 * s, 0.42, 0xffd59e, 0.65);
      this.spawnAirDistortionSphere(new THREE.Vector3(pos.x, pos.y + 0.25, pos.z), 7.2 * s, 0.38, 0xffe2c4);

      const dustCount = Math.max(4, Math.round((preset === 'mina' ? 18 : 7) * particleBudget));
      for (let i = 0; i < dustCount; i++) {
        const theta = (i / dustCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
        const spd = (5.5 + Math.random() * 5.2) * s;
        this.spawnSprite({
          pos: new THREE.Vector3(pos.x + Math.cos(theta) * 0.35, 0.18, pos.z + Math.sin(theta) * 0.35),
          vel: new THREE.Vector3(Math.cos(theta) * spd, 0.55 + Math.random() * 1.1, Math.sin(theta) * spd),
          texture: this.textures.dustSprite,
          kind: 'dust',
          maxAge: 1.35 + Math.random() * 0.65,
          startScale: 0.75 * s,
          endScale: 2.9 * s,
          drag: 3.1,
          gravity: 0,
          buoyancy: 0.35,
          blending: THREE.NormalBlending,
          cStart: 0x8e8679,
          cMid: 0x9b9488,
          cEnd: 0xa8a39a,
          opacity: 0.48,
          fadeInFrac: 0.1,
        });
      }

      // 7. Ground scorch/crater decal with lingering wisps
      if (pos.y < 0.85) {
        const craterRadius =
          preset === 'soundCannonBlast' ? 7.2 : preset === 'mina' ? 4.25 : 2.35;
        this.spawnCrater(pos, craterRadius);
      }
    } else if (preset === 'pulso') {
      // NO fire, NO dense smoke -> intense flash + huge shockwave + ground dust + air distortion
      this.triggerFlashLight(new THREE.Vector3(pos.x, pos.y + 0.5, pos.z), 0x63e3ff, 34, 24, 0.22);

      this.spawnSprite({
        pos: new THREE.Vector3(pos.x, pos.y + 0.35, pos.z),
        vel: new THREE.Vector3(0, 0.1, 0),
        texture: this.textures.flashSprite,
        kind: 'flash',
        maxAge: 0.09,
        startScale: 1.2,
        endScale: 6.4,
        drag: 2,
        gravity: 0,
        buoyancy: 0,
        blending: THREE.AdditiveBlending,
        cStart: 0xffffff,
        cMid: 0x9bf0ff,
        cEnd: 0x199eff,
        opacity: 1.0,
        fadeInFrac: 0,
      });

      this.spawnShockRing(pos, 15.5, 0.48, 0x7ae8ff, 0.9);
      this.spawnShockRing(new THREE.Vector3(pos.x, pos.y + 0.22, pos.z), 11.5, 0.36, 0xdcfaff, 0.72);
      this.spawnAirDistortionSphere(new THREE.Vector3(pos.x, pos.y + 0.3, pos.z), 14.5, 0.52, 0x9fefff);

      // Electric cyan sparks
      const sparkCount = Math.max(6, Math.round(24 * particleBudget));
      for (let i = 0; i < sparkCount; i++) {
        const theta = Math.random() * Math.PI * 2;
        const spd = 8 + Math.random() * 16;
        this.spawnSprite({
          pos: new THREE.Vector3(pos.x, pos.y + 0.2, pos.z),
          vel: new THREE.Vector3(Math.cos(theta) * spd, 3.0 + Math.random() * 8.5, Math.sin(theta) * spd),
          texture: this.textures.sparkSprite,
          kind: 'spark',
          maxAge: 0.3 + Math.random() * 0.3,
          startScale: 0.22,
          endScale: 0.03,
          drag: 2.3,
          gravity: -14,
          buoyancy: 0,
          blending: THREE.AdditiveBlending,
          cStart: 0xffffff,
          cMid: 0x69e8ff,
          cEnd: 0x0b75d1,
          opacity: 0.98,
          fadeInFrac: 0,
        });
      }

      // Wide radial ground dust ring pushed outward
      const dustCount = Math.max(6, Math.round(18 * particleBudget));
      for (let i = 0; i < dustCount; i++) {
        const theta = (i / dustCount) * Math.PI * 2;
        const spd = 10.5 + Math.random() * 6.5;
        this.spawnSprite({
          pos: new THREE.Vector3(pos.x + Math.cos(theta) * 0.5, 0.16, pos.z + Math.sin(theta) * 0.5),
          vel: new THREE.Vector3(Math.cos(theta) * spd, 0.5 + Math.random() * 1.1, Math.sin(theta) * spd),
          texture: this.textures.dustSprite,
          kind: 'dust',
          maxAge: 1.2 + Math.random() * 0.5,
          startScale: 0.75,
          endScale: 3.1,
          drag: 3.0,
          gravity: 0,
          buoyancy: 0.35,
          blending: THREE.NormalBlending,
          cStart: 0x9aa0a6,
          cMid: 0xaab0b5,
          cEnd: 0xbac0c4,
          opacity: 0.52,
          fadeInFrac: 0.08,
        });
      }
    } else if (preset === 'sonar') {
      // NO fire, NO smoke: visible concentric translucent sound-wave rings across extended 3 range tiers (11m, 24m, 38m)
      const dir = (forwardDir ?? new THREE.Vector3(0, 0, 1)).clone().normalize();

      // 3 directional wavefront rings showing the 3 tiers clearly
      this.spawnSonarRing(pos.clone().addScaledVector(dir, 0.45), dir, 11.0, 0.36, 0xffd28a, 0.86);
      this.spawnSonarRing(pos.clone().addScaledVector(dir, 0.9), dir, 24.0, 0.66, 0x9ee6ff, 0.65);
      this.spawnSonarRing(pos.clone().addScaledVector(dir, 1.35), dir, 38.0, 0.96, 0x62b4ff, 0.48);

      // Matching horizontal ground-level zone rings across the long range
      const groundPos = new THREE.Vector3(pos.x, 0.06, pos.z);
      this.spawnShockRing(groundPos, 11.0, 0.42, 0xffc66e, 0.68);
      this.spawnShockRing(groundPos, 24.0, 0.72, 0x8be2ff, 0.52);
      this.spawnShockRing(groundPos, 38.0, 1.02, 0x5ca6ff, 0.38);

      this.spawnAirDistortionSphere(pos, 22.0, 0.56, 0xbbeaff);
    }
  }

  public update(dt: number): void {
    // 1. Flash lights (pooled, zero material recompilations)
    for (const fl of this.lightPool) {
      if (!fl.active) continue;
      fl.age += dt;
      if (fl.age >= fl.maxAge) {
        fl.active = false;
        fl.light.intensity = 0;
        fl.light.position.set(0, -1000, 0);
      } else {
        const t = fl.age / fl.maxAge;
        fl.light.intensity = fl.peakIntensity * Math.pow(1 - t, 2.2);
      }
    }

    // 2. Expanding shock/distortion/sonar shells (pooled)
    for (const sh of this.distortionPool) {
      if (!sh.active) continue;
      sh.age += dt;
      if (sh.age >= sh.maxAge) {
        sh.active = false;
        sh.mesh.visible = false;
        continue;
      }
      const t = sh.age / sh.maxAge;
      const easeOut = 1 - Math.pow(1 - t, 2.2);
      const scale = THREE.MathUtils.lerp(sh.startScale, sh.endScale, easeOut);
      sh.mesh.scale.setScalar(scale);

      const alpha = sh.baseOpacity * (1 - Math.pow(t, 1.45));
      sh.mat.uniforms.uAlpha.value = alpha;
      sh.mat.uniforms.uTime.value = sh.age;
    }

    for (const sh of this.shockRingPool) {
      if (!sh.active) continue;
      sh.age += dt;
      if (sh.age >= sh.maxAge) {
        sh.active = false;
        sh.mesh.visible = false;
        continue;
      }
      const t = sh.age / sh.maxAge;
      const easeOut = 1 - Math.pow(1 - t, 2.2);
      const scale = THREE.MathUtils.lerp(sh.startScale, sh.endScale, easeOut);
      sh.mesh.scale.setScalar(scale);
      sh.mat.opacity = sh.baseOpacity * (1 - Math.pow(t, 1.45));
    }

    for (const sh of this.sonarRingPool) {
      if (!sh.active) continue;
      sh.age += dt;
      if (sh.age >= sh.maxAge) {
        sh.active = false;
        sh.mesh.visible = false;
        continue;
      }
      const t = sh.age / sh.maxAge;
      const easeOut = 1 - Math.pow(1 - t, 2.2);
      const scale = THREE.MathUtils.lerp(sh.startScale, sh.endScale, easeOut);
      sh.mesh.scale.setScalar(scale);
      sh.mat.opacity = sh.baseOpacity * (1 - Math.pow(t, 1.45));
    }

    // 3. Billboards (flash, fireball, smoke, dust, sparks)
    for (let i = this.sprites.length - 1; i >= 0; i--) {
      const p = this.sprites[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.sprite.visible = false;
        this.spritePool.push(p);
        this.sprites.splice(i, 1);
        continue;
      }

      const t = p.age / p.maxAge;
      if (p.gravity !== 0) {
        p.vel.y += p.gravity * dt;
      }
      if (p.buoyancy !== 0) {
        p.vel.y += p.buoyancy * dt;
      }
      const damp = Math.exp(-p.drag * dt);
      p.vel.multiplyScalar(damp);

      p.sprite.position.addScaledVector(p.vel, dt);
      if (p.sprite.position.y < 0.08 && p.vel.y < 0) {
        p.sprite.position.y = 0.08;
        if (p.kind === 'spark') {
          p.vel.y = -p.vel.y * 0.38;
          p.vel.x *= 0.65;
          p.vel.z *= 0.65;
        } else {
          p.vel.y = 0;
        }
      }

      const scaleEase = p.kind === 'fire' || p.kind === 'smoke' ? 1 - Math.pow(1 - t, 2) : t;
      const size = THREE.MathUtils.lerp(p.startScale, p.endScale, scaleEase);

      if (p.kind === 'spark') {
        const spd = p.vel.length();
        const stretch = 1 + Math.min(4.2, spd * 0.25);
        p.sprite.scale.set(size * 0.55, size * stretch, 1);
        p.mat.rotation = Math.atan2(-p.vel.x, p.vel.y);
      } else {
        p.sprite.scale.set(size, size, 1);
        p.mat.rotation += p.rotSpeed * dt;
      }

      // Color gradient progression
      if (t < 0.38) {
        this._tmpColor.copy(p.cStart).lerp(p.cMid, t / 0.38);
      } else {
        this._tmpColor.copy(p.cMid).lerp(p.cEnd, (t - 0.38) / 0.62);
      }
      p.mat.color.copy(this._tmpColor);

      // Smooth fade-in and fade-out
      let fade = 1;
      if (p.fadeInFrac > 0 && t < p.fadeInFrac) {
        fade = t / p.fadeInFrac;
      } else {
        const outFrac = (t - p.fadeInFrac) / (1 - p.fadeInFrac);
        fade = Math.pow(Math.max(0, 1 - outFrac), p.kind === 'smoke' ? 1.35 : 1.7);
      }
      p.mat.opacity = p.baseOpacity * fade;
    }

    // 4. Ballistic solid debris with rotation & ground bounce
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.age += dt;
      if (d.age >= d.maxAge) {
        this.root.remove(d.mesh);
        this.debris.splice(i, 1);
        continue;
      }

      if (!d.settled) {
        d.vel.y -= 26 * dt;
        d.mesh.position.addScaledVector(d.vel, dt);
        d.mesh.rotation.x += d.angVel.x * dt;
        d.mesh.rotation.y += d.angVel.y * dt;
        d.mesh.rotation.z += d.angVel.z * dt;

        if (d.mesh.position.y <= d.radius) {
          d.mesh.position.y = d.radius;
          if (Math.abs(d.vel.y) > 1.2) {
            d.vel.y = -d.vel.y * 0.42;
            d.vel.x *= 0.62;
            d.vel.z *= 0.62;
            d.angVel.multiplyScalar(0.6);
          } else {
            d.vel.set(0, 0, 0);
            d.angVel.set(0, 0, 0);
            d.settled = true;
          }
        }
      }

      // Gently shrink near end of lifetime
      if (d.age > d.maxAge - 1.5) {
        const remain = Math.max(0.01, (d.maxAge - d.age) / 1.5);
        d.mesh.scale.setScalar(remain);
      }
    }

    // 5. Persistent ground craters + lingering wisps
    for (let i = this.craters.length - 1; i >= 0; i--) {
      const c = this.craters[i];
      c.age += dt;
      if (c.age < c.wispDuration) {
        c.wispAccum += dt;
        if (c.wispAccum >= 0.36 && this.sprites.length < 110) {
          c.wispAccum = 0;
          const r = Math.random() * c.radius * 0.45;
          const a = Math.random() * Math.PI * 2;
          this.spawnSprite({
            pos: new THREE.Vector3(c.pos.x + Math.cos(a) * r, 0.08, c.pos.z + Math.sin(a) * r),
            vel: new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.65 + Math.random() * 0.5, (Math.random() - 0.5) * 0.3),
            texture: this.textures.smokeSprite,
            kind: 'smoke',
            maxAge: 2.2 + Math.random() * 1.1,
            startScale: 0.35 * (c.radius / 2.2),
            endScale: 1.35 * (c.radius / 2.2),
            drag: 0.8,
            gravity: 0,
            buoyancy: 0.45,
            blending: THREE.NormalBlending,
            cStart: 0x3b3d42,
            cMid: 0x565a61,
            cEnd: 0x767c85,
            opacity: 0.26,
            fadeInFrac: 0.22,
          });
        }
      }

      if (c.age >= c.maxAge) {
        this.root.remove(c.mesh);
        c.mat.dispose();
        this.craters.splice(i, 1);
      } else if (c.age > c.maxAge - 4) {
        c.mat.opacity = 0.94 * ((c.maxAge - c.age) / 4);
      }
    }

    // 6. 3D Blood droplets & voxel gore chunks
    for (let i = this.bloodParticles.length - 1; i >= 0; i--) {
      const bp = this.bloodParticles[i];
      bp.age += dt;
      if (bp.age >= bp.maxAge) {
        this.root.remove(bp.mesh);
        this.bloodParticles.splice(i, 1);
        continue;
      }

      if (!bp.settled) {
        bp.vel.y -= 26 * dt;
        bp.mesh.position.addScaledVector(bp.vel, dt);
        if (bp.isGoreChunk) {
          bp.mesh.rotation.x += bp.angVel.x * dt;
          bp.mesh.rotation.y += bp.angVel.y * dt;
          bp.mesh.rotation.z += bp.angVel.z * dt;
        }

        if (bp.mesh.position.y <= bp.radius) {
          bp.mesh.position.y = bp.radius;
          if (!bp.isGoreChunk) {
            // Droplet splashes immediately into a ground blood decal
            this.spawnBloodDecal(
              bp.mesh.position.x,
              bp.mesh.position.z,
              0.18 + Math.random() * 0.26,
              0.82,
            );
            this.root.remove(bp.mesh);
            this.bloodParticles.splice(i, 1);
            continue;
          }
          if (Math.abs(bp.vel.y) > 1.3) {
            bp.vel.y = -bp.vel.y * 0.26;
            bp.vel.x *= 0.5;
            bp.vel.z *= 0.5;
            bp.angVel.multiplyScalar(0.5);
            this.spawnBloodDecal(
              bp.mesh.position.x,
              bp.mesh.position.z,
              0.24 + Math.random() * 0.24,
              0.86,
            );
          } else {
            bp.vel.set(0, 0, 0);
            bp.angVel.set(0, 0, 0);
            bp.settled = true;
            this.spawnBloodDecal(bp.mesh.position.x, bp.mesh.position.z, 0.36, 0.9);
          }
        }
      } else if (bp.age > bp.maxAge - 1.2) {
        const remain = Math.max(0.01, (bp.maxAge - bp.age) / 1.2);
        bp.mesh.scale.setScalar(bp.baseScale * remain);
      }
    }

    // 7. Ground blood decals fade slowly
    for (let i = this.bloodDecals.length - 1; i >= 0; i--) {
      const bd = this.bloodDecals[i];
      bd.age += dt;
      if (bd.age >= bd.maxAge) {
        this.root.remove(bd.mesh);
        bd.mat.dispose();
        this.bloodDecals.splice(i, 1);
      } else if (bd.age > bd.maxAge - 5.0) {
        bd.mat.opacity = bd.baseOpacity * ((bd.maxAge - bd.age) / 5.0);
      }
    }
  }

  public clearAll(): void {
    for (const s of this.sprites) {
      s.sprite.visible = false;
      this.spritePool.push(s);
    }
    this.sprites.length = 0;

    for (const d of this.debris) {
      this.root.remove(d.mesh);
    }
    this.debris.length = 0;

    for (const l of this.lightPool) {
      l.active = false;
      l.light.intensity = 0;
    }
    this.lights.length = 0;

    for (const d of this.distortionPool) {
      d.active = false;
      d.mesh.visible = false;
    }
    for (const s of this.shockRingPool) {
      s.active = false;
      s.mesh.visible = false;
    }
    for (const sn of this.sonarRingPool) {
      sn.active = false;
      sn.mesh.visible = false;
    }

    for (const sh of this.shells) {
      this.root.remove(sh.mesh);
      sh.mat.dispose();
    }
    this.shells.length = 0;

    for (const c of this.craters) {
      this.root.remove(c.mesh);
      c.mat.dispose();
    }
    this.craters.length = 0;

    for (const bp of this.bloodParticles) {
      this.root.remove(bp.mesh);
    }
    this.bloodParticles.length = 0;

    for (const bd of this.bloodDecals) {
      this.root.remove(bd.mesh);
      bd.mat.dispose();
    }
    this.bloodDecals.length = 0;
  }

  public dispose(): void {
    this.clearAll();
    this.scene.remove(this.root);

    for (const s of this.spritePool) {
      this.root.remove(s.sprite);
      s.mat.dispose();
    }
    this.spritePool.length = 0;

    for (const l of this.lightPool) {
      this.root.remove(l.light);
      l.light.dispose();
    }
    for (const d of this.distortionPool) {
      this.root.remove(d.mesh);
      d.mat.dispose();
    }
    for (const s of this.shockRingPool) {
      this.root.remove(s.mesh);
      s.mat.dispose();
    }
    for (const sn of this.sonarRingPool) {
      this.root.remove(sn.mesh);
      sn.mat.dispose();
    }
    this.distortionMat.dispose();

    this.rockDebrisGeo.dispose();
    this.metalDebrisGeo.dispose();
    this.shockRingGeo.dispose();
    this.sphereShellGeo.dispose();
    this.sonarRingGeo.dispose();
    this.craterPlaneGeo.dispose();
    this.bloodDropletGeo.dispose();
    this.goreChunkGeo.dispose();
    this.gibFleshGeo.dispose();
    this.gibBoneGeo.dispose();
    this.gibMarrowGeo.dispose();
    this.rockMat.dispose();
    this.metalDebrisMat.dispose();
    this.bloodDropletMat.dispose();
    this.goreChunkMat.dispose();
    this.gibBoneMat.dispose();
    this.gibMarrowMat.dispose();
    this.bloodPuddleTex.dispose();
  }
}
