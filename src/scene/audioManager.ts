/**
 * Gerenciador de Áudio 100% baseado em arquivos MP3 configurados em soundConfig.ts (SONS).
 * Zero osciladores, zero ruído branco sintetizado, zero fallback procedural.
 */
import * as THREE from 'three';
import {
  computeBoneBreakPlaybackParams,
  computeBoneBreakStaggerDelayMs,
  pickNonRepeatingIndex,
} from './audioSelectionMath';
import {
  AUDIO_MASTER_VOLUME,
  PITCH_SOUND_CANNON_EXPLOSAO,
  PITCH_TURRET_EXPLOSAO_MAX,
  PITCH_TURRET_EXPLOSAO_MIN,
  SONS,
  SoundKey,
  SPATIAL_MAX_DISTANCE_BLAST,
  SPATIAL_MAX_DISTANCE_DEFAULT,
  SPATIAL_REF_DISTANCE_BLAST,
  SPATIAL_REF_DISTANCE_DEFAULT,
  SPATIAL_ROLLOFF_BLAST,
  SPATIAL_ROLLOFF_DEFAULT,
  VOLUME_ARREMESSO,
  VOLUME_FACA_CORTE,
  VOLUME_IMPACTO,
  VOLUME_MINA_BEEP,
  VOLUME_MINA_EXPLOSAO,
  VOLUME_MINA_PRESS,
  VOLUME_OSSO_QUEBRANDO,
  VOLUME_PULSO_BEEP,
  VOLUME_PULSO_EXPLOSAO,
  VOLUME_SONAR_PULSO,
  VOLUME_SOUND_CANNON_EXPLOSAO,
  VOLUME_TURRET_EXPLOSAO,
  VOLUME_TURRET_RECARGA,
  VOLUME_TURRET_TIRO,
  getAllConfiguredAudioUrls,
} from './soundConfig';
import {
  extractHeartbeatInput,
  HeartbeatStateMachine,
  HeartbeatVariant,
} from './heartbeatController';
import type { MedicalHudState } from './medicalSystem';

// ═══════════════════════════════════════════════════════════════════════════
// CONSTANTES EDITÁVEIS DE AUDIO ESPACIAL E CANAIS
// ═══════════════════════════════════════════════════════════════════════════
const MAX_SIMULTANEOUS_BONE_VOICES = 3;
const BONE_MICRO_FADE_IN_SEC = 0.004;
const HEARTBEAT_GAIN_SMOOTH_SEC = 0.22;

interface ActiveTurretChannel {
  source: AudioBufferSourceNode | null;
  gain: GainNode;
  panner: PannerNode;
  fallbackTimer: number | null;
  fadingOut: boolean;
}

export class GameAudioManager {
  private ctx: AudioContext | null = null;
  private destination: AudioNode | null = null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loading = new Map<string, Promise<AudioBuffer | null>>();

  private lastBoneIndex = -1;
  private readonly lastVariantByKey = new Map<SoundKey, number>();
  private activeBoneVoices = 0;
  private pendingBoneTimers = new Set<number>();

  private readonly turretChannels = new Map<number, ActiveTurretChannel>();
  private readonly _listenerFwd = new THREE.Vector3();
  private readonly _listenerUp = new THREE.Vector3();
  private disposed = false;

  // Smart Heartbeat MP3 channels
  private readonly heartbeatSM = new HeartbeatStateMachine();
  private heartbeatGain: GainNode | null = null;
  private heartbeatSource: AudioBufferSourceNode | null = null;
  private heartbeatStarting = false;

  public attachContext(ctx: AudioContext, destination: AudioNode): void {
    if (this.disposed) return;
    const isNewCtx = this.ctx !== ctx;
    this.ctx = ctx;
    this.destination = destination;
    if (!this.heartbeatGain || isNewCtx) {
      this.heartbeatGain = ctx.createGain();
      this.heartbeatGain.gain.value = 0;
      this.heartbeatGain.connect(ctx.destination);
    }
    if (isNewCtx) {
      this.preloadAssets();
    }
  }

  public preloadAssets(): void {
    if (!this.ctx || this.disposed) return;
    for (const url of getAllConfiguredAudioUrls()) {
      void this.loadBuffer(url);
    }
  }

  public loadBuffer(url: string): Promise<AudioBuffer | null> {
    if (!url) return Promise.resolve(null);
    const cached = this.buffers.get(url);
    if (cached) return Promise.resolve(cached);

    const inflight = this.loading.get(url);
    if (inflight) return inflight;

    const ctx = this.ctx;
    if (!ctx || typeof fetch === 'undefined') return Promise.resolve(null);

    const promise = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((arr) => {
        if (!this.ctx || this.disposed) return null;
        return this.ctx.decodeAudioData(arr);
      })
      .then((decoded) => {
        this.loading.delete(url);
        if (decoded && !this.disposed) {
          this.buffers.set(url, decoded);
        }
        return decoded ?? null;
      })
      .catch(() => {
        this.loading.delete(url);
        return null;
      });

    this.loading.set(url, promise);
    return promise;
  }

  public getCachedBuffer(url: string): AudioBuffer | undefined {
    return this.buffers.get(url);
  }

  public pickUrlForKey(key: SoundKey): string | null {
    const list = SONS[key];
    if (!list || list.length === 0) return null;
    if (list.length === 1) return list[0] || null;
    const prev = this.lastVariantByKey.get(key) ?? -1;
    const nextIdx = pickNonRepeatingIndex(list.length, prev);
    this.lastVariantByKey.set(key, nextIdx);
    return list[nextIdx] || null;
  }

  public playSoundKey(
    key: SoundKey,
    pos: { x: number; y: number; z: number } | null,
    volume = 0.85,
    pitch = 1.0,
    spatialBlast = false,
  ): void {
    const url = this.pickUrlForKey(key);
    if (!url) return; // Silêncio absoluto caso não exista MP3 configurado
    this.playSoundAt(url, pos, volume * AUDIO_MASTER_VOLUME, pitch, spatialBlast);
  }

  public playSoundAt(
    url: string,
    pos: { x: number; y: number; z: number } | null,
    volume = 0.8,
    pitch = 1.0,
    spatialBlast = false,
  ): void {
    const ctx = this.ctx;
    if (!ctx || this.disposed || !url) return;

    const startWithBuf = (buf: AudioBuffer) => {
      if (!this.ctx || this.disposed) return;
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = pitch;
        const gain = this.ctx.createGain();
        gain.gain.value = Math.min(1.5, Math.max(0, volume));

        const out = this.destination || this.ctx.destination;
        if (pos) {
          const panner = this.createSpatialPanner(
            pos,
            spatialBlast ? SPATIAL_REF_DISTANCE_BLAST : SPATIAL_REF_DISTANCE_DEFAULT,
            spatialBlast ? SPATIAL_MAX_DISTANCE_BLAST : SPATIAL_MAX_DISTANCE_DEFAULT,
            spatialBlast ? SPATIAL_ROLLOFF_BLAST : SPATIAL_ROLLOFF_DEFAULT,
          );
          src.connect(gain);
          if (panner) {
            gain.connect(panner);
            panner.connect(out);
            src.onended = () => {
              src.disconnect();
              gain.disconnect();
              panner.disconnect();
            };
          } else {
            gain.connect(out);
            src.onended = () => {
              src.disconnect();
              gain.disconnect();
            };
          }
        } else {
          src.connect(gain);
          gain.connect(out);
          src.onended = () => {
            src.disconnect();
            gain.disconnect();
          };
        }
        src.start();
      } catch {
        // ignora erros de reprodução
      }
    };

    const cached = this.buffers.get(url);
    if (cached) {
      startWithBuf(cached);
    } else {
      void this.loadBuffer(url).then((buf) => {
        if (buf) startWithBuf(buf);
      });
    }
  }

  public playMineBeep(pos: { x: number; y: number; z: number }): void {
    this.playSoundKey('mina_beep', pos, VOLUME_MINA_BEEP, 1.0);
  }

  public playMinePress(pos: { x: number; y: number; z: number }): void {
    this.playSoundKey('mina_press', pos, VOLUME_MINA_PRESS, 1.0);
  }

  public playMineExplode(pos: { x: number; y: number; z: number }): void {
    this.playSoundKey(
      'mina_explosao',
      pos,
      VOLUME_MINA_EXPLOSAO,
      0.95 + Math.random() * 0.1,
      true,
    );
  }

  public playTurretExplode(pos: { x: number; y: number; z: number }): void {
    const pitch =
      PITCH_TURRET_EXPLOSAO_MIN +
      Math.random() * (PITCH_TURRET_EXPLOSAO_MAX - PITCH_TURRET_EXPLOSAO_MIN);
    this.playSoundKey('turret_explosao', pos, VOLUME_TURRET_EXPLOSAO, pitch, true);
  }

  public playSoundCannonExplode(pos: { x: number; y: number; z: number }): void {
    const url = this.pickUrlForKey('sound_cannon_explosao');
    if (!url) return;
    const ctx = this.ctx;
    if (!ctx || this.disposed) return;

    const volume = VOLUME_SOUND_CANNON_EXPLOSAO * AUDIO_MASTER_VOLUME;
    const pitch = PITCH_SOUND_CANNON_EXPLOSAO;

    const startWithBuf = (buf: AudioBuffer) => {
      if (!this.ctx || this.disposed) return;
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = pitch;
        const gain = this.ctx.createGain();
        const t = ctx.currentTime;

        gain.gain.setValueAtTime(Math.min(1.5, Math.max(0, volume)), t);
        const fadeStart = t + 1.8;
        const fadeDuration = 0.6;
        gain.gain.setValueAtTime(Math.min(1.5, Math.max(0, volume)), fadeStart);
        gain.gain.linearRampToValueAtTime(0.0001, fadeStart + fadeDuration);

        const out = this.destination || this.ctx.destination;
        const panner = this.createSpatialPanner(
          pos,
          SPATIAL_REF_DISTANCE_BLAST,
          SPATIAL_MAX_DISTANCE_BLAST,
          SPATIAL_ROLLOFF_BLAST,
        );

        src.connect(gain);
        if (panner) {
          gain.connect(panner);
          panner.connect(out);
          src.onended = () => {
            src.disconnect();
            gain.disconnect();
            panner.disconnect();
          };
        } else {
          gain.connect(out);
          src.onended = () => {
            src.disconnect();
            gain.disconnect();
          };
        }
        src.start(t);
        src.stop(fadeStart + fadeDuration + 0.05);
      } catch {
        // ignore
      }
    };

    const cached = this.buffers.get(url);
    if (cached) {
      startWithBuf(cached);
    } else {
      void this.loadBuffer(url).then((buf) => {
        if (buf) startWithBuf(buf);
      });
    }
  }

  public playPulseBeep(pos: { x: number; y: number; z: number }): void {
    this.playSoundKey('pulso_beep', pos, VOLUME_PULSO_BEEP, 1.0);
  }

  public playPulseExplode(pos: { x: number; y: number; z: number }): void {
    this.playSoundKey('pulso_explosao', pos, VOLUME_PULSO_EXPLOSAO, 1.0, true);
  }

  public playSonarPulse(pos: { x: number; y: number; z: number } | null, volumeScale = 1): void {
    this.playSoundKey('sonar_pulso', pos, VOLUME_SONAR_PULSO * volumeScale, 1.0, true);
  }

  public playKnifeCut(pos: { x: number; y: number; z: number } | null): void {
    this.playSoundKey('faca_corte', pos, VOLUME_FACA_CORTE, 0.96 + Math.random() * 0.08);
  }

  public playKnifeHit(pos: { x: number; y: number; z: number } | null): void {
    this.playSoundKey('faca_acerto', pos, VOLUME_FACA_CORTE, 0.94 + Math.random() * 0.12);
  }

  public playThrowWhoosh(): void {
    this.playSoundKey('arremesso', null, VOLUME_ARREMESSO, 1.0);
  }

  public playImpactThud(pos: { x: number; y: number; z: number }, intensity = 0.5): void {
    this.playSoundKey('impacto', pos, VOLUME_IMPACTO * Math.min(1, intensity), 0.95 + Math.random() * 0.1);
  }

  public updateSmartHeartbeat(dt: number, medical: MedicalHudState, isInWorld: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.heartbeatGain || this.disposed) return;

    const input = extractHeartbeatInput(medical, isInWorld);
    const decision = this.heartbeatSM.update(dt, input);
    const t = ctx.currentTime;

    if (decision.variantToStart) {
      this.startHeartbeatVariant(decision.variantToStart, decision.playbackRate);
    }

    if (!decision.active && decision.targetVolume <= 0.001) {
      this.heartbeatGain.gain.setTargetAtTime(0, t, 0.12);
      if (this.heartbeatSource && this.heartbeatGain.gain.value < 0.004) {
        this.stopHeartbeatSource();
      }
      return;
    }

    this.heartbeatGain.gain.setTargetAtTime(
      decision.targetVolume * AUDIO_MASTER_VOLUME,
      t,
      HEARTBEAT_GAIN_SMOOTH_SEC,
    );

    if (this.heartbeatSource) {
      this.heartbeatSource.playbackRate.setTargetAtTime(decision.playbackRate, t, 0.18);
    }
  }

  public resetHeartbeat(): void {
    this.heartbeatSM.reset();
    this.stopHeartbeatSource();
    if (this.ctx && this.heartbeatGain) {
      this.heartbeatGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  private stopHeartbeatSource(): void {
    if (this.heartbeatSource) {
      try {
        this.heartbeatSource.stop();
      } catch {
        // already stopped
      }
      try {
        this.heartbeatSource.disconnect();
      } catch {
        // ignore
      }
      this.heartbeatSource = null;
    }
  }

  private startHeartbeatVariant(variant: HeartbeatVariant, playbackRate: number): void {
    if (!this.ctx || !this.heartbeatGain || this.disposed || this.heartbeatStarting) return;
    const key: SoundKey = variant === 2 ? 'heartbeat_critico' : 'heartbeat_leve';
    const url = SONS[key][0];
    if (!url) return;

    const launch = (buf: AudioBuffer) => {
      if (!this.ctx || !this.heartbeatGain || this.disposed) return;
      this.stopHeartbeatSource();
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = playbackRate;
      src.connect(this.heartbeatGain);
      src.onended = () => {
        if (this.heartbeatSource === src) {
          this.heartbeatSource = null;
        }
      };
      src.start(0);
      this.heartbeatSource = src;
    };

    const cached = this.buffers.get(url);
    if (cached) {
      launch(cached);
    } else {
      this.heartbeatStarting = true;
      void this.loadBuffer(url).then((buf) => {
        this.heartbeatStarting = false;
        if (buf) launch(buf);
      });
    }
  }

  public updateListener(camera: THREE.Camera): void {
    const ctx = this.ctx;
    if (!ctx || this.disposed) return;
    const listener = ctx.listener;
    if (!listener) return;

    camera.getWorldDirection(this._listenerFwd);
    this._listenerUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

    const t = ctx.currentTime;
    if (listener.positionX) {
      listener.positionX.setValueAtTime(camera.position.x, t);
      listener.positionY.setValueAtTime(camera.position.y, t);
      listener.positionZ.setValueAtTime(camera.position.z, t);
      listener.forwardX.setValueAtTime(this._listenerFwd.x, t);
      listener.forwardY.setValueAtTime(this._listenerFwd.y, t);
      listener.forwardZ.setValueAtTime(this._listenerFwd.z, t);
      listener.upX.setValueAtTime(this._listenerUp.x, t);
      listener.upY.setValueAtTime(this._listenerUp.y, t);
      listener.upZ.setValueAtTime(this._listenerUp.z, t);
    } else if (typeof listener.setPosition === 'function') {
      listener.setPosition(camera.position.x, camera.position.y, camera.position.z);
      listener.setOrientation(
        this._listenerFwd.x,
        this._listenerFwd.y,
        this._listenerFwd.z,
        this._listenerUp.x,
        this._listenerUp.y,
        this._listenerUp.z,
      );
    }
  }

  private createSpatialPanner(
    pos: { x: number; y: number; z: number },
    refDistance: number,
    maxDistance: number,
    rolloffFactor: number,
  ): PannerNode | null {
    if (!this.ctx) return null;
    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDistance;
    panner.maxDistance = maxDistance;
    panner.rolloffFactor = rolloffFactor;
    panner.coneInnerAngle = 360;
    panner.coneOuterAngle = 360;
    panner.coneOuterGain = 0;

    const t = this.ctx.currentTime;
    if (panner.positionX) {
      panner.positionX.setValueAtTime(pos.x, t);
      panner.positionY.setValueAtTime(pos.y, t);
      panner.positionZ.setValueAtTime(pos.z, t);
    } else if (typeof panner.setPosition === 'function') {
      panner.setPosition(pos.x, pos.y, pos.z);
    }
    return panner;
  }

  public playBoneBreak(
    position?: { x: number; y: number; z: number } | null,
    intensity = 1.0,
  ): void {
    const urls = SONS.osso_quebrando;
    if (!this.ctx || !this.destination || this.disposed || urls.length === 0) return;

    const totalQueued = this.activeBoneVoices + this.pendingBoneTimers.size;
    const staggerMs = computeBoneBreakStaggerDelayMs(totalQueued);
    if (staggerMs === null) return;

    const chosenIdx = pickNonRepeatingIndex(urls.length, this.lastBoneIndex);
    this.lastBoneIndex = chosenIdx;
    const url = urls[chosenIdx];
    const { playbackRate, volumeScale } = computeBoneBreakPlaybackParams();

    const triggerNow = () => {
      if (!this.ctx || !this.destination || this.disposed) return;
      const playBuffer = (buf: AudioBuffer) => {
        if (!this.ctx || !this.destination || this.disposed) return;
        if (this.activeBoneVoices >= MAX_SIMULTANEOUS_BONE_VOICES) return;

        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = playbackRate;

        const gain = this.ctx.createGain();
        const peakGain = Math.min(1.0, Math.max(0.28, VOLUME_OSSO_QUEBRANDO * intensity * volumeScale));
        const t = this.ctx.currentTime;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(peakGain, t + BONE_MICRO_FADE_IN_SEC);

        let panner: PannerNode | null = null;
        if (position) {
          panner = this.createSpatialPanner(position, 2.5, 34, 1.35);
        }

        if (panner) {
          src.connect(gain);
          gain.connect(panner);
          panner.connect(this.destination);
        } else {
          src.connect(gain);
          gain.connect(this.destination);
        }

        this.activeBoneVoices += 1;
        src.onended = () => {
          this.activeBoneVoices = Math.max(0, this.activeBoneVoices - 1);
          src.disconnect();
          gain.disconnect();
          panner?.disconnect();
        };
        src.start(t);
      };

      const cached = this.buffers.get(url);
      if (cached) {
        playBuffer(cached);
      } else {
        void this.loadBuffer(url).then((buf) => {
          if (buf) playBuffer(buf);
        });
      }
    };

    if (staggerMs <= 0) {
      triggerNow();
    } else {
      const timerId = window.setTimeout(() => {
        this.pendingBoneTimers.delete(timerId);
        triggerNow();
      }, staggerMs);
      this.pendingBoneTimers.add(timerId);
    }
  }

  private playTurretClip(
    turretId: number,
    key: 'turret_tiro' | 'turret_recarga',
    position: { x: number; y: number; z: number },
    gainLevel: number,
    fallbackDurationMs: number,
    onEnded?: () => void,
  ): void {
    const url = this.pickUrlForKey(key);
    if (!this.ctx || !this.destination || this.disposed || !url) {
      const timer = window.setTimeout(() => onEnded?.(), fallbackDurationMs);
      this.turretChannels.set(turretId, {
        source: null,
        gain: this.ctx ? this.ctx.createGain() : ({} as GainNode),
        panner: this.ctx ? this.ctx.createPanner() : ({} as PannerNode),
        fallbackTimer: timer,
        fadingOut: false,
      });
      return;
    }

    const existing = this.turretChannels.get(turretId);
    if (existing && !existing.fadingOut && existing.source) {
      return;
    }

    const runWithBuffer = (buf: AudioBuffer | null) => {
      if (!this.ctx || !this.destination || this.disposed || !buf) {
        const timer = window.setTimeout(() => {
          onEnded?.();
        }, fallbackDurationMs);
        this.turretChannels.set(turretId, {
          source: null,
          gain: this.ctx ? this.ctx.createGain() : ({} as GainNode),
          panner: this.ctx ? this.ctx.createPanner() : ({} as PannerNode),
          fallbackTimer: timer,
          fadingOut: false,
        });
        return;
      }

      const panner = this.createSpatialPanner(position, 3.8, 56, 1.25);
      if (!panner) {
        onEnded?.();
        return;
      }

      const gain = this.ctx.createGain();
      const t = this.ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(gainLevel, t + 0.005);

      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(gain);
      gain.connect(panner);
      panner.connect(this.destination);

      const channel: ActiveTurretChannel = {
        source: src,
        gain,
        panner,
        fallbackTimer: null,
        fadingOut: false,
      };
      this.turretChannels.set(turretId, channel);

      let completed = false;
      const finish = () => {
        if (completed) return;
        completed = true;
        if (channel.fallbackTimer !== null) {
          window.clearTimeout(channel.fallbackTimer);
          channel.fallbackTimer = null;
        }
        if (this.turretChannels.get(turretId) === channel) {
          this.turretChannels.delete(turretId);
        }
        try {
          src.disconnect();
          gain.disconnect();
          panner.disconnect();
        } catch {
          // ignore
        }
        if (!channel.fadingOut && !this.disposed) {
          onEnded?.();
        }
      };

      src.onended = finish;
      src.start(t);
    };

    const cached = this.buffers.get(url);
    if (cached) {
      runWithBuffer(cached);
    } else {
      void this.loadBuffer(url).then((buf) => {
        runWithBuffer(buf);
      });
    }
  }

  public playTurretShot(
    turretId: number,
    position: { x: number; y: number; z: number },
    onShotEnded: () => void,
  ): void {
    this.playTurretClip(turretId, 'turret_tiro', position, VOLUME_TURRET_TIRO, 650, onShotEnded);
  }

  public playTurretReload(
    turretId: number,
    position: { x: number; y: number; z: number },
    onReloadEnded: () => void,
  ): void {
    this.playTurretClip(turretId, 'turret_recarga', position, VOLUME_TURRET_RECARGA, 1150, onReloadEnded);
  }

  public fadeOutTurretAudio(turretId: number, fadeSec = 0.08): void {
    const channel = this.turretChannels.get(turretId);
    if (!channel) return;
    channel.fadingOut = true;

    if (channel.fallbackTimer !== null) {
      window.clearTimeout(channel.fallbackTimer);
      channel.fallbackTimer = null;
    }

    const ctx = this.ctx;
    const src = channel.source;
    if (!ctx || !src) {
      this.turretChannels.delete(turretId);
      return;
    }

    try {
      const t = ctx.currentTime;
      channel.gain.gain.cancelScheduledValues(t);
      channel.gain.gain.setValueAtTime(Math.max(0.0001, channel.gain.gain.value), t);
      channel.gain.gain.linearRampToValueAtTime(0.0001, t + fadeSec);
      src.stop(t + fadeSec + 0.01);
    } catch {
      this.turretChannels.delete(turretId);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.resetHeartbeat();
    for (const timerId of this.pendingBoneTimers) {
      window.clearTimeout(timerId);
    }
    this.pendingBoneTimers.clear();
    for (const id of Array.from(this.turretChannels.keys())) {
      this.fadeOutTurretAudio(id, 0.03);
    }
    this.turretChannels.clear();
    this.buffers.clear();
    this.loading.clear();
  }
}
