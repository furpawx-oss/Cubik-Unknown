import * as THREE from 'three';
import { ATLAS_LAYOUT, ATLAS_SIZE, ATLAS_TRANSPARENT_UV, SkinPartId } from './steveSkin';
import {
  AnimationClip,
  createNeutralEmotePose,
  sampleAnimationClip,
} from './animationClips';
import { createResenhaEyesTexture } from './resenhaEyes';
import { BODY_PART_ORDER, BodyPartId, MedicalAnimationParams, PartGoreVisual } from './medicalSystem';
import {
  classifyRagdollLieSide,
  computeGroundCollisionLift,
  RagdollLieSide,
} from './standUpCollisionMath';

let sharedResenhaEyesTex: THREE.Texture | null = null;
function getSharedResenhaEyesTexture(): THREE.Texture {
  if (!sharedResenhaEyesTex) {
    sharedResenhaEyesTex = createResenhaEyesTexture();
  }
  return sharedResenhaEyesTex;
}

// 1 Minecraft pixel = 1.8m / 32px = 0.05625m (standard 1.8m tall Steve)
const PX = 1.8 / 32;

function shortestAngleDiff(target: number, current: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

type HalfSlice = 'full' | 'upper' | 'lower';

/**
 * Applies isolated padded-atlas UV coordinates to a BoxGeometry so MSAA triangle-edge
 * UV extrapolation always lands inside the matching 6px clamped edge bleed.
 */
function applyPaddedAtlasBoxUVs(
  geometry: THREE.BoxGeometry,
  partId: SkinPartId,
  halfSlice: HalfSlice = 'full',
  isOverlay = false,
): void {
  const faceRects = ATLAS_LAYOUT.byPart[partId];
  const uvAttr = geometry.attributes.uv as THREE.BufferAttribute;

  const mapFace = (faceIndex: number, flipU = false, flipV = false) => {
    const base = faceIndex * 4;

    // Internal elbow/knee/hip seam caps:
    // - On overlays (sleeves/pants), map to guaranteed alpha=0 corner so no horizontal plate appears mid-limb.
    // - On base skin, sample a 0.5px sliver from the front face mid-shaft rather than shoulder/sole UVs.
    const isInternalSeamCap =
      halfSlice !== 'full' &&
      ((faceIndex === 3 && halfSlice === 'upper') ||
        (faceIndex === 2 && halfSlice === 'lower'));

    if (isInternalSeamCap && isOverlay) {
      uvAttr.setXY(base + 0, ATLAS_TRANSPARENT_UV.u, ATLAS_TRANSPARENT_UV.v);
      uvAttr.setXY(base + 1, ATLAS_TRANSPARENT_UV.u, ATLAS_TRANSPARENT_UV.v);
      uvAttr.setXY(base + 2, ATLAS_TRANSPARENT_UV.u, ATLAS_TRANSPARENT_UV.v);
      uvAttr.setXY(base + 3, ATLAS_TRANSPARENT_UV.u, ATLAS_TRANSPARENT_UV.v);
      return;
    }

    const rect = isInternalSeamCap ? faceRects[5] : faceRects[faceIndex];
    const eps = 0.25;
    const uMin = (rect.x + eps) / ATLAS_SIZE;
    const uMax = (rect.x + rect.w - eps) / ATLAS_SIZE;
    let vMax = 1 - (rect.y + eps) / ATLAS_SIZE;
    let vMin = 1 - (rect.y + rect.h - eps) / ATLAS_SIZE;

    if (isInternalSeamCap) {
      const vMid = (vMin + vMax) * 0.5;
      const halfSliver = 0.5 / ATLAS_SIZE;
      vMin = vMid - halfSliver;
      vMax = vMid + halfSliver;
    } else if (halfSlice !== 'full') {
      const vMid = (vMin + vMax) * 0.5;
      if (faceIndex === 0 || faceIndex === 1 || faceIndex === 4 || faceIndex === 5) {
        if (halfSlice === 'upper') {
          vMin = vMid;
        } else {
          vMax = vMid;
        }
      }
    }

    const u0 = flipU ? uMax : uMin;
    const u1 = flipU ? uMin : uMax;
    const v0 = flipV ? vMax : vMin;
    const v1 = flipV ? vMin : vMax;

    uvAttr.setXY(base + 0, u0, v1);
    uvAttr.setXY(base + 1, u1, v1);
    uvAttr.setXY(base + 2, u0, v0);
    uvAttr.setXY(base + 3, u1, v0);
  };

  mapFace(0, false, false); // +X (Steve Right)
  mapFace(1, false, false); // -X (Steve Left)
  mapFace(2, true, true); // +Y (Top)
  mapFace(3, true, false); // -Y (Bottom)
  mapFace(4, false, false); // +Z (Back)
  mapFace(5, false, false); // -Z (Front)

  uvAttr.needsUpdate = true;
}

function createSkinPart(
  partId: SkinPartId,
  pw: number,
  ph: number,
  pd: number,
  inflatePx: number,
  material: THREE.Material,
  castShadow: boolean,
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(
    (pw + inflatePx * 2) * PX,
    (ph + inflatePx * 2) * PX,
    (pd + inflatePx * 2) * PX,
  );
  applyPaddedAtlasBoxUVs(geo, partId);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

export interface EmotePlayState {
  clip: AnimationClip;
  time: number;
  loop: boolean;
}

export interface RagdollPoseState {
  active: boolean;
  time: number;
  fallPitch: number;
  fallRoll: number;
}

export interface LocomotionState {
  dt: number;
  aimYaw: number;
  aimPitch: number;
  localForward: number;
  localRight: number;
  moveSpeedNorm: number;
  grounded: boolean;
  landingDip: number;
  thirdPersonBlend: number;
  swingProgress?: number;
  isSwinging?: boolean;
  lockBodyToAim?: boolean;
  emote?: EmotePlayState | null;
  ragdoll?: RagdollPoseState | null;
  throwCharge?: number;
  throwHand?: 'left' | 'right';
  hasRightItem?: boolean;
  hasLeftItem?: boolean;
  medical?: MedicalAnimationParams | null;
}

export type RagdollBoneName =
  | 'torso'
  | 'head'
  | 'rightUpperArm'
  | 'rightForearm'
  | 'leftUpperArm'
  | 'leftForearm'
  | 'rightThigh'
  | 'rightShin'
  | 'leftThigh'
  | 'leftShin';

export interface BoneWorldTransform {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

export type RagdollBonePoseMap = Record<RagdollBoneName, BoneWorldTransform>;

export function createEmptyRagdollBonePoseMap(): RagdollBonePoseMap {
  return {
    torso: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
    head: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
    rightUpperArm: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
    rightForearm: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
    leftUpperArm: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
    leftForearm: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
    rightThigh: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
    rightShin: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
    leftThigh: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
    leftShin: { pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
  };
}

export interface SteveModelRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  upperBodyGroup: THREE.Group;
  headGroup: THREE.Group;
  torsoGroup: THREE.Group;
  rightArmPivot: THREE.Group;
  rightForearmPivot: THREE.Group;
  rightHandSocket: THREE.Group;
  leftArmPivot: THREE.Group;
  leftForearmPivot: THREE.Group;
  leftHandSocket: THREE.Group;
  rightLegPivot: THREE.Group;

  rightShinPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  leftShinPivot: THREE.Group;
  setSkinTexture: (texture: THREE.Texture) => void;
  setFirstPersonMode: (enabled: boolean) => void;
  setSlimArms: (slim: boolean) => void;
  setResenhaEyes: (enabled: boolean) => void;
  getEyeDip: () => number;
  isSlimArms: () => boolean;
  isStandingUp: () => boolean;
  getStandUpProgress: () => number;
  getHeadWorldPose: (outPos: THREE.Vector3, outQuat: THREE.Quaternion) => void;
  getRagdollBoneWorldPoses: (out: RagdollBonePoseMap) => void;
  applyRagdollBoneWorldPoses: (poses: RagdollBonePoseMap) => void;
  beginStandUpAnimation: (
    poses: RagdollBonePoseMap,
    aimYaw: number,
    durationSec?: number,
  ) => void;
  cancelStandUpAnimation: () => void;
  restoreHierarchyAfterRagdoll: (torsoWorldPos: THREE.Vector3, aimYaw: number) => void;
  applyTPose: () => void;
  triggerPickupAnimation: (handSide?: 'left' | 'right') => void;
  isPickingUp: () => boolean;
  updateLocomotion: (state: LocomotionState) => void;
  updateMedicalGore: (partVisuals?: Record<BodyPartId, PartGoreVisual> | null) => void;
  setHighlightedPart: (partId: BodyPartId | null) => void;
  getBodyPartWorldPosition: (partId: BodyPartId, out: THREE.Vector3) => THREE.Vector3;
  dispose: () => void;
}

export const FIRST_PERSON_EXCLUDED_LAYER = 1;

/**
 * Builds a complete hierarchical Minecraft character rig with isolated padded UVs,
 * automatic 4px (Steve) / 3px (Alex) arm geometry switching, M1 hit swing, and sprint locomotion.
 */
export function createSteveModel(
  initialTexture: THREE.Texture,
  initialSlim = false,
): SteveModelRig {

  const geometries: THREE.BufferGeometry[] = [];

  const bodyMat = new THREE.MeshStandardMaterial({
    map: initialTexture,
    roughness: 0.84,
    metalness: 0.02,
    envMapIntensity: 0.52,
  });

  const fpHeadMat = new THREE.MeshStandardMaterial({
    map: initialTexture,
    roughness: 0.84,
    metalness: 0.02,
    colorWrite: false,
    depthWrite: false,
  });

  const overlayMat = new THREE.MeshStandardMaterial({
    map: initialTexture,
    roughness: 0.8,
    metalness: 0.04,
    envMapIntensity: 0.52,
    transparent: true,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
  });

  const fpOverlayMat = new THREE.MeshStandardMaterial({
    map: initialTexture,
    roughness: 0.8,
    metalness: 0.04,
    transparent: true,
    alphaTest: 0.5,
    colorWrite: false,
    depthWrite: false,
  });

  // Procedural 256x256 gore/wounds/bruises/burns overlay texture mapped via padded atlas UVs
  const GORE_TEX_SIZE = 256;
  const GORE_SCALE = GORE_TEX_SIZE / ATLAS_SIZE;
  const goreCanvas = document.createElement('canvas');
  goreCanvas.width = GORE_TEX_SIZE;
  goreCanvas.height = GORE_TEX_SIZE;
  const goreCtx = goreCanvas.getContext('2d');
  const goreTex = new THREE.CanvasTexture(goreCanvas);
  goreTex.colorSpace = THREE.SRGBColorSpace;
  goreTex.magFilter = THREE.NearestFilter;
  goreTex.minFilter = THREE.NearestFilter;

  const goreMat = new THREE.MeshStandardMaterial({
    map: goreTex,
    roughness: 0.34,
    metalness: 0.04,
    transparent: true,
    alphaTest: 0.05,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });

  const fpGoreMat = new THREE.MeshBasicMaterial({
    map: goreTex,
    transparent: true,
    colorWrite: false,
    depthWrite: false,
  });

  const exposedBoneMat = new THREE.MeshStandardMaterial({
    color: 0xeae2cf,
    roughness: 0.62,
    metalness: 0.02,
  });

  const splintWrapMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.58,
    metalness: 0.08,
  });

  const fleshStumpMat = new THREE.MeshStandardMaterial({
    color: 0x6f080d,
    roughness: 0.28,
    metalness: 0.05,
  });

  const tornRimMat = new THREE.MeshStandardMaterial({
    color: 0x9e1118,
    roughness: 0.34,
    metalness: 0.04,
  });

  const marrowCoreMat = new THREE.MeshStandardMaterial({
    color: 0x3b0306,
    roughness: 0.22,
    metalness: 0.06,
  });

  // Per-part cloned base & overlay materials so individual 3D limbs can highlight directly without outer auras
  const partBodyMats = {} as Record<BodyPartId, THREE.MeshStandardMaterial>;
  const partOverlayMats = {} as Record<BodyPartId, THREE.MeshStandardMaterial>;
  for (const partKey of BODY_PART_ORDER) {
    partBodyMats[partKey] = bodyMat.clone();
    partOverlayMats[partKey] = overlayMat.clone();
  }

  // Reusable gore stump builder: wet crimson cross-section + jagged torn tissue + protruding ivory bone & marrow core
  const createStumpCap = (
    stumpW: number,
    stumpD: number,
    boneRadius: number,
    boneLen: number,
    direction: 'down' | 'up',
    withRibs = false,
  ): THREE.Group => {
    const dirSign = direction === 'down' ? -1 : 1;
    const cap = new THREE.Group();

    const fleshGeo = new THREE.BoxGeometry(stumpW * 0.96, 0.72 * PX, stumpD * 0.96);
    geometries.push(fleshGeo);
    const fleshMesh = new THREE.Mesh(fleshGeo, fleshStumpMat);
    fleshMesh.position.y = -dirSign * 0.22 * PX;
    fleshMesh.castShadow = true;
    fleshMesh.receiveShadow = true;
    cap.add(fleshMesh);

    const chunkGeo = new THREE.BoxGeometry(stumpW * 0.36, 0.85 * PX, stumpD * 0.36);
    geometries.push(chunkGeo);
    const chunkOffsets: Array<[number, number, number]> = [
      [-stumpW * 0.24, -stumpD * 0.18, 0.24],
      [stumpW * 0.26, stumpD * 0.14, -0.28],
      [-stumpW * 0.08, stumpD * 0.26, 0.19],
      [stumpW * 0.16, -stumpD * 0.25, -0.21],
    ];
    for (const [cx, cz, rot] of chunkOffsets) {
      const chunk = new THREE.Mesh(chunkGeo, tornRimMat);
      chunk.position.set(cx, dirSign * 0.32 * PX, cz);
      chunk.rotation.set(rot, rot * 0.7, -rot * 0.8);
      cap.add(chunk);
    }

    const boneGeo = new THREE.CylinderGeometry(boneRadius * 0.88, boneRadius * 1.12, boneLen, 8);
    geometries.push(boneGeo);
    const boneMesh = new THREE.Mesh(boneGeo, exposedBoneMat);
    boneMesh.position.y = dirSign * boneLen * 0.44;
    boneMesh.rotation.set(dirSign * 0.08, 0, -dirSign * 0.06);
    boneMesh.castShadow = true;
    cap.add(boneMesh);

    const marrowGeo = new THREE.CylinderGeometry(boneRadius * 0.48, boneRadius * 0.48, boneLen * 0.2, 6);
    geometries.push(marrowGeo);
    const marrowMesh = new THREE.Mesh(marrowGeo, marrowCoreMat);
    marrowMesh.position.y = dirSign * (boneLen * 0.86);
    cap.add(marrowMesh);

    if (withRibs) {
      const ribGeo = new THREE.BoxGeometry(2.6 * PX, 0.55 * PX, 0.65 * PX);
      geometries.push(ribGeo);
      for (const side of [-1, 1]) {
        const ribA = new THREE.Mesh(ribGeo, exposedBoneMat);
        ribA.position.set(side * 1.95 * PX, dirSign * 1.35 * PX, -0.75 * PX);
        ribA.rotation.set(0.18, side * 0.26, -side * 0.48);
        const ribB = new THREE.Mesh(ribGeo, exposedBoneMat);
        ribB.position.set(side * 1.8 * PX, dirSign * 0.9 * PX, 0.85 * PX);
        ribB.rotation.set(-0.22, -side * 0.24, -side * 0.42);
        cap.add(ribA, ribB);
      }
    }

    cap.visible = false;
    return cap;
  };

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const upperBodyGroup = new THREE.Group();
  upperBodyGroup.position.set(0, 12 * PX, 0);
  bodyGroup.add(upperBodyGroup);

  // --- HEAD ---
  const headGroup = new THREE.Group();
  headGroup.rotation.order = 'YXZ';
  headGroup.position.set(0, 12.02 * PX, 0);

  const headMesh = createSkinPart('head', 8, 8, 8, 0, partBodyMats.cabeca, true);
  headMesh.position.set(0, 4 * PX, 0);
  geometries.push(headMesh.geometry);

  const hatMesh = createSkinPart('hat', 8, 8, 8, 0.45, partOverlayMats.cabeca, false);
  hatMesh.position.set(0, 4 * PX, 0);
  geometries.push(hatMesh.geometry);

  // 480x372 aspect ratio -> width 8.0 * PX, height 6.2 * PX across the face at eye level
  const resenhaEyesGeo = new THREE.PlaneGeometry(8.0 * PX, 6.2 * PX);
  geometries.push(resenhaEyesGeo);
  const resenhaEyesMat = new THREE.MeshBasicMaterial({
    map: getSharedResenhaEyesTexture(),
    transparent: true,
    alphaTest: 0.08,
    side: THREE.DoubleSide,
  });
  const resenhaEyesMesh = new THREE.Mesh(resenhaEyesGeo, resenhaEyesMat);
  // Front face of Steve's head is -Z; place cleanly in front of hat layer at eye level
  resenhaEyesMesh.position.set(0, 4.15 * PX, -4.75 * PX);
  resenhaEyesMesh.rotation.y = Math.PI;
  resenhaEyesMesh.visible = false;

  const headGoreMesh = createSkinPart('head', 8, 8, 8, 0.32, goreMat, false);
  headGoreMesh.position.set(0, 4 * PX, 0);
  headGoreMesh.visible = false;
  geometries.push(headGoreMesh.geometry);

  headGroup.add(headMesh, hatMesh, headGoreMesh, resenhaEyesMesh);
  upperBodyGroup.add(headGroup);

  // --- TORSO ---
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 6 * PX, 0);

  const torsoMesh = createSkinPart('torso', 8, 12, 4, 0, partBodyMats.tronco, true);
  geometries.push(torsoMesh.geometry);

  const jacketMesh = createSkinPart('jacket', 8, 12, 4, 0.25, partOverlayMats.tronco, false);
  geometries.push(jacketMesh.geometry);

  const torsoGoreMesh = createSkinPart('torso', 8, 12, 4, 0.32, goreMat, false);
  torsoGoreMesh.visible = false;
  geometries.push(torsoGoreMesh.geometry);

  const torsoBoneGeo = new THREE.BoxGeometry(1.1 * PX, 1.1 * PX, 1.8 * PX);
  geometries.push(torsoBoneGeo);
  const torsoBoneMesh = new THREE.Mesh(torsoBoneGeo, exposedBoneMat);
  torsoBoneMesh.position.set(1.6 * PX, 1.4 * PX, -2.4 * PX);
  torsoBoneMesh.rotation.set(0.25, 0.2, 0.35);
  torsoBoneMesh.visible = false;

  // Severed neck stump (when cabeca is lost) + severed waist/ribcage stump (when tronco is bisected)
  const neckFullStump = createStumpCap(3.8 * PX, 3.8 * PX, 0.72 * PX, 2.2 * PX, 'up');
  neckFullStump.position.set(0, 6.02 * PX, 0);

  const waistFullStump = createStumpCap(7.6 * PX, 3.8 * PX, 0.9 * PX, 2.9 * PX, 'up', true);
  waistFullStump.position.set(0, -3.2 * PX, 0);

  // Full shoulder stumps attached on torso flanks when entire arm is severed
  const rightArmFullStump = createStumpCap(3.7 * PX, 3.7 * PX, 0.68 * PX, 2.2 * PX, 'up');
  rightArmFullStump.position.set(4.02 * PX, 4.0 * PX, 0);
  rightArmFullStump.rotation.z = -Math.PI * 0.5;

  const leftArmFullStump = createStumpCap(3.7 * PX, 3.7 * PX, 0.68 * PX, 2.2 * PX, 'up');
  leftArmFullStump.position.set(-4.02 * PX, 4.0 * PX, 0);
  leftArmFullStump.rotation.z = Math.PI * 0.5;

  torsoGroup.add(
    torsoMesh,
    jacketMesh,
    torsoGoreMesh,
    torsoBoneMesh,
    neckFullStump,
    waistFullStump,
    rightArmFullStump,
    leftArmFullStump,
  );
  upperBodyGroup.add(torsoGroup);

  const setObjectTreeLayer = (obj: THREE.Object3D, layer: number) => {
    obj.layers.set(layer);
    for (const child of obj.children) {
      setObjectTreeLayer(child, layer);
    }
  };


  const createBoxGeo = (
    partId: SkinPartId,
    pw: number,
    ph: number,
    pd: number,
    inflatePx: number,
    halfSlice: HalfSlice = 'full',
    isOverlay = false,
  ) => {
    // Split overlays only inflate outward along Y (away from elbow/knee seam) so upper & lower layers never overlap mid-limb
    const splitOutwardY = isOverlay && halfSlice !== 'full' && inflatePx > 0;
    const geoHeight = splitOutwardY ? (ph + inflatePx) * PX : (ph + inflatePx * 2) * PX;
    const geo = new THREE.BoxGeometry(
      (pw + inflatePx * 2) * PX,
      geoHeight,
      (pd + inflatePx * 2) * PX,
    );
    if (splitOutwardY) {
      const shiftY = (halfSlice === 'upper' ? 1 : -1) * (inflatePx * 0.5 * PX);
      const posAttr = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        posAttr.setY(i, posAttr.getY(i) + shiftY);
      }
      posAttr.needsUpdate = true;
    }
    applyPaddedAtlasBoxUVs(geo, partId, halfSlice, isOverlay);
    geometries.push(geo);
    return geo;
  };

  // --- RIGHT ARM (Split Upper 6px + Forearm 6px for elbow hinge) ---
  const rightArmPivot = new THREE.Group();
  rightArmPivot.rotation.order = 'YXZ';
  rightArmPivot.position.set((initialSlim ? 5.53 : 6.03) * PX, 10 * PX, 0);

  const rightUpperArmClassicGeo = createBoxGeo('rightArm', 4, 6, 4, 0, 'upper', false);
  const rightUpperArmSlimGeo = createBoxGeo('rightArmSlim', 3, 6, 4, 0, 'upper', false);
  const rightUpperArmMesh = new THREE.Mesh(
    initialSlim ? rightUpperArmSlimGeo : rightUpperArmClassicGeo,
    partBodyMats.bracoDireito,
  );
  rightUpperArmMesh.castShadow = true;
  rightUpperArmMesh.receiveShadow = true;
  rightUpperArmMesh.position.set(0, -1 * PX, 0);

  const rightUpperSleeveClassicGeo = createBoxGeo('rightSleeve', 4, 6, 4, 0.25, 'upper', true);
  const rightUpperSleeveSlimGeo = createBoxGeo('rightSleeveSlim', 3, 6, 4, 0.25, 'upper', true);
  const rightUpperSleeveMesh = new THREE.Mesh(
    initialSlim ? rightUpperSleeveSlimGeo : rightUpperSleeveClassicGeo,
    partOverlayMats.bracoDireito,
  );
  rightUpperSleeveMesh.castShadow = false;
  rightUpperSleeveMesh.receiveShadow = true;
  rightUpperSleeveMesh.position.set(0, -1 * PX, 0);

  const rightForearmPivot = new THREE.Group();
  rightForearmPivot.rotation.order = 'YXZ';
  rightForearmPivot.position.set(0, -4 * PX, 0);

  const rightForearmClassicGeo = createBoxGeo('rightArm', 4, 6, 4, 0, 'lower', false);
  const rightForearmSlimGeo = createBoxGeo('rightArmSlim', 3, 6, 4, 0, 'lower', false);
  const rightForearmMesh = new THREE.Mesh(
    initialSlim ? rightForearmSlimGeo : rightForearmClassicGeo,
    partBodyMats.bracoDireito,
  );
  rightForearmMesh.castShadow = true;
  rightForearmMesh.receiveShadow = true;
  rightForearmMesh.position.set(0, -2.55 * PX, 0);
  rightForearmMesh.scale.set(0.994, 1, 0.994);

  const rightForearmSleeveClassicGeo = createBoxGeo('rightSleeve', 4, 6, 4, 0.25, 'lower', true);
  const rightForearmSleeveSlimGeo = createBoxGeo('rightSleeveSlim', 3, 6, 4, 0.25, 'lower', true);
  const rightForearmSleeveMesh = new THREE.Mesh(
    initialSlim ? rightForearmSleeveSlimGeo : rightForearmSleeveClassicGeo,
    partOverlayMats.bracoDireito,
  );
  rightForearmSleeveMesh.castShadow = false;
  rightForearmSleeveMesh.receiveShadow = true;
  rightForearmSleeveMesh.position.set(0, -2.55 * PX, 0);
  rightForearmSleeveMesh.scale.set(0.994, 1, 0.994);

  const rightUpperGoreClassicGeo = createBoxGeo('rightArm', 4, 6, 4, 0.32, 'upper', true);
  const rightUpperGoreSlimGeo = createBoxGeo('rightArmSlim', 3, 6, 4, 0.32, 'upper', true);
  const rightUpperGoreMesh = new THREE.Mesh(
    initialSlim ? rightUpperGoreSlimGeo : rightUpperGoreClassicGeo,
    goreMat,
  );
  rightUpperGoreMesh.position.set(0, -1 * PX, 0);
  rightUpperGoreMesh.visible = false;

  const rightForearmGoreClassicGeo = createBoxGeo('rightArm', 4, 6, 4, 0.32, 'lower', true);
  const rightForearmGoreSlimGeo = createBoxGeo('rightArmSlim', 3, 6, 4, 0.32, 'lower', true);
  const rightForearmGoreMesh = new THREE.Mesh(
    initialSlim ? rightForearmGoreSlimGeo : rightForearmGoreClassicGeo,
    goreMat,
  );
  rightForearmGoreMesh.position.set(0, -3 * PX, 0);
  rightForearmGoreMesh.visible = false;

  const limbBoneGeo = new THREE.BoxGeometry(0.95 * PX, 1.35 * PX, 1.45 * PX);
  geometries.push(limbBoneGeo);
  const limbSplintGeo = new THREE.BoxGeometry(4.7 * PX, 4.6 * PX, 4.7 * PX);
  geometries.push(limbSplintGeo);

  const rightArmBoneMesh = new THREE.Mesh(limbBoneGeo, exposedBoneMat);
  rightArmBoneMesh.position.set(1.5 * PX, -2.5 * PX, -1.6 * PX);
  rightArmBoneMesh.rotation.set(0.38, 0.15, -0.45);
  rightArmBoneMesh.visible = false;

  const rightArmSplintMesh = new THREE.Mesh(limbSplintGeo, splintWrapMat);
  rightArmSplintMesh.position.set(0, -2.5 * PX, 0);
  rightArmSplintMesh.visible = false;

  const rightArmDistalStump = createStumpCap(3.6 * PX, 3.6 * PX, 0.62 * PX, 2.3 * PX, 'down');
  rightArmDistalStump.position.set(0, -4 * PX, 0);

  const rightHandSocket = new THREE.Group();
  rightHandSocket.name = 'rightHandSocket';
  rightHandSocket.position.set(0, -5.8 * PX, 0.4 * PX);

  rightForearmPivot.add(
    rightForearmMesh,
    rightForearmSleeveMesh,
    rightForearmGoreMesh,
    rightArmBoneMesh,
    rightArmSplintMesh,
    rightHandSocket,
  );
  rightArmPivot.add(
    rightUpperArmMesh,
    rightUpperSleeveMesh,
    rightUpperGoreMesh,
    rightArmDistalStump,
    rightForearmPivot,
  );
  upperBodyGroup.add(rightArmPivot);

  // --- LEFT ARM (Split Upper 6px + Forearm 6px for elbow hinge) ---
  const leftArmPivot = new THREE.Group();
  leftArmPivot.rotation.order = 'YXZ';
  leftArmPivot.position.set(-(initialSlim ? 5.53 : 6.03) * PX, 10 * PX, 0);

  const leftUpperArmClassicGeo = createBoxGeo('leftArm', 4, 6, 4, 0, 'upper', false);
  const leftUpperArmSlimGeo = createBoxGeo('leftArmSlim', 3, 6, 4, 0, 'upper', false);
  const leftUpperArmMesh = new THREE.Mesh(
    initialSlim ? leftUpperArmSlimGeo : leftUpperArmClassicGeo,
    partBodyMats.bracoEsquerdo,
  );
  leftUpperArmMesh.castShadow = true;
  leftUpperArmMesh.receiveShadow = true;
  leftUpperArmMesh.position.set(0, -1 * PX, 0);

  const leftUpperSleeveClassicGeo = createBoxGeo('leftSleeve', 4, 6, 4, 0.25, 'upper', true);
  const leftUpperSleeveSlimGeo = createBoxGeo('leftSleeveSlim', 3, 6, 4, 0.25, 'upper', true);
  const leftUpperSleeveMesh = new THREE.Mesh(
    initialSlim ? leftUpperSleeveSlimGeo : leftUpperSleeveClassicGeo,
    partOverlayMats.bracoEsquerdo,
  );
  leftUpperSleeveMesh.castShadow = false;
  leftUpperSleeveMesh.receiveShadow = true;
  leftUpperSleeveMesh.position.set(0, -1 * PX, 0);

  const leftForearmPivot = new THREE.Group();
  leftForearmPivot.rotation.order = 'YXZ';
  leftForearmPivot.position.set(0, -4 * PX, 0);

  const leftForearmClassicGeo = createBoxGeo('leftArm', 4, 6, 4, 0, 'lower', false);
  const leftForearmSlimGeo = createBoxGeo('leftArmSlim', 3, 6, 4, 0, 'lower', false);
  const leftForearmMesh = new THREE.Mesh(
    initialSlim ? leftForearmSlimGeo : leftForearmClassicGeo,
    partBodyMats.bracoEsquerdo,
  );
  leftForearmMesh.castShadow = true;
  leftForearmMesh.receiveShadow = true;
  leftForearmMesh.position.set(0, -2.55 * PX, 0);
  leftForearmMesh.scale.set(0.994, 1, 0.994);

  const leftForearmSleeveClassicGeo = createBoxGeo('leftSleeve', 4, 6, 4, 0.25, 'lower', true);
  const leftForearmSleeveSlimGeo = createBoxGeo('leftSleeveSlim', 3, 6, 4, 0.25, 'lower', true);
  const leftForearmSleeveMesh = new THREE.Mesh(
    initialSlim ? leftForearmSleeveSlimGeo : leftForearmSleeveClassicGeo,
    partOverlayMats.bracoEsquerdo,
  );
  leftForearmSleeveMesh.castShadow = false;
  leftForearmSleeveMesh.receiveShadow = true;
  leftForearmSleeveMesh.position.set(0, -2.55 * PX, 0);
  leftForearmSleeveMesh.scale.set(0.994, 1, 0.994);

  const leftUpperGoreClassicGeo = createBoxGeo('leftArm', 4, 6, 4, 0.32, 'upper', true);
  const leftUpperGoreSlimGeo = createBoxGeo('leftArmSlim', 3, 6, 4, 0.32, 'upper', true);
  const leftUpperGoreMesh = new THREE.Mesh(
    initialSlim ? leftUpperGoreSlimGeo : leftUpperGoreClassicGeo,
    goreMat,
  );
  leftUpperGoreMesh.position.set(0, -1 * PX, 0);
  leftUpperGoreMesh.visible = false;

  const leftForearmGoreClassicGeo = createBoxGeo('leftArm', 4, 6, 4, 0.32, 'lower', true);
  const leftForearmGoreSlimGeo = createBoxGeo('leftArmSlim', 3, 6, 4, 0.32, 'lower', true);
  const leftForearmGoreMesh = new THREE.Mesh(
    initialSlim ? leftForearmGoreSlimGeo : leftForearmGoreClassicGeo,
    goreMat,
  );
  leftForearmGoreMesh.position.set(0, -3 * PX, 0);
  leftForearmGoreMesh.visible = false;

  const leftArmBoneMesh = new THREE.Mesh(limbBoneGeo, exposedBoneMat);
  leftArmBoneMesh.position.set(-1.5 * PX, -2.5 * PX, -1.6 * PX);
  leftArmBoneMesh.rotation.set(0.38, -0.15, 0.45);
  leftArmBoneMesh.visible = false;

  const leftArmSplintMesh = new THREE.Mesh(limbSplintGeo, splintWrapMat);
  leftArmSplintMesh.position.set(0, -2.5 * PX, 0);
  leftArmSplintMesh.visible = false;

  const leftArmDistalStump = createStumpCap(3.6 * PX, 3.6 * PX, 0.62 * PX, 2.3 * PX, 'down');
  leftArmDistalStump.position.set(0, -4 * PX, 0);

  const leftHandSocket = new THREE.Group();
  leftHandSocket.name = 'leftHandSocket';
  leftHandSocket.position.set(0, -5.8 * PX, 0.4 * PX);

  leftForearmPivot.add(
    leftForearmMesh,
    leftForearmSleeveMesh,
    leftForearmGoreMesh,
    leftArmBoneMesh,
    leftArmSplintMesh,
    leftHandSocket,
  );
  leftArmPivot.add(
    leftUpperArmMesh,
    leftUpperSleeveMesh,
    leftUpperGoreMesh,
    leftArmDistalStump,
    leftForearmPivot,
  );
  upperBodyGroup.add(leftArmPivot);

  // --- RIGHT LEG (Split Thigh 6px + Shin 6px for knee hinge) ---
  const rightLegPivot = new THREE.Group();
  rightLegPivot.rotation.order = 'YXZ';
  rightLegPivot.position.set(2.02 * PX, 11.98 * PX, 0);

  const rightThighGeo = createBoxGeo('rightLeg', 4, 6, 4, 0, 'upper', false);
  const rightThighMesh = new THREE.Mesh(rightThighGeo, partBodyMats.pernaDireita);
  rightThighMesh.castShadow = true;
  rightThighMesh.receiveShadow = true;
  rightThighMesh.position.set(0, -3 * PX, 0);

  const rightThighPantsGeo = createBoxGeo('rightPants', 4, 6, 4, 0.25, 'upper', true);
  const rightThighPantsMesh = new THREE.Mesh(rightThighPantsGeo, partOverlayMats.pernaDireita);
  rightThighPantsMesh.castShadow = false;
  rightThighPantsMesh.receiveShadow = true;
  rightThighPantsMesh.position.set(0, -3 * PX, 0);

  const rightShinPivot = new THREE.Group();
  rightShinPivot.rotation.order = 'YXZ';
  rightShinPivot.position.set(0, -6 * PX, 0);

  const rightShinGeo = createBoxGeo('rightLeg', 4, 6, 4, 0, 'lower', false);
  const rightShinMesh = new THREE.Mesh(rightShinGeo, partBodyMats.pernaDireita);
  rightShinMesh.castShadow = true;
  rightShinMesh.receiveShadow = true;
  rightShinMesh.position.set(0, -3 * PX, 0);

  const rightShinPantsGeo = createBoxGeo('rightPants', 4, 6, 4, 0.25, 'lower', true);
  const rightShinPantsMesh = new THREE.Mesh(rightShinPantsGeo, partOverlayMats.pernaDireita);
  rightShinPantsMesh.castShadow = false;
  rightShinPantsMesh.receiveShadow = true;
  rightShinPantsMesh.position.set(0, -3 * PX, 0);

  const rightThighGoreGeo = createBoxGeo('rightLeg', 4, 6, 4, 0.32, 'upper', true);
  const rightThighGoreMesh = new THREE.Mesh(rightThighGoreGeo, goreMat);
  rightThighGoreMesh.position.set(0, -3 * PX, 0);
  rightThighGoreMesh.visible = false;

  const rightShinGoreGeo = createBoxGeo('rightLeg', 4, 6, 4, 0.32, 'lower', true);
  const rightShinGoreMesh = new THREE.Mesh(rightShinGoreGeo, goreMat);
  rightShinGoreMesh.position.set(0, -3 * PX, 0);
  rightShinGoreMesh.visible = false;

  const rightLegBoneMesh = new THREE.Mesh(limbBoneGeo, exposedBoneMat);
  rightLegBoneMesh.position.set(1.2 * PX, -2.3 * PX, -1.85 * PX);
  rightLegBoneMesh.rotation.set(0.45, 0.12, -0.35);
  rightLegBoneMesh.visible = false;

  const rightLegSplintMesh = new THREE.Mesh(limbSplintGeo, splintWrapMat);
  rightLegSplintMesh.position.set(0, -2.5 * PX, 0);
  rightLegSplintMesh.visible = false;

  const rightLegDistalStump = createStumpCap(3.8 * PX, 3.8 * PX, 0.76 * PX, 2.6 * PX, 'down');
  rightLegDistalStump.position.set(0, -6 * PX, 0);

  const rightLegFullStump = createStumpCap(3.8 * PX, 3.8 * PX, 0.8 * PX, 2.5 * PX, 'down');
  rightLegFullStump.position.set(2.02 * PX, 11.98 * PX, 0);

  rightShinPivot.add(
    rightShinMesh,
    rightShinPantsMesh,
    rightShinGoreMesh,
    rightLegBoneMesh,
    rightLegSplintMesh,
  );
  rightLegPivot.add(
    rightThighMesh,
    rightThighPantsMesh,
    rightThighGoreMesh,
    rightLegDistalStump,
    rightShinPivot,
  );
  bodyGroup.add(rightLegPivot, rightLegFullStump);

  // --- LEFT LEG (Split Thigh 6px + Shin 6px for knee hinge) ---
  const leftLegPivot = new THREE.Group();
  leftLegPivot.rotation.order = 'YXZ';
  leftLegPivot.position.set(-2.02 * PX, 11.98 * PX, 0);

  const leftThighGeo = createBoxGeo('leftLeg', 4, 6, 4, 0, 'upper', false);
  const leftThighMesh = new THREE.Mesh(leftThighGeo, partBodyMats.pernaEsquerda);
  leftThighMesh.castShadow = true;
  leftThighMesh.receiveShadow = true;
  leftThighMesh.position.set(0, -3 * PX, 0);

  const leftThighPantsGeo = createBoxGeo('leftPants', 4, 6, 4, 0.25, 'upper', true);
  const leftThighPantsMesh = new THREE.Mesh(leftThighPantsGeo, partOverlayMats.pernaEsquerda);
  leftThighPantsMesh.castShadow = false;
  leftThighPantsMesh.receiveShadow = true;
  leftThighPantsMesh.position.set(0, -3 * PX, 0);

  const leftShinPivot = new THREE.Group();
  leftShinPivot.rotation.order = 'YXZ';
  leftShinPivot.position.set(0, -6 * PX, 0);

  const leftShinGeo = createBoxGeo('leftLeg', 4, 6, 4, 0, 'lower', false);
  const leftShinMesh = new THREE.Mesh(leftShinGeo, partBodyMats.pernaEsquerda);
  leftShinMesh.castShadow = true;
  leftShinMesh.receiveShadow = true;
  leftShinMesh.position.set(0, -3 * PX, 0);

  const leftShinPantsGeo = createBoxGeo('leftPants', 4, 6, 4, 0.25, 'lower', true);
  const leftShinPantsMesh = new THREE.Mesh(leftShinPantsGeo, partOverlayMats.pernaEsquerda);
  leftShinPantsMesh.castShadow = false;
  leftShinPantsMesh.receiveShadow = true;
  leftShinPantsMesh.position.set(0, -3 * PX, 0);

  const leftThighGoreGeo = createBoxGeo('leftLeg', 4, 6, 4, 0.32, 'upper', true);
  const leftThighGoreMesh = new THREE.Mesh(leftThighGoreGeo, goreMat);
  leftThighGoreMesh.position.set(0, -3 * PX, 0);
  leftThighGoreMesh.visible = false;

  const leftShinGoreGeo = createBoxGeo('leftLeg', 4, 6, 4, 0.32, 'lower', true);
  const leftShinGoreMesh = new THREE.Mesh(leftShinGoreGeo, goreMat);
  leftShinGoreMesh.position.set(0, -3 * PX, 0);
  leftShinGoreMesh.visible = false;

  const leftLegBoneMesh = new THREE.Mesh(limbBoneGeo, exposedBoneMat);
  leftLegBoneMesh.position.set(-1.2 * PX, -2.3 * PX, -1.85 * PX);
  leftLegBoneMesh.rotation.set(0.45, -0.12, 0.35);
  leftLegBoneMesh.visible = false;

  const leftLegSplintMesh = new THREE.Mesh(limbSplintGeo, splintWrapMat);
  leftLegSplintMesh.position.set(0, -2.5 * PX, 0);
  leftLegSplintMesh.visible = false;

  const leftLegDistalStump = createStumpCap(3.8 * PX, 3.8 * PX, 0.76 * PX, 2.6 * PX, 'down');
  leftLegDistalStump.position.set(0, -6 * PX, 0);

  const leftLegFullStump = createStumpCap(3.8 * PX, 3.8 * PX, 0.8 * PX, 2.5 * PX, 'down');
  leftLegFullStump.position.set(-2.02 * PX, 11.98 * PX, 0);

  leftShinPivot.add(
    leftShinMesh,
    leftShinPantsMesh,
    leftShinGoreMesh,
    leftLegBoneMesh,
    leftLegSplintMesh,
  );
  leftLegPivot.add(
    leftThighMesh,
    leftThighPantsMesh,
    leftThighGoreMesh,
    leftLegDistalStump,
    leftShinPivot,
  );
  bodyGroup.add(leftLegPivot, leftLegFullStump);

  // Internal smoothed locomotion & neck-vs-body yaw state (zero GC)
  let gaitPhase = 0;
  let idleTime = 0;
  let smoothForward = 0;
  let smoothRight = 0;
  let smoothSpeed = 0;
  let smoothAirborne = 0;
  let smoothStrideDir = 1;
  let bodyYaw = 0;
  let bodyYawInitialized = false;
  let currentSlimArms = initialSlim;
  let emoteBlend = 0;
  let lastEmoteTime = 0;
  let lastEmoteClip: AnimationClip | null = null;
  let lastEmoteLoop = true;
  let breathPhase = 0;
  let smoothFlinch = 0;
  let crawlBlend = 0;
  let pickupElapsed = -1;
  const PICKUP_DURATION_SEC = 0.48;
  let pickupHandSide: 'left' | 'right' = 'right';

  const NECK_IDLE_LIMIT = 0.78;
  const NECK_MAX_TWIST = 1.15;

  const setSkinTexture = (texture: THREE.Texture) => {
    bodyMat.map = texture;
    fpHeadMat.map = texture;
    overlayMat.map = texture;
    fpOverlayMat.map = texture;
    bodyMat.needsUpdate = true;
    fpHeadMat.needsUpdate = true;
    overlayMat.needsUpdate = true;
    fpOverlayMat.needsUpdate = true;
    for (const partKey of BODY_PART_ORDER) {
      partBodyMats[partKey].map = texture;
      partBodyMats[partKey].needsUpdate = true;
      partOverlayMats[partKey].map = texture;
      partOverlayMats[partKey].needsUpdate = true;
    }
  };

  let isFirstPerson = false;
  let resenhaEyesEnabled = false;
  let highlightedPart: BodyPartId | null = null;

  const setHighlightedPart = (partId: BodyPartId | null) => {
    highlightedPart = partId;
    for (const partKey of BODY_PART_ORDER) {
      const active = partKey === highlightedPart;
      partBodyMats[partKey].emissive.setHex(active ? 0xdbeafe : 0x000000);
      partBodyMats[partKey].emissiveIntensity = active ? 0.36 : 0;
      partOverlayMats[partKey].emissive.setHex(active ? 0xf8fafc : 0x000000);
      partOverlayMats[partKey].emissiveIntensity = active ? 0.42 : 0;
    }
  };

  const syncResenhaVisibility = () => {
    resenhaEyesMesh.visible = resenhaEyesEnabled && !isFirstPerson;
  };

  const setFirstPersonMode = (enabled: boolean) => {
    isFirstPerson = enabled;
    headMesh.material = enabled ? fpHeadMat : partBodyMats.cabeca;
    hatMesh.material = enabled ? fpOverlayMat : partOverlayMats.cabeca;
    headGoreMesh.material = enabled ? fpGoreMat : goreMat;
    const headLayer = enabled ? FIRST_PERSON_EXCLUDED_LAYER : 0;
    setObjectTreeLayer(headGroup, headLayer);
    // Torso and limbs remain visible (layer 0) in 1P so player can see torso, jacket, arms and legs when looking down
    setObjectTreeLayer(torsoGroup, 0);
    syncResenhaVisibility();
  };

  const setResenhaEyes = (enabled: boolean) => {
    resenhaEyesEnabled = enabled;
    syncResenhaVisibility();
  };

  const setSlimArms = (slim: boolean) => {
    currentSlimArms = slim;
    rightUpperArmMesh.geometry = slim ? rightUpperArmSlimGeo : rightUpperArmClassicGeo;
    rightUpperSleeveMesh.geometry = slim ? rightUpperSleeveSlimGeo : rightUpperSleeveClassicGeo;
    rightUpperGoreMesh.geometry = slim ? rightUpperGoreSlimGeo : rightUpperGoreClassicGeo;
    rightForearmMesh.geometry = slim ? rightForearmSlimGeo : rightForearmClassicGeo;
    rightForearmSleeveMesh.geometry = slim ? rightForearmSleeveSlimGeo : rightForearmSleeveClassicGeo;
    rightForearmGoreMesh.geometry = slim ? rightForearmGoreSlimGeo : rightForearmGoreClassicGeo;
    leftUpperArmMesh.geometry = slim ? leftUpperArmSlimGeo : leftUpperArmClassicGeo;
    leftUpperSleeveMesh.geometry = slim ? leftUpperSleeveSlimGeo : leftUpperSleeveClassicGeo;
    leftUpperGoreMesh.geometry = slim ? leftUpperGoreSlimGeo : leftUpperGoreClassicGeo;
    leftForearmMesh.geometry = slim ? leftForearmSlimGeo : leftForearmClassicGeo;
    leftForearmSleeveMesh.geometry = slim ? leftForearmSleeveSlimGeo : leftForearmSleeveClassicGeo;
    leftForearmGoreMesh.geometry = slim ? leftForearmGoreSlimGeo : leftForearmGoreClassicGeo;
    rightArmPivot.position.x = (slim ? 5.53 : 6.03) * PX;
    leftArmPivot.position.x = -(slim ? 5.53 : 6.03) * PX;
  };

  const getEyeDip = () => {
    const totalYDelta = bodyGroup.position.y + (upperBodyGroup.position.y - 12 * PX);
    const crawlDip = crawlBlend * 1.06;
    return THREE.MathUtils.clamp(Math.max(-totalYDelta, crawlDip), -1.2, 1.38);
  };

  // Scratch objects for zero-GC ragdoll pose read/write
  const _offsetVec = new THREE.Vector3();
  const _invParentQ = new THREE.Quaternion();
  const _deltaWorld = new THREE.Vector3();
  const _worldPivotPos = new THREE.Vector3();

  const getRagdollBoneWorldPoses = (out: RagdollBonePoseMap) => {
    root.updateMatrixWorld(true);
    torsoMesh.getWorldPosition(out.torso.pos);
    torsoMesh.getWorldQuaternion(out.torso.quat);
    headMesh.getWorldPosition(out.head.pos);
    headMesh.getWorldQuaternion(out.head.quat);
    rightUpperArmMesh.getWorldPosition(out.rightUpperArm.pos);
    rightUpperArmMesh.getWorldQuaternion(out.rightUpperArm.quat);
    rightForearmMesh.getWorldPosition(out.rightForearm.pos);
    rightForearmMesh.getWorldQuaternion(out.rightForearm.quat);
    leftUpperArmMesh.getWorldPosition(out.leftUpperArm.pos);
    leftUpperArmMesh.getWorldQuaternion(out.leftUpperArm.quat);
    leftForearmMesh.getWorldPosition(out.leftForearm.pos);
    leftForearmMesh.getWorldQuaternion(out.leftForearm.quat);
    rightThighMesh.getWorldPosition(out.rightThigh.pos);
    rightThighMesh.getWorldQuaternion(out.rightThigh.quat);
    rightShinMesh.getWorldPosition(out.rightShin.pos);
    rightShinMesh.getWorldQuaternion(out.rightShin.quat);
    leftThighMesh.getWorldPosition(out.leftThigh.pos);
    leftThighMesh.getWorldQuaternion(out.leftThigh.quat);
    leftShinMesh.getWorldPosition(out.leftShin.pos);
    leftShinMesh.getWorldQuaternion(out.leftShin.quat);
  };

  const placeChildPivotFromWorldPose = (
    parentWorldPos: THREE.Vector3,
    parentWorldQuat: THREE.Quaternion,
    childPivot: THREE.Group,
    childBodyPos: THREE.Vector3,
    childBodyQuat: THREE.Quaternion,
    meshLocalOffsetY: number,
  ) => {
    _offsetVec.set(0, meshLocalOffsetY, 0).applyQuaternion(childBodyQuat);
    _worldPivotPos.copy(childBodyPos).sub(_offsetVec);
    _invParentQ.copy(parentWorldQuat).invert();
    _deltaWorld.copy(_worldPivotPos).sub(parentWorldPos).applyQuaternion(_invParentQ);
    childPivot.position.copy(_deltaWorld);
    childPivot.quaternion.copy(_invParentQ).multiply(childBodyQuat);
  };

  const applyRagdollBoneWorldPoses = (poses: RagdollBonePoseMap) => {
    // Place root/bodyGroup/upperBodyGroup at world origin identity so top-level bone groups act directly in world space
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    bodyGroup.position.set(0, 0, 0);
    bodyGroup.rotation.set(0, 0, 0);
    upperBodyGroup.position.set(0, 0, 0);
    upperBodyGroup.rotation.set(0, 0, 0);

    torsoGroup.position.copy(poses.torso.pos);
    torsoGroup.quaternion.copy(poses.torso.quat);

    _offsetVec.set(0, 4 * PX, 0).applyQuaternion(poses.head.quat);
    headGroup.position.copy(poses.head.pos).sub(_offsetVec);
    headGroup.quaternion.copy(poses.head.quat);

    _offsetVec.set(0, -1 * PX, 0).applyQuaternion(poses.rightUpperArm.quat);
    rightArmPivot.position.copy(poses.rightUpperArm.pos).sub(_offsetVec);
    rightArmPivot.quaternion.copy(poses.rightUpperArm.quat);

    placeChildPivotFromWorldPose(
      rightArmPivot.position,
      rightArmPivot.quaternion,
      rightForearmPivot,
      poses.rightForearm.pos,
      poses.rightForearm.quat,
      -3 * PX,
    );

    _offsetVec.set(0, -1 * PX, 0).applyQuaternion(poses.leftUpperArm.quat);
    leftArmPivot.position.copy(poses.leftUpperArm.pos).sub(_offsetVec);
    leftArmPivot.quaternion.copy(poses.leftUpperArm.quat);

    placeChildPivotFromWorldPose(
      leftArmPivot.position,
      leftArmPivot.quaternion,
      leftForearmPivot,
      poses.leftForearm.pos,
      poses.leftForearm.quat,
      -3 * PX,
    );

    _offsetVec.set(0, -3 * PX, 0).applyQuaternion(poses.rightThigh.quat);
    rightLegPivot.position.copy(poses.rightThigh.pos).sub(_offsetVec);
    rightLegPivot.quaternion.copy(poses.rightThigh.quat);

    placeChildPivotFromWorldPose(
      rightLegPivot.position,
      rightLegPivot.quaternion,
      rightShinPivot,
      poses.rightShin.pos,
      poses.rightShin.quat,
      -3 * PX,
    );

    _offsetVec.set(0, -3 * PX, 0).applyQuaternion(poses.leftThigh.quat);
    leftLegPivot.position.copy(poses.leftThigh.pos).sub(_offsetVec);
    leftLegPivot.quaternion.copy(poses.leftThigh.quat);

    placeChildPivotFromWorldPose(
      leftLegPivot.position,
      leftLegPivot.quaternion,
      leftShinPivot,
      poses.leftShin.pos,
      poses.leftShin.quat,
      -3 * PX,
    );
  };

  // Stand-up animation state (zero-pop transition from Cannon-ES ragdoll with full floor collision clamp)
  let standingUp = false;
  let standUpElapsed = 0;
  let standUpDuration = 1.1;
  let standUpFaceDown = true;
  let standUpLieSide: RagdollLieSide = 'face_down';
  let standUpStartYaw = 0;
  const startCapture: RagdollBonePoseMap = createEmptyRagdollBonePoseMap();

  const _rootInvQ = new THREE.Quaternion();
  const _rootOrigin = new THREE.Vector3();
  const _boneParentWorldQ = new THREE.Quaternion();
  const _boneParentWorldPos = new THREE.Vector3();
  const _qStandTarget = new THREE.Quaternion();
  const _eulStandTarget = new THREE.Euler(0, 0, 0, 'YXZ');
  const _vStandTarget = new THREE.Vector3();
  const _standChestDir = new THREE.Vector3();
  const _standRightDir = new THREE.Vector3();
  const _standUpDir = new THREE.Vector3();
  const _sampleWorldPt = new THREE.Vector3();

  const sampleExtremityMinWorldY = (): number => {
    root.updateMatrixWorld(true);
    let minY = Infinity;
    const checkBox = (obj: THREE.Object3D, hx: number, hy: number, hz: number, cy = 0) => {
      if (!obj.visible) return;
      for (const sx of [-hx, hx]) {
        for (const sy of [-hy + cy, hy + cy]) {
          for (const sz of [-hz, hz]) {
            _sampleWorldPt.set(sx, sy, sz).applyMatrix4(obj.matrixWorld);
            if (_sampleWorldPt.y < minY) minY = _sampleWorldPt.y;
          }
        }
      }
    };
    if (torsoMesh.visible) checkBox(torsoMesh, 4 * PX, 6 * PX, 2 * PX);
    if (headGroup.visible) checkBox(headGroup, 4 * PX, 4 * PX, 4 * PX, 4 * PX);
    if (rightUpperArmMesh.visible) checkBox(rightArmPivot, 2 * PX, 3 * PX, 2 * PX, -1 * PX);
    if (rightForearmPivot.visible) checkBox(rightForearmPivot, 2 * PX, 3 * PX, 2 * PX, -3 * PX);
    if (leftUpperArmMesh.visible) checkBox(leftArmPivot, 2 * PX, 3 * PX, 2 * PX, -1 * PX);
    if (leftForearmPivot.visible) checkBox(leftForearmPivot, 2 * PX, 3 * PX, 2 * PX, -3 * PX);
    if (rightThighMesh.visible) checkBox(rightLegPivot, 2 * PX, 3 * PX, 2 * PX, -3 * PX);
    if (rightShinPivot.visible) checkBox(rightShinPivot, 2 * PX, 3 * PX, 2 * PX, -3 * PX);
    if (leftThighMesh.visible) checkBox(leftLegPivot, 2 * PX, 3 * PX, 2 * PX, -3 * PX);
    if (leftShinPivot.visible) checkBox(leftShinPivot, 2 * PX, 3 * PX, 2 * PX, -3 * PX);
    return Number.isFinite(minY) ? minY : 0;
  };

  const clampRigAboveGround = (groundY = 0, safetyMargin = 0.004) => {
    const minY = sampleExtremityMinWorldY();
    const lift = computeGroundCollisionLift(minY, groundY, safetyMargin);
    if (lift > 0) {
      bodyGroup.position.y += lift;
      root.updateMatrixWorld(true);
    }
  };

  const captureLocalTransform = (
    parentWorldPos: THREE.Vector3,
    parentWorldQuat: THREE.Quaternion,
    childWorldPos: THREE.Vector3,
    childWorldQuat: THREE.Quaternion,
    meshLocalOffsetY: number,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion,
  ) => {
    _offsetVec.set(0, meshLocalOffsetY, 0).applyQuaternion(childWorldQuat);
    _worldPivotPos.copy(childWorldPos).sub(_offsetVec);
    _invParentQ.copy(parentWorldQuat).invert();
    outPos.copy(_worldPivotPos).sub(parentWorldPos).applyQuaternion(_invParentQ);
    outQuat.copy(_invParentQ).multiply(childWorldQuat);
  };

  const beginStandUpAnimation = (
    poses: RagdollBonePoseMap,
    aimYaw: number,
    durationSec = 1.1,
  ) => {
    standingUp = true;
    standUpElapsed = 0;
    standUpDuration = Math.max(0.65, durationSec);

    // Detect prone / supine / lateral resting orientation from torso world axes
    _standChestDir.set(0, 0, -1).applyQuaternion(poses.torso.quat);
    _standRightDir.set(1, 0, 0).applyQuaternion(poses.torso.quat);
    standUpLieSide = classifyRagdollLieSide(_standChestDir.y, _standRightDir.y);
    standUpFaceDown = standUpLieSide === 'face_down' || Math.abs(_standChestDir.y) < 0.48;

    // Derive horizontal facing yaw naturally from ragdoll body orientation so stand-up starts without floor spinning
    _standUpDir.set(0, 1, 0).applyQuaternion(poses.torso.quat); // torso spine up (pelvis -> neck)
    let dirX = standUpFaceDown ? _standUpDir.x : -_standUpDir.x;
    let dirZ = standUpFaceDown ? _standUpDir.z : -_standUpDir.z;
    if (Math.hypot(dirX, dirZ) < 0.18) {
      dirX = standUpFaceDown ? _standChestDir.x : -_standChestDir.x;
      dirZ = standUpFaceDown ? _standChestDir.z : -_standChestDir.z;
    }
    // Steve's front is -Z when rotY = 0 -> rotY = atan2(-dirX, -dirZ)
    standUpStartYaw = Math.hypot(dirX, dirZ) >= 0.12 ? Math.atan2(-dirX, -dirZ) : aimYaw;
    bodyYaw = standUpStartYaw;
    bodyYawInitialized = true;

    _rootOrigin.set(poses.torso.pos.x, 0, poses.torso.pos.z);
    _rootInvQ.setFromAxisAngle(_offsetVec.set(0, 1, 0), standUpStartYaw);
    root.position.copy(_rootOrigin);
    root.rotation.set(0, standUpStartYaw, 0);
    bodyGroup.position.set(0, 0, 0);
    bodyGroup.rotation.set(0, 0, 0);
    upperBodyGroup.position.set(0, 12 * PX, 0);
    upperBodyGroup.rotation.set(0, 0, 0);

    // Upper-body parent world pose at u = 0
    _boneParentWorldPos.set(_rootOrigin.x, 12 * PX, _rootOrigin.z);
    _boneParentWorldQ.copy(_rootInvQ);

    captureLocalTransform(
      _boneParentWorldPos,
      _boneParentWorldQ,
      poses.torso.pos,
      poses.torso.quat,
      0,
      startCapture.torso.pos,
      startCapture.torso.quat,
    );
    captureLocalTransform(
      _boneParentWorldPos,
      _boneParentWorldQ,
      poses.head.pos,
      poses.head.quat,
      4 * PX,
      startCapture.head.pos,
      startCapture.head.quat,
    );
    captureLocalTransform(
      _boneParentWorldPos,
      _boneParentWorldQ,
      poses.rightUpperArm.pos,
      poses.rightUpperArm.quat,
      -1 * PX,
      startCapture.rightUpperArm.pos,
      startCapture.rightUpperArm.quat,
    );
    captureLocalTransform(
      poses.rightUpperArm.pos,
      poses.rightUpperArm.quat,
      poses.rightForearm.pos,
      poses.rightForearm.quat,
      -3 * PX,
      startCapture.rightForearm.pos,
      startCapture.rightForearm.quat,
    );
    // Shift forearm capture offset relative to upperArm pivot instead of upperArm center (+1*PX)
    startCapture.rightForearm.pos.y -= 1 * PX;

    captureLocalTransform(
      _boneParentWorldPos,
      _boneParentWorldQ,
      poses.leftUpperArm.pos,
      poses.leftUpperArm.quat,
      -1 * PX,
      startCapture.leftUpperArm.pos,
      startCapture.leftUpperArm.quat,
    );
    captureLocalTransform(
      poses.leftUpperArm.pos,
      poses.leftUpperArm.quat,
      poses.leftForearm.pos,
      poses.leftForearm.quat,
      -3 * PX,
      startCapture.leftForearm.pos,
      startCapture.leftForearm.quat,
    );
    startCapture.leftForearm.pos.y -= 1 * PX;

    // Legs parent is bodyGroup (at rootOrigin, _rootInvQ)
    captureLocalTransform(
      _rootOrigin,
      _rootInvQ,
      poses.rightThigh.pos,
      poses.rightThigh.quat,
      -3 * PX,
      startCapture.rightThigh.pos,
      startCapture.rightThigh.quat,
    );
    captureLocalTransform(
      poses.rightThigh.pos,
      poses.rightThigh.quat,
      poses.rightShin.pos,
      poses.rightShin.quat,
      -3 * PX,
      startCapture.rightShin.pos,
      startCapture.rightShin.quat,
    );
    startCapture.rightShin.pos.y -= 3 * PX;

    captureLocalTransform(
      _rootOrigin,
      _rootInvQ,
      poses.leftThigh.pos,
      poses.leftThigh.quat,
      -3 * PX,
      startCapture.leftThigh.pos,
      startCapture.leftThigh.quat,
    );
    captureLocalTransform(
      poses.leftThigh.pos,
      poses.leftThigh.quat,
      poses.leftShin.pos,
      poses.leftShin.quat,
      -3 * PX,
      startCapture.leftShin.pos,
      startCapture.leftShin.quat,
    );
    startCapture.leftShin.pos.y -= 3 * PX;

    // Immediately apply exact u=0 frame so there is zero 1-frame discontinuity
    torsoGroup.position.copy(startCapture.torso.pos);
    torsoGroup.quaternion.copy(startCapture.torso.quat);
    headGroup.position.copy(startCapture.head.pos);
    headGroup.quaternion.copy(startCapture.head.quat);
    rightArmPivot.position.copy(startCapture.rightUpperArm.pos);
    rightArmPivot.quaternion.copy(startCapture.rightUpperArm.quat);
    rightForearmPivot.position.copy(startCapture.rightForearm.pos);
    rightForearmPivot.quaternion.copy(startCapture.rightForearm.quat);
    leftArmPivot.position.copy(startCapture.leftUpperArm.pos);
    leftArmPivot.quaternion.copy(startCapture.leftUpperArm.quat);
    leftForearmPivot.position.copy(startCapture.leftForearm.pos);
    leftForearmPivot.quaternion.copy(startCapture.leftForearm.quat);
    rightLegPivot.position.copy(startCapture.rightThigh.pos);
    rightLegPivot.quaternion.copy(startCapture.rightThigh.quat);
    rightShinPivot.position.copy(startCapture.rightShin.pos);
    rightShinPivot.quaternion.copy(startCapture.rightShin.quat);
    leftLegPivot.position.copy(startCapture.leftThigh.pos);
    leftLegPivot.quaternion.copy(startCapture.leftThigh.quat);
    leftShinPivot.position.copy(startCapture.leftShin.pos);
    leftShinPivot.quaternion.copy(startCapture.leftShin.quat);
  };

  const cancelStandUpAnimation = () => {
    standingUp = false;
    standUpElapsed = 0;
  };

  const restoreHierarchyAfterRagdoll = (torsoWorldPos: THREE.Vector3, aimYaw: number) => {
    standingUp = false;
    standUpElapsed = 0;
    bodyYaw = aimYaw;
    bodyYawInitialized = true;
    root.position.set(torsoWorldPos.x, 0, torsoWorldPos.z);
    root.rotation.y = bodyYaw;
    bodyGroup.position.set(0, Math.max(-0.55, torsoWorldPos.y - 18 * PX), 0);
    bodyGroup.rotation.set(0, 0, 0);
    upperBodyGroup.position.set(0, 12 * PX, 0);
    upperBodyGroup.rotation.set(0, 0, 0);
    torsoGroup.position.set(0, 6 * PX, 0);
    torsoGroup.rotation.set(0, 0, 0);
    rightForearmPivot.position.set(0, -4 * PX, 0);
    leftForearmPivot.position.set(0, -4 * PX, 0);
    rightShinPivot.position.set(0, -6 * PX, 0);
    leftShinPivot.position.set(0, -6 * PX, 0);
  };

  const smoothstep01 = (edge0: number, edge1: number, x: number): number => {
    const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  const eval3Key = (u: number, k1: number, k2: number, k3 = 0): number => {
    if (u <= 0.36) {
      return k1;
    }
    if (u <= 0.72) {
      return THREE.MathUtils.lerp(k1, k2, smoothstep01(0.36, 0.72, u));
    }
    return THREE.MathUtils.lerp(k2, k3, smoothstep01(0.72, 1.0, u));
  };

  const blendBoneToTarget = (
    group: THREE.Group,
    captured: BoneWorldTransform,
    tx: number,
    ty: number,
    tz: number,
    rx: number,
    ry: number,
    rz: number,
    blend: number,
    order: THREE.EulerOrder = 'YXZ',
  ) => {
    _vStandTarget.set(tx, ty, tz);
    _eulStandTarget.set(rx, ry, rz, order);
    _qStandTarget.setFromEuler(_eulStandTarget);
    if (blend >= 0.999) {
      group.position.copy(_vStandTarget);
      group.quaternion.copy(_qStandTarget);
    } else {
      group.position.copy(captured.pos).lerp(_vStandTarget, blend);
      group.quaternion.copy(captured.quat).slerp(_qStandTarget, blend);
    }
  };

  const updateStandUpFrame = (dt: number, aimYaw: number, aimPitch: number) => {
    standUpElapsed += dt;
    const u = THREE.MathUtils.clamp(standUpElapsed / standUpDuration, 0, 1);
    const blend = smoothstep01(0.0, 0.36, u);
    const yawTurn = smoothstep01(0.32, 1.0, u);
    const shoulderX = (currentSlimArms ? 5.53 : 6.03) * PX;
    const bothLegsLost =
      currentLimbLoss.pernaEsquerda !== 'none' && currentLimbLoss.pernaDireita !== 'none';

    bodyYaw = standUpStartYaw + shortestAngleDiff(aimYaw, standUpStartYaw) * yawTurn;
    root.rotation.y = bodyYaw;

    // Se ambas as pernas foram perdidas, levanta apenas até a postura de rastejar sem atravessar o chão
    const endBodyY = bothLegsLost ? -9.4 * PX : 0;
    const endBodyRotX = bothLegsLost ? -1.22 : 0;
    const endUpperRotX = bothLegsLost ? 0.44 : 0;

    // Rotaciona ao redor do ponto de apoio e eleva o pivô gradualmente, incluindo rolamento lateral
    const sideRoll =
      standUpLieSide === 'side_left'
        ? eval3Key(u, -0.82, -0.22, 0)
        : standUpLieSide === 'side_right'
          ? eval3Key(u, 0.82, 0.22, 0)
          : 0;

    const bodyY = standUpFaceDown
      ? eval3Key(u, -4.5 * PX, bothLegsLost ? -6.5 * PX : -2.6 * PX, endBodyY)
      : eval3Key(u, -5.2 * PX, bothLegsLost ? -6.8 * PX : -2.8 * PX, endBodyY);
    const bodyRotX = standUpFaceDown
      ? eval3Key(u, -1.18, bothLegsLost ? -1.22 : -0.35, endBodyRotX)
      : eval3Key(u, 0.98, bothLegsLost ? -0.9 : -0.22, endBodyRotX);
    const upperRotX = standUpFaceDown
      ? eval3Key(u, 0.22, bothLegsLost ? 0.38 : -0.18, endUpperRotX)
      : eval3Key(u, -0.52, bothLegsLost ? 0.32 : -0.25, endUpperRotX);
    const headRotX = standUpFaceDown
      ? eval3Key(u, 0.68, 0.35, bothLegsLost ? 0.68 : aimPitch * 0.84)
      : eval3Key(u, -0.42, 0.28, bothLegsLost ? 0.68 : aimPitch * 0.84);

    const rArmX = standUpFaceDown ? eval3Key(u, 1.12, 0.38, bothLegsLost ? -0.9 : 0) : eval3Key(u, -0.85, 0.85, bothLegsLost ? -0.9 : 0);
    const lArmX = standUpFaceDown ? eval3Key(u, 1.12, 0.62, bothLegsLost ? -0.9 : 0) : eval3Key(u, -0.85, 0.75, bothLegsLost ? -0.9 : 0);
    const rArmZ = standUpFaceDown ? eval3Key(u, 0.24, 0.16, 0.045) : eval3Key(u, 0.32, 0.14, 0.045);
    const lArmZ = standUpFaceDown ? eval3Key(u, -0.24, -0.16, -0.045) : eval3Key(u, -0.32, -0.14, -0.045);
    const rForeX = standUpFaceDown ? eval3Key(u, 0.38, 0.55, bothLegsLost ? -0.45 : 0) : eval3Key(u, 0.60, 0.45, bothLegsLost ? -0.45 : 0);
    const lForeX = standUpFaceDown ? eval3Key(u, 0.38, 0.45, bothLegsLost ? -0.45 : 0) : eval3Key(u, 0.60, 0.45, bothLegsLost ? -0.45 : 0);

    const rLegX = standUpFaceDown ? eval3Key(u, 1.05, 0.95, 0) : eval3Key(u, 1.05, 0.88, 0);
    const lLegX = standUpFaceDown ? eval3Key(u, 0.85, -0.22, 0) : eval3Key(u, 0.90, 0.68, 0);
    const rShinX = standUpFaceDown ? eval3Key(u, -1.68, -1.28, 0) : eval3Key(u, -1.48, -1.35, 0);
    const lShinX = standUpFaceDown ? eval3Key(u, -1.58, -0.82, 0) : eval3Key(u, -1.35, -1.18, 0);

    bodyGroup.position.set(0, bodyY * blend, 0);
    bodyGroup.rotation.set(bodyRotX * blend, 0, sideRoll * blend);
    upperBodyGroup.position.set(0, 12 * PX, 0);
    upperBodyGroup.rotation.set(upperRotX * blend, 0, 0);

    blendBoneToTarget(torsoGroup, startCapture.torso, 0, 6 * PX, 0, 0, 0, 0, blend, 'XYZ');
    blendBoneToTarget(headGroup, startCapture.head, 0, 12.02 * PX, 0, headRotX, 0, 0, blend, 'YXZ');

    blendBoneToTarget(rightArmPivot, startCapture.rightUpperArm, shoulderX, 10 * PX, 0, rArmX, 0, rArmZ, blend, 'YXZ');
    blendBoneToTarget(rightForearmPivot, startCapture.rightForearm, 0, -4 * PX, 0, rForeX, 0, 0, blend, 'YXZ');

    blendBoneToTarget(leftArmPivot, startCapture.leftUpperArm, -shoulderX, 10 * PX, 0, lArmX, 0, lArmZ, blend, 'YXZ');
    blendBoneToTarget(leftForearmPivot, startCapture.leftForearm, 0, -4 * PX, 0, lForeX, 0, 0, blend, 'YXZ');

    blendBoneToTarget(rightLegPivot, startCapture.rightThigh, 2.02 * PX, 11.98 * PX, 0, rLegX, 0, 0, blend, 'YXZ');
    blendBoneToTarget(rightShinPivot, startCapture.rightShin, 0, -6 * PX, 0, rShinX, 0, 0, blend, 'YXZ');

    blendBoneToTarget(leftLegPivot, startCapture.leftThigh, -2.02 * PX, 11.98 * PX, 0, lLegX, 0, 0, blend, 'YXZ');
    blendBoneToTarget(leftShinPivot, startCapture.leftShin, 0, -6 * PX, 0, lShinX, 0, 0, blend, 'YXZ');

    // Garante em TODOS os frames que nenhuma parte do corpo atravesse o chão (y >= 0)
    clampRigAboveGround(0, 0.004);

    if (u >= 1) {
      standingUp = false;
      standUpElapsed = 0;
    }
  };

  const triggerPickupAnimation = (handSide: 'left' | 'right' = 'right') => {
    pickupElapsed = 0;
    pickupHandSide = handSide;
  };

  const applyTPose = () => {
    const shoulderX = (currentSlimArms ? 5.53 : 6.03) * PX;
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    bodyGroup.position.set(0, 0, 0);
    bodyGroup.rotation.set(0, 0, 0);
    upperBodyGroup.position.set(0, 12 * PX, 0);
    upperBodyGroup.rotation.set(0, 0, 0);
    torsoGroup.position.set(0, 6 * PX, 0);
    torsoGroup.rotation.set(0, 0, 0);
    headGroup.position.set(0, 12.02 * PX, 0);
    headGroup.rotation.set(0, 0, 0);
    rightArmPivot.position.set(shoulderX, 10 * PX, 0);
    rightArmPivot.rotation.set(0, 0, Math.PI * 0.44);
    rightForearmPivot.position.set(0, -4 * PX, 0);
    rightForearmPivot.rotation.set(0, 0, 0);
    leftArmPivot.position.set(-shoulderX, 10 * PX, 0);
    leftArmPivot.rotation.set(0, 0, -Math.PI * 0.44);
    leftForearmPivot.position.set(0, -4 * PX, 0);
    leftForearmPivot.rotation.set(0, 0, 0);
    rightLegPivot.position.set(2.02 * PX, 11.98 * PX, 0);
    rightLegPivot.rotation.set(0, 0, 0.04);
    rightShinPivot.position.set(0, -6 * PX, 0);
    rightShinPivot.rotation.set(0, 0, 0);
    leftLegPivot.position.set(-2.02 * PX, 11.98 * PX, 0);
    leftLegPivot.rotation.set(0, 0, -0.04);
    leftShinPivot.position.set(0, -6 * PX, 0);
    leftShinPivot.rotation.set(0, 0, 0);
  };

  const updateLocomotion = ({
    dt,
    aimYaw,
    aimPitch,
    localForward,
    localRight,
    moveSpeedNorm,
    grounded,
    landingDip,
    thirdPersonBlend,
    swingProgress = 0,
    isSwinging = false,
    lockBodyToAim = false,
    emote = null,
    ragdoll = null,
    throwCharge = 0,
    throwHand = 'right',
    hasRightItem = false,
    hasLeftItem = false,
    medical = null,
  }: LocomotionState) => {
    idleTime += dt;
    if (!bodyYawInitialized) {
      bodyYaw = aimYaw;
      bodyYawInitialized = true;
    }

    if (ragdoll && ragdoll.active) {
      // Physical Cannon-ES ragdoll drives bone transforms externally via applyRagdollBoneWorldPoses
      return;
    }

    if (standingUp) {
      updateStandUpFrame(dt, aimYaw, aimPitch);
      return;
    }

    if (emote) {
      lastEmoteClip = emote.clip;
      lastEmoteTime = emote.time;
      lastEmoteLoop = emote.loop;
    }
    const targetEmoteBlend = emote ? 1 : 0;
    const isUsingEmotecraft = Boolean((emote?.clip ?? lastEmoteClip)?.parts);
    emoteBlend = THREE.MathUtils.damp(
      emoteBlend,
      targetEmoteBlend,
      isUsingEmotecraft ? (emote ? 22 : 16) : emote ? 9.5 : 12,
      dt,
    );

    smoothForward = THREE.MathUtils.damp(smoothForward, localForward, 12, dt);
    smoothRight = THREE.MathUtils.damp(smoothRight, localRight, 12, dt);
    smoothSpeed = THREE.MathUtils.damp(smoothSpeed, moveSpeedNorm, 11, dt);
    smoothAirborne = THREE.MathUtils.damp(smoothAirborne, grounded ? 0 : 1, 12, dt);

    const moveBlend = THREE.MathUtils.clamp(smoothSpeed, 0, 1);
    const sprintBoost = THREE.MathUtils.clamp(smoothSpeed - 1, 0, 0.85);
    const sprintBlend = THREE.MathUtils.clamp((smoothSpeed - 1.05) / 0.55, 0, 1);

    const targetStrideDir = smoothForward < -0.15 ? -1 : 1;
    smoothStrideDir = THREE.MathUtils.damp(smoothStrideDir, targetStrideDir, 10, dt);

    if (smoothSpeed > 0.04) {
      const cadence = 6.8 + smoothSpeed * 3.85 + sprintBlend * 0.9;
      gaitPhase += dt * cadence * smoothStrideDir * (grounded ? 1 : 0.35);
    }

    if (lockBodyToAim) {
      bodyYaw = aimYaw;
    } else if (emoteBlend > 0.25) {
      const diff = shortestAngleDiff(aimYaw, bodyYaw);
      if (Math.abs(diff) > NECK_IDLE_LIMIT * 0.9) {
        const excess = diff - Math.sign(diff) * (NECK_IDLE_LIMIT * 0.9);
        bodyYaw += excess * (1 - Math.exp(-9 * dt));
      }
    } else if (smoothSpeed > 0.08) {
      const turnWeight = THREE.MathUtils.clamp(smoothSpeed * 1.35, 0, 1);
      const yawScale = 0.4 + 0.6 * thirdPersonBlend;
      const diagAngle = Math.atan2(
        smoothRight * targetStrideDir,
        Math.max(0.42, Math.abs(smoothForward) + 0.42),
      );
      const travelOffset = -diagAngle * 0.88 * turnWeight * yawScale;
      const targetBodyYaw = aimYaw + travelOffset;
      const diff = shortestAngleDiff(targetBodyYaw, bodyYaw);
      bodyYaw += diff * (1 - Math.exp(-8.5 * dt));
    } else {
      const diff = shortestAngleDiff(aimYaw, bodyYaw);
      if (Math.abs(diff) > NECK_IDLE_LIMIT) {
        const excess = diff - Math.sign(diff) * NECK_IDLE_LIMIT;
        bodyYaw += excess * (1 - Math.exp(-11 * dt));
      }
    }

    root.rotation.y = bodyYaw;

    const rawNeckYaw = shortestAngleDiff(aimYaw, bodyYaw);
    const totalNeckYaw = THREE.MathUtils.clamp(rawNeckYaw, -NECK_MAX_TWIST, NECK_MAX_TWIST);

    const sinGait = Math.sin(gaitPhase);
    const cosGait = Math.cos(gaitPhase);
    const groundWeight = 1 - smoothAirborne * 0.65;
    const strideAmp = (0.58 + sprintBoost * 0.56) * moveBlend * groundWeight;

    const strafeNorm = THREE.MathUtils.clamp(smoothRight, -1.2, 1.2);
    const strafeWeight = Math.min(1, Math.abs(strafeNorm)) * (1 - smoothAirborne * 0.5);
    const lateralSwing = cosGait * 0.14 * strafeWeight;

    const swingSin = isSwinging ? Math.sin(swingProgress * Math.PI) : 0;
    const swingSqrt = isSwinging ? Math.sin(Math.sqrt(swingProgress) * Math.PI) : 0;

    const emotePose =
      emoteBlend > 0.002 && lastEmoteClip
        ? sampleAnimationClip(lastEmoteClip, lastEmoteTime, lastEmoteLoop)
        : createNeutralEmotePose();

    const useZyxOrder = emoteBlend > 0.002 && emotePose.isEmotecraft;
    const activeEulerOrder: THREE.EulerOrder = useZyxOrder ? 'ZYX' : 'YXZ';
    bodyGroup.rotation.order = useZyxOrder ? 'ZYX' : 'XYZ';
    upperBodyGroup.rotation.order = useZyxOrder ? 'ZYX' : 'XYZ';
    headGroup.rotation.order = activeEulerOrder;
    rightArmPivot.rotation.order = activeEulerOrder;
    leftArmPivot.rotation.order = activeEulerOrder;
    rightLegPivot.rotation.order = activeEulerOrder;
    leftLegPivot.rotation.order = activeEulerOrder;

    const isCrawling = Boolean(medical?.isCrawling);
    crawlBlend = THREE.MathUtils.damp(crawlBlend, isCrawling ? 1 : 0, 9, dt);

    if (pickupElapsed >= 0) {
      pickupElapsed += dt;
      if (pickupElapsed >= PICKUP_DURATION_SEC) {
        pickupElapsed = -1;
      }
    }
    const pickupWave =
      pickupElapsed >= 0
        ? Math.sin(THREE.MathUtils.clamp(pickupElapsed / PICKUP_DURATION_SEC, 0, 1) * Math.PI)
        : 0;

    // Body rotation & displacement (counter-rotate hips during sprint, crawl pitch, pickup crouch, or apply emote body transform)
    const targetHipTwist = THREE.MathUtils.lerp(
      -sinGait * 0.08 * sprintBlend * (1 - smoothAirborne) * (1 - crawlBlend),
      emotePose.bodyYaw,
      emoteBlend,
    );

    const hasLeftArm =
      !medical ||
      (medical.partVisuals.bracoEsquerdo.limbLoss === 'none' && medical.injuredLeftArm < 0.95);
    const hasRightArm =
      !medical ||
      (medical.partVisuals.bracoDireito.limbLoss === 'none' && medical.injuredRightArm < 0.95);
    const armCount = (hasLeftArm ? 1 : 0) + (hasRightArm ? 1 : 0);

    // Realistic belly-down crawl rotation: flat face down on ground (-Math.PI/2)
    const crawlBodyPitch = -Math.PI * 0.495 * crawlBlend;
    // Torso sway and twist as each arm reaches and pulls
    const crawlPullCycle = sinGait;
    const crawlBodyRoll =
      armCount === 2
        ? crawlPullCycle * 0.12 * moveBlend * crawlBlend
        : armCount === 1
          ? (hasLeftArm ? -0.16 : 0.16) * Math.abs(crawlPullCycle) * moveBlend * crawlBlend
          : Math.sin(idleTime * 4) * 0.08 * moveBlend * crawlBlend;

    const targetBodyPitch = THREE.MathUtils.lerp(crawlBodyPitch, emotePose.bodyPitch, emoteBlend);
    const targetBodyRoll = THREE.MathUtils.lerp(crawlBodyRoll, emotePose.bodyRoll, emoteBlend);
    bodyGroup.rotation.y = THREE.MathUtils.damp(bodyGroup.rotation.y, targetHipTwist, 18, dt);
    bodyGroup.rotation.x = THREE.MathUtils.damp(bodyGroup.rotation.x, targetBodyPitch, 18, dt);
    bodyGroup.rotation.z = THREE.MathUtils.damp(bodyGroup.rotation.z, targetBodyRoll, 18, dt);


    const forwardClamp = THREE.MathUtils.clamp(smoothForward, -1, 1.75);
    const sprintLean =
      forwardClamp > 0
        ? -forwardClamp * (0.065 + 0.11 * sprintBlend)
        : -forwardClamp * 0.055;

    const breathRate = medical ? medical.breathRate : 1.9;
    const breathDepth = medical ? medical.breathDepth : 0.16;
    breathPhase += dt * breathRate;
    const breathCycle = Math.sin(breathPhase);
    smoothFlinch = THREE.MathUtils.damp(smoothFlinch, medical ? medical.painFlinch : 0, 18, dt);

    const limpAmt = medical ? medical.limpIntensity : 0;
    const limpSide = medical ? medical.limpSide : 0;
    const injuredArmR = medical ? medical.injuredRightArm : 0;
    const injuredArmL = medical ? medical.injuredLeftArm : 0;
    const hunchAmt = medical ? medical.trunkHunch : 0;

    // Asymmetric limp stride dip & torso compensation when leg is injured
    const limpStepWave = limpSide !== 0 ? Math.max(0, Math.sin(gaitPhase * limpSide)) : 0;
    const limpHipDip = limpAmt * limpStepWave * 0.085 * moveBlend * (1 - smoothAirborne) * (1 - crawlBlend);
    const limpSwayZ = limpSide * limpAmt * (0.075 + 0.11 * limpStepWave * moveBlend) * (1 - crawlBlend);

    const crawlShoulderLift =
      armCount === 2
        ? Math.abs(sinGait) * 0.14 * moveBlend * crawlBlend
        : armCount === 1
          ? Math.abs(sinGait) * 0.10 * moveBlend * crawlBlend
          : 0;
    const standUpperY =
      (sinGait * (0.085 + 0.14 * sprintBlend) * moveBlend +
        totalNeckYaw * 0.24 +
        swingSin * 0.24 +
        smoothFlinch * 0.16) *
        (1 - crawlBlend) +
      (armCount === 2
        ? sinGait * 0.16 * moveBlend
        : armCount === 0
          ? Math.sin(idleTime * 4.2) * 0.22 * moveBlend
          : 0) *
        crawlBlend;
    const standUpperX =
      (sprintLean * moveBlend -
        Math.abs(cosGait) * 0.03 * sprintBlend * (1 - smoothAirborne) +
        swingSin * 0.09 -
        hunchAmt * 0.22 -
        breathCycle * 0.028 * breathDepth +
        smoothFlinch * 0.24) *
        (1 - crawlBlend) +
      (0.36 * (armCount > 0 ? 1 : 0.35) + crawlShoulderLift) * crawlBlend -
      pickupWave * 0.56 * (1 - crawlBlend);
    const standUpperZ =
      (-strafeNorm * 0.055 * moveBlend +
        cosGait * (0.025 + 0.045 * sprintBlend) * moveBlend +
        limpSwayZ -
        smoothFlinch * 0.14) *
      (1 - crawlBlend);

    const emoteUpperY =
      emotePose.upperY + (emotePose.isEmotecraft ? 0 : totalNeckYaw * 0.18) + swingSin * 0.24;
    const emoteUpperX = emotePose.upperX + swingSin * 0.09;
    const emoteUpperZ = emotePose.upperZ;

    const targetUpperY = THREE.MathUtils.lerp(standUpperY, emoteUpperY, emoteBlend);
    const targetUpperX = THREE.MathUtils.lerp(standUpperX, emoteUpperX, emoteBlend);
    const targetUpperZ = THREE.MathUtils.lerp(standUpperZ, emoteUpperZ, emoteBlend);

    const rotDamp = emotePose.isEmotecraft ? 24 : 15;
    upperBodyGroup.rotation.y = THREE.MathUtils.damp(upperBodyGroup.rotation.y, targetUpperY, rotDamp, dt);
    upperBodyGroup.rotation.x = THREE.MathUtils.damp(upperBodyGroup.rotation.x, targetUpperX, rotDamp, dt);
    upperBodyGroup.rotation.z = THREE.MathUtils.damp(upperBodyGroup.rotation.z, targetUpperZ, rotDamp, dt);

    const standHeadY = totalNeckYaw - upperBodyGroup.rotation.y - bodyGroup.rotation.y;
    const standHeadX =
      (aimPitch * 0.84 - upperBodyGroup.rotation.x * 0.9 - smoothFlinch * 0.26) * (1 - crawlBlend) +
      (1.08 + aimPitch * 0.42) * crawlBlend;
    const standHeadZ = -strafeNorm * 0.04 * moveBlend - upperBodyGroup.rotation.z * 0.55 + smoothFlinch * 0.18;

    const usePureEmoteHead = emotePose.isEmotecraft && (emotePose.hasHeadPose || lockBodyToAim);
    const emoteHeadY = usePureEmoteHead
      ? emotePose.headY
      : (lockBodyToAim ? 0 : totalNeckYaw * 0.68 - bodyGroup.rotation.y * 0.4) +
        emotePose.headY -
        upperBodyGroup.rotation.y * 0.5;
    const emoteHeadX = usePureEmoteHead
      ? emotePose.headX
      : (lockBodyToAim ? 0 : aimPitch * 0.42) + emotePose.headX - upperBodyGroup.rotation.x * 0.4;
    const emoteHeadZ = emotePose.headZ;

    headGroup.rotation.y = THREE.MathUtils.lerp(standHeadY, emoteHeadY, emoteBlend);
    headGroup.rotation.x = THREE.MathUtils.lerp(standHeadX, emoteHeadX, emoteBlend);
    headGroup.rotation.z = THREE.MathUtils.lerp(standHeadZ, emoteHeadZ, emoteBlend);

    const idleWeight = (1 - moveBlend) * (1 - smoothAirborne);
    const idleArmSway = Math.sin(idleTime * 1.9) * 0.032 * idleWeight;
    const idleArmLift =
      ((Math.sin(idleTime * 1.9 + 0.6) * 0.5 + 0.5) * 0.025 + breathCycle * 0.02 * breathDepth) *
      idleWeight;

    const airLegR = 0.28 * smoothAirborne;
    const airLegL = -0.22 * smoothAirborne;
    const airArmOut = 0.24 * smoothAirborne;
    const airArmPitch = -0.35 * smoothAirborne;

    const legCurveR =
      sinGait >= 0 ? sinGait * (1 + 0.14 * sprintBlend) : sinGait * (1 + 0.05 * sprintBlend);
    const legCurveL =
      -sinGait >= 0 ? -sinGait * (1 + 0.14 * sprintBlend) : -sinGait * (1 + 0.05 * sprintBlend);

    const rLegDampScale = limpSide === 1 ? 1 - limpAmt * 0.42 : 1;
    const lLegDampScale = limpSide === -1 ? 1 - limpAmt * 0.42 : 1;

    const standRightLegX =
      (legCurveR * strideAmp * rLegDampScale + airLegR + (limpSide === 1 ? limpAmt * 0.18 : 0)) *
        (1 - crawlBlend) +
      pickupWave * 0.42 * (1 - crawlBlend);
    const standLeftLegX =
      (legCurveL * strideAmp * lLegDampScale + airLegL + (limpSide === -1 ? limpAmt * 0.18 : 0)) *
        (1 - crawlBlend) +
      pickupWave * 0.34 * (1 - crawlBlend);
    const standRightLegZ = Math.max(0, lateralSwing) + 0.02 * Math.abs(strafeNorm);
    const standLeftLegZ = Math.min(0, lateralSwing) - 0.02 * Math.abs(strafeNorm);

    const targetRightLegX = THREE.MathUtils.lerp(standRightLegX, emotePose.rightLegX, emoteBlend);
    const targetLeftLegX = THREE.MathUtils.lerp(standLeftLegX, emotePose.leftLegX, emoteBlend);
    const targetRightLegY = THREE.MathUtils.lerp(0, emotePose.rightLegY, emoteBlend);
    const targetLeftLegY = THREE.MathUtils.lerp(0, emotePose.leftLegY, emoteBlend);
    const targetRightLegZ = THREE.MathUtils.lerp(standRightLegZ, emotePose.rightLegZ, emoteBlend);
    const targetLeftLegZ = THREE.MathUtils.lerp(standLeftLegZ, emotePose.leftLegZ, emoteBlend);

    const limbRotDamp = emotePose.isEmotecraft ? 24 : 16;
    rightLegPivot.rotation.x = THREE.MathUtils.damp(rightLegPivot.rotation.x, targetRightLegX, limbRotDamp, dt);
    leftLegPivot.rotation.x = THREE.MathUtils.damp(leftLegPivot.rotation.x, targetLeftLegX, limbRotDamp, dt);
    rightLegPivot.rotation.y = THREE.MathUtils.damp(rightLegPivot.rotation.y, targetRightLegY, limbRotDamp, dt);
    leftLegPivot.rotation.y = THREE.MathUtils.damp(leftLegPivot.rotation.y, targetLeftLegY, limbRotDamp, dt);
    rightLegPivot.rotation.z = THREE.MathUtils.damp(rightLegPivot.rotation.z, targetRightLegZ, limbRotDamp, dt);
    leftLegPivot.rotation.z = THREE.MathUtils.damp(leftLegPivot.rotation.z, targetLeftLegZ, limbRotDamp, dt);

    const armAmp = strideAmp * (0.92 + 0.18 * sprintBlend);
    const armForwardBias = 0.34 * sprintBlend * (1 - smoothAirborne);

    // Realistic alternating arm-pull crawling kinematics with floor-contact IK:
    // +angle rotates hanging arm toward head (-Z world forward, -Y world ground):
    //   armX ~ 2.62 = extended forward reaching onto floor; armX ~ 1.78 = pulled back beside ribs.
    const computeCrawlArmPose = (phaseRad: number, sideSign: -1 | 1, hasArm: boolean) => {
      if (!hasArm) {
        return { armX: 0.12, armZ: sideSign * 0.06, foreX: 0 };
      }
      const s = Math.sin(phaseRad);
      const c = Math.cos(phaseRad);
      const isPulling = s >= 0;
      const pullProgress = THREE.MathUtils.clamp((1 - c) * 0.5, 0, 1); // 0 at reach start, 1 at pull end
      const activeArmX = isPulling
        ? THREE.MathUtils.lerp(2.62, 1.76, pullProgress)
        : THREE.MathUtils.lerp(1.76, 2.62, 1 - pullProgress);
      const activeForeX = isPulling
        ? THREE.MathUtils.lerp(0.14, -0.92, pullProgress)
        : THREE.MathUtils.lerp(-0.92, 0.14, 1 - pullProgress) - 0.35 * Math.abs(s);
      const activeArmZ =
        sideSign *
        (isPulling
          ? THREE.MathUtils.lerp(0.24, 0.56, pullProgress)
          : THREE.MathUtils.lerp(0.56, 0.24, 1 - pullProgress) + 0.22 * Math.abs(s));

      const idleArmX = 2.28;
      const idleForeX = -0.68;
      const idleArmZ = sideSign * 0.30;

      const armX = THREE.MathUtils.lerp(idleArmX, activeArmX, moveBlend);
      let foreX = THREE.MathUtils.lerp(idleForeX, activeForeX, moveBlend);
      const armZ = THREE.MathUtils.lerp(idleArmZ, activeArmZ, moveBlend);

      // Analytical ground-contact clamp so hands/elbows never clip below ground y=0
      const approxShoulderH = 0.33 + Math.abs(s) * 0.04 * moveBlend;
      const L1 = 6 * PX;
      const L2 = 6 * PX;
      const elbowDrop = L1 * Math.sin(armX) * Math.cos(armZ);
      const handDrop = elbowDrop + L2 * Math.sin(armX + foreX) * Math.cos(armZ);
      const maxDrop = Math.max(0.08, approxShoulderH - 0.028);
      if (handDrop > maxDrop) {
        const excess = (handDrop - maxDrop) / Math.max(0.1, L2 * Math.cos(armZ));
        foreX = Math.max(-1.45, foreX - excess * 0.9);
      }
      return { armX, armZ, foreX };
    };

    const crawlL = computeCrawlArmPose(gaitPhase, -1, hasLeftArm);
    const crawlR = computeCrawlArmPose(gaitPhase + (armCount === 2 ? Math.PI : 0), 1, hasRightArm);
    const crawlPullL = crawlL.armX * crawlBlend;
    const crawlPullR = crawlR.armX * crawlBlend;
    const crawlSpreadL = crawlL.armZ * crawlBlend;
    const crawlSpreadR = crawlR.armZ * crawlBlend;

    const pickupReachR = pickupHandSide === 'right' ? pickupWave * 1.15 : pickupWave * 0.25;
    const pickupReachL = pickupHandSide === 'left' ? pickupWave * 1.15 : pickupWave * 0.25;

    let standRightArmX =
      ((-sinGait * armAmp + armForwardBias + idleArmSway + airArmPitch) * (1 - injuredArmR * 0.72) +
        injuredArmR * 0.24) *
        (1 - crawlBlend) +
      crawlPullR +
      pickupReachR;
    let standLeftArmX =
      ((sinGait * armAmp + armForwardBias - idleArmSway + airArmPitch) * (1 - injuredArmL * 0.72) +
        injuredArmL * 0.24) *
        (1 - crawlBlend) +
      crawlPullL +
      pickupReachL;
    const armSprintFlare = 0.065 * sprintBlend;
    let standRightArmZ =
      (0.045 + armSprintFlare + idleArmLift + Math.abs(sinGait) * 0.055 * moveBlend + airArmOut) *
        (1 - injuredArmR * 0.55) -
      injuredArmR * 0.08 +
      crawlSpreadR;
    let standLeftArmZ =
      (-0.045 - armSprintFlare - idleArmLift - Math.abs(sinGait) * 0.055 * moveBlend - airArmOut) *
        (1 - injuredArmL * 0.55) +
      injuredArmL * 0.08 +
      crawlSpreadL;
    const standLeftArmY = -Math.max(0, sinGait) * 0.22 * sprintBlend * (1 - smoothAirborne) * (1 - injuredArmL * 0.7);
    const standRightArmY = Math.max(0, -sinGait) * 0.22 * sprintBlend * (1 - smoothAirborne) * (1 - injuredArmR * 0.7);

    const fpFactor = 1 - thirdPersonBlend;
    const holdRightBlend = hasRightItem ? (1 - crawlBlend) * (1 - injuredArmR * 0.28) : 0;
    const holdLeftBlend = hasLeftItem ? (1 - crawlBlend) * (1 - injuredArmL * 0.28) : 0;
    const fpPitchFollow = THREE.MathUtils.clamp(aimPitch, -0.7, 0.7) * 0.48 * fpFactor;
    standRightArmX += ((0.56 + 0.62 * fpFactor) + fpPitchFollow) * holdRightBlend;
    standLeftArmX += ((0.56 + 0.62 * fpFactor) + fpPitchFollow) * holdLeftBlend;
    standRightArmZ -= (0.08 + 0.16 * fpFactor) * holdRightBlend;
    standLeftArmZ += (0.08 + 0.16 * fpFactor) * holdLeftBlend;

    // Q throw cocking recoil feedback
    if (throwCharge && throwCharge > 0) {
      const charge = THREE.MathUtils.clamp(throwCharge, 0, 1);
      const ease = 1 - Math.pow(1 - charge, 2);
      if (throwHand === 'left') {
        standLeftArmX -= ease * 0.72;
        standLeftArmZ -= ease * 0.28;
      } else {
        standRightArmX -= ease * 0.72;
        standRightArmZ += ease * 0.28;
      }
    }

    const baseRightArmX = THREE.MathUtils.lerp(standRightArmX, emotePose.rightArmX, emoteBlend);
    const targetLeftArmX = THREE.MathUtils.lerp(standLeftArmX, emotePose.leftArmX, emoteBlend);
    const baseRightArmZ = THREE.MathUtils.lerp(standRightArmZ, emotePose.rightArmZ, emoteBlend);
    const targetLeftArmZ = THREE.MathUtils.lerp(standLeftArmZ, emotePose.leftArmZ, emoteBlend);
    const baseRightArmY = THREE.MathUtils.lerp(standRightArmY, emotePose.rightArmY, emoteBlend);
    const targetLeftArmY = THREE.MathUtils.lerp(standLeftArmY, emotePose.leftArmY, emoteBlend);

    if (isSwinging) {
      rightArmPivot.rotation.x = THREE.MathUtils.lerp(baseRightArmX, 1.48, swingSqrt);
      rightArmPivot.rotation.y = 0.62 * swingSin;
      rightArmPivot.rotation.z = baseRightArmZ - 0.18 * swingSin;
    } else {
      rightArmPivot.rotation.x = THREE.MathUtils.damp(rightArmPivot.rotation.x, baseRightArmX, limbRotDamp, dt);
      rightArmPivot.rotation.y = THREE.MathUtils.damp(rightArmPivot.rotation.y, baseRightArmY, limbRotDamp, dt);
      rightArmPivot.rotation.z = THREE.MathUtils.damp(rightArmPivot.rotation.z, baseRightArmZ, limbRotDamp, dt);
    }

    leftArmPivot.rotation.x = THREE.MathUtils.damp(leftArmPivot.rotation.x, targetLeftArmX, limbRotDamp, dt);
    leftArmPivot.rotation.y = THREE.MathUtils.damp(leftArmPivot.rotation.y, targetLeftArmY, limbRotDamp, dt);
    leftArmPivot.rotation.z = THREE.MathUtils.damp(leftArmPivot.rotation.z, targetLeftArmZ, limbRotDamp, dt);

    // Pivot position offsets (rest pose, crawl drop, universal pickup crouch, & Emotecraft offsets)
    const shoulderX = (currentSlimArms ? 5.53 : 6.03) * PX;
    const posDamp = 22;

    const stepBounce =
      Math.pow(Math.abs(sinGait), 1.35) * (0.036 + 0.062 * sprintBlend) * moveBlend * (1 - smoothAirborne);
    const crawlHeaveY = Math.abs(sinGait) * 0.65 * PX * moveBlend * crawlBlend;
    const standBodyY =
      (stepBounce - landingDip * 0.65 - limpHipDip - hunchAmt * 0.05) * (1 - crawlBlend) +
      (2.35 * PX * crawlBlend + crawlHeaveY) -
      pickupWave * 0.34 * (1 - crawlBlend);
    const targetBodyY = THREE.MathUtils.lerp(standBodyY, emotePose.bodyY, emoteBlend);
    bodyGroup.position.x = THREE.MathUtils.damp(bodyGroup.position.x, emotePose.bodyX * emoteBlend, posDamp, dt);
    bodyGroup.position.y = THREE.MathUtils.damp(bodyGroup.position.y, targetBodyY, posDamp, dt);
    bodyGroup.position.z = THREE.MathUtils.damp(bodyGroup.position.z, emotePose.bodyZ * emoteBlend, posDamp, dt);

    upperBodyGroup.position.x = THREE.MathUtils.damp(upperBodyGroup.position.x, emotePose.torsoX * emoteBlend, posDamp, dt);
    upperBodyGroup.position.y = THREE.MathUtils.damp(upperBodyGroup.position.y, 12 * PX + emotePose.torsoY * emoteBlend, posDamp, dt);
    upperBodyGroup.position.z = THREE.MathUtils.damp(upperBodyGroup.position.z, emotePose.torsoZ * emoteBlend, posDamp, dt);

    headGroup.position.x = THREE.MathUtils.damp(headGroup.position.x, emotePose.headPosX * emoteBlend, posDamp, dt);
    headGroup.position.y = THREE.MathUtils.damp(headGroup.position.y, 12.02 * PX + emotePose.headPosY * emoteBlend, posDamp, dt);
    headGroup.position.z = THREE.MathUtils.damp(headGroup.position.z, emotePose.headPosZ * emoteBlend, posDamp, dt);

    rightArmPivot.position.x = THREE.MathUtils.damp(rightArmPivot.position.x, shoulderX + emotePose.rightArmPosX * emoteBlend, posDamp, dt);
    rightArmPivot.position.y = THREE.MathUtils.damp(rightArmPivot.position.y, 10 * PX - injuredArmR * 0.035 + emotePose.rightArmPosY * emoteBlend, posDamp, dt);
    rightArmPivot.position.z = THREE.MathUtils.damp(rightArmPivot.position.z, emotePose.rightArmPosZ * emoteBlend, posDamp, dt);

    leftArmPivot.position.x = THREE.MathUtils.damp(leftArmPivot.position.x, -shoulderX + emotePose.leftArmPosX * emoteBlend, posDamp, dt);
    leftArmPivot.position.y = THREE.MathUtils.damp(leftArmPivot.position.y, 10 * PX - injuredArmL * 0.035 + emotePose.leftArmPosY * emoteBlend, posDamp, dt);
    leftArmPivot.position.z = THREE.MathUtils.damp(leftArmPivot.position.z, emotePose.leftArmPosZ * emoteBlend, posDamp, dt);

    rightLegPivot.position.x = THREE.MathUtils.damp(rightLegPivot.position.x, 2.02 * PX + emotePose.rightLegPosX * emoteBlend, posDamp, dt);
    rightLegPivot.position.y = THREE.MathUtils.damp(rightLegPivot.position.y, 11.98 * PX + emotePose.rightLegPosY * emoteBlend, posDamp, dt);
    rightLegPivot.position.z = THREE.MathUtils.damp(rightLegPivot.position.z, emotePose.rightLegPosZ * emoteBlend, posDamp, dt);

    leftLegPivot.position.x = THREE.MathUtils.damp(leftLegPivot.position.x, -2.02 * PX + emotePose.leftLegPosX * emoteBlend, posDamp, dt);
    leftLegPivot.position.y = THREE.MathUtils.damp(leftLegPivot.position.y, 11.98 * PX + emotePose.leftLegPosY * emoteBlend, posDamp, dt);
    leftLegPivot.position.z = THREE.MathUtils.damp(leftLegPivot.position.z, emotePose.leftLegPosZ * emoteBlend, posDamp, dt);

    torsoGroup.position.x = THREE.MathUtils.damp(torsoGroup.position.x, 0, posDamp, dt);
    torsoGroup.position.y = THREE.MathUtils.damp(torsoGroup.position.y, 6 * PX, posDamp, dt);
    torsoGroup.position.z = THREE.MathUtils.damp(torsoGroup.position.z, 0, posDamp, dt);
    torsoGroup.rotation.x = THREE.MathUtils.damp(torsoGroup.rotation.x, 0, limbRotDamp, dt);
    torsoGroup.rotation.y = THREE.MathUtils.damp(torsoGroup.rotation.y, 0, limbRotDamp, dt);
    torsoGroup.rotation.z = THREE.MathUtils.damp(torsoGroup.rotation.z, 0, limbRotDamp, dt);

    const crawlRForeX = crawlR.foreX;
    const crawlLForeX = crawlL.foreX;

    const throwForeCock =
      throwCharge && throwCharge > 0
        ? (1 - Math.pow(1 - THREE.MathUtils.clamp(throwCharge, 0, 1), 2)) * 0.45
        : 0;

    const targetRForeX =
      (throwHand === 'right' ? throwForeCock : 0) +
      (0.46 + 0.52 * fpFactor) * holdRightBlend * (1 - emoteBlend) +
      injuredArmR * 0.72 * (1 - emoteBlend) +
      crawlRForeX * crawlBlend +
      (pickupHandSide === 'right' ? pickupWave * 0.45 : 0);
    const targetLForeX =
      (throwHand === 'left' ? throwForeCock : 0) +
      (0.46 + 0.52 * fpFactor) * holdLeftBlend * (1 - emoteBlend) +
      injuredArmL * 0.72 * (1 - emoteBlend) +
      crawlLForeX * crawlBlend +
      (pickupHandSide === 'left' ? pickupWave * 0.45 : 0);
    const targetRShinX = (limpSide === 1 ? -limpAmt * 0.34 * (1 - emoteBlend) : 0) - pickupWave * 0.72 * (1 - crawlBlend);
    const targetLShinX = (limpSide === -1 ? -limpAmt * 0.34 * (1 - emoteBlend) : 0) - pickupWave * 0.68 * (1 - crawlBlend);


    rightForearmPivot.rotation.x = THREE.MathUtils.damp(rightForearmPivot.rotation.x, targetRForeX, limbRotDamp, dt);
    rightForearmPivot.rotation.y = THREE.MathUtils.damp(rightForearmPivot.rotation.y, 0, limbRotDamp, dt);
    rightForearmPivot.rotation.z = THREE.MathUtils.damp(rightForearmPivot.rotation.z, 0, limbRotDamp, dt);
    leftForearmPivot.rotation.x = THREE.MathUtils.damp(leftForearmPivot.rotation.x, targetLForeX, limbRotDamp, dt);
    leftForearmPivot.rotation.y = THREE.MathUtils.damp(leftForearmPivot.rotation.y, 0, limbRotDamp, dt);
    leftForearmPivot.rotation.z = THREE.MathUtils.damp(leftForearmPivot.rotation.z, 0, limbRotDamp, dt);
    rightShinPivot.rotation.x = THREE.MathUtils.damp(rightShinPivot.rotation.x, targetRShinX, limbRotDamp, dt);
    rightShinPivot.rotation.y = THREE.MathUtils.damp(rightShinPivot.rotation.y, 0, limbRotDamp, dt);
    rightShinPivot.rotation.z = THREE.MathUtils.damp(rightShinPivot.rotation.z, 0, limbRotDamp, dt);
    leftShinPivot.rotation.x = THREE.MathUtils.damp(leftShinPivot.rotation.x, targetLShinX, limbRotDamp, dt);
    leftShinPivot.rotation.y = THREE.MathUtils.damp(leftShinPivot.rotation.y, 0, limbRotDamp, dt);
    leftShinPivot.rotation.z = THREE.MathUtils.damp(leftShinPivot.rotation.z, 0, limbRotDamp, dt);

    if (crawlBlend > 0.05 || pickupWave > 0.02) {
      clampRigAboveGround(0, 0.004);
    }
  };

  let lastGoreSignature = '';

  const paintPartGore = (
    partKey: SkinPartId,
    vis: PartGoreVisual,
  ) => {
    if (!goreCtx) return;
    const faceRects = ATLAS_LAYOUT.byPart[partKey];
    if (!faceRects) return;

    const pxStep = Math.max(2, Math.round(8 * GORE_SCALE));
    for (let f = 0; f < 6; f++) {
      // Skip top/bottom caps for lighter wounds unless severe
      if ((f === 2 || f === 3) && vis.bleed < 0.4 && vis.burn < 0.4) continue;
      const r = faceRects[f];
      const rx = Math.floor(r.x * GORE_SCALE);
      const ry = Math.floor(r.y * GORE_SCALE);
      const rw = Math.max(4, Math.ceil(r.w * GORE_SCALE));
      const rh = Math.max(4, Math.ceil(r.h * GORE_SCALE));

      // 1. Bruises (purple/indigo blotches)
      if (vis.bruise > 0.05) {
        const count = Math.ceil(vis.bruise * 5);
        for (let k = 0; k < count; k++) {
          const sx = rx + (((f * 7 + k * 13) % 5) / 5) * Math.max(1, rw - pxStep * 2);
          const sy = ry + (((f * 11 + k * 17) % 5) / 5) * Math.max(1, rh - pxStep * 2);
          goreCtx.fillStyle = `rgba(68, 22, 84, ${0.32 + vis.bruise * 0.42})`;
          goreCtx.fillRect(Math.floor(sx), Math.floor(sy), pxStep * 2, pxStep * 2);
        }
      }

      // 2. Burns (charred edges & dark crimson blisters)
      if (vis.burn > 0.05) {
        const count = Math.ceil(vis.burn * 6);
        for (let k = 0; k < count; k++) {
          const sx = rx + (((f * 9 + k * 7) % 4) / 4) * Math.max(1, rw - pxStep * 2);
          const sy = ry + (((f * 5 + k * 19) % 4) / 4) * Math.max(1, rh - pxStep * 2);
          goreCtx.fillStyle = `rgba(26, 10, 10, ${0.42 + vis.burn * 0.46})`;
          goreCtx.fillRect(Math.floor(sx), Math.floor(sy), pxStep * 2, pxStep);
          goreCtx.fillStyle = `rgba(148, 34, 18, ${0.35 + vis.burn * 0.35})`;
          goreCtx.fillRect(Math.floor(sx + pxStep * 0.5), Math.floor(sy + pxStep), pxStep, pxStep);
        }
      }

      // 3. Cuts & Lacerations (pixel diagonal dark gash + bright blood rim)
      if (vis.cut > 0.05 || vis.exposedBone) {
        const gashCount = vis.exposedBone ? 3 : Math.ceil(Math.max(0.2, vis.cut) * 3);
        for (let g = 0; g < gashCount; g++) {
          const baseX = rx + ((g * 3 + f) % 3) * Math.floor(rw * 0.22);
          const baseY = ry + Math.floor(rh * (0.25 + (g % 2) * 0.32));
          for (let s = 0; s < 3; s++) {
            const gx = Math.min(rx + rw - pxStep, baseX + s * pxStep);
            const gy = Math.min(ry + rh - pxStep, baseY + s * Math.floor(pxStep * 0.7));
            goreCtx.fillStyle = '#520307';
            goreCtx.fillRect(gx, gy, pxStep, pxStep);
            if (gy + pxStep < ry + rh) {
              goreCtx.fillStyle = '#b9121b';
              goreCtx.fillRect(gx, gy + pxStep, pxStep, Math.max(1, Math.floor(pxStep * 0.7)));
            }
          }
        }
      }

      // 4. Active Bleeding Streaks dripping downward along face
      if (vis.bleed > 0.04) {
        const streakCount = Math.ceil(vis.bleed * 5);
        for (let st = 0; st < streakCount; st++) {
          const sx = rx + Math.floor((((st * 13 + f * 5) % 7) / 7) * Math.max(1, rw - pxStep));
          const startY = ry + Math.floor(rh * 0.2);
          const dripH = Math.min(rh - (startY - ry), Math.max(pxStep, Math.floor(rh * (0.35 + vis.bleed * 0.55))));
          goreCtx.fillStyle = st % 2 === 0 ? 'rgba(155, 10, 16, 0.9)' : 'rgba(110, 6, 10, 0.88)';
          goreCtx.fillRect(sx, startY, pxStep, dripH);
        }
      }
    }
  };

  const setArmMeshesVisibility = (
    side: 'right' | 'left',
    loss: 'none' | 'distal' | 'full',
  ) => {
    const isRight = side === 'right';
    const upperMesh = isRight ? rightUpperArmMesh : leftUpperArmMesh;
    const upperSleeve = isRight ? rightUpperSleeveMesh : leftUpperSleeveMesh;
    const forePivot = isRight ? rightForearmPivot : leftForearmPivot;
    const distalStump = isRight ? rightArmDistalStump : leftArmDistalStump;
    const fullStump = isRight ? rightArmFullStump : leftArmFullStump;

    if (loss === 'full') {
      upperMesh.visible = false;
      upperSleeve.visible = false;
      forePivot.visible = false;
      distalStump.visible = false;
      fullStump.visible = true;
    } else if (loss === 'distal') {
      upperMesh.visible = true;
      upperSleeve.visible = true;
      forePivot.visible = false;
      distalStump.visible = true;
      fullStump.visible = false;
    } else {
      upperMesh.visible = true;
      upperSleeve.visible = true;
      forePivot.visible = true;
      distalStump.visible = false;
      fullStump.visible = false;
    }
  };

  const setLegMeshesVisibility = (
    side: 'right' | 'left',
    loss: 'none' | 'distal' | 'full',
  ) => {
    const isRight = side === 'right';
    const thighMesh = isRight ? rightThighMesh : leftThighMesh;
    const thighPants = isRight ? rightThighPantsMesh : leftThighPantsMesh;
    const shinPivot = isRight ? rightShinPivot : leftShinPivot;
    const distalStump = isRight ? rightLegDistalStump : leftLegDistalStump;
    const fullStump = isRight ? rightLegFullStump : leftLegFullStump;

    if (loss === 'full') {
      thighMesh.visible = false;
      thighPants.visible = false;
      shinPivot.visible = false;
      distalStump.visible = false;
      fullStump.visible = true;
    } else if (loss === 'distal') {
      thighMesh.visible = true;
      thighPants.visible = true;
      shinPivot.visible = false;
      distalStump.visible = true;
      fullStump.visible = false;
    } else {
      thighMesh.visible = true;
      thighPants.visible = true;
      shinPivot.visible = true;
      distalStump.visible = false;
      fullStump.visible = false;
    }
  };

  let currentLimbLoss: Record<BodyPartId, 'none' | 'distal' | 'full'> = {
    cabeca: 'none',
    tronco: 'none',
    bracoDireito: 'none',
    bracoEsquerdo: 'none',
    pernaDireita: 'none',
    pernaEsquerda: 'none',
  };

  const updateMedicalGore = (partVisuals?: Record<BodyPartId, PartGoreVisual> | null) => {
    if (!partVisuals) {
      if (lastGoreSignature !== 'clean') {
        lastGoreSignature = 'clean';
        goreCtx?.clearRect(0, 0, GORE_TEX_SIZE, GORE_TEX_SIZE);
        goreTex.needsUpdate = true;
        headGroup.visible = true;
        torsoMesh.visible = true;
        jacketMesh.visible = true;
        neckFullStump.visible = false;
        waistFullStump.visible = false;
        setArmMeshesVisibility('right', 'none');
        setArmMeshesVisibility('left', 'none');
        setLegMeshesVisibility('right', 'none');
        setLegMeshesVisibility('left', 'none');
        currentLimbLoss = {
          cabeca: 'none',
          tronco: 'none',
          bracoDireito: 'none',
          bracoEsquerdo: 'none',
          pernaDireita: 'none',
          pernaEsquerda: 'none',
        };
        headGoreMesh.visible = false;
        torsoGoreMesh.visible = false;
        rightUpperGoreMesh.visible = false;
        rightForearmGoreMesh.visible = false;
        leftUpperGoreMesh.visible = false;
        leftForearmGoreMesh.visible = false;
        rightThighGoreMesh.visible = false;
        rightShinGoreMesh.visible = false;
        leftThighGoreMesh.visible = false;
        leftShinGoreMesh.visible = false;
        torsoBoneMesh.visible = false;
        rightArmBoneMesh.visible = false;
        leftArmBoneMesh.visible = false;
        rightLegBoneMesh.visible = false;
        leftLegBoneMesh.visible = false;
        rightArmSplintMesh.visible = false;
        leftArmSplintMesh.visible = false;
        rightLegSplintMesh.visible = false;
        leftLegSplintMesh.visible = false;
      }
      return;
    }

    const q = (v: number) => Math.round(v * 5);
    let sig = '';
    for (const k of BODY_PART_ORDER) {
      const pv = partVisuals[k];
      sig += `${q(pv.bruise)},${q(pv.cut)},${q(pv.bleed)},${q(pv.burn)},${pv.exposedBone ? 1 : 0},${pv.splinted ? 1 : 0},${pv.limbLoss}|`;
      currentLimbLoss[k] = pv.limbLoss;
    }

    const hasWound = (pv: PartGoreVisual) =>
      pv.bruise > 0.05 || pv.cut > 0.05 || pv.bleed > 0.04 || pv.burn > 0.05 || pv.exposedBone;

    const headLost = partVisuals.cabeca.limbLoss !== 'none';
    const torsoLost = partVisuals.tronco.limbLoss !== 'none';

    headGroup.visible = !headLost && !torsoLost;
    torsoMesh.visible = !torsoLost;
    jacketMesh.visible = !torsoLost;
    neckFullStump.visible = headLost && !torsoLost;
    waistFullStump.visible = torsoLost;

    setArmMeshesVisibility('right', torsoLost ? 'full' : partVisuals.bracoDireito.limbLoss);
    setArmMeshesVisibility('left', torsoLost ? 'full' : partVisuals.bracoEsquerdo.limbLoss);
    if (torsoLost) {
      rightArmFullStump.visible = false;
      leftArmFullStump.visible = false;
    }
    setLegMeshesVisibility('right', partVisuals.pernaDireita.limbLoss);
    setLegMeshesVisibility('left', partVisuals.pernaEsquerda.limbLoss);

    headGoreMesh.visible = !headLost && !torsoLost && hasWound(partVisuals.cabeca);
    torsoGoreMesh.visible = !torsoLost && hasWound(partVisuals.tronco);

    const rArmLoss = partVisuals.bracoDireito.limbLoss;
    const rArmHas = rArmLoss !== 'full' && !torsoLost && hasWound(partVisuals.bracoDireito);
    rightUpperGoreMesh.visible = rArmHas;
    rightForearmGoreMesh.visible = rArmHas && rArmLoss === 'none';

    const lArmLoss = partVisuals.bracoEsquerdo.limbLoss;
    const lArmHas = lArmLoss !== 'full' && !torsoLost && hasWound(partVisuals.bracoEsquerdo);
    leftUpperGoreMesh.visible = lArmHas;
    leftForearmGoreMesh.visible = lArmHas && lArmLoss === 'none';

    const rLegLoss = partVisuals.pernaDireita.limbLoss;
    const rLegHas = rLegLoss !== 'full' && hasWound(partVisuals.pernaDireita);
    rightThighGoreMesh.visible = rLegHas;
    rightShinGoreMesh.visible = rLegHas && rLegLoss === 'none';

    const lLegLoss = partVisuals.pernaEsquerda.limbLoss;
    const lLegHas = lLegLoss !== 'full' && hasWound(partVisuals.pernaEsquerda);
    leftThighGoreMesh.visible = lLegHas;
    leftShinGoreMesh.visible = lLegHas && lLegLoss === 'none';

    torsoBoneMesh.visible = !torsoLost && partVisuals.tronco.exposedBone;
    rightArmBoneMesh.visible = rArmLoss === 'none' && !torsoLost && partVisuals.bracoDireito.exposedBone;
    leftArmBoneMesh.visible = lArmLoss === 'none' && !torsoLost && partVisuals.bracoEsquerdo.exposedBone;
    rightLegBoneMesh.visible = rLegLoss === 'none' && partVisuals.pernaDireita.exposedBone;
    leftLegBoneMesh.visible = lLegLoss === 'none' && partVisuals.pernaEsquerda.exposedBone;

    rightArmSplintMesh.visible = rArmLoss === 'none' && !torsoLost && partVisuals.bracoDireito.splinted;
    leftArmSplintMesh.visible = lArmLoss === 'none' && !torsoLost && partVisuals.bracoEsquerdo.splinted;
    rightLegSplintMesh.visible = rLegLoss === 'none' && partVisuals.pernaDireita.splinted;
    leftLegSplintMesh.visible = lLegLoss === 'none' && partVisuals.pernaEsquerda.splinted;

    if (sig === lastGoreSignature) return;
    lastGoreSignature = sig;

    if (goreCtx) {
      goreCtx.clearRect(0, 0, GORE_TEX_SIZE, GORE_TEX_SIZE);
      if (!headLost && !torsoLost && hasWound(partVisuals.cabeca)) paintPartGore('head', partVisuals.cabeca);
      if (!torsoLost && hasWound(partVisuals.tronco)) paintPartGore('torso', partVisuals.tronco);
      if (rArmHas) {
        paintPartGore('rightArm', partVisuals.bracoDireito);
        paintPartGore('rightArmSlim', partVisuals.bracoDireito);
      }
      if (lArmHas) {
        paintPartGore('leftArm', partVisuals.bracoEsquerdo);
        paintPartGore('leftArmSlim', partVisuals.bracoEsquerdo);
      }
      if (rLegHas) paintPartGore('rightLeg', partVisuals.pernaDireita);
      if (lLegHas) paintPartGore('leftLeg', partVisuals.pernaEsquerda);
      goreTex.needsUpdate = true;
    }
  };

  const getBodyPartWorldPosition = (partId: BodyPartId, out: THREE.Vector3): THREE.Vector3 => {
    root.updateMatrixWorld(true);
    const loss = currentLimbLoss[partId];
    switch (partId) {
      case 'cabeca':
        return loss !== 'none'
          ? neckFullStump.getWorldPosition(out)
          : headMesh.getWorldPosition(out);
      case 'tronco':
        return loss !== 'none'
          ? waistFullStump.getWorldPosition(out)
          : torsoMesh.getWorldPosition(out);
      case 'bracoDireito':
        return loss === 'full'
          ? rightArmFullStump.getWorldPosition(out)
          : loss === 'distal'
            ? rightArmDistalStump.getWorldPosition(out)
            : rightForearmMesh.getWorldPosition(out);
      case 'bracoEsquerdo':
        return loss === 'full'
          ? leftArmFullStump.getWorldPosition(out)
          : loss === 'distal'
            ? leftArmDistalStump.getWorldPosition(out)
            : leftForearmMesh.getWorldPosition(out);
      case 'pernaDireita':
        return loss === 'full'
          ? rightLegFullStump.getWorldPosition(out)
          : loss === 'distal'
            ? rightLegDistalStump.getWorldPosition(out)
            : rightShinMesh.getWorldPosition(out);
      case 'pernaEsquerda':
        return loss === 'full'
          ? leftLegFullStump.getWorldPosition(out)
          : loss === 'distal'
            ? leftLegDistalStump.getWorldPosition(out)
            : leftShinMesh.getWorldPosition(out);
    }
  };

  return {
    root,
    bodyGroup,
    upperBodyGroup,
    headGroup,
    torsoGroup,
    rightArmPivot,
    rightForearmPivot,
    rightHandSocket,
    leftArmPivot,
    leftForearmPivot,
    leftHandSocket,
    rightLegPivot,
    rightShinPivot,
    leftLegPivot,
    leftShinPivot,
    setSkinTexture,
    setFirstPersonMode,
    setSlimArms,
    setResenhaEyes,
    getEyeDip,
    isSlimArms: () => currentSlimArms,
    isStandingUp: () => standingUp,
    getStandUpProgress: () => (standingUp ? THREE.MathUtils.clamp(standUpElapsed / standUpDuration, 0, 1) : 1),
    getHeadWorldPose: (outPos: THREE.Vector3, outQuat: THREE.Quaternion) => {
      root.updateMatrixWorld(true);
      headMesh.getWorldPosition(outPos);
      headMesh.getWorldQuaternion(outQuat);
    },
    getRagdollBoneWorldPoses,
    applyRagdollBoneWorldPoses,
    beginStandUpAnimation,
    cancelStandUpAnimation,
    restoreHierarchyAfterRagdoll,
    applyTPose,
    triggerPickupAnimation,
    isPickingUp: () => pickupElapsed >= 0,
    updateLocomotion,
    updateMedicalGore,
    setHighlightedPart,
    getBodyPartWorldPosition,
    dispose: () => {
      for (const g of geometries) {
        g.dispose();
      }
      bodyMat.dispose();
      fpHeadMat.dispose();
      overlayMat.dispose();
      fpOverlayMat.dispose();
      for (const partKey of BODY_PART_ORDER) {
        partBodyMats[partKey].dispose();
        partOverlayMats[partKey].dispose();
      }
      goreMat.dispose();
      fpGoreMat.dispose();
      goreTex.dispose();
      exposedBoneMat.dispose();
      splintWrapMat.dispose();
      fleshStumpMat.dispose();
      tornRimMat.dispose();
      marrowCoreMat.dispose();
      resenhaEyesMat.dispose();
    },
  };
}
