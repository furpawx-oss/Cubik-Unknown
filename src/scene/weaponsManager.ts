import * as THREE from 'three';
import {
  buildItemModelByKind,
  buildKnifeModel,
  buildMinaModel,
  buildPulsoModel,
  buildSonarModel,
  buildTurretModel,
  buildTurretShellMesh,
  GenericItemModelRig,
  MinaModelRig,
  PulsoModelRig,
  SonarModelRig,
  TurretModelRig,
  WeaponKind,
} from './weaponsModels';
import { createWeaponTextureSet, WeaponTextureSet } from './weaponsTextures';
import { ExplosionSystem, WeaponAudioEngine } from './explosionSystem';
import { FirstPersonController, ThrowReleaseData } from './firstPersonController';
import { computeThrowKinematics } from './gameplayMath';
import { PhysicsManager, PHYSICS_PROFILES } from './physicsManager';
import {
  ativarRagdoll,
  desativarRagdoll,
  RagdollPlayerHandle,
  RagdollSystem,
} from './ragdollPhysics';
import { SteveModelRig } from './steveModel';
import {
  BODY_PART_ORDER,
  BodyPartId,
  MedicalAnimationParams,
  MedicalHudState,
  MedicalSystem,
} from './medicalSystem';
import { SONAR_CHARGE_DURATION_SEC } from './sonarAudioMath';
import { intersectTurretLaserWithTarget } from './turretLaserMath';
import { PlacedHazardNode, planSonarZoneAndChainReactions } from './sonarChainReactionMath';
import { TurretAudioPhase, transitionTurretAudioPhase } from './audioSelectionMath';

export const SONAR_LEVEL1_RADIUS = 11.0;
export const SONAR_LEVEL2_RADIUS = 24.0;
export const SONAR_LEVEL3_RADIUS = 38.0;
const SONAR_CHARGE_DURATION = SONAR_CHARGE_DURATION_SEC;

export type HandSide = 'left' | 'right';

export interface InventoryStateSnapshot {
  ownedItems: WeaponKind[];
  leftHandItem: WeaponKind | null;
  rightHandItem: WeaponKind | null;
  activeHand: HandSide;
  canHoldLeftHand: boolean;
  canHoldRightHand: boolean;
}

export interface WeaponTargetEntity {
  id: string;
  position: THREE.Vector3;
  isLocal: boolean;
  root?: THREE.Object3D;
}

export interface WeaponVisualState {
  damageFlash: number;
  darknessVignette: number;
  confusionBlur: number;
  bloodHitCounter: number;
  isDead: boolean;
  ragdollActive: boolean;
  medicalAnim: MedicalAnimationParams;
  throwCharge: number;
  throwHand: HandSide;
  hasLeftItem: boolean;
  hasRightItem: boolean;
}

interface WorldPickupItem {
  id: number;
  kind: WeaponKind;
  pos: THREE.Vector3;
  rig: GenericItemModelRig;
  physicsControlled: boolean;
}

interface PendingChainExplosion {
  mineId: number;
  delay: number;
}

interface PlacedMina {
  kind: 'mina';
  id: number;
  pos: THREE.Vector3;
  rig: MinaModelRig;
  state: 'idle' | 'pressed' | 'armed';
  fuseTimer: number;
  beepStep: number;
}

interface PlacedPulso {
  kind: 'pulso';
  id: number;
  pos: THREE.Vector3;
  rig: PulsoModelRig;
  state: 'idle' | 'pressed' | 'charging';
  chargeTimer: number;
}

interface PlacedTurret {
  kind: 'turret';
  id: number;
  pos: THREE.Vector3;
  normal: THREE.Vector3;
  barrelDir: THREE.Vector3;
  rig: TurretModelRig;
  laserState: 'watching' | 'alerted' | 'cooldown';
  audioPhase: TurretAudioPhase;
  alertTimer: number;
  cooldownTimer: number;
  laserRange: number;
  recoilOffset: number;
  selfDestructing: boolean;
  selfDestructTimer: number;
}

interface PlacedSonar {
  kind: 'sonar';
  id: number;
  pos: THREE.Vector3;
  rig: SonarModelRig;
  currentYaw: number;
  currentPitch: number;
  chargeTimer: number;
  warningStep: number;
  cooldownTimer: number;
  isDetecting: boolean;
}

type PlacedItem = PlacedMina | PlacedPulso | PlacedTurret | PlacedSonar;

interface ActiveProjectile {
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  dir: THREE.Vector3;
  speed: number;
  age: number;
  maxAge: number;
  ownerTurretId: number;
  mesh: THREE.Group;
  tracerLine: THREE.Line;
  tracerGeo: THREE.BufferGeometry;
  tracerMat: THREE.LineBasicMaterial;
  dispose: () => void;
}

export interface WeaponsManagerDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  baseplateGroup: THREE.Group;
  boundHalfSize: number;
  maxAnisotropy: number;
  controller: FirstPersonController;
  steve: SteveModelRig;
  getRemoteTargets: () => WeaponTargetEntity[];
  onPlayerRespawn: () => void;
}

const WEAPON_ORDER: WeaponKind[] = [
  'mina',
  'turret',
  'pulso',
  'sonar',
  'faca',
  'bandagem',
  'tala',
  'cirurgico',
];

const PLACEABLE_KINDS = new Set<WeaponKind>(['mina', 'turret', 'pulso', 'sonar']);

export class WeaponsManager {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly baseplateGroup: THREE.Group;
  private readonly boundHalfSize: number;
  private readonly controller: FirstPersonController;
  private readonly steve: SteveModelRig;
  private readonly getRemoteTargets: () => WeaponTargetEntity[];
  private readonly onPlayerRespawn: () => void;

  public readonly textures: WeaponTextureSet;
  public readonly explosions: ExplosionSystem;
  public readonly audio: WeaponAudioEngine;
  public readonly ragdoll: RagdollSystem;
  public readonly medical: MedicalSystem;
  public readonly physics: PhysicsManager;
  private readonly playerHandle: RagdollPlayerHandle;

  private readonly worldGroup = new THREE.Group();
  private readonly items: PlacedItem[] = [];
  private readonly projectiles: ActiveProjectile[] = [];
  private readonly worldPickups: WorldPickupItem[] = [];
  private readonly pendingChainDetonations: PendingChainExplosion[] = [];
  private nextId = 1;

  // Dual-hand inventory & selection state
  private readonly ownedItems = new Set<WeaponKind>([
    'mina',
    'turret',
    'pulso',
    'sonar',
    'bandagem',
    'tala',
    'cirurgico',
  ]);
  private leftHandItem: WeaponKind | null = null;
  private rightHandItem: WeaponKind | null = 'mina';
  private activeHand: HandSide = 'right';
  private readonly inventoryListeners = new Set<(snap: InventoryStateSnapshot) => void>();
  private readonly itemDropListeners = new Set<(kind: WeaponKind) => void>();
  private readonly itemPickupListeners = new Set<(kind: WeaponKind) => void>();
  private lastEmittedInventoryKey = '';

  private selectedKind: WeaponKind | null = 'mina';
  private turretDirSign: 1 | -1 = 1; // +1 = Right, -1 = Left
  private ghostVisible = false;
  private ghostHitPos = new THREE.Vector3();
  private ghostHitNormal = new THREE.Vector3(0, 1, 0);
  private ghostBarrelDir = new THREE.Vector3(1, 0, 0);
  private ghostValid = false;

  // Ghosts for placeable weapons (created once, toggled cleanly)
  private readonly ghosts: Partial<Record<WeaponKind, THREE.Group>> = {};
  private readonly ghostDisposers: (() => void)[] = [];

  // Held items mounted directly inside player's 3D hand bone sockets (1P & 3P unified)
  private readonly handLeftGroup = new THREE.Group();
  private readonly handRightGroup = new THREE.Group();
  private readonly handLeftModels: Record<WeaponKind, THREE.Group>;
  private readonly handRightModels: Record<WeaponKind, THREE.Group>;
  private readonly viewDisposers: (() => void)[] = [];

  // Runtime feedback
  private damageFlash = 0;
  private bloodHitCounter = 0;
  private elapsed = 0;
  private placeSwingKick = 0;
  private knifeSlashKick = 0;
  private currentMedicalAnim: MedicalAnimationParams;
  private readonly bleedDripTimers: Record<BodyPartId, number> = {
    cabeca: 0,
    tronco: 0,
    bracoEsquerdo: 0,
    bracoDireito: 0,
    pernaEsquerda: 0,
    pernaDireita: 0,
  };

  // Scratch math
  private readonly raycaster = new THREE.Raycaster();
  private readonly _ndcCenter = new THREE.Vector2(0, 0);
  private readonly _camForward = new THREE.Vector3();
  private readonly _camRight = new THREE.Vector3();
  private readonly _worldUp = new THREE.Vector3(0, 1, 0);
  private readonly _basisX = new THREE.Vector3();
  private readonly _basisY = new THREE.Vector3();
  private readonly _basisZ = new THREE.Vector3();
  private readonly _rotMat = new THREE.Matrix4();
  private readonly _tmpPos = new THREE.Vector3();
  private readonly _tmpDelta = new THREE.Vector3();
  private readonly _fallVelScratch = new THREE.Vector3();
  private readonly _torsoPosScratch = new THREE.Vector3();
  private readonly _headPosScratch = new THREE.Vector3();
  private readonly _headQuatScratch = new THREE.Quaternion();
  private readonly _sonarTargetPos = new THREE.Vector3();
  private readonly _sonarEmitterPos = new THREE.Vector3();
  private readonly _dripPosScratch = new THREE.Vector3();
  private readonly _obstacleTargets: THREE.Object3D[] = [];
  private readonly _blockerHitSet = new Set<THREE.Object3D>();
  private readonly _targets: WeaponTargetEntity[] = [];

  constructor(deps: WeaponsManagerDeps) {
    this.scene = deps.scene;
    this.camera = deps.camera;
    this.baseplateGroup = deps.baseplateGroup;
    this.boundHalfSize = deps.boundHalfSize;
    this.controller = deps.controller;
    this.steve = deps.steve;
    this.getRemoteTargets = deps.getRemoteTargets;
    this.onPlayerRespawn = deps.onPlayerRespawn;

    this.textures = createWeaponTextureSet(deps.maxAnisotropy);
    this.explosions = new ExplosionSystem(this.scene, this.textures);
    this.audio = new WeaponAudioEngine();
    this.ragdoll = new RagdollSystem(this.steve, this.boundHalfSize);
    this.physics = new PhysicsManager(this.boundHalfSize);
    this.medical = new MedicalSystem(1.2);
    this.currentMedicalAnim = this.medical.getAnimationParams();
    this.playerHandle = { ragdoll: this.ragdoll };

    // Wire real Cannon-ES ragdoll bone impacts (Pulso throws, falls, wall hits) into MedicalSystem
    this.ragdoll.setOnBoneImpact((part, impactSpeed) => {
      const impactRaw = THREE.MathUtils.clamp((impactSpeed - 6.2) * 2.75, 4, 48);
      const report = this.medical.applyHitToPart(part, impactRaw, 'impacto_ragdoll', {
        blunt: 0.96,
        sharp: 0.14,
        concussive: part === 'cabeca' ? 0.85 : 0.15,
      });
      if (
        report.newConditions.some(
          (c) => c === 'fratura' || c === 'fratura_exposta' || c === 'deslocamento',
        )
      ) {
        this.audio.playBoneBreak(null, Math.min(1, impactSpeed / 22));
      }
      if (report.absorbedDamage >= 8) {
        this.audio.playPainGroan(Math.min(1, report.absorbedDamage / 26));
        this.controller.addCameraShake(Math.min(0.6, report.absorbedDamage / 38));
      }
      const causedBlood =
        report.newConditions.some(
          (c) =>
            c.startsWith('sangramento') ||
            c === 'corte_profundo' ||
            c === 'corte_raso' ||
            c === 'fratura_exposta',
        ) || impactSpeed >= 15.5;
      if (causedBlood) {
        this.steve.getBodyPartWorldPosition(part, this._dripPosScratch);
        this.explosions.spawnBloodBurst(
          this._dripPosScratch,
          this._worldUp,
          Math.min(18, 6 + Math.round(report.absorbedDamage * 0.4)),
          Math.min(1.2, impactSpeed / 20),
        );
        this.bloodHitCounter += 1;
      }
    });

    // Dano de queda após lançamento por Mina Repulsiva (Pulso) ou quedas altas em ragdoll
    this.ragdoll.setOnFallImpact((impactSpeed, landingPos) => {
      if (impactSpeed < 14.2) return;
      this.medical.applyFallImpact(impactSpeed);
      this.audio.playBoneBreak(null, Math.min(1, (impactSpeed - 12) / 14));
      this.audio.playPainGroan(Math.min(1, (impactSpeed - 12) / 14));
      this.controller.addCameraShake(Math.min(0.85, (impactSpeed - 13) / 15));
      this.damageFlash = Math.min(1, this.damageFlash + Math.min(1, (impactSpeed - 13) / 13));
      if (impactSpeed >= 16.5) {
        this.explosions.spawnBloodBurst(
          new THREE.Vector3(landingPos.x, Math.max(0.18, landingPos.y), landingPos.z),
          this._worldUp,
          12,
          Math.min(1.15, (impactSpeed - 14) / 12),
        );
        this.bloodHitCounter += 1;
      }
    });

    this.scene.add(this.worldGroup);

    // Build translucent placement ghosts
    const gMina = buildMinaModel(this.textures, true);
    const gTurret = buildTurretModel(this.textures, true);
    const gPulso = buildPulsoModel(this.textures, true);
    const gSonar = buildSonarModel(this.textures, true);
    this.ghosts.mina = gMina.group;
    this.ghosts.turret = gTurret.group;
    this.ghosts.pulso = gPulso.group;
    this.ghosts.sonar = gSonar.group;
    this.ghostDisposers.push(gMina.dispose, gTurret.dispose, gPulso.dispose, gSonar.dispose);
    for (const k of ['mina', 'turret', 'pulso', 'sonar'] as WeaponKind[]) {
      const g = this.ghosts[k];
      if (g) {
        g.visible = false;
        this.scene.add(g);
      }
    }

    const buildSocketSet = (side: HandSide): Record<WeaponKind, THREE.Group> => {
      const sign = side === 'left' ? -1 : 1;
      const map = {} as Record<WeaponKind, THREE.Group>;

      for (const k of WEAPON_ORDER) {
        const rig = buildItemModelByKind(k, this.textures, false);
        const maybeLaser = (rig as { laserMesh?: THREE.Object3D | null }).laserMesh;
        if (maybeLaser) {
          maybeLaser.parent?.remove(maybeLaser);
        }
        this.viewDisposers.push(rig.dispose);
        const g = rig.group;

        if (k === 'faca') {
          g.scale.setScalar(1.0);
          g.rotation.set(-Math.PI * 0.48, 0.08 * sign, 0.06 * sign);
          g.position.set(0, -0.015, -0.045);
        } else if (k === 'mina' || k === 'pulso') {
          g.scale.setScalar(0.35);
          g.rotation.set(-Math.PI * 0.14, -0.32 * sign, 0.14 * sign);
          g.position.set(0.01 * sign, -0.012, -0.048);
        } else if (k === 'turret' || k === 'sonar') {
          g.scale.setScalar(0.28);
          g.rotation.set(-Math.PI * 0.20, -0.45 * sign, 0.08 * sign);
          g.position.set(0.01 * sign, -0.02, -0.08);
        } else if (k === 'bandagem') {
          g.scale.setScalar(0.92);
          g.rotation.set(-Math.PI * 0.35, 0.25 * sign, 0);
          g.position.set(0, -0.015, -0.045);
        } else if (k === 'tala') {
          g.scale.setScalar(0.78);
          g.rotation.set(-Math.PI * 0.42, 0.1 * sign, 0);
          g.position.set(0, -0.01, -0.05);
        } else if (k === 'cirurgico') {
          g.scale.setScalar(0.92);
          g.rotation.set(-Math.PI * 0.26, -0.18 * sign, 0);
          g.position.set(0, -0.02, -0.055);
        }
        map[k] = g;
      }
      return map;
    };

    this.handLeftModels = buildSocketSet('left');
    this.handRightModels = buildSocketSet('right');
    for (const k of WEAPON_ORDER) {
      this.handLeftGroup.add(this.handLeftModels[k]);
      this.handRightGroup.add(this.handRightModels[k]);
    }
    this.steve.leftHandSocket.add(this.handLeftGroup);
    this.steve.rightHandSocket.add(this.handRightGroup);

    this.spawnGroundKnife();
    this.syncSelectedKindFromHands();
    this.emitInventoryIfChanged(true);
  }

  private spawnGroundKnife(): void {
    // Evita duplicar se já houver faca no chão ou no inventário
    if (this.ownedItems.has('faca') || this.worldPickups.some((p) => p.kind === 'faca')) {
      return;
    }
    const rig = buildKnifeModel(this.textures, false);
    const pos = new THREE.Vector3(1.15, 0.032, -2.15);
    rig.group.position.copy(pos);
    rig.group.scale.setScalar(1.75);
    rig.group.rotation.order = 'YXZ';
    rig.group.rotation.set(0, 0.55, Math.PI / 2);
    this.worldGroup.add(rig.group);
    this.worldPickups.push({
      id: this.nextId++,
      kind: 'faca',
      pos,
      rig,
      physicsControlled: false,
    });
  }

  public getInventoryState(): InventoryStateSnapshot {
    return {
      ownedItems: WEAPON_ORDER.filter((k) => this.ownedItems.has(k)),
      leftHandItem: this.leftHandItem,
      rightHandItem: this.rightHandItem,
      activeHand: this.activeHand,
      canHoldLeftHand: this.currentMedicalAnim.canHoldLeftHand,
      canHoldRightHand: this.currentMedicalAnim.canHoldRightHand,
    };
  }

  public subscribeInventory(cb: (snap: InventoryStateSnapshot) => void): () => void {
    this.inventoryListeners.add(cb);
    cb(this.getInventoryState());
    return () => {
      this.inventoryListeners.delete(cb);
    };
  }

  public subscribeItemDrop(cb: (kind: WeaponKind) => void): () => void {
    this.itemDropListeners.add(cb);
    return () => {
      this.itemDropListeners.delete(cb);
    };
  }

  public subscribeItemPickup(cb: (kind: WeaponKind) => void): () => void {
    this.itemPickupListeners.add(cb);
    return () => {
      this.itemPickupListeners.delete(cb);
    };
  }

  public syncInventorySlots(slots: readonly (WeaponKind | null)[]): void {
    this.ownedItems.clear();
    for (const item of slots) {
      if (item) this.ownedItems.add(item);
    }
    if (this.leftHandItem) this.ownedItems.add(this.leftHandItem);
    if (this.rightHandItem) this.ownedItems.add(this.rightHandItem);

    if (this.leftHandItem && !this.ownedItems.has(this.leftHandItem)) {
      this.leftHandItem = null;
    }
    if (this.rightHandItem && !this.ownedItems.has(this.rightHandItem)) {
      this.rightHandItem = null;
    }
    this.syncSelectedKindFromHands();
    this.emitInventoryIfChanged();
  }

  private emitInventoryIfChanged(force = false): void {
    const snap = this.getInventoryState();
    const key = `${snap.ownedItems.join(',')}|${snap.leftHandItem ?? ''}|${snap.rightHandItem ?? ''}|${snap.activeHand}|${snap.canHoldLeftHand ? 1 : 0}|${snap.canHoldRightHand ? 1 : 0}`;
    if (!force && key === this.lastEmittedInventoryKey) return;
    this.lastEmittedInventoryKey = key;
    for (const cb of this.inventoryListeners) {
      cb(snap);
    }
  }

  private syncSelectedKindFromHands(): void {
    const primary = this.activeHand === 'left' ? this.leftHandItem : this.rightHandItem;
    const secondary = this.activeHand === 'left' ? this.rightHandItem : this.leftHandItem;
    this.selectedKind = primary ?? secondary ?? null;
  }

  private getUsableHand(preferred?: HandSide): HandSide | null {
    const canL = this.currentMedicalAnim.canHoldLeftHand;
    const canR = this.currentMedicalAnim.canHoldRightHand;
    if (preferred === 'left') return canL ? 'left' : canR ? 'right' : null;
    if (preferred === 'right') return canR ? 'right' : canL ? 'left' : null;
    if (this.activeHand === 'left' && canL) return 'left';
    if (this.activeHand === 'right' && canR) return 'right';
    return canR ? 'right' : canL ? 'left' : null;
  }

  public equipItemToHand(kind: WeaponKind | null, hand: HandSide): boolean {
    if (kind !== null && !this.ownedItems.has(kind)) return false;
    const canHold =
      hand === 'left'
        ? this.currentMedicalAnim.canHoldLeftHand
        : this.currentMedicalAnim.canHoldRightHand;
    if (kind !== null && !canHold) return false;

    if (kind === 'faca') {
      // Existe apenas uma faca física: ao mover para uma mão, libera da outra
      if (hand === 'left' && this.rightHandItem === 'faca') this.rightHandItem = null;
      if (hand === 'right' && this.leftHandItem === 'faca') this.leftHandItem = null;
    }

    if (hand === 'left') {
      this.leftHandItem = kind;
    } else {
      this.rightHandItem = kind;
    }
    this.activeHand = hand;
    this.syncSelectedKindFromHands();
    this.audio.playClick(false);
    this.emitInventoryIfChanged(true);
    return true;
  }

  public selectSlot(indexZeroBased: number): void {
    const kind = WEAPON_ORDER[indexZeroBased] ?? null;
    if (kind && !this.ownedItems.has(kind)) return;
    const hand = this.getUsableHand(this.activeHand);
    if (!hand) return;

    const cur = hand === 'left' ? this.leftHandItem : this.rightHandItem;
    if (cur === kind) {
      this.equipItemToHand(null, hand);
    } else {
      this.equipItemToHand(kind, hand);
    }
  }

  public setSelectedKind(kind: WeaponKind | null): void {
    if (kind && !this.ownedItems.has(kind)) return;
    if (kind === null) {
      this.leftHandItem = null;
      this.rightHandItem = null;
      this.syncSelectedKindFromHands();
      this.emitInventoryIfChanged(true);
      return;
    }
    const hand = this.getUsableHand(this.activeHand);
    if (!hand) return;
    this.equipItemToHand(kind, hand);
  }

  public cycleSlot(delta: number): void {
    const available = WEAPON_ORDER.filter((k) => this.ownedItems.has(k));
    if (available.length === 0) return;
    const hand = this.getUsableHand(this.activeHand);
    if (!hand) return;

    const cur = hand === 'left' ? this.leftHandItem : this.rightHandItem;
    if (!cur || !available.includes(cur)) {
      this.equipItemToHand(delta >= 0 ? available[0] : available[available.length - 1], hand);
      return;
    }
    const idx = available.indexOf(cur);
    const next = (idx + (delta >= 0 ? 1 : -1) + available.length) % available.length;
    this.equipItemToHand(available[next], hand);
  }

  public toggleTurretDirection(): void {
    this.turretDirSign = this.turretDirSign === 1 ? -1 : 1;
  }

  public clearPlacedItems(): void {
    for (const item of this.items) {
      if (item.kind === 'turret') {
        this.audio.fadeOutTurretAudio(item.id, 0.04);
      }
      this.worldGroup.remove(item.rig.group);
      item.rig.dispose();
    }
    this.items.length = 0;
    this.pendingChainDetonations.length = 0;
    this.ragdoll.clearObstacles();

    for (const proj of this.projectiles) {
      this.worldGroup.remove(proj.mesh);
      this.worldGroup.remove(proj.tracerLine);
      proj.dispose();
    }
    this.projectiles.length = 0;
    this.explosions.clearAll();
    this.audio.stopAllSonarCharges();
  }

  public resetHealthAndState(): void {
    this.medical.resetAll();
    this.currentMedicalAnim = this.medical.getAnimationParams();
    this.damageFlash = 0;
    this.audio.stopAllSonarCharges();
    desativarRagdoll(this.playerHandle, 0, true);
    this.steve.cancelStandUpAnimation();
    this.controller.setRagdoll(false);
    this.controller.setStandingUp(false);
    this.emitInventoryIfChanged(true);
    void this.onPlayerRespawn;
  }

  public subscribeHUD(cb: (estado: MedicalHudState) => void): () => void {
    return this.medical.subscribeHUD(cb);
  }

  public estancarSangramento(parte: BodyPartId): boolean {
    const ok = this.medical.estancarSangramento(parte);
    if (ok) this.audio.playClick(false);
    return ok;
  }

  public reposicionarOsso(parte: BodyPartId): boolean {
    const ok = this.medical.reposicionarOsso(parte);
    if (ok) {
      this.audio.playBoneBreak(null, 0.65);
      this.audio.playPainGroan(0.75);
      this.controller.addCameraShake(0.32);
    }
    return ok;
  }

  public colocarTala(parte: BodyPartId): boolean {
    const ok = this.medical.colocarTala(parte);
    if (ok) this.audio.playClick(false);
    return ok;
  }

  public tratarFerimento(parte: BodyPartId, tipo?: string): boolean {
    const ok = this.medical.tratarFerimento(parte, tipo);
    if (ok) this.audio.playClick(false);
    return ok;
  }

  public extrairBala(parte: BodyPartId): boolean {
    const ok = this.medical.extrairBala(parte);
    if (ok) {
      this.audio.playClick(true);
      this.audio.playPainGroan(0.55);
      this.controller.addCameraShake(0.18);
    }
    return ok;
  }

  public curarCompleto(): void {
    this.medical.curarCompleto();
    this.audio.playClick(false);
  }

  private isPlayerDead(): boolean {
    return this.medical.buildHudState().stage === 'morto';
  }

  private computePlacement(): void {
    this.ghostVisible = false;
    this.ghostValid = false;

    if (
      !this.selectedKind ||
      !PLACEABLE_KINDS.has(this.selectedKind) ||
      this.ragdoll.isActive() ||
      this.steve.isStandingUp()
    ) {
      return;
    }

    this.raycaster.setFromCamera(this._ndcCenter, this.camera);
    this.raycaster.far = 11.5;

    // Collect raycast targets: baseplate group + non-ghost placed meshes
    const targets: THREE.Object3D[] = [this.baseplateGroup];
    for (const item of this.items) {
      targets.push(item.rig.group);
    }

    const hits = this.raycaster.intersectObjects(targets, true);
    if (hits.length === 0) return;

    const hit = hits[0];
    if (!hit.face) return;

    // Transform hit face normal into world space
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld);
    this.ghostHitNormal.copy(hit.face.normal).applyMatrix3(normalMatrix).normalize();
    this.ghostHitPos.copy(hit.point);

    // Keep within playfield bounds (allow baseplate edge walls right at ±boundHalfSize)
    if (
      Math.abs(this.ghostHitPos.x) > this.boundHalfSize + 0.35 ||
      Math.abs(this.ghostHitPos.z) > this.boundHalfSize + 0.35 ||
      this.ghostHitPos.y < -1.5
    ) {
      return;
    }

    const isFloor = this.ghostHitNormal.y > 0.72;
    const isWall = Math.abs(this.ghostHitNormal.y) < 0.35;

    if (this.selectedKind === 'turret') {
      if (!isFloor && !isWall) return;
      this.ghostValid = true;
      this.ghostVisible = true;

      this.camera.getWorldDirection(this._camForward);
      this._camRight.crossVectors(this._camForward, this._worldUp);
      if (this._camRight.lengthSq() < 1e-4) {
        this._camRight.set(1, 0, 0);
      } else {
        this._camRight.normalize();
      }

      if (isFloor) {
        // Snap floor y cleanly when on baseplate top
        if (Math.abs(this.ghostHitPos.y) < 0.06) {
          this.ghostHitPos.y = 0;
        }
        this.ghostHitNormal.set(0, 1, 0);
        this.ghostBarrelDir.copy(this._camRight).multiplyScalar(this.turretDirSign);
        this.ghostBarrelDir.y = 0;
        this.ghostBarrelDir.normalize();
      } else {
        // Wall-mounted turret: barrel points Left or Right horizontally parallel to the wall!
        const wallTangent = new THREE.Vector3().crossVectors(this._worldUp, this.ghostHitNormal);
        wallTangent.y = 0;
        if (wallTangent.lengthSq() < 1e-4) {
          wallTangent.set(1, 0, 0);
        } else {
          wallTangent.normalize();
        }
        // Orient wallTangent to match player's Right, then apply turretDirSign (Right or Left)
        if (wallTangent.dot(this._camRight) < 0) {
          wallTangent.negate();
        }
        this.ghostBarrelDir.copy(wallTangent).multiplyScalar(this.turretDirSign);
      }
    } else {
      // Mines and Sonar require a horizontal floor surface
      if (!isFloor) return;
      if (Math.abs(this.ghostHitPos.y) < 0.06) {
        this.ghostHitPos.y = 0;
      }
      this.ghostHitNormal.set(0, 1, 0);
      this.ghostValid = true;
      this.ghostVisible = true;
    }
  }

  private orientObjectToNormalAndForward(
    obj: THREE.Object3D,
    normal: THREE.Vector3,
    forward: THREE.Vector3,
  ): void {
    this._basisY.copy(normal).normalize();
    this._basisZ.copy(forward).addScaledVector(this._basisY, -forward.dot(this._basisY));
    if (this._basisZ.lengthSq() < 1e-5) {
      this._basisZ.set(0, 0, 1);
    } else {
      this._basisZ.normalize();
    }
    this._basisX.crossVectors(this._basisY, this._basisZ).normalize();
    this._rotMat.makeBasis(this._basisX, this._basisY, this._basisZ);
    obj.quaternion.setFromRotationMatrix(this._rotMat);
  }

  public tryPlaceSelected(): boolean {
    this.audio.unlock();
    if (!this.selectedKind || !PLACEABLE_KINDS.has(this.selectedKind)) {
      return false;
    }
    const activeCanHold =
      this.activeHand === 'left'
        ? this.currentMedicalAnim.canHoldLeftHand
        : this.currentMedicalAnim.canHoldRightHand;
    if (!activeCanHold && !this.currentMedicalAnim.canHoldWeaponFirmly) {
      return false;
    }
    this.computePlacement();
    if (!this.ghostVisible || !this.ghostValid || !this.selectedKind) {
      return false;
    }

    this.placeSwingKick = 1;
    const pos = this.ghostHitPos.clone();
    const id = this.nextId++;

    if (this.selectedKind === 'mina') {
      const rig = buildMinaModel(this.textures, false);
      rig.group.position.copy(pos);
      this.worldGroup.add(rig.group);
      this.items.push({
        kind: 'mina',
        id,
        pos,
        rig,
        state: 'idle',
        fuseTimer: 0,
        beepStep: 0,
      });
      this.ragdoll.registerObstacle(
        id,
        new THREE.Vector3(pos.x, pos.y + 0.08, pos.z),
        [0.34, 0.08, 0.34],
      );
      this.audio.playClick(false);
      return true;
    }

    if (this.selectedKind === 'pulso') {
      const rig = buildPulsoModel(this.textures, false);
      rig.group.position.copy(pos);
      this.worldGroup.add(rig.group);
      this.items.push({
        kind: 'pulso',
        id,
        pos,
        rig,
        state: 'idle',
        chargeTimer: 0,
      });
      this.ragdoll.registerObstacle(
        id,
        new THREE.Vector3(pos.x, pos.y + 0.09, pos.z),
        [0.36, 0.09, 0.36],
      );
      this.audio.playClick(false);
      return true;
    }

    if (this.selectedKind === 'turret') {
      const rig = buildTurretModel(this.textures, false);
      const normal = this.ghostHitNormal.clone();
      const barrelDir = this.ghostBarrelDir.clone().normalize();
      rig.group.position.copy(pos).addScaledVector(normal, 0.004);
      this.orientObjectToNormalAndForward(rig.group, normal, barrelDir);
      this.worldGroup.add(rig.group);
      this.items.push({
        kind: 'turret',
        id,
        pos: rig.group.position.clone(),
        normal,
        barrelDir,
        rig,
        laserState: 'watching',
        audioPhase: 'idle',
        alertTimer: 0,
        cooldownTimer: 0,
        laserRange: 26,
        recoilOffset: 0,
        selfDestructing: false,
        selfDestructTimer: 0,
      });
      this.ragdoll.registerObstacle(
        id,
        rig.group.position.clone().addScaledVector(normal, 0.44),
        [0.46, 0.44, 0.46],
        rig.group.quaternion,
      );
      this.audio.playClick(true);
      return true;
    }

    if (this.selectedKind === 'sonar') {
      const rig = buildSonarModel(this.textures, false);
      rig.group.position.copy(pos);
      // Initial yaw facing away from player
      this.camera.getWorldDirection(this._camForward);
      const initYaw = Math.atan2(this._camForward.x, this._camForward.z);
      rig.yawGroup.rotation.y = initYaw;
      this.worldGroup.add(rig.group);
      this.items.push({
        kind: 'sonar',
        id,
        pos,
        rig,
        currentYaw: initYaw,
        currentPitch: 0,
        chargeTimer: 0,
        warningStep: 0,
        cooldownTimer: 0.35,
        isDetecting: false,
      });
      this.ragdoll.registerObstacle(
        id,
        new THREE.Vector3(pos.x, pos.y + 0.65, pos.z),
        [0.48, 0.65, 0.48],
      );
      this.audio.playClick(true);
      return true;
    }

    return false;
  }

  /**
   * Coleta item próximo no chão (ex.: Faca) com animação universal de abaixar -> pegar -> levantar.
   */
  public tryPickupNearbyItem(): boolean {
    this.audio.unlock();
    if (this.isPlayerDead() || this.ragdoll.isActive() || this.steve.isStandingUp()) {
      return false;
    }
    if (this.worldPickups.length === 0) return false;

    const p = this.controller.getPosition();
    let bestIdx = -1;
    let bestDist = 2.65;
    for (let i = 0; i < this.worldPickups.length; i++) {
      const pickup = this.worldPickups[i];
      const d = Math.hypot(p.x - pickup.pos.x, p.z - pickup.pos.z);
      if (d <= bestDist && Math.abs(p.y - pickup.pos.y) < 1.8) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return false;

    const hand = this.getUsableHand(this.activeHand);
    if (!hand) return false;

    const pickup = this.worldPickups[bestIdx];
    this.worldPickups.splice(bestIdx, 1);
    if (pickup.physicsControlled) {
      this.physics.removeProp(pickup.id);
    }
    this.worldGroup.remove(pickup.rig.group);
    pickup.rig.dispose();

    this.ownedItems.add(pickup.kind);
    this.steve.triggerPickupAnimation(hand);

    if (hand === 'left' && this.leftHandItem === null) {
      this.equipItemToHand(pickup.kind, 'left');
    } else if (hand === 'right' && this.rightHandItem === null) {
      this.equipItemToHand(pickup.kind, 'right');
    } else if (this.rightHandItem === null && this.currentMedicalAnim.canHoldRightHand) {
      this.equipItemToHand(pickup.kind, 'right');
    } else if (this.leftHandItem === null && this.currentMedicalAnim.canHoldLeftHand) {
      this.equipItemToHand(pickup.kind, 'left');
    } else {
      this.emitInventoryIfChanged(true);
    }

    for (const cb of this.itemPickupListeners) {
      cb(pickup.kind);
    }

    return true;
  }

  private getThrowHand(): HandSide {
    const activeItem = this.activeHand === 'left' ? this.leftHandItem : this.rightHandItem;
    if (activeItem) return this.activeHand;
    if (this.rightHandItem) return 'right';
    if (this.leftHandItem) return 'left';
    return this.activeHand;
  }

  private mapKindToPhysicsProfile(kind: WeaponKind): string {
    if (kind === 'bandagem' || kind === 'tala' || kind === 'cirurgico') return 'medico';
    return kind;
  }

  public spawnPhysicalPickupProp(
    kind: WeaponKind,
    spawnPos: THREE.Vector3,
    spawnQuat: THREE.Quaternion,
    vel: THREE.Vector3,
    angVel: THREE.Vector3,
  ): WorldPickupItem {
    this.audio.unlock();
    this.audio.manager.playThrowWhoosh();

    const id = this.nextId++;
    const rig = buildItemModelByKind(kind, this.textures, false);
    if (kind === 'faca') rig.group.scale.setScalar(1.35);
    else if (kind === 'mina' || kind === 'pulso') rig.group.scale.setScalar(0.62);
    else if (kind === 'turret' || kind === 'sonar') rig.group.scale.setScalar(0.55);
    else rig.group.scale.setScalar(1.0);

    rig.group.position.copy(spawnPos);
    rig.group.quaternion.copy(spawnQuat);
    this.worldGroup.add(rig.group);

    const profileKey = this.mapKindToPhysicsProfile(kind);
    const pickup: WorldPickupItem = {
      id,
      kind,
      pos: spawnPos.clone(),
      rig,
      physicsControlled: true,
    };
    this.worldPickups.push(pickup);

    this.physics.registerProp(id, rig.group, profileKey, spawnPos, spawnQuat, vel, angVel, (energy, hitPos) => {
      if (energy > 1.2) {
        this.audio.manager.playImpactThud(hitPos, Math.min(1, energy / 24));
      }
      if (energy > 2.2) {
        // Trigger nearby mines/pulso or damage turrets
        for (let i = this.items.length - 1; i >= 0; i--) {
          const placed = this.items[i];
          const d = placed.pos.distanceTo(hitPos);
          if ((placed.kind === 'mina' || placed.kind === 'pulso') && d <= 0.78) {
            this.ragdoll.unregisterObstacle(placed.id);
            this.worldGroup.remove(placed.rig.group);
            placed.rig.dispose();
            this.items.splice(i, 1);
            if (placed.kind === 'mina') this.detonateMina(placed);
            else this.detonatePulso(placed);
          } else if (placed.kind === 'turret' && !placed.selfDestructing && d <= 0.92 && energy > 7.5) {
            placed.selfDestructing = true;
            placed.selfDestructTimer = 1.14;
            this.audio.fadeOutTurretAudio(placed.id, 0.08);
            placed.rig.ledMat.color.setHex(0xff1e00);
            placed.rig.ledMat.emissive.setHex(0xff1800);
            placed.rig.ledMat.emissiveIntensity = 4.5;
            this.audio.playArmedBeep(1380);
          }
        }
        // Hit remote players
        for (const t of this._targets) {
          if (!t.isLocal && t.position.distanceTo(hitPos) <= 1.0 && energy > 5.0) {
            this.explosions.spawnBloodBurst(hitPos, this._worldUp, 12, 0.95);
          }
        }
      }
    });

    return pickup;
  }

  public dropItemFromInventory(kind: WeaponKind): void {
    let wasEquippedHand: HandSide | null = null;
    if (this.leftHandItem === kind) {
      this.leftHandItem = null;
      wasEquippedHand = 'left';
    } else if (this.rightHandItem === kind) {
      this.rightHandItem = null;
      wasEquippedHand = 'right';
    }
    if (kind === 'faca') {
      this.ownedItems.delete('faca');
    }
    this.syncSelectedKindFromHands();
    this.emitInventoryIfChanged(true);

    const spawnPos = new THREE.Vector3();
    const spawnQuat = new THREE.Quaternion();

    this.camera.getWorldDirection(this._camForward);
    this._camRight.crossVectors(this._camForward, this._worldUp).normalize();

    if (wasEquippedHand) {
      const socket = wasEquippedHand === 'left' ? this.steve.leftHandSocket : this.steve.rightHandSocket;
      socket.getWorldPosition(spawnPos);
      socket.getWorldQuaternion(spawnQuat);
    } else {
      const playerPos = this.controller.getPosition();
      spawnPos.set(
        playerPos.x + this._camForward.x * 0.52,
        Math.max(0.2, playerPos.y + 0.82),
        playerPos.z + this._camForward.z * 0.52,
      );
      spawnQuat.setFromAxisAngle(this._worldUp, Math.atan2(this._camForward.x, this._camForward.z));
    }
    spawnPos.y = Math.max(0.18, spawnPos.y);

    const playerVel = this.controller.getVelocity(this._fallVelScratch);
    const dropDir = this._camForward.clone();
    dropDir.y += 0.08;
    dropDir.normalize();

    const vel = dropDir.multiplyScalar(2.2).addScaledVector(playerVel, 0.4);
    const angVel = new THREE.Vector3()
      .addScaledVector(this._camRight, 2.2)
      .addScaledVector(this._worldUp, (Math.random() - 0.5) * 1.8);

    this.spawnPhysicalPickupProp(kind, spawnPos, spawnQuat, vel, angVel);
  }

  private throwHeldItem(hand: HandSide, release: ThrowReleaseData): void {
    const kind = hand === 'left' ? this.leftHandItem : this.rightHandItem;
    if (!kind) return;

    // Unequip from hand socket
    if (hand === 'left') {
      this.leftHandItem = null;
    } else {
      this.rightHandItem = null;
    }
    if (kind === 'faca') {
      this.ownedItems.delete('faca');
    }
    this.syncSelectedKindFromHands();
    this.emitInventoryIfChanged(true);

    const spawnPos = new THREE.Vector3();
    const socket = hand === 'left' ? this.steve.leftHandSocket : this.steve.rightHandSocket;
    socket.getWorldPosition(spawnPos);
    spawnPos.y = Math.max(0.18, spawnPos.y);

    const spawnQuat = new THREE.Quaternion();
    socket.getWorldQuaternion(spawnQuat);

    const profileKey = this.mapKindToPhysicsProfile(kind);
    const profile = PHYSICS_PROFILES[profileKey] || PHYSICS_PROFILES.destroco;
    const kin = computeThrowKinematics(
      release.heldDuration,
      profile.mass,
      release.flickX,
      release.flickY,
      hand,
    );

    this.camera.getWorldDirection(this._camForward);
    this._camRight.crossVectors(this._camForward, this._worldUp).normalize();
    const playerVel = this.controller.getVelocity(this._fallVelScratch);

    const throwDir = this._camForward.clone();
    throwDir.y += kin.isQuickDrop ? 0.06 : 0.2;
    throwDir.normalize();

    const vel = throwDir.multiplyScalar(kin.speed).addScaledVector(playerVel, 0.4);

    // Angular spin from recent mouse flick over last 150ms
    const angVel = new THREE.Vector3()
      .addScaledVector(this._camRight, kin.pitchSpin)
      .addScaledVector(this._worldUp, kin.yawSpin)
      .addScaledVector(this._camForward, kin.rollSpin);

    this.spawnPhysicalPickupProp(kind, spawnPos, spawnQuat, vel, angVel);

    for (const cb of this.itemDropListeners) {
      cb(kind);
    }
  }

  public dropItemFromInventory(kind: WeaponKind): void {
    const quickRelease: ThrowReleaseData = { heldDuration: 0, flickX: 0, flickY: 0 };
    if (this.rightHandItem === kind) {
      this.throwHeldItem('right', quickRelease);
      return;
    }
    if (this.leftHandItem === kind) {
      this.throwHeldItem('left', quickRelease);
      return;
    }

    if (kind === 'faca') {
      this.ownedItems.delete('faca');
    }

    const spawnPos = new THREE.Vector3();
    this.steve.rightHandSocket.getWorldPosition(spawnPos);
    spawnPos.y = Math.max(0.18, spawnPos.y);

    const spawnQuat = new THREE.Quaternion();
    this.steve.rightHandSocket.getWorldQuaternion(spawnQuat);

    const profileKey = this.mapKindToPhysicsProfile(kind);
    const profile = PHYSICS_PROFILES[profileKey] || PHYSICS_PROFILES.destroco;
    const kin = computeThrowKinematics(0, profile.mass, 0, 0, 'right');

    this.camera.getWorldDirection(this._camForward);
    this._camRight.crossVectors(this._camForward, this._worldUp).normalize();
    const playerVel = this.controller.getVelocity(this._fallVelScratch);

    const throwDir = this._camForward.clone();
    throwDir.y += kin.isQuickDrop ? 0.06 : 0.2;
    throwDir.normalize();

    const vel = throwDir.multiplyScalar(kin.speed).addScaledVector(playerVel, 0.4);
    const angVel = new THREE.Vector3()
      .addScaledVector(this._camRight, kin.pitchSpin)
      .addScaledVector(this._worldUp, kin.yawSpin)
      .addScaledVector(this._camForward, kin.rollSpin);

    this.spawnPhysicalPickupProp(kind, spawnPos, spawnQuat, vel, angVel);
  }

  public tryInteractOrPlace(): boolean {
    if (this.tryPickupNearbyItem()) {
      return true;
    }
    if (this.getHeldKnifeHand() && this.selectedKind === 'faca') {
      this.knifeSlashKick = 1.0;
      return true;
    }
    return this.tryPlaceSelected();
  }

  public handleSecondaryAction(): boolean {
    if (this.getHeldKnifeHand() && this.selectedKind === 'faca') {
      return false;
    }
    return this.tryPlaceSelected();
  }

  public getHeldKnifeHand(): HandSide | null {
    if (this.activeHand === 'left' && this.leftHandItem === 'faca' && this.currentMedicalAnim.canHoldLeftHand) {
      return 'left';
    }
    if (this.activeHand === 'right' && this.rightHandItem === 'faca' && this.currentMedicalAnim.canHoldRightHand) {
      return 'right';
    }
    if (this.rightHandItem === 'faca' && this.currentMedicalAnim.canHoldRightHand) return 'right';
    if (this.leftHandItem === 'faca' && this.currentMedicalAnim.canHoldLeftHand) return 'left';
    return null;
  }

  public amputateWithKnife(partId: BodyPartId): boolean {
    if (!this.ownedItems.has('faca') && !this.getHeldKnifeHand()) return false;
    this.audio.unlock();
    this.knifeSlashKick = 1.0;
    const severed = this.medical.amputatePartWithKnife(partId);
    if (severed) {
      this.audio.playClick(true);
      this.bloodHitCounter += 1;
      return true;
    }
    return false;
  }

  private performKnifeAmputate(): boolean {
    const knifeHand = this.getHeldKnifeHand();
    if (!knifeHand || this.isPlayerDead() || this.ragdoll.isActive() || this.steve.isStandingUp()) {
      return false;
    }
    this.knifeSlashKick = 1.0;
    const tel = this.controller.getTelemetry();
    const state = this.medical.buildHudState();

    // Escolhe o membro alvo conforme direção do olhar (olhando para baixo -> perna; frente/lado -> braço oposto)
    const candidates: BodyPartId[] =
      tel.pitch < -0.52
        ? ['pernaEsquerda', 'pernaDireita', knifeHand === 'right' ? 'bracoEsquerdo' : 'bracoDireito']
        : [
            knifeHand === 'right' ? 'bracoEsquerdo' : 'bracoDireito',
            'pernaEsquerda',
            'pernaDireita',
            knifeHand === 'right' ? 'bracoDireito' : 'bracoEsquerdo',
          ];

    for (const partId of BODY_PART_ORDER) {
      if (!candidates.includes(partId) && partId !== 'cabeca' && partId !== 'tronco') {
        candidates.push(partId);
      }
    }

    for (const partId of candidates) {
      if (state.parts[partId].limbLoss !== 'full') {
        const didCut = this.medical.amputatePartWithKnife(partId);
        if (didCut) {
          this.bloodHitCounter += 1;
          return true;
        }
      }
    }
    return false;
  }

  private performKnifeAttack(): boolean {
    const knifeHand = this.getHeldKnifeHand();
    if (!knifeHand || this.isPlayerDead() || this.ragdoll.isActive() || this.steve.isStandingUp()) {
      return false;
    }
    this.knifeSlashKick = 1.0;

    this.raycaster.setFromCamera(this._ndcCenter, this.camera);
    this.raycaster.far = 3.2;

    const hitTargets: THREE.Object3D[] = [];
    for (const item of this.items) {
      if (item.kind === 'turret' && !item.selfDestructing) {
        hitTargets.push(item.rig.group);
      } else if (item.kind === 'mina') {
        hitTargets.push(item.rig.group);
      }
    }
    for (const t of this._targets) {
      if (!t.isLocal && t.root) {
        hitTargets.push(t.root);
      }
    }

    const hits = this.raycaster.intersectObjects(hitTargets, true);
    if (hits.length > 0) {
      const hitObj = hits[0].object;
      for (let i = this.items.length - 1; i >= 0; i--) {
        const item = this.items[i];
        let cur: THREE.Object3D | null = hitObj;
        let belongs = false;
        while (cur) {
          if (cur === item.rig.group) {
            belongs = true;
            break;
          }
          cur = cur.parent;
        }
        if (belongs) {
          if (item.kind === 'turret' && !item.selfDestructing) {
            item.selfDestructing = true;
            item.selfDestructTimer = 1.14;
            this.audio.fadeOutTurretAudio(item.id, 0.08);
            item.rig.ledMat.color.setHex(0xff1e00);
            item.rig.ledMat.emissive.setHex(0xff1800);
            item.rig.ledMat.emissiveIntensity = 4.5;
            this.audio.playArmedBeep(1380);
            return true;
          }
          if (item.kind === 'mina') {
            this.ragdoll.unregisterObstacle(item.id);
            this.worldGroup.remove(item.rig.group);
            item.rig.dispose();
            this.items.splice(i, 1);
            this.detonateMina(item);
            return true;
          }
        }
      }

      // Acerto cortante em alvo remoto
      this.explosions.spawnBloodBurst(hits[0].point, this._worldUp, 14, 0.95);
      return true;
    }

    // Caso o jogador olhe bem para baixo contra o próprio corpo, aplica corte de faca
    const tel = this.controller.getTelemetry();
    if (tel.pitch < -0.95) {
      const targetLeg: BodyPartId = knifeHand === 'right' ? 'pernaDireita' : 'pernaEsquerda';
      this.medical.applyKnifeAttack(targetLeg, 34);
      this.steve.getBodyPartWorldPosition(targetLeg, this._dripPosScratch);
      this.explosions.spawnBloodBurst(this._dripPosScratch, this._worldUp, 12, 0.85);
      this.bloodHitCounter += 1;
      return true;
    }

    return true;
  }

  /**
   * Espaço reservado para ação futura da faca: cavar.
   * Mantido sem implementação nem exibição na interface.
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  private reservedKnifeDigAction(): void {
    // Reservado: cavar
  }

  /**
   * Called on Left-Click (M1): attacks with knife if held, or hits/breaks placed Turret.
   */
  public handlePrimaryHit(): boolean {
    this.audio.unlock();
    if (this.ragdoll.isActive() || this.steve.isStandingUp()) return false;

    if (this.getHeldKnifeHand() && this.selectedKind === 'faca') {
      return this.performKnifeAttack();
    }

    this.raycaster.setFromCamera(this._ndcCenter, this.camera);
    this.raycaster.far = 4.6;

    const turretRoots: THREE.Object3D[] = [];
    for (const item of this.items) {
      if (item.kind === 'turret' && !item.selfDestructing) {
        turretRoots.push(item.rig.group);
      }
    }
    if (turretRoots.length === 0) return false;

    const hits = this.raycaster.intersectObjects(turretRoots, true);
    if (hits.length === 0) return false;

    const hitObj = hits[0].object;
    for (const item of this.items) {
      if (item.kind !== 'turret' || item.selfDestructing) continue;
      let cur: THREE.Object3D | null = hitObj;
      let belongs = false;
      while (cur) {
        if (cur === item.rig.group) {
          belongs = true;
          break;
        }
        cur = cur.parent;
      }
      if (belongs) {
        // Trigger Turret defense self-destruct!
        item.selfDestructing = true;
        item.selfDestructTimer = 1.14;
        this.audio.fadeOutTurretAudio(item.id, 0.08);
        item.rig.ledMat.color.setHex(0xff1e00);
        item.rig.ledMat.emissive.setHex(0xff1800);
        item.rig.ledMat.emissiveIntensity = 4.5;
        this.audio.playArmedBeep(1380);
        return true;
      }
    }
    return false;
  }

  private getLocalBodyPos(out: THREE.Vector3): THREE.Vector3 {
    if (this.ragdoll.isActive()) {
      return this.ragdoll.getTorsoWorldPosition(out);
    }
    const p = this.controller.getPosition();
    return out.set(p.x, p.y + 0.9, p.z);
  }

  private getDistAttenuation(worldPos: THREE.Vector3): number {
    const p = this.getLocalBodyPos(this._tmpPos);
    const d = p.distanceTo(worldPos);
    return Math.max(0, 1 - d / 56);
  }

  private findRootBlocker(obj: THREE.Object3D, candidates: THREE.Object3D[]): THREE.Object3D | null {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (candidates.includes(cur)) {
        return cur;
      }
      cur = cur.parent;
    }
    return null;
  }

  /**
   * Casts acoustic occlusion ray from Sonar emitter toward player against all other placed items,
   * map geometry, and remote players. More objects in front = more muffled audio & weaker effects.
   */
  private computeSonarOcclusion(
    emitterPos: THREE.Vector3,
    targetPos: THREE.Vector3,
    firingSonarId: number,
  ): { blockerCount: number; transmission: number } {
    this._tmpDelta.copy(targetPos).sub(emitterPos);
    const dist = this._tmpDelta.length();
    if (dist <= 0.45) {
      return { blockerCount: 0, transmission: 1.0 };
    }
    this._tmpDelta.divideScalar(dist);

    const candidates: THREE.Object3D[] = [this.baseplateGroup];
    for (const item of this.items) {
      if (item.id !== firingSonarId) {
        candidates.push(item.rig.group);
      }
    }
    for (const t of this._targets) {
      if (!t.isLocal && t.root) {
        candidates.push(t.root);
      }
    }

    this.raycaster.set(emitterPos, this._tmpDelta);
    this.raycaster.near = 0.25;
    this.raycaster.far = Math.max(0.3, dist - 0.35);

    const hits = this.raycaster.intersectObjects(candidates, true);
    this.raycaster.near = 0;

    if (hits.length === 0) {
      return { blockerCount: 0, transmission: 1.0 };
    }

    this._blockerHitSet.clear();
    for (const h of hits) {
      if (h.object === this.baseplateGroup || h.object.parent === this.baseplateGroup) {
        // Ignore the ground floor plane itself at floor contact grazing
        if (h.distance > 0.2 && Math.abs(h.point.y) > 0.08) {
          this._blockerHitSet.add(h.object);
        }
        continue;
      }
      const rootBlocker = this.findRootBlocker(h.object, candidates);
      if (rootBlocker && rootBlocker !== this.baseplateGroup) {
        this._blockerHitSet.add(rootBlocker);
      } else {
        this._blockerHitSet.add(h.object);
      }
    }

    const blockerCount = this._blockerHitSet.size;
    const transmission =
      blockerCount === 0 ? 1.0 : Math.max(0.10, Math.pow(0.56, blockerCount));
    return { blockerCount, transmission };
  }

  private syncRagdollCollapse(
    impulse: THREE.Vector3,
    ragdollDuration = 0,
    initialVelocity?: THREE.Vector3,
  ): void {
    const isDead = this.isPlayerDead();
    const needsCollapse = isDead || ragdollDuration > 0 || this.medical.shouldCollapseRagdoll();

    if (this.ragdoll.isActive()) {
      if (isDead) {
        ativarRagdoll(this.playerHandle, impulse, Math.max(ragdollDuration, 2.0), { isFatal: true });
      } else if (impulse.lengthSq() > 0.001 || ragdollDuration > 0) {
        ativarRagdoll(this.playerHandle, impulse, ragdollDuration);
      }
      return;
    }

    if (needsCollapse) {
      const baseVel = initialVelocity ?? this.controller.getVelocity(this._fallVelScratch);
      this.controller.setRagdoll(true);
      ativarRagdoll(
        this.playerHandle,
        impulse,
        isDead ? 999 : Math.max(1.0, ragdollDuration),
        {
          isFatal: isDead,
          initialVelocity: baseVel,
        },
      );
    } else if (impulse.lengthSq() > 0.001) {
      this.controller.applyImpulse(impulse.x, impulse.y, impulse.z);
    }
  }

  private triggerExplosiveChainReactions(center: THREE.Vector3, blastRadius: number, excludeId?: string | number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const placed = this.items[i];
      if (!placed || placed.id === excludeId || (placed as any)._chainQueued) continue;
      const d = placed.pos.distanceTo(center);
      if (d <= blastRadius) {
        (placed as any)._chainQueued = true;
        const delay = Math.min(0.3, Math.max(0.05, (d / blastRadius) * 0.25));
        if (placed.kind === 'mina') {
          window.setTimeout(() => {
            const idx = this.items.indexOf(placed);
            if (idx !== -1) {
              const item = this.items[idx];
              this.items.splice(idx, 1);
              this.ragdoll.unregisterObstacle(item.id);
              this.worldGroup.remove(item.rig.group);
              item.rig.dispose();
              this.detonateMina(item as PlacedMina);
            }
          }, delay * 1000);
        } else if (placed.kind === 'pulso') {
          window.setTimeout(() => {
            const idx = this.items.indexOf(placed);
            if (idx !== -1) {
              const item = this.items[idx];
              this.items.splice(idx, 1);
              this.ragdoll.unregisterObstacle(item.id);
              this.worldGroup.remove(item.rig.group);
              item.rig.dispose();
              this.detonatePulso(item as PlacedPulso);
            }
          }, delay * 1000);
        } else if (placed.kind === 'turret' && !(placed as PlacedTurret).selfDestructing) {
          const tItem = placed as PlacedTurret;
          tItem.selfDestructing = true;
          tItem.selfDestructTimer = delay + 1.0;
          this.audio.fadeOutTurretAudio(tItem.id, 0.08);
          tItem.rig.ledMat.color.setHex(0xff1e00);
          tItem.rig.ledMat.emissive.setHex(0xff1800);
          tItem.rig.ledMat.emissiveIntensity = 4.5;
        } else if (placed.kind === 'sonar') {
          window.setTimeout(() => {
            const idx = this.items.indexOf(placed);
            if (idx !== -1) {
              const item = this.items[idx];
              this.items.splice(idx, 1);
              this.ragdoll.unregisterObstacle(item.id);
              this.worldGroup.remove(item.rig.group);
              item.rig.dispose();
              this.detonateSonar(item as PlacedSonar);
            }
          }, delay * 1000);
        }
      }
    }
  }

  private detonateSonar(item: PlacedSonar): void {
    const center = item.pos.clone();
    this.explosions.playSoundCannonDestructionExplosion(center);
    this.audio.playSoundCannonDestructionExplosion({ x: center.x, y: center.y, z: center.z });
    const maxRadius = 24.0;
    this.triggerExplosiveChainReactions(center, maxRadius, item.id);
    this.explosions.applyPulseToDebris(center, maxRadius, 70);

    const bodyPos = this.getLocalBodyPos(this._tmpPos);
    this._tmpDelta.set(bodyPos.x - center.x, bodyPos.y - center.y, bodyPos.z - center.z);
    const dist = this._tmpDelta.length();

    if (dist < maxRadius) {
      const falloff = Math.pow(Math.max(0, 1 - dist / maxRadius), 1.0);
      const horizLen = Math.max(0.001, Math.hypot(this._tmpDelta.x, this._tmpDelta.z));
      const nx = dist < 0.2 ? 0 : this._tmpDelta.x / horizLen;
      const nz = dist < 0.2 ? 1 : this._tmpDelta.z / horizLen;

      this.medical.applyExplosionArea('soundCannon', falloff);
      this.damageFlash = Math.min(1, this.damageFlash + Math.min(1, falloff * 1.35));
      this.audio.playPainGroan(Math.min(1, 0.5 + falloff * 0.5));
      if (falloff > 0.22) {
        this.audio.playBoneBreak(null, Math.min(1, falloff * 1.25));
      }

      if (falloff > 0.12) {
        const burstOrigin = bodyPos.clone().add(new THREE.Vector3(0, 0.9, 0));
        this.explosions.spawnBloodBurst(
          burstOrigin,
          new THREE.Vector3(nx, 0.8, nz),
          Math.round(18 + 26 * falloff),
          Math.min(1.8, 0.7 + falloff),
        );
        this.bloodHitCounter += 1;
      }

      const impulse = new THREE.Vector3(nx * 45 * falloff, 25.0 * falloff, nz * 45 * falloff);
      this.syncRagdollCollapse(impulse, 3.8);
      if (this.ragdoll.isActive()) {
        this.ragdoll.applyExplosionImpulse(center, maxRadius, 60);
      }
    }

    const shake = Math.max(0, 1 - dist / 50);
    this.controller.addCameraShake(shake * 2.5);
  }

  private detonateMina(item: PlacedMina): void {
    const center = item.pos.clone();
    const maxRadius = 13.0;
    this.triggerExplosiveChainReactions(center, maxRadius, item.id);

    this.explosions.triggerExplosion('mina', center);
    this.audio.playExplosion('mina', this.getDistAttenuation(center));
    this.audio.manager.playMineExplode(center);
    this.physics.applyImpulseAt(center, 14.0, 42, 0.45);

    const bodyPos = this.getLocalBodyPos(this._tmpPos);
    this._tmpDelta.set(bodyPos.x - center.x, bodyPos.y - center.y, bodyPos.z - center.z);
    const dist = this._tmpDelta.length();

    if (dist < maxRadius) {
      const falloff = Math.pow(Math.max(0, 1 - dist / maxRadius), 1.12);
      const horizLen = Math.max(0.001, Math.hypot(this._tmpDelta.x, this._tmpDelta.z));
      const nx = dist < 0.2 ? 0 : this._tmpDelta.x / horizLen;
      const nz = dist < 0.2 ? 1 : this._tmpDelta.z / horizLen;

      this.medical.applyExplosionArea('mina', falloff);
      this.damageFlash = Math.min(1, this.damageFlash + Math.min(1, falloff * 1.1));
      this.audio.playPainGroan(Math.min(1, 0.35 + falloff * 0.65));
      if (falloff > 0.38) {
        this.audio.playBoneBreak(null, Math.min(1, falloff));
      }

      if (falloff > 0.16) {
        const burstOrigin = bodyPos.clone().add(new THREE.Vector3(0, 0.9, 0));
        this.explosions.spawnBloodBurst(
          burstOrigin,
          new THREE.Vector3(nx, 0.75, nz),
          Math.round(10 + 18 * falloff),
          Math.min(1.4, 0.55 + falloff),
        );
        this.bloodHitCounter += 1;
      }

      const impulse = new THREE.Vector3(nx * 28 * falloff, 14.5 * falloff, nz * 28 * falloff);
      const ragdollDur = falloff > 0.22 ? 2.4 + falloff * 1.4 : 0;
      this.syncRagdollCollapse(impulse, ragdollDur);
      if (this.ragdoll.isActive()) {
        this.ragdoll.applyExplosionImpulse(center, maxRadius, 30);
      }
    }

    const shake = Math.max(0, 1 - dist / 34);
    this.controller.addCameraShake(shake * 1.0);
  }

  private detonateTurretSelfDestruct(item: PlacedTurret): void {
    this.audio.fadeOutTurretAudio(item.id, 0.08);
    const center = item.pos.clone();
    const maxRadius = 9.5;
    this.triggerExplosiveChainReactions(center, maxRadius, item.id);

    this.explosions.triggerExplosion('turret', center);
    this.audio.playExplosion('turret', this.getDistAttenuation(center));
    this.physics.applyImpulseAt(center, 9.5, 32, 0.5);

    const bodyPos = this.getLocalBodyPos(this._tmpPos);
    this._tmpDelta.set(bodyPos.x - center.x, bodyPos.y - center.y, bodyPos.z - center.z);
    const dist = this._tmpDelta.length();

    if (dist < maxRadius) {
      const falloff = Math.pow(Math.max(0, 1 - dist / maxRadius), 1.3);
      const horizLen = Math.max(0.001, Math.hypot(this._tmpDelta.x, this._tmpDelta.z));
      const nx = dist < 0.2 ? 0 : this._tmpDelta.x / horizLen;
      const nz = dist < 0.2 ? 1 : this._tmpDelta.z / horizLen;

      this.medical.applyExplosionArea('turret', falloff);
      this.damageFlash = Math.min(1, this.damageFlash + falloff * 0.6);
      this.audio.playPainGroan(0.4 * falloff);

      if (falloff > 0.35) {
        this.explosions.spawnBloodBurst(
          bodyPos.clone().add(new THREE.Vector3(0, 0.85, 0)),
          new THREE.Vector3(nx, 0.6, nz),
          Math.round(6 + 10 * falloff),
          0.75 * falloff,
        );
        this.bloodHitCounter += 1;
      }

      const impulse = new THREE.Vector3(nx * 10 * falloff, 5.8 * falloff, nz * 10 * falloff);
      const ragdollDur = falloff > 0.48 ? 1.4 : 0;
      this.syncRagdollCollapse(impulse, ragdollDur);
      if (this.ragdoll.isActive()) {
        this.ragdoll.applyExplosionImpulse(center, maxRadius, 12);
      }
    }

    const shake = Math.max(0, 1 - dist / 18);
    this.controller.addCameraShake(shake * 0.52);
  }

  private detonatePulso(item: PlacedPulso): void {
    const center = item.pos.clone();
    const maxRadius = 16.5;
    this.triggerExplosiveChainReactions(center, maxRadius, item.id);

    this.explosions.triggerExplosion('pulso', center);
    this.audio.manager.playPulseExplode(center);

    // Launch all active solid debris / fragments & unified Cannon-ES props away from center!
    this.explosions.applyPulseToDebris(center, maxRadius, 38);
    this.physics.applyImpulseAt(center, maxRadius, 52, 0.65);

    // Launch local player violently upward and outward into real physical ragdoll;
    // actual fractures/bruises happen dynamically from ground/wall Cannon-ES collisions!
    const bodyPos = this.getLocalBodyPos(this._tmpPos);
    const dx = bodyPos.x - center.x;
    const dy = bodyPos.y - center.y;
    const dz = bodyPos.z - center.z;
    const dist = Math.hypot(dx, dy, dz);

    if (dist < maxRadius) {
      const falloff = Math.pow(Math.max(0, 1 - dist / maxRadius), 1.05);
      const horizDist = Math.hypot(dx, dz);
      const horizScale = horizDist < 0.25 ? 0.18 : 1.0;
      const nx = horizDist > 0.001 ? dx / horizDist : 0;
      const nz = horizDist > 0.001 ? dz / horizDist : 0;

      // Minimal shockwave pressure directly from Pulso; real injuries come from landing/wall impact!
      this.medical.applyHitToPart('tronco', 5.5 * falloff, 'pulso', { blunt: 0.4, sharp: 0 });

      const sideSpeed = 32.0 * falloff * horizScale;
      const upSpeed = Math.max(7.5 * falloff, (22.0 - Math.min(5.5, horizDist * 0.35)) * falloff);
      const launchImpulse = new THREE.Vector3(nx * sideSpeed, upSpeed, nz * sideSpeed);
      this.syncRagdollCollapse(launchImpulse, 2.2);
      if (this.ragdoll.isActive()) {
        this.ragdoll.applyExplosionImpulse(center, maxRadius, 36);
      }
    }

    const shake = Math.max(0, 1 - dist / 30);
    this.controller.addCameraShake(shake * 0.78);
  }

  private fireTurretShot(item: PlacedTurret): void {
    item.recoilOffset = 0.28;

    const muzzlePos = new THREE.Vector3();
    item.rig.muzzlePoint.getWorldPosition(muzzlePos);
    const dir = item.barrelDir.clone().normalize();

    this.explosions.spawnMuzzleFlash(muzzlePos, dir);

    const distToCam = this.camera.position.distanceTo(muzzlePos);
    this.controller.addCameraShake(Math.max(0, 1 - distToCam / 22) * 0.36);

    const shellRig = buildTurretShellMesh(this.textures);
    shellRig.group.position.copy(muzzlePos);
    shellRig.group.lookAt(muzzlePos.clone().add(dir));
    this.worldGroup.add(shellRig.group);

    const tracerPoints = [muzzlePos.clone(), muzzlePos.clone().addScaledVector(dir, 1.4)];
    const tracerGeo = new THREE.BufferGeometry().setFromPoints(tracerPoints);
    const tracerMat = new THREE.LineBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0.96,
    });
    const tracerLine = new THREE.Line(tracerGeo, tracerMat);
    this.worldGroup.add(tracerLine);

    this.projectiles.push({
      pos: muzzlePos.clone(),
      prevPos: muzzlePos.clone(),
      dir,
      speed: 112,
      age: 0,
      maxAge: 2.2,
      ownerTurretId: item.id,
      mesh: shellRig.group,
      tracerLine,
      tracerGeo,
      tracerMat,
      dispose: () => {
        shellRig.dispose();
        tracerGeo.dispose();
        tracerMat.dispose();
      },
    });
  }

  private fireSonarBlast(item: PlacedSonar): void {
    item.rig.emitterPoint.getWorldPosition(this._sonarEmitterPos);
    const aimDir = new THREE.Vector3(0, 0, 1);
    item.rig.emitterPoint.getWorldDirection(aimDir);

    const bodyPos = this.getLocalBodyPos(this._sonarTargetPos);
    const occlusion = this.computeSonarOcclusion(this._sonarEmitterPos, bodyPos, item.id);
    const trans = occlusion.transmission;

    this.audio.stopSonarCharge(item.id);
    this.explosions.triggerExplosion('sonar', this._sonarEmitterPos, aimDir);
    this.audio.playSonarShockwave(this.getDistAttenuation(this._sonarEmitterPos), trans);
    this.physics.applyImpulseAt(this._sonarEmitterPos, SONAR_LEVEL2_RADIUS, 34 * trans, 0.35);

    // Zona de Perigo Nível 2 da Sound Cannon: detona minas (com reação em cadeia) e explode turrets
    const hazardNodes: PlacedHazardNode[] = [];
    for (const placed of this.items) {
      if (!placed || !placed.kind) continue;
      if (placed.kind === 'mina' || placed.kind === 'pulso') {
        hazardNodes.push({
          id: placed.id,
          kind: placed.kind,
          x: placed.pos.x,
          y: placed.pos.y,
          z: placed.pos.z,
        });
      } else if (placed.kind === 'turret' && !placed.selfDestructing) {
        hazardNodes.push({
          id: placed.id,
          kind: 'turret',
          x: placed.pos.x,
          y: placed.pos.y,
          z: placed.pos.z,
        });
      }
    }
    const sonarChainPlan = planSonarZoneAndChainReactions(
      item.pos,
      hazardNodes,
      SONAR_LEVEL2_RADIUS,
    );
    for (const ev of sonarChainPlan) {
      if (ev.kind === 'turret') {
        const idx = this.items.findIndex((x) => x.id === ev.id && x.kind === 'turret');
        if (idx >= 0) {
          const tItem = this.items[idx] as PlacedTurret;
          this.audio.fadeOutTurretAudio(tItem.id, 0.08);
          this.ragdoll.unregisterObstacle(tItem.id);
          this.worldGroup.remove(tItem.rig.group);
          tItem.rig.dispose();
          this.items.splice(idx, 1);
          this.detonateTurretSelfDestruct(tItem);
        }
      } else if (ev.delaySec <= 0.001) {
        const idx = this.items.findIndex(
          (x) => x.id === ev.id && (x.kind === 'mina' || x.kind === 'pulso'),
        );
        if (idx >= 0) {
          const mItem = this.items[idx];
          this.ragdoll.unregisterObstacle(mItem.id);
          this.worldGroup.remove(mItem.rig.group);
          mItem.rig.dispose();
          this.items.splice(idx, 1);
          if (mItem.kind === 'mina') {
            this.detonateMina(mItem);
          } else if (mItem.kind === 'pulso') {
            this.detonatePulso(mItem);
          }
        }
      } else if (!this.pendingChainDetonations.some((p) => p.mineId === ev.id)) {
        this.pendingChainDetonations.push({ mineId: ev.id, delay: ev.delaySec });
      }
    }

    const dx = bodyPos.x - item.pos.x;
    const dy = bodyPos.y - (item.pos.y + 0.67);
    const dz = bodyPos.z - item.pos.z;
    const dist = Math.hypot(dx, dy, dz);

    if (dist > SONAR_LEVEL3_RADIUS) {
      return;
    }

    const horizLen = Math.max(0.001, Math.hypot(dx, dz));
    const awayDir = new THREE.Vector3(dx / horizLen, 0, dz / horizLen);

    if (dist <= SONAR_LEVEL1_RADIUS) {
      // LEVEL 1 (Perto <= 11m): Serious ear trauma + strong concussion + ragdoll collapse
      if (trans > 0.16) {
        this.audio.triggerEarTrauma(1, this.elapsed, trans);
      }
      this.medical.applySonarTrauma(1, trans);
      if (trans > 0.35) {
        this.audio.playBoneBreak(null, trans * 0.9);
      }
      this.controller.addCameraShake(0.95 * trans);
      this.controller.setConfusion(5.0 * trans);
      const impulse = awayDir
        .clone()
        .multiplyScalar(15.5 * trans)
        .add(new THREE.Vector3(0, 6.2 * trans, 0));
      const ragdollDur = trans > 0.25 ? 2.8 * trans : 0;
      this.syncRagdollCollapse(impulse, ragdollDur);
    } else if (dist <= SONAR_LEVEL2_RADIUS) {
      // LEVEL 2 (Médio <= 24m): Ear ringing, dizziness, confusion + knockback
      if (trans > 0.2) {
        this.audio.triggerEarTrauma(2, this.elapsed, trans);
      }
      this.medical.applySonarTrauma(2, trans);
      this.controller.addCameraShake(0.68 * trans);
      this.controller.setConfusion(4.6 * trans);
      const impulse = awayDir
        .clone()
        .multiplyScalar(11.0 * trans)
        .add(new THREE.Vector3(0, 4.2 * trans, 0));
      this.syncRagdollCollapse(impulse, 0);
    } else {
      // LEVEL 3 (Limite <= 38m): Collapses to ground in ragdoll from heavy vibration without physical injury
      const res = this.medical.applySonarTrauma(3, trans);
      this.controller.addCameraShake(0.45 * trans);
      this.controller.setConfusion(3.8 * trans);
      const ragdollDur = res.forceCollapse && trans > 0.3 ? 2.1 * trans : 0;
      this.syncRagdollCollapse(new THREE.Vector3(0, 0, 0), ragdollDur);
    }
  }

  public update(dt: number, isInWorld: boolean): WeaponVisualState {
    this.elapsed += dt;
    const tel = this.controller.getTelemetry();

    // Update Medical Physiology & Audio/Mobility coupling
    if (isInWorld) {
      this.medical.update(dt, {
        isMoving: tel.hasMovementInput && !tel.ragdollActive,
        isSprinting: tel.isSprinting,
      });
    }
    const medAnim = this.medical.getAnimationParams();
    this.currentMedicalAnim = medAnim;
    const isDead = this.isPlayerDead();

    // Solta automaticamente qualquer item da mão amputada/inutilizável
    let inventoryChanged = false;
    if (!medAnim.canHoldLeftHand && this.leftHandItem !== null) {
      this.leftHandItem = null;
      inventoryChanged = true;
    }
    if (!medAnim.canHoldRightHand && this.rightHandItem !== null) {
      this.rightHandItem = null;
      inventoryChanged = true;
    }
    if (inventoryChanged) {
      this.syncSelectedKindFromHands();
    }
    this.emitInventoryIfChanged(inventoryChanged);

    this.audio.updateListener(this.camera);
    this.audio.update(this.elapsed, medAnim.earMuffle);
    this.audio.updateMedicalAudio(dt, {
      medicalState: this.medical.buildHudState(),
      tinnitusLevel: medAnim.tinnitusLevel,
      earMuffle: medAnim.earMuffle,
      headPain: medAnim.headPain,
      perceivedPain: medAnim.perceivedPain,
      earTrauma: medAnim.earTrauma,
      isDead,
      isInWorld,
    });
    if (!isInWorld) {
      this.audio.stopAllSonarCharges();
    }

    this.controller.setMedicalModifiers({
      speedMultiplier: medAnim.speedMultiplier,
      canJump: medAnim.canJump,
      tremor: medAnim.cameraTremor,
      dizzy: medAnim.dizzyAmount,
      isCrawling: medAnim.isCrawling,
      crawlSpeedMultiplier: medAnim.isCrawling ? medAnim.speedMultiplier / 0.35 : 1.0,
    });

    // Step unified Cannon-ES physics & sync thrown pickup positions
    this.physics.update(dt);
    for (const pickup of this.worldPickups) {
      if (pickup.physicsControlled) {
        pickup.pos.copy(pickup.rig.group.position);
      }
    }

    // Handle Q throw release
    const throwRelease = isInWorld ? this.controller.consumeThrowRelease() : null;
    if (throwRelease && !this.isPlayerDead() && !this.ragdoll.isActive() && !this.steve.isStandingUp()) {
      const throwHand = this.getThrowHand();
      this.throwHeldItem(throwHand, throwRelease);
    }

    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 1.9);
    }
    if (this.placeSwingKick > 0) {
      this.placeSwingKick = Math.max(0, this.placeSwingKick - dt * 5.2);
    }
    if (this.knifeSlashKick > 0) {
      this.knifeSlashKick = Math.max(0, this.knifeSlashKick - dt * 5.8);
    }

    // Executa reações em cadeia agendadas por disparo de Sonar
    for (let i = this.pendingChainDetonations.length - 1; i >= 0; i--) {
      const pending = this.pendingChainDetonations[i];
      pending.delay -= dt;
      if (pending.delay <= 0) {
        this.pendingChainDetonations.splice(i, 1);
        const mIdx = this.items.findIndex(
          (x) => x.id === pending.mineId && (x.kind === 'mina' || x.kind === 'pulso'),
        );
        if (mIdx >= 0) {
          const mItem = this.items[mIdx];
          this.ragdoll.unregisterObstacle(mItem.id);
          this.worldGroup.remove(mItem.rig.group);
          mItem.rig.dispose();
          this.items.splice(mIdx, 1);
          if (mItem.kind === 'mina') {
            this.detonateMina(mItem);
          } else if (mItem.kind === 'pulso') {
            this.detonatePulso(mItem);
          }
        }
      }
    }

    // Collect camera collision obstacle list
    this._obstacleTargets.length = 0;
    this._obstacleTargets.push(this.baseplateGroup);
    for (const item of this.items) {
      this._obstacleTargets.push(item.rig.group);
    }

    // Process dismemberment gore events & sync cannon-es limb collider masks
    const severedEvents = this.medical.consumeSeveredEvents();
    if (severedEvents.length > 0 && isInWorld) {
      for (const ev of severedEvents) {
        this.steve.getBodyPartWorldPosition(ev.part, this._dripPosScratch);
        const gibKind =
          ev.part === 'cabeca'
            ? 'head'
            : ev.part === 'tronco'
              ? 'torso'
              : ev.level === 'full'
                ? 'limb_full'
                : 'limb_distal';
        this.explosions.spawnBloodBurst(
          this._dripPosScratch,
          this._worldUp,
          ev.level === 'full' ? 28 : 18,
          1.35,
        );
        this.explosions.spawnSeveredLimbGib(
          this._dripPosScratch,
          new THREE.Vector3((Math.random() - 0.5) * 2.2, 1.35, (Math.random() - 0.5) * 2.2),
          gibKind,
          1.15,
        );
        // Spawn physical Cannon-ES severed voxel limb/head chunk
        if (ev.part !== 'tronco') {
          const isHead = ev.part === 'cabeca';
          const isLeg = ev.part === 'pernaEsquerda' || ev.part === 'pernaDireita';
          const profKey = isHead ? 'cabeca' : isLeg ? 'perna' : 'braco';
          const chunkGroup = new THREE.Group();
          const px = 1.8 / 32;
          const dims: [number, number, number] = isHead
            ? [8 * px, 8 * px, 8 * px]
            : [4 * px, (ev.level === 'full' ? 12 : 6) * px, 4 * px];
          const fleshGeo = new THREE.BoxGeometry(dims[0], dims[1], dims[2]);
          const fleshMat = new THREE.MeshStandardMaterial({
            color: isHead ? 0xc29377 : 0x5c2323,
            roughness: 0.9,
            metalness: 0.05,
          });
          const capGeo = new THREE.BoxGeometry(dims[0] * 0.88, 0.04, dims[2] * 0.88);
          const capMat = new THREE.MeshStandardMaterial({
            color: 0x7a1216,
            roughness: 0.86,
            metalness: 0.04,
          });
          const chunkMesh = new THREE.Mesh(fleshGeo, fleshMat);
          chunkMesh.castShadow = true;
          chunkMesh.receiveShadow = true;
          const capMesh = new THREE.Mesh(capGeo, capMat);
          capMesh.position.y = dims[1] * 0.5;
          chunkGroup.add(chunkMesh, capMesh);

          const startPos = this._dripPosScratch.clone();
          startPos.y = Math.max(0.22, startPos.y);
          const startQuat = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(Math.random() * 2, Math.random() * 2, Math.random() * 2),
          );
          const vel = new THREE.Vector3(
            (Math.random() - 0.5) * 4.5,
            2.4 + Math.random() * 2.2,
            (Math.random() - 0.5) * 4.5,
          );
          const ang = new THREE.Vector3(
            (Math.random() - 0.5) * 14,
            (Math.random() - 0.5) * 14,
            (Math.random() - 0.5) * 14,
          );
          chunkGroup.position.copy(startPos);
          chunkGroup.quaternion.copy(startQuat);
          this.worldGroup.add(chunkGroup);
          const chunkId = this.nextId++;
          this.physics.registerProp(chunkId, chunkGroup, profKey, startPos, startQuat, vel, ang, (energy, hitPos) => {
            if (energy > 2.5) {
              this.audio.manager.playImpactThud(hitPos, Math.min(0.6, energy / 25));
            }
          });
        }
        this.audio.playBoneSnap(ev.level === 'full' ? 1.0 : 0.78);
        this.audio.playPainGroan(1.0);
        this.controller.addCameraShake(ev.level === 'full' ? 0.75 : 0.48);
        this.bloodHitCounter += 1;
        this.damageFlash = 1.0;

        if (
          !ev.fromKnife &&
          (ev.part === 'pernaEsquerda' ||
            ev.part === 'pernaDireita' ||
            ev.part === 'cabeca' ||
            ev.part === 'tronco')
        ) {
          this.syncRagdollCollapse(
            new THREE.Vector3((Math.random() - 0.5) * 3.0, 2.2, (Math.random() - 0.5) * 3.0),
            2.5,
          );
        }
      }
    }
    this.ragdoll.updateLimbLossMask(medAnim.partVisuals);

    // Check High-Fall impact, rapid camera turn balance loss / neck whip, & medical collapse triggers
    if (!isInWorld && this.ragdoll.isActive()) {
      desativarRagdoll(this.playerHandle, 0, true);
      this.controller.setRagdoll(false);
    } else if (isInWorld && !this.ragdoll.isActive()) {
      const rapidTurn = this.controller.consumeRapidTurnEvent();
      const impactSpeed = this.controller.consumeHighFallImpact(this._fallVelScratch);
      if (impactSpeed >= 14.8) {
        this.medical.applyFallImpact(impactSpeed);
        this.audio.playBoneBreak(null, Math.min(1, (impactSpeed - 12) / 14));
        this.damageFlash = Math.min(1, this.damageFlash + Math.min(1, (impactSpeed - 14) / 14));
        this.audio.playPainGroan(Math.min(1, (impactSpeed - 14) / 14));
        if (impactSpeed >= 17.5) {
          this.explosions.spawnBloodBurst(
            tel.position.clone().add(new THREE.Vector3(0, 0.35, 0)),
            this._worldUp,
            12,
            Math.min(1.1, (impactSpeed - 15) / 12),
          );
          this.bloodHitCounter += 1;
        }
        const fallImpulse = new THREE.Vector3(
          this._fallVelScratch.x * 0.45,
          -Math.min(6.0, impactSpeed * 0.25),
          this._fallVelScratch.z * 0.45,
        );
        const dur = THREE.MathUtils.clamp(1.1 + (impactSpeed - 14.5) * 0.14, 1.1, 3.2);
        this.syncRagdollCollapse(fallImpulse, dur, this._fallVelScratch);
      } else if (rapidTurn && rapidTurn.lostBalance) {
        if (rapidTurn.neckInjury !== 'none') {
          this.medical.applyNeckWhipInjury(rapidTurn.neckInjury);
          this.audio.playBoneSnap(rapidTurn.neckInjury === 'break' ? 1.0 : 0.72);
          this.audio.playPainGroan(rapidTurn.neckInjury === 'break' ? 1.0 : 0.8);
          this.controller.addCameraShake(rapidTurn.neckInjury === 'break' ? 0.92 : 0.56);
          this.damageFlash = Math.min(
            1,
            this.damageFlash + (rapidTurn.neckInjury === 'break' ? 0.75 : 0.45),
          );
        }
        const dirY = Math.sin(tel.yaw);
        const dirX = Math.cos(tel.yaw);
        this.syncRagdollCollapse(
          new THREE.Vector3(dirX * 1.8, 0.5, -dirY * 1.8),
          rapidTurn.neckInjury === 'none' ? 1.85 : 2.6,
        );
      } else if (this.medical.shouldCollapseRagdoll() || this.medical.consumeStumble()) {
        // Shock > 10, pain > 99, unconsciousness, or debilitated stumble triggers ragdoll collapse!
        this.audio.playPainGroan(0.7);
        this.syncRagdollCollapse(new THREE.Vector3(0, 0.5, 0), 1.6);
      }
    }

    // Update active physics ragdoll simulation, camera tracking, and situation-based stand-up
    if (isInWorld && this.ragdoll.isActive()) {
      this.ragdoll.update(dt);
      this.ragdoll.getCameraTargets(
        this._torsoPosScratch,
        this._headPosScratch,
        this._headQuatScratch,
      );
      this.controller.applyRagdollCamera(
        dt,
        this._torsoPosScratch,
        this._headPosScratch,
        this._headQuatScratch,
        this._obstacleTargets,
      );

      // Stand up depending on situation + physiology (alive, shock < 10, pain <= 99, settled)
      const wantsStandUp = this.controller.hasStandUpInput();
      const canMedicallyStand = this.medical.canStandUpMedically();
      if (!isDead && this.ragdoll.canAutoStandUp(wantsStandUp, canMedicallyStand)) {
        const isCrawlingNow = this.medical.getAnimationParams().isCrawling;
        const standUpDur = medAnim.speedMultiplier < 0.72 ? 1.42 : 1.05;
        const landedPos = desativarRagdoll(this.playerHandle, tel.yaw, isCrawlingNow, standUpDur);
        this.controller.setRagdoll(false);
        this.controller.setStandingUp(!isCrawlingNow && this.steve.isStandingUp());
        if (landedPos) {
          this.controller.setPosition(landedPos.x, 0, landedPos.z);
        }
      }
    } else {
      this.controller.setStandingUp(this.steve.isStandingUp());
    }

    // Update ghost & dual-hand bone-socketed held items (1st & 3rd person unified)
    const ragdollActive = this.ragdoll.isActive();
    const showHandsInWorld = isInWorld && !ragdollActive && !this.steve.isStandingUp();

    for (const k of WEAPON_ORDER) {
      const g = this.ghosts[k];
      if (g) g.visible = false;
      this.handLeftModels[k].visible = false;
      this.handRightModels[k].visible = false;
    }

    const showLeft = showHandsInWorld && medAnim.canHoldLeftHand && this.leftHandItem !== null;
    const showRight = showHandsInWorld && medAnim.canHoldRightHand && this.rightHandItem !== null;

    this.handLeftGroup.visible = showLeft;
    this.handRightGroup.visible = showRight;

    const placeDip = Math.sin(this.placeSwingKick * Math.PI) * 0.14;
    const knifeKick = Math.sin(this.knifeSlashKick * Math.PI) * 0.65;

    if (showLeft && this.leftHandItem) {
      this.handLeftModels[this.leftHandItem].visible = true;
      const leftAction = this.leftHandItem === 'faca' ? knifeKick : placeDip;
      const leftRoll = this.leftHandItem === 'faca' ? -leftAction * 0.45 : 0;
      this.handLeftGroup.rotation.set(-leftAction * 0.9, leftAction * 0.45, leftRoll);
    }

    if (showRight && this.rightHandItem) {
      this.handRightModels[this.rightHandItem].visible = true;
      const rightAction = this.rightHandItem === 'faca' ? knifeKick : placeDip;
      const rightRoll = this.rightHandItem === 'faca' ? rightAction * 0.45 : 0;
      this.handRightGroup.rotation.set(-rightAction * 0.9, -rightAction * 0.45, rightRoll);
    }

    if (showHandsInWorld && this.selectedKind && PLACEABLE_KINDS.has(this.selectedKind)) {
      this.computePlacement();
      if (this.ghostVisible) {
        const ghost = this.ghosts[this.selectedKind];
        if (ghost) {
          ghost.visible = true;
          ghost.position.copy(this.ghostHitPos).addScaledVector(this.ghostHitNormal, 0.006);
          if (this.selectedKind === 'turret') {
            this.orientObjectToNormalAndForward(ghost, this.ghostHitNormal, this.ghostBarrelDir);
          } else {
            this.camera.getWorldDirection(this._camForward);
            ghost.rotation.set(0, Math.atan2(this._camForward.x, this._camForward.z), 0);
          }
        }
      }
    }

    // Collect active player targets (local + remotes)
    this._targets.length = 0;
    if (isInWorld && !isDead) {
      const localTargetPos = ragdollActive
        ? this.ragdoll.getTorsoWorldPosition(this._torsoPosScratch)
        : tel.position;
      this._targets.push({ id: 'local', position: localTargetPos.clone(), isLocal: true });
    }
    const remotes = this.getRemoteTargets();
    for (const r of remotes) {
      this._targets.push(r);
    }

    // Update placed items
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];

      if (item.kind === 'mina') {
        let stepped = false;
        for (const t of this._targets) {
          const dXZ = Math.hypot(t.position.x - item.pos.x, t.position.z - item.pos.z);
          if (dXZ <= 0.56 && t.position.y <= item.pos.y + 0.45) {
            stepped = true;
            break;
          }
        }

        if (item.state === 'idle' && stepped) {
          item.state = 'pressed';
          item.rig.buttonMesh.position.y = item.rig.baseButtonY - 0.028;
          this.audio.playClick(true);
          this.audio.manager.playMinePress(item.pos);
        } else if (item.state === 'pressed' && !stepped) {
          // Foot lifted off the mine -> 1.0s fuse delay!
          item.state = 'armed';
          item.fuseTimer = 1.0;
          item.beepStep = 0;
          item.rig.buttonMesh.position.y = item.rig.baseButtonY - 0.008;
          this.audio.playClick(false);
          this.audio.playArmedBeep(960);
          this.audio.manager.playMineBeep(item.pos);
        } else if (item.state === 'armed') {
          item.fuseTimer -= dt;
          if (item.beepStep === 0 && item.fuseTimer <= 0.65) {
            item.beepStep = 1;
            this.audio.playArmedBeep(1080);
            this.audio.manager.playMineBeep(item.pos);
          } else if (item.beepStep === 1 && item.fuseTimer <= 0.30) {
            item.beepStep = 2;
            this.audio.playArmedBeep(1240);
            this.audio.manager.playMineBeep(item.pos);
          }
          if (item.fuseTimer <= 0) {
            this.ragdoll.unregisterObstacle(item.id);
            this.worldGroup.remove(item.rig.group);
            item.rig.dispose();
            this.items.splice(i, 1);
            this.detonateMina(item);
          }
        }
      } else if (item.kind === 'pulso') {
        let stepped = false;
        for (const t of this._targets) {
          const dXZ = Math.hypot(t.position.x - item.pos.x, t.position.z - item.pos.z);
          if (dXZ <= 0.62 && t.position.y <= item.pos.y + 0.46) {
            stepped = true;
            break;
          }
        }

        if (item.state === 'idle' && stepped) {
          item.state = 'pressed';
          item.chargeTimer = 0.42;
          item.rig.coreMesh.position.y = item.rig.baseCoreY - 0.025;
          item.rig.coreMat.emissiveIntensity = 2.6;
          this.audio.manager.playPulseBeep(item.pos);
        } else if (item.state === 'pressed') {
          item.chargeTimer -= dt;
          if (!stepped) {
            item.state = 'charging';
            item.chargeTimer = Math.min(item.chargeTimer, 0.22);
            item.rig.coreMesh.position.y = item.rig.baseCoreY;
          } else if (item.chargeTimer <= 0) {
            this.ragdoll.unregisterObstacle(item.id);
            this.worldGroup.remove(item.rig.group);
            item.rig.dispose();
            this.items.splice(i, 1);
            this.detonatePulso(item);
          }
        } else if (item.state === 'charging') {
          item.chargeTimer -= dt;
          item.rig.coreMat.emissiveIntensity = 3.2 + Math.sin(this.elapsed * 32) * 1.1;
          if (item.chargeTimer <= 0) {
            this.ragdoll.unregisterObstacle(item.id);
            this.worldGroup.remove(item.rig.group);
            item.rig.dispose();
            this.items.splice(i, 1);
            this.detonatePulso(item);
          }
        }
      } else if (item.kind === 'turret') {
        if (item.recoilOffset > 0) {
          item.recoilOffset = Math.max(0, item.recoilOffset - dt * 1.4);
          item.rig.barrelGroup.position.z = 0.30 - item.recoilOffset;
        }

        if (item.selfDestructing) {
          item.selfDestructTimer -= dt;
          if (item.selfDestructTimer <= 0) {
            this.ragdoll.unregisterObstacle(item.id);
            this.worldGroup.remove(item.rig.group);
            item.rig.dispose();
            this.items.splice(i, 1);
            this.detonateTurretSelfDestruct(item);
          }
          continue;
        }

        // Compute world muzzle position & laser tripwire range against map/placed obstacles
        item.rig.muzzlePoint.getWorldPosition(this._tmpPos);
        this.raycaster.set(this._tmpPos, item.barrelDir);
        this.raycaster.near = 0.05;
        this.raycaster.far = 28.0;
        const laserOccTargets: THREE.Object3D[] = [this.baseplateGroup];
        for (const other of this.items) {
          if (other.id !== item.id) {
            laserOccTargets.push(other.rig.group);
          }
        }
        const laserWallHits = this.raycaster.intersectObjects(laserOccTargets, true);
        this.raycaster.near = 0;
        item.laserRange = laserWallHits.length > 0 ? Math.min(28.0, laserWallHits[0].distance) : 28.0;
        if (item.rig.laserMesh) {
          item.rig.laserMesh.scale.z = item.laserRange;
        }

        if (item.laserState === 'watching') {
          if (item.rig.laserMat) item.rig.laserMat.opacity = 0.065;
          item.rig.ledMat.color.setHex(0xff7b1a);
          item.rig.ledMat.emissive.setHex(0xff5a00);
          item.rig.ledMat.emissiveIntensity = 1.25;

          let tripped = false;
          for (const t of this._targets) {
            const feetY =
              t.isLocal && ragdollActive ? Math.max(0, t.position.y - 0.5) : t.position.y;
            const trip = intersectTurretLaserWithTarget(
              this._tmpPos,
              item.barrelDir,
              item.laserRange,
              {
                feetPos: { x: t.position.x, y: feetY, z: t.position.z },
                radius: 0.42,
                height: t.isLocal && ragdollActive ? 0.85 : 1.78,
              },
            );
            if (trip) {
              tripped = true;
              break;
            }
          }

          if (tripped && item.audioPhase === 'idle') {
            item.laserState = 'alerted';
            item.alertTimer = 0.24;
            this.audio.playArmedBeep(1680);
            item.rig.ledMat.color.setHex(0xff1a00);
            item.rig.ledMat.emissive.setHex(0xff1000);
            item.rig.ledMat.emissiveIntensity = 4.6;
            if (item.rig.laserMat) item.rig.laserMat.opacity = 0.24;
          }
        } else if (item.laserState === 'alerted') {
          item.alertTimer -= dt;
          item.rig.ledMat.emissiveIntensity = 3.5 + Math.sin(this.elapsed * 44) * 1.4;
          if (item.alertTimer <= 0) {
            item.audioPhase = transitionTurretAudioPhase(item.audioPhase, 'fire');
            const muzzlePos = new THREE.Vector3();
            item.rig.muzzlePoint.getWorldPosition(muzzlePos);
            this.fireTurretShot(item);
            item.laserState = 'cooldown';
            item.cooldownTimer = 1.15;

            const turretId = item.id;
            this.audio.playTurretShotAudio(turretId, muzzlePos, () => {
              const alive = this.items.find(
                (x): x is PlacedTurret => x.id === turretId && x.kind === 'turret' && !x.selfDestructing,
              );
              if (!alive) return;
              alive.audioPhase = transitionTurretAudioPhase(alive.audioPhase, 'shot_ended');
              const reloadPos = new THREE.Vector3();
              alive.rig.muzzlePoint.getWorldPosition(reloadPos);
              this.audio.playTurretReloadAudio(turretId, reloadPos, () => {
                const stillAlive = this.items.find(
                  (x): x is PlacedTurret => x.id === turretId && x.kind === 'turret' && !x.selfDestructing,
                );
                if (!stillAlive) return;
                stillAlive.audioPhase = transitionTurretAudioPhase(stillAlive.audioPhase, 'reload_ended');
              });
            });
          }
        } else {
          item.cooldownTimer -= dt;
          if (item.rig.laserMat) item.rig.laserMat.opacity = 0.025;
          item.rig.ledMat.emissiveIntensity = 0.55;
          if (item.cooldownTimer <= 0 && item.audioPhase === 'idle') {
            item.laserState = 'watching';
          }
        }
      } else if (item.kind === 'sonar') {
        if (item.cooldownTimer > 0) {
          item.cooldownTimer = Math.max(0, item.cooldownTimer - dt);
        }

        // Long-range detection at Level 2 (<= 24.0m) or closer
        let closestTarget: WeaponTargetEntity | null = null;
        let closestDist = SONAR_LEVEL2_RADIUS;
        for (const t of this._targets) {
          const dx = t.position.x - item.pos.x;
          const dy = t.position.y + 0.9 - (item.pos.y + 0.67);
          const dz = t.position.z - item.pos.z;
          const d = Math.hypot(dx, dy, dz);
          if (d <= closestDist) {
            closestDist = d;
            closestTarget = t;
          }
        }

        if (closestTarget) {
          item.isDetecting = true;
          const dx = closestTarget.position.x - item.pos.x;
          const dy = closestTarget.position.y + 1.05 - (item.pos.y + 0.67);
          const dz = closestTarget.position.z - item.pos.z;
          const horiz = Math.max(0.001, Math.hypot(dx, dz));

          const targetYaw = Math.atan2(dx, dz);
          const targetPitch = -Math.atan2(dy, horiz);

          const yawDiff = Math.atan2(
            Math.sin(targetYaw - item.currentYaw),
            Math.cos(targetYaw - item.currentYaw),
          );
          item.currentYaw += yawDiff * (1 - Math.exp(-9.5 * dt));
          item.currentPitch = THREE.MathUtils.damp(
            item.currentPitch,
            THREE.MathUtils.clamp(targetPitch, -0.65, 0.55),
            9.5,
            dt,
          );

          item.rig.yawGroup.rotation.y = item.currentYaw;
          item.rig.pitchGroup.rotation.x = item.currentPitch;

          if (item.cooldownTimer <= 0) {
            // Play full-length Sound Cannon charge build-up (juliush MP3 = 3.03s) before firing
            item.rig.emitterPoint.getWorldPosition(this._sonarEmitterPos);
            const bodyPos = this.getLocalBodyPos(this._sonarTargetPos);
            const occ = this.computeSonarOcclusion(this._sonarEmitterPos, bodyPos, item.id);
            const atten = this.getDistAttenuation(this._sonarEmitterPos);
            this.audio.updateSonarCharge(item.id, atten * (0.28 + 0.72 * occ.transmission));

            item.chargeTimer += dt;
            if (item.chargeTimer >= SONAR_CHARGE_DURATION) {
              item.chargeTimer = 0;
              item.warningStep = 0;
              item.cooldownTimer = 3.2;
              this.fireSonarBlast(item);
            }
          } else {
            this.audio.stopSonarCharge(item.id);
          }
        } else {
          // Not detected -> stop tracking, silence build-up, & reset charge
          item.isDetecting = false;
          item.chargeTimer = 0;
          item.warningStep = 0;
          this.audio.stopSonarCharge(item.id);
        }
      }
    }

    // Update flying Turret projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      p.prevPos.copy(p.pos);
      p.pos.addScaledVector(p.dir, p.speed * dt);
      p.mesh.position.copy(p.pos);

      const tail = this._tmpPos.copy(p.pos).addScaledVector(p.dir, -1.6);
      const posAttr = p.tracerGeo.getAttribute('position') as THREE.BufferAttribute;
      posAttr.setXYZ(0, tail.x, tail.y, tail.z);
      posAttr.setXYZ(1, p.pos.x, p.pos.y, p.pos.z);
      posAttr.needsUpdate = true;

      let hit = false;
      for (let ii = this.items.length - 1; ii >= 0; ii--) {
        const placed = this.items[ii];
        if (p.pos.distanceTo(placed.pos) <= 0.85) {
          hit = true;
          this.explosions.spawnImpactSparks(p.pos, p.dir.clone().negate());
          this.worldGroup.remove(p.mesh);
          this.worldGroup.remove(p.tracerLine);
          p.dispose();
          this.projectiles.splice(i, 1);

          this.ragdoll.unregisterObstacle(placed.id);
          this.worldGroup.remove(placed.rig.group);
          placed.rig.dispose();
          this.items.splice(ii, 1);

          if (placed.kind === 'sonar') {
            this.detonateSonar(placed);
          } else if (placed.kind === 'mina') {
            this.detonateMina(placed);
          } else if (placed.kind === 'pulso') {
            this.detonatePulso(placed);
          } else if (placed.kind === 'turret') {
            this.detonateTurretSelfDestruct(placed);
          }
          break;
        }
      }
      if (hit) continue;

      const stepDist = p.speed * dt;
      for (const t of this._targets) {
        const cx = t.position.x;
        const cz = t.position.z;
        const baseY = t.isLocal && ragdollActive ? Math.max(0, t.position.y - 0.5) : t.position.y;
        const sweptHit = intersectTurretLaserWithTarget(
          p.prevPos,
          p.dir,
          stepDist,
          {
            feetPos: { x: cx, y: baseY, z: cz },
            radius: 0.62,
            height: t.isLocal && ragdollActive ? 0.95 : 1.85,
          },
        );
        if (sweptHit) {
          p.pos.set(sweptHit.hitPoint.x, sweptHit.hitPoint.y, sweptHit.hitPoint.z);
          this.explosions.spawnImpactSparks(p.pos, p.dir.clone().negate());
          if (t.isLocal) {
            // Localized body part hit calculation (legs, trunk, arms, or head)
            const relY = sweptHit.relativeY;
            const rightX = Math.cos(tel.yaw);
            const rightZ = -Math.sin(tel.yaw);
            const lateralDot = (p.pos.x - cx) * rightX + (p.pos.z - cz) * rightZ;

            let hitPart: BodyPartId = 'tronco';
            if (relY >= 1.36) {
              hitPart = 'cabeca';
            } else if (relY >= 0.78) {
              if (lateralDot > 0.22) hitPart = 'bracoDireito';
              else if (lateralDot < -0.22) hitPart = 'bracoEsquerdo';
              else hitPart = 'tronco';
            } else {
              hitPart = lateralDot >= 0 ? 'pernaDireita' : 'pernaEsquerda';
            }

            const bulletReport = this.medical.applyHitToPart(hitPart, 42, 'turret', {
              sharp: 0.96,
              blunt: 0.85,
              concussive: hitPart === 'cabeca' ? 0.72 : 0.15,
            });
            if (
              bulletReport.newConditions.some(
                (c) => c === 'fratura' || c === 'fratura_exposta' || c === 'deslocamento',
              )
            ) {
              this.audio.playBoneBreak(null, 0.85);
            }
            if (Math.random() < 0.60) {
              this.medical.applyLodgedBullet(hitPart, 72);
            }
            this.explosions.spawnBloodBurst(p.pos, p.dir.clone(), 24, 1.3);
            this.explosions.spawnBloodBurst(p.pos, p.dir.clone().negate(), 12, 0.95);
            this.bloodHitCounter += 1;
            this.damageFlash = Math.min(1, this.damageFlash + 0.75);
            this.audio.playPainGroan(0.85);
            this.controller.addCameraShake(0.62);
            const hitImpulse = p.dir.clone().multiplyScalar(15.5).add(new THREE.Vector3(0, 3.6, 0));
            this.syncRagdollCollapse(hitImpulse, 0);
          }
          hit = true;
          break;
        }
      }

      // Check floor (inside baseplate footprint) or out-of-bounds
      const insideBaseplate =
        Math.abs(p.pos.x) <= this.boundHalfSize && Math.abs(p.pos.z) <= this.boundHalfSize;
      if (
        !hit &&
        ((insideBaseplate && p.pos.y <= 0.04 && p.prevPos.y >= 0.0) ||
          Math.abs(p.pos.x) > this.boundHalfSize + 18 ||
          Math.abs(p.pos.z) > this.boundHalfSize + 18)
      ) {
        if (insideBaseplate && p.pos.y <= 0.04) {
          p.pos.y = 0.04;
          this.explosions.spawnImpactSparks(p.pos, this._worldUp);
        }
        hit = true;
      }

      if (hit || p.age >= p.maxAge) {
        this.worldGroup.remove(p.mesh);
        this.worldGroup.remove(p.tracerLine);
        p.dispose();
        this.projectiles.splice(i, 1);
      }
    }

    // Active per-limb 3D blood drips when bleeding
    if (isInWorld && !isDead) {
      const bleedParts: BodyPartId[] = [
        'cabeca',
        'tronco',
        'bracoDireito',
        'bracoEsquerdo',
        'pernaDireita',
        'pernaEsquerda',
      ];
      for (const bpId of bleedParts) {
        const bleedLevel = medAnim.partVisuals[bpId].bleed;
        if (bleedLevel > 0.04) {
          this.bleedDripTimers[bpId] += dt;
          const dripInterval = THREE.MathUtils.lerp(1.45, 0.24, Math.min(1, bleedLevel));
          if (this.bleedDripTimers[bpId] >= dripInterval) {
            this.bleedDripTimers[bpId] = 0;
            this.steve.getBodyPartWorldPosition(bpId, this._dripPosScratch);
            this.explosions.spawnBloodDrip(this._dripPosScratch, bleedLevel);
          }
        } else {
          this.bleedDripTimers[bpId] = 0;
        }
      }
    }

    this.explosions.update(dt);

    const throwHand = this.getThrowHand();
    const throwCharge =
      isInWorld &&
      !ragdollActive &&
      !this.steve.isStandingUp() &&
      ((throwHand === 'left' && this.leftHandItem !== null) ||
        (throwHand === 'right' && this.rightHandItem !== null))
        ? this.controller.getThrowCharge()
        : 0;

    return {
      damageFlash: Math.max(this.damageFlash, medAnim.redFlashVignette * 0.85),
      darknessVignette: medAnim.darknessVignette,
      confusionBlur: Math.max(tel.confusionAmount, medAnim.blurAmount),
      bloodHitCounter: this.bloodHitCounter,
      isDead,
      ragdollActive: this.ragdoll.isActive(),
      medicalAnim: medAnim,
      throwCharge,
      throwHand,
      hasLeftItem: showLeft,
      hasRightItem: showRight,
    };
  }

  public dispose(): void {
    this.ragdoll.dispose();
    this.physics.dispose();
    this.clearPlacedItems();
    for (const pickup of this.worldPickups) {
      this.worldGroup.remove(pickup.rig.group);
      pickup.rig.dispose();
    }
    this.worldPickups.length = 0;
    this.scene.remove(this.worldGroup);
    this.steve.leftHandSocket.remove(this.handLeftGroup);
    this.steve.rightHandSocket.remove(this.handRightGroup);
    for (const k of WEAPON_ORDER) {
      const g = this.ghosts[k];
      if (g) this.scene.remove(g);
    }
    this.ghostDisposers.forEach((d) => d());
    this.viewDisposers.forEach((d) => d());
    this.explosions.dispose();
    this.audio.dispose();
    this.textures.dispose();
  }
}
