import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import {
  createEmptyRagdollBonePoseMap,
  RagdollBoneName,
  RagdollBonePoseMap,
  SteveModelRig,
} from './steveModel';
import { BodyPartId, PartGoreVisual } from './medicalSystem';
import { computeEffectiveFallImpactSpeed } from './fallDamageMath';

const PX = 1.8 / 32; // 0.05625m per Minecraft pixel
export const WORLD_GROUP = 1;
export const RAGDOLL_GROUP = 2;
export const PROP_GROUP = 4;

export interface RagdollPlayerHandle {
  ragdoll: RagdollSystem;
}

export interface RagdollActivateOptions {
  isFatal?: boolean;
  initialVelocity?: THREE.Vector3;
}

interface BoneSpec {
  name: RagdollBoneName;
  halfExtents: [number, number, number];
  mass: number;
}

const BONE_SPECS: BoneSpec[] = [
  { name: 'torso', halfExtents: [4 * PX, 6 * PX, 2 * PX], mass: 32 },
  { name: 'head', halfExtents: [4 * PX, 4 * PX, 4 * PX], mass: 7 },
  { name: 'rightUpperArm', halfExtents: [2 * PX, 3 * PX, 2 * PX], mass: 4.5 },
  { name: 'rightForearm', halfExtents: [2 * PX, 3 * PX, 2 * PX], mass: 3.5 },
  { name: 'leftUpperArm', halfExtents: [2 * PX, 3 * PX, 2 * PX], mass: 4.5 },
  { name: 'leftForearm', halfExtents: [2 * PX, 3 * PX, 2 * PX], mass: 3.5 },
  { name: 'rightThigh', halfExtents: [2 * PX, 3 * PX, 2 * PX], mass: 9 },
  { name: 'rightShin', halfExtents: [2 * PX, 3 * PX, 2 * PX], mass: 6.5 },
  { name: 'leftThigh', halfExtents: [2 * PX, 3 * PX, 2 * PX], mass: 9 },
  { name: 'leftShin', halfExtents: [2 * PX, 3 * PX, 2 * PX], mass: 6.5 },
];

export class RagdollSystem {
  private readonly steve: SteveModelRig;
  private readonly boundHalfSize: number;
  private readonly world: CANNON.World;
  private readonly worldMaterial: CANNON.Material;
  private readonly bodyMaterial: CANNON.Material;
  private readonly bones = new Map<RagdollBoneName, CANNON.Body>();
  private readonly constraints: CANNON.Constraint[] = [];
  private readonly obstacles = new Map<number, CANNON.Body>();

  private active = false;
  private fatal = false;
  private activeTime = 0;
  private minDuration = 2.0;

  private onBoneImpact: ((part: BodyPartId, impactSpeed: number) => void) | null = null;
  private onFallImpact: ((impactSpeed: number, landingPos: THREE.Vector3) => void) | null = null;
  private readonly lastBoneImpactTime = new Map<BodyPartId, number>();
  private maxAirborneY = 0;
  private peakDownwardSpeed = 0;
  private airborneFlight = false;

  private readonly poseReadScratch: RagdollBonePoseMap = createEmptyRagdollBonePoseMap();
  private readonly poseWriteScratch: RagdollBonePoseMap = createEmptyRagdollBonePoseMap();

  private readonly smoothedTorsoPos = new THREE.Vector3();
  private readonly smoothedHeadPos = new THREE.Vector3();
  private readonly smoothedHeadQuat = new THREE.Quaternion();
  private cameraTrackedInit = false;

  // Scratch math (zero GC)
  private readonly _qParentInv = new THREE.Quaternion();
  private readonly _qChild = new THREE.Quaternion();
  private readonly _qRel = new THREE.Quaternion();
  private readonly _eulRel = new THREE.Euler(0, 0, 0, 'XYZ');
  private readonly _vTmp = new THREE.Vector3();
  private readonly _axisLocal = new THREE.Vector3();
  private readonly _angVelParent = new THREE.Vector3();
  private readonly _angVelChild = new THREE.Vector3();
  private readonly _angVelRel = new THREE.Vector3();

  constructor(steve: SteveModelRig, boundHalfSize: number) {
    this.steve = steve;
    this.boundHalfSize = boundHalfSize;

    this.world = new CANNON.World();
    this.world.gravity.set(0, -30, 0);
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    const solver = new CANNON.GSSolver();
    solver.iterations = 28;
    solver.tolerance = 0.001;
    this.world.solver = solver;
    this.world.allowSleep = false;

    this.worldMaterial = new CANNON.Material('world');
    this.bodyMaterial = new CANNON.Material('ragdollBody');
    const contactMat = new CANNON.ContactMaterial(this.worldMaterial, this.bodyMaterial, {
      friction: 0.72,
      restitution: 0.14,
      contactEquationStiffness: 1e7,
      contactEquationRelaxation: 3,
    });
    this.world.addContactMaterial(contactMat);

    // 1. Static Ground Plane (y = 0)
    const groundBody = new CANNON.Body({
      mass: 0,
      material: this.worldMaterial,
      collisionFilterGroup: WORLD_GROUP,
      collisionFilterMask: RAGDOLL_GROUP,
    });
    groundBody.addShape(new CANNON.Plane());
    groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(groundBody);

    // 2. Perimeter boundary walls (±boundHalfSize)
    const wallSpecs: Array<{ pos: [number, number, number]; euler: [number, number, number] }> = [
      { pos: [0, 0, -boundHalfSize], euler: [0, 0, 0] },
      { pos: [0, 0, boundHalfSize], euler: [0, Math.PI, 0] },
      { pos: [-boundHalfSize, 0, 0], euler: [0, Math.PI / 2, 0] },
      { pos: [boundHalfSize, 0, 0], euler: [0, -Math.PI / 2, 0] },
    ];
    for (const ws of wallSpecs) {
      const wall = new CANNON.Body({
        mass: 0,
        material: this.worldMaterial,
        collisionFilterGroup: WORLD_GROUP,
        collisionFilterMask: RAGDOLL_GROUP,
      });
      wall.addShape(new CANNON.Plane());
      wall.position.set(ws.pos[0], ws.pos[1], ws.pos[2]);
      wall.quaternion.setFromEuler(ws.euler[0], ws.euler[1], ws.euler[2]);
      this.world.addBody(wall);
    }

    // 3. Create the 10 rigid bodies (disabled until ragdoll activates)
    const mapBoneToBodyPart = (name: RagdollBoneName): BodyPartId => {
      switch (name) {
        case 'head':
          return 'cabeca';
        case 'torso':
          return 'tronco';
        case 'leftUpperArm':
        case 'leftForearm':
          return 'bracoEsquerdo';
        case 'rightUpperArm':
        case 'rightForearm':
          return 'bracoDireito';
        case 'leftThigh':
        case 'leftShin':
          return 'pernaEsquerda';
        case 'rightThigh':
        case 'rightShin':
          return 'pernaDireita';
      }
    };

    for (const spec of BONE_SPECS) {
      const body = new CANNON.Body({
        mass: spec.mass,
        material: this.bodyMaterial,
        collisionFilterGroup: RAGDOLL_GROUP,
        collisionFilterMask: WORLD_GROUP,
        linearDamping: 0.24,
        angularDamping: 0.52,
      });
      body.addShape(
        new CANNON.Box(new CANNON.Vec3(spec.halfExtents[0], spec.halfExtents[1], spec.halfExtents[2])),
      );
      body.sleep();

      const partId = mapBoneToBodyPart(spec.name);
      body.addEventListener(
        'collide',
        (evt: { body: CANNON.Body; contact: CANNON.ContactEquation }) => {
          if (!this.active || !this.onBoneImpact || this.activeTime < 0.06) return;
          if (!evt.body || evt.body.mass !== 0) return;
          const impactSpeed = Math.abs(evt.contact.getImpactVelocityAlongNormal());
          if (impactSpeed < 6.8) return;
          const lastT = this.lastBoneImpactTime.get(partId) ?? -10;
          if (this.activeTime - lastT < 0.18) return;
          this.lastBoneImpactTime.set(partId, this.activeTime);
          this.onBoneImpact(partId, impactSpeed);
        },
      );

      this.bones.set(spec.name, body);
    }

    // 4. Articulated Joints: Spherical (ConeTwist) for Neck, Shoulders, Hips; Hinge for Elbows & Knees
    const torso = this.bones.get('torso')!;
    const head = this.bones.get('head')!;
    const rUpArm = this.bones.get('rightUpperArm')!;
    const rFore = this.bones.get('rightForearm')!;
    const lUpArm = this.bones.get('leftUpperArm')!;
    const lFore = this.bones.get('leftForearm')!;
    const rThigh = this.bones.get('rightThigh')!;
    const rShin = this.bones.get('rightShin')!;
    const lThigh = this.bones.get('leftThigh')!;
    const lShin = this.bones.get('leftShin')!;

    // Neck (Spherical with realistic limits)
    this.constraints.push(
      new CANNON.ConeTwistConstraint(torso, head, {
        pivotA: new CANNON.Vec3(0, 6 * PX, 0),
        pivotB: new CANNON.Vec3(0, -4 * PX, 0),
        axisA: CANNON.Vec3.UNIT_Y,
        axisB: CANNON.Vec3.UNIT_Y,
        angle: 0.65,
        twistAngle: 0.55,
        maxForce: 1e6,
      }),
    );

    // Shoulders (Spherical)
    const armX = (this.steve.isSlimArms() ? 5.53 : 6.03) * PX;
    const shoulderAxisR = new CANNON.Vec3(0.35, -1, 0).unit();
    const shoulderAxisL = new CANNON.Vec3(-0.35, -1, 0).unit();
    const downAxis = new CANNON.Vec3(0, -1, 0);

    this.constraints.push(
      new CANNON.ConeTwistConstraint(torso, rUpArm, {
        pivotA: new CANNON.Vec3(armX, 4 * PX, 0),
        pivotB: new CANNON.Vec3(0, 3 * PX, 0),
        axisA: shoulderAxisR,
        axisB: downAxis,
        angle: 1.48,
        twistAngle: 0.85,
        maxForce: 1e6,
      }),
      new CANNON.ConeTwistConstraint(torso, lUpArm, {
        pivotA: new CANNON.Vec3(-armX, 4 * PX, 0),
        pivotB: new CANNON.Vec3(0, 3 * PX, 0),
        axisA: shoulderAxisL,
        axisB: downAxis,
        angle: 1.48,
        twistAngle: 0.85,
        maxForce: 1e6,
      }),
    );

    // Hips (Spherical)
    this.constraints.push(
      new CANNON.ConeTwistConstraint(torso, rThigh, {
        pivotA: new CANNON.Vec3(2.02 * PX, -6 * PX, 0),
        pivotB: new CANNON.Vec3(0, 3 * PX, 0),
        axisA: downAxis,
        axisB: downAxis,
        angle: 1.15,
        twistAngle: 0.52,
        maxForce: 1e6,
      }),
      new CANNON.ConeTwistConstraint(torso, lThigh, {
        pivotA: new CANNON.Vec3(-2.02 * PX, -6 * PX, 0),
        pivotB: new CANNON.Vec3(0, 3 * PX, 0),
        axisA: downAxis,
        axisB: downAxis,
        angle: 1.15,
        twistAngle: 0.52,
        maxForce: 1e6,
      }),
    );

    // Elbows & Knees (Hinges around X axis)
    this.constraints.push(
      new CANNON.HingeConstraint(rUpArm, rFore, {
        pivotA: new CANNON.Vec3(0, -3 * PX, 0),
        pivotB: new CANNON.Vec3(0, 3 * PX, 0),
        axisA: CANNON.Vec3.UNIT_X,
        axisB: CANNON.Vec3.UNIT_X,
        maxForce: 1e6,
      }),
      new CANNON.HingeConstraint(lUpArm, lFore, {
        pivotA: new CANNON.Vec3(0, -3 * PX, 0),
        pivotB: new CANNON.Vec3(0, 3 * PX, 0),
        axisA: CANNON.Vec3.UNIT_X,
        axisB: CANNON.Vec3.UNIT_X,
        maxForce: 1e6,
      }),
      new CANNON.HingeConstraint(rThigh, rShin, {
        pivotA: new CANNON.Vec3(0, -3 * PX, 0),
        pivotB: new CANNON.Vec3(0, 3 * PX, 0),
        axisA: CANNON.Vec3.UNIT_X,
        axisB: CANNON.Vec3.UNIT_X,
        maxForce: 1e6,
      }),
      new CANNON.HingeConstraint(lThigh, lShin, {
        pivotA: new CANNON.Vec3(0, -3 * PX, 0),
        pivotB: new CANNON.Vec3(0, 3 * PX, 0),
        axisA: CANNON.Vec3.UNIT_X,
        axisB: CANNON.Vec3.UNIT_X,
        maxForce: 1e6,
      }),
    );
  }

  public registerObstacle(
    id: number,
    pos: THREE.Vector3,
    halfExtents: [number, number, number],
    quat?: THREE.Quaternion,
  ): void {
    this.unregisterObstacle(id);
    const body = new CANNON.Body({
      mass: 0,
      material: this.worldMaterial,
      collisionFilterGroup: WORLD_GROUP,
      collisionFilterMask: RAGDOLL_GROUP,
    });
    body.addShape(new CANNON.Box(new CANNON.Vec3(halfExtents[0], halfExtents[1], halfExtents[2])));
    body.position.set(pos.x, pos.y, pos.z);
    if (quat) {
      body.quaternion.set(quat.x, quat.y, quat.z, quat.w);
    }
    this.world.addBody(body);
    this.obstacles.set(id, body);
  }

  public unregisterObstacle(id: number): void {
    const existing = this.obstacles.get(id);
    if (existing) {
      this.world.removeBody(existing);
      this.obstacles.delete(id);
    }
  }

  public clearObstacles(): void {
    for (const b of this.obstacles.values()) {
      this.world.removeBody(b);
    }
    this.obstacles.clear();
  }

  public isActive(): boolean {
    return this.active;
  }

  public isFatal(): boolean {
    return this.fatal;
  }

  public setOnBoneImpact(cb: ((part: BodyPartId, impactSpeed: number) => void) | null): void {
    this.onBoneImpact = cb;
  }

  public setOnFallImpact(
    cb: ((impactSpeed: number, landingPos: THREE.Vector3) => void) | null,
  ): void {
    this.onFallImpact = cb;
  }

  public getActiveTime(): number {
    return this.activeTime;
  }

  public updateLimbLossMask(partVisuals: Record<BodyPartId, PartGoreVisual>): void {
    const trunkLost = partVisuals.tronco.limbLoss !== 'none';
    const isSevered = (name: RagdollBoneName): boolean => {
      switch (name) {
        case 'head':
          return trunkLost || partVisuals.cabeca.limbLoss !== 'none';
        case 'torso':
          return false;
        case 'rightUpperArm':
          return trunkLost || partVisuals.bracoDireito.limbLoss === 'full';
        case 'rightForearm':
          return trunkLost || partVisuals.bracoDireito.limbLoss !== 'none';
        case 'leftUpperArm':
          return trunkLost || partVisuals.bracoEsquerdo.limbLoss === 'full';
        case 'leftForearm':
          return trunkLost || partVisuals.bracoEsquerdo.limbLoss !== 'none';
        case 'rightThigh':
          return partVisuals.pernaDireita.limbLoss === 'full';
        case 'rightShin':
          return partVisuals.pernaDireita.limbLoss !== 'none';
        case 'leftThigh':
          return partVisuals.pernaEsquerda.limbLoss === 'full';
        case 'leftShin':
          return partVisuals.pernaEsquerda.limbLoss !== 'none';
      }
    };
    for (const spec of BONE_SPECS) {
      const body = this.bones.get(spec.name);
      if (body) {
        body.collisionFilterMask = isSevered(spec.name) ? 0 : WORLD_GROUP;
      }
    }
  }

  public getTorsoWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    const torso = this.bones.get('torso')!;
    return out.set(torso.position.x, torso.position.y, torso.position.z);
  }

  public getHeadWorldPose(outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
    const head = this.bones.get('head')!;
    outPos.set(head.position.x, head.position.y, head.position.z);
    outQuat.set(head.quaternion.x, head.quaternion.y, head.quaternion.z, head.quaternion.w);
  }

  public getCameraTargets(
    outTorsoPos: THREE.Vector3,
    outHeadPos: THREE.Vector3,
    outHeadQuat: THREE.Quaternion,
  ): void {
    outTorsoPos.copy(this.smoothedTorsoPos);
    outHeadPos.copy(this.smoothedHeadPos);
    outHeadQuat.copy(this.smoothedHeadQuat);
  }

  /**
   * Activates real physical ragdoll:
   * Copies exact current pose + velocity of every bone into Cannon-ES rigid bodies,
   * then applies the directional impulse.
   */
  public ativarRagdoll(
    impulso: THREE.Vector3,
    duracao: number,
    options?: RagdollActivateOptions,
  ): void {
    if (options?.isFatal) {
      this.fatal = true;
    }
    this.minDuration = Math.max(this.active ? this.minDuration - this.activeTime : 0, duracao);

    if (!this.active) {
      this.active = true;
      this.activeTime = 0;
      this.cameraTrackedInit = false;

      // Capture exact current world transforms from animated Steve rig (even if mid-stand-up!)
      this.steve.cancelStandUpAnimation();
      this.steve.getRagdollBoneWorldPoses(this.poseReadScratch);

      const baseVel = options?.initialVelocity;
      for (const spec of BONE_SPECS) {
        const body = this.bones.get(spec.name)!;
        const pose = this.poseReadScratch[spec.name];
        body.position.set(pose.pos.x, Math.max(0.14, pose.pos.y), pose.pos.z);
        body.quaternion.set(pose.quat.x, pose.quat.y, pose.quat.z, pose.quat.w);
        if (baseVel) {
          body.velocity.set(baseVel.x, baseVel.y, baseVel.z);
        } else {
          body.velocity.set(0, 0, 0);
        }
        body.angularVelocity.set(
          (Math.random() - 0.5) * 1.2,
          (Math.random() - 0.5) * 1.2,
          (Math.random() - 0.5) * 1.2,
        );
        body.wakeUp();
        this.world.addBody(body);
      }

      for (const c of this.constraints) {
        this.world.addConstraint(c);
      }

      const torso = this.bones.get('torso')!;
      const head = this.bones.get('head')!;
      this.maxAirborneY = torso.position.y;
      this.peakDownwardSpeed = 0;
      this.airborneFlight = false;
      this.smoothedTorsoPos.set(torso.position.x, torso.position.y, torso.position.z);
      this.smoothedHeadPos.set(head.position.x, head.position.y, head.position.z);
      this.smoothedHeadQuat.set(head.quaternion.x, head.quaternion.y, head.quaternion.z, head.quaternion.w);
      this.cameraTrackedInit = true;
    }

    // Apply impulse across torso & limbs so reaction feels heavy and organic
    const impLen = impulso.length();
    if (impLen > 0.001) {
      for (const spec of BONE_SPECS) {
        const body = this.bones.get(spec.name)!;
        const weight =
          spec.name === 'torso' ? 1.0 : spec.name === 'head' ? 0.65 : 0.72 + Math.random() * 0.28;
        const dvx = impulso.x * weight;
        const dvy = impulso.y * weight;
        const dvz = impulso.z * weight;
        body.velocity.x += dvx;
        body.velocity.y += dvy;
        body.velocity.z += dvz;

        // Slight rotational kick so bodies tumble naturally instead of staying stiff
        body.angularVelocity.x += (Math.random() - 0.5) * Math.min(9, impLen * 0.45);
        body.angularVelocity.y += (Math.random() - 0.5) * Math.min(7, impLen * 0.35);
        body.angularVelocity.z += (Math.random() - 0.5) * Math.min(9, impLen * 0.45);
      }
    } else {
      // Zero-impulse collapse (e.g. Sonar Level 3 vibration): subtle limp forward/side sway so body crumples down
      const torso = this.bones.get('torso')!;
      const yawDir = (Math.random() - 0.5) * 2;
      torso.angularVelocity.x += 2.2;
      torso.angularVelocity.z += yawDir * 1.8;
    }
  }

  /**
   * Pushes already-active ragdoll bodies outward/upward from an explosion center.
   */
  public applyExplosionImpulse(center: THREE.Vector3, maxRadius: number, strength: number): void {
    if (!this.active) return;
    for (const spec of BONE_SPECS) {
      const body = this.bones.get(spec.name)!;
      const dx = body.position.x - center.x;
      const dy = body.position.y - center.y;
      const dz = body.position.z - center.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > maxRadius) continue;

      const falloff = Math.pow(Math.max(0, 1 - dist / maxRadius), 1.15);
      const horizLen = Math.max(0.001, Math.hypot(dx, dz));
      const nx = dist < 0.2 ? 0 : dx / horizLen;
      const nz = dist < 0.2 ? 1 : dz / horizLen;
      const speed = strength * falloff;

      body.velocity.x += nx * speed * 0.9;
      body.velocity.y += speed * 0.65;
      body.velocity.z += nz * speed * 0.9;
      body.angularVelocity.x += (Math.random() - 0.5) * 6 * falloff;
      body.angularVelocity.z += (Math.random() - 0.5) * 6 * falloff;
    }
  }

  /**
   * Checks whether the player can get up depending on situation:
   * - Never if fatal (health <= 0)
   * - Never while airborne or sliding/tumbling fast
   * - Earlier if player actively tries to stand up (Space / WASD) once stun threshold has passed,
   *   or automatically once full recovery duration + rest settle is reached.
   */
  public canAutoStandUp(playerRequestedStandUp = false, medicalCanStandUp = true): boolean {
    if (!this.active || this.fatal || !medicalCanStandUp) return false;

    const torso = this.bones.get('torso')!;
    const linSpeed = torso.velocity.length();
    const angSpeed = torso.angularVelocity.length();
    if (torso.position.y >= 1.15) return false;

    if (playerRequestedStandUp) {
      const manualMinTime = Math.max(0.7, this.minDuration * 0.6);
      return this.activeTime >= manualMinTime && linSpeed < 1.05 && angSpeed < 1.75;
    }

    if (this.activeTime < this.minDuration) return false;
    return linSpeed < 0.72 && angSpeed < 1.35;
  }

  /**
   * Cleanly disables ragdoll physics and initiates the multi-phase stand-up animation
   * (or resets hierarchy directly when forceReset is true).
   */
  public desativarRagdoll(
    aimYaw: number,
    forceReset = false,
    standUpDuration = 1.1,
  ): THREE.Vector3 | null {
    if (!this.active) return null;

    if (!forceReset) {
      this.steve.getRagdollBoneWorldPoses(this.poseReadScratch);
    }

    const torso = this.bones.get('torso')!;
    const outPos = new THREE.Vector3(
      THREE.MathUtils.clamp(torso.position.x, -this.boundHalfSize + 0.7, this.boundHalfSize - 0.7),
      torso.position.y,
      THREE.MathUtils.clamp(torso.position.z, -this.boundHalfSize + 0.7, this.boundHalfSize - 0.7),
    );

    for (const c of this.constraints) {
      this.world.removeConstraint(c);
    }
    for (const spec of BONE_SPECS) {
      const body = this.bones.get(spec.name)!;
      this.world.removeBody(body);
    }

    this.active = false;
    this.fatal = false;
    this.activeTime = 0;

    if (forceReset) {
      this.steve.restoreHierarchyAfterRagdoll(outPos, aimYaw);
    } else {
      this.poseReadScratch.torso.pos.x = outPos.x;
      this.poseReadScratch.torso.pos.z = outPos.z;
      this.steve.beginStandUpAnimation(this.poseReadScratch, aimYaw, standUpDuration);
    }
    return outPos;
  }

  private enforceHingeLimit(
    parentName: RagdollBoneName,
    childName: RagdollBoneName,
    minX: number,
    maxX: number,
  ): void {
    const parent = this.bones.get(parentName)!;
    const child = this.bones.get(childName)!;

    this._qParentInv.set(
      parent.quaternion.x,
      parent.quaternion.y,
      parent.quaternion.z,
      parent.quaternion.w,
    ).invert();
    this._qChild.set(
      child.quaternion.x,
      child.quaternion.y,
      child.quaternion.z,
      child.quaternion.w,
    );
    this._qRel.copy(this._qParentInv).multiply(this._qChild);
    this._eulRel.setFromQuaternion(this._qRel, 'XYZ');

    // Clamp relative X rotation (anatomical elbow/knee flex limit) and damp non-hinge wobble
    let clampedX = this._eulRel.x;
    let hitLimit = false;
    if (clampedX < minX) {
      clampedX = minX;
      hitLimit = true;
    } else if (clampedX > maxX) {
      clampedX = maxX;
      hitLimit = true;
    }

    if (hitLimit || Math.abs(this._eulRel.y) > 0.25 || Math.abs(this._eulRel.z) > 0.25) {
      this._eulRel.x = clampedX;
      this._eulRel.y *= 0.6;
      this._eulRel.z *= 0.6;
      this._qRel.setFromEuler(this._eulRel);
      this._qParentInv.invert();
      this._qChild.copy(this._qParentInv).multiply(this._qRel);
      child.quaternion.set(this._qChild.x, this._qChild.y, this._qChild.z, this._qChild.w);

      if (hitLimit) {
        this._axisLocal.set(1, 0, 0).applyQuaternion(this._qParentInv);
        this._angVelParent.set(
          parent.angularVelocity.x,
          parent.angularVelocity.y,
          parent.angularVelocity.z,
        );
        this._angVelChild.set(
          child.angularVelocity.x,
          child.angularVelocity.y,
          child.angularVelocity.z,
        );
        this._angVelRel.copy(this._angVelChild).sub(this._angVelParent);
        const relAlongAxis = this._angVelRel.dot(this._axisLocal);
        if ((clampedX === minX && relAlongAxis < 0) || (clampedX === maxX && relAlongAxis > 0)) {
          this._vTmp.copy(this._axisLocal).multiplyScalar(relAlongAxis * 0.85);
          child.angularVelocity.x -= this._vTmp.x;
          child.angularVelocity.y -= this._vTmp.y;
          child.angularVelocity.z -= this._vTmp.z;
        }
      }
    }
  }

  public update(dt: number): void {
    if (!this.active) return;

    this.activeTime += dt;
    this.world.step(1 / 120, Math.min(dt, 0.05), 6);

    // Enforce anatomical hinge angle limits:
    // Elbows bend forward (+X: 0 .. 2.15 rad), Knees bend backward (-X: -2.2 .. 0 rad)
    this.enforceHingeLimit('rightUpperArm', 'rightForearm', -0.08, 2.15);
    this.enforceHingeLimit('leftUpperArm', 'leftForearm', -0.08, 2.15);
    this.enforceHingeLimit('rightThigh', 'rightShin', -2.2, 0.08);
    this.enforceHingeLimit('leftThigh', 'leftShin', -2.2, 0.08);

    // Prevent extreme high-energy penetration or escaping playfield bounds
    const maxBound = this.boundHalfSize - 0.3;
    for (const spec of BONE_SPECS) {
      const body = this.bones.get(spec.name)!;
      const minY = Math.min(spec.halfExtents[0], spec.halfExtents[1], spec.halfExtents[2]);
      if (body.collisionFilterMask !== 0 && body.position.y < minY) {
        body.position.y = minY;
        if (body.velocity.y < 0) body.velocity.y *= -0.1;
      }
      if (body.position.x > maxBound) {
        body.position.x = maxBound;
        if (body.velocity.x > 0) body.velocity.x *= -0.25;
      } else if (body.position.x < -maxBound) {
        body.position.x = -maxBound;
        if (body.velocity.x < 0) body.velocity.x *= -0.25;
      }
      if (body.position.z > maxBound) {
        body.position.z = maxBound;
        if (body.velocity.z > 0) body.velocity.z *= -0.25;
      } else if (body.position.z < -maxBound) {
        body.position.z = -maxBound;
        if (body.velocity.z < 0) body.velocity.z *= -0.25;
      }

      const pose = this.poseWriteScratch[spec.name];
      pose.pos.set(body.position.x, body.position.y, body.position.z);
      pose.quat.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
    }

    // Track airborne apex & vertical impact speed so repulsive mine launches trigger normal fall damage on landing
    const torsoBody = this.bones.get('torso')!;
    if (torsoBody.position.y > this.maxAirborneY) {
      this.maxAirborneY = torsoBody.position.y;
    }
    if (torsoBody.position.y >= 1.55) {
      this.airborneFlight = true;
    }
    if (torsoBody.velocity.y < 0) {
      this.peakDownwardSpeed = Math.max(this.peakDownwardSpeed, -torsoBody.velocity.y);
    }
    if (this.airborneFlight && torsoBody.position.y <= 0.65) {
      const effectiveSpeed = computeEffectiveFallImpactSpeed({
        maxAirborneY: this.maxAirborneY,
        landingY: torsoBody.position.y,
        peakDownwardSpeed: this.peakDownwardSpeed,
        gravity: 30,
      });
      this.airborneFlight = false;
      this.maxAirborneY = torsoBody.position.y;
      this.peakDownwardSpeed = 0;
      if (effectiveSpeed > 0 && this.onFallImpact) {
        this.onFallImpact(
          effectiveSpeed,
          new THREE.Vector3(torsoBody.position.x, torsoBody.position.y, torsoBody.position.z),
        );
      }
    }

    // Drive visual Steve model bones directly from physics bodies
    this.steve.applyRagdollBoneWorldPoses(this.poseWriteScratch);

    // Smooth camera tracking targets
    const torsoPose = this.poseWriteScratch.torso;
    const headPose = this.poseWriteScratch.head;
    if (!this.cameraTrackedInit) {
      this.smoothedTorsoPos.copy(torsoPose.pos);
      this.smoothedHeadPos.copy(headPose.pos);
      this.smoothedHeadQuat.copy(headPose.quat);
      this.cameraTrackedInit = true;
    } else {
      const posAlpha = 1 - Math.exp(-16 * dt);
      const rotAlpha = 1 - Math.exp(-18 * dt);
      this.smoothedTorsoPos.lerp(torsoPose.pos, posAlpha);
      this.smoothedHeadPos.lerp(headPose.pos, posAlpha);
      this.smoothedHeadQuat.slerp(headPose.quat, rotAlpha);
    }
  }

  public dispose(): void {
    this.desativarRagdoll(0, true);
    this.clearObstacles();
  }
}

export function ativarRagdoll(
  jogador: RagdollPlayerHandle,
  impulso: THREE.Vector3,
  duracao: number,
  options?: RagdollActivateOptions,
): void {
  jogador.ragdoll.ativarRagdoll(impulso, duracao, options);
}

export function desativarRagdoll(
  jogador: RagdollPlayerHandle,
  aimYaw = 0,
  forceReset = false,
  standUpDuration = 1.1,
): THREE.Vector3 | null {
  return jogador.ragdoll.desativarRagdoll(aimYaw, forceReset, standUpDuration);
}
