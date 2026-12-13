import * as THREE from 'three';
import { WeaponTextureSet } from './weaponsTextures';

export type WeaponKind =
  | 'mina'
  | 'turret'
  | 'pulso'
  | 'sonar'
  | 'faca'
  | 'bandagem'
  | 'tala'
  | 'cirurgico';

export interface KnifeModelRig {
  group: THREE.Group;
  dispose: () => void;
}

export interface MinaModelRig {
  group: THREE.Group;
  buttonMesh: THREE.Mesh;
  baseButtonY: number;
  dispose: () => void;
}

export interface PulsoModelRig {
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  coreMat: THREE.MeshStandardMaterial;
  baseCoreY: number;
  dispose: () => void;
}

export interface TurretModelRig {
  group: THREE.Group;
  mountGroup: THREE.Group;
  yawGroup: THREE.Group;
  headGroup: THREE.Group;
  barrelGroup: THREE.Group;
  muzzlePoint: THREE.Object3D;
  ledMat: THREE.MeshStandardMaterial;
  laserMesh: THREE.Mesh | null;
  laserMat: THREE.MeshBasicMaterial | null;
  dispose: () => void;
}

export interface SonarModelRig {
  group: THREE.Group;
  yawGroup: THREE.Group;
  pitchGroup: THREE.Group;
  emitterPoint: THREE.Object3D;
  dispose: () => void;
}

function enableShadows(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
}

function applyGhostMaterials(root: THREE.Object3D, valid = true): THREE.Material[] {
  const created: THREE.Material[] = [];
  const ghostMat = new THREE.MeshStandardMaterial({
    color: valid ? 0x7fd4ff : 0xff5a5a,
    emissive: valid ? 0x1a5a88 : 0x7a1616,
    emissiveIntensity: 0.45,
    roughness: 0.45,
    metalness: 0.2,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  });
  created.push(ghostMat);
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.material = ghostMat;
      obj.castShadow = false;
      obj.receiveShadow = false;
    }
  });
  return created;
}

/**
 * Mina Terrestre faithful to image_556fbc34.png:
 * Matte olive-brown metallic disc with 8 radial raised notched ribs and central glossy red pressure plate.
 */
export function buildMinaModel(textures: WeaponTextureSet, isGhost = false): MinaModelRig {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.minaMetalMap,
    roughnessMap: textures.minaMetalRoughness,
    roughness: 0.72,
    metalness: 0.42,
    envMapIntensity: 0.75,
  });
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0x3b352b,
    roughness: 0.65,
    metalness: 0.55,
  });
  const buttonMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.minaButtonMap,
    roughness: 0.28,
    metalness: 0.12,
    envMapIntensity: 0.9,
  });
  materials.push(bodyMat, collarMat, buttonMat);

  // Main inner cylindrical core disc
  const coreGeo = new THREE.CylinderGeometry(0.305, 0.322, 0.088, 24);
  geometries.push(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, bodyMat);
  coreMesh.position.y = 0.044;
  group.add(coreMesh);

  // Subtle chamfered top deck step
  const deckGeo = new THREE.CylinderGeometry(0.24, 0.305, 0.018, 24);
  geometries.push(deckGeo);
  const deckMesh = new THREE.Mesh(deckGeo, bodyMat);
  deckMesh.position.y = 0.095;
  group.add(deckMesh);

  // 8 radial raised notched segments forming the outer fluted perimeter & radial ribs
  const ribGeo = new THREE.BoxGeometry(0.145, 0.104, 0.155);
  geometries.push(ribGeo);
  const ribCount = 8;
  for (let i = 0; i < ribCount; i++) {
    const angle = (i / ribCount) * Math.PI * 2;
    const rib = new THREE.Mesh(ribGeo, bodyMat);
    rib.position.set(Math.sin(angle) * 0.242, 0.052, Math.cos(angle) * 0.242);
    rib.rotation.y = angle;
    group.add(rib);
  }

  // Recessed central collar ring
  const collarGeo = new THREE.CylinderGeometry(0.165, 0.175, 0.018, 24);
  geometries.push(collarGeo);
  const collarMesh = new THREE.Mesh(collarGeo, collarMat);
  collarMesh.position.y = 0.105;
  group.add(collarMesh);

  // Prominent domed red pressure button
  const buttonGeo = new THREE.CylinderGeometry(0.132, 0.146, 0.042, 24);
  geometries.push(buttonGeo);
  const buttonMesh = new THREE.Mesh(buttonGeo, buttonMat);
  const baseButtonY = 0.128;
  buttonMesh.position.y = baseButtonY;
  group.add(buttonMesh);

  const buttonCapGeo = new THREE.CylinderGeometry(0.118, 0.132, 0.012, 24);
  geometries.push(buttonCapGeo);
  const buttonCap = new THREE.Mesh(buttonCapGeo, buttonMat);
  buttonCap.position.y = 0.025;
  buttonMesh.add(buttonCap);

  if (isGhost) {
    materials.push(...applyGhostMaterials(group));
  } else {
    enableShadows(group);
  }

  return {
    group,
    buttonMesh,
    baseButtonY,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/**
 * Bomba de Pulso (Mina de Pulso):
 * Same realistic ribbed mine form factor with brushed dark steel housing & glowing electric cyan pulse core.
 */
export function buildPulsoModel(textures: WeaponTextureSet, isGhost = false): PulsoModelRig {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.pulsoMetalMap,
    roughnessMap: textures.minaMetalRoughness,
    roughness: 0.44,
    metalness: 0.68,
    envMapIntensity: 0.9,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x26313d,
    roughness: 0.4,
    metalness: 0.78,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.pulsoCoreMap,
    emissive: 0x19b5ff,
    emissiveIntensity: 0.95,
    roughness: 0.22,
    metalness: 0.18,
  });
  materials.push(bodyMat, trimMat, coreMat);

  const coreDiscGeo = new THREE.CylinderGeometry(0.305, 0.324, 0.088, 24);
  geometries.push(coreDiscGeo);
  const coreDisc = new THREE.Mesh(coreDiscGeo, bodyMat);
  coreDisc.position.y = 0.044;
  group.add(coreDisc);

  const deckGeo = new THREE.CylinderGeometry(0.24, 0.305, 0.018, 24);
  geometries.push(deckGeo);
  const deckMesh = new THREE.Mesh(deckGeo, bodyMat);
  deckMesh.position.y = 0.095;
  group.add(deckMesh);

  const ribGeo = new THREE.BoxGeometry(0.145, 0.104, 0.155);
  geometries.push(ribGeo);
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const rib = new THREE.Mesh(ribGeo, bodyMat);
    rib.position.set(Math.sin(angle) * 0.242, 0.052, Math.cos(angle) * 0.242);
    rib.rotation.y = angle;
    group.add(rib);
  }

  const ringGeo = new THREE.TorusGeometry(0.165, 0.016, 10, 24);
  ringGeo.rotateX(Math.PI / 2);
  geometries.push(ringGeo);
  const ringMesh = new THREE.Mesh(ringGeo, trimMat);
  ringMesh.position.y = 0.112;
  group.add(ringMesh);

  const pulseBtnGeo = new THREE.CylinderGeometry(0.128, 0.145, 0.044, 24);
  geometries.push(pulseBtnGeo);
  const coreMesh = new THREE.Mesh(pulseBtnGeo, coreMat);
  const baseCoreY = 0.126;
  coreMesh.position.y = baseCoreY;
  group.add(coreMesh);

  if (isGhost) {
    materials.push(...applyGhostMaterials(group));
  } else {
    enableShadows(group);
  }

  return {
    group,
    coreMesh,
    coreMat,
    baseCoreY,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/**
 * Turret faithful to image_ba1074f0.png:
 * Round baseplate -> trapezoidal base with rounded side hubs & orange slit LEDs ->
 * twin articulated blue-grey hydraulic struts -> blocky sloped armored head with rear cheek pods,
 * forward barrel-root cheek guards, orange neck LED dot, tapered barrel & heavy muzzle brake.
 * Local barrel points along +Z in turret local space.
 */
export function buildTurretModel(textures: WeaponTextureSet, isGhost = false): TurretModelRig {
  const group = new THREE.Group();
  const mountGroup = new THREE.Group();
  const yawGroup = new THREE.Group();
  const headGroup = new THREE.Group();
  const barrelGroup = new THREE.Group();
  const muzzlePoint = new THREE.Object3D();

  group.add(mountGroup);
  mountGroup.add(yawGroup);
  yawGroup.add(headGroup);
  headGroup.add(barrelGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const armorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.turretMetalMap,
    roughnessMap: textures.turretMetalRoughness,
    roughness: 0.68,
    metalness: 0.62,
    envMapIntensity: 0.85,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x2b2d2f,
    roughness: 0.52,
    metalness: 0.72,
  });
  const blueSteelMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.turretBlueSteelMap,
    roughness: 0.45,
    metalness: 0.66,
    envMapIntensity: 0.9,
  });
  const muzzleMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.turretMuzzleMap,
    roughness: 0.52,
    metalness: 0.7,
    envMapIntensity: 0.85,
  });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xff7b1a,
    emissive: 0xff5a00,
    emissiveIntensity: 2.0,
    roughness: 0.2,
    metalness: 0.1,
  });
  materials.push(armorMat, darkTrimMat, blueSteelMat, muzzleMat, ledMat);

  // 1. Round stepped baseplate (y = 0 bottom)
  const plateGeo = new THREE.CylinderGeometry(0.45, 0.47, 0.036, 28);
  geometries.push(plateGeo);
  const plateMesh = new THREE.Mesh(plateGeo, armorMat);
  plateMesh.position.y = 0.018;
  yawGroup.add(plateMesh);

  const innerRingGeo = new THREE.CylinderGeometry(0.38, 0.41, 0.018, 28);
  geometries.push(innerRingGeo);
  const innerRing = new THREE.Mesh(innerRingGeo, darkTrimMat);
  innerRing.position.y = 0.044;
  yawGroup.add(innerRing);

  // 2. Trapezoidal base housing (two sloped flank walls + rounded side domes + center bridge)
  const baseSideShape = new THREE.Shape();
  baseSideShape.moveTo(-0.34, 0.0);
  baseSideShape.lineTo(0.34, 0.0);
  baseSideShape.lineTo(0.21, 0.24);
  baseSideShape.lineTo(-0.21, 0.24);
  baseSideShape.closePath();

  const baseSideGeo = new THREE.ExtrudeGeometry(baseSideShape, {
    depth: 0.11,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.016,
    bevelSegments: 2,
  });
  baseSideGeo.translate(0, 0, -0.055);
  baseSideGeo.rotateY(Math.PI / 2); // span Z length, narrow in X
  geometries.push(baseSideGeo);

  const leftRail = new THREE.Mesh(baseSideGeo, armorMat);
  leftRail.position.set(-0.2, 0.04, 0);
  const rightRail = new THREE.Mesh(baseSideGeo, armorMat);
  rightRail.position.set(0.2, 0.04, 0);
  yawGroup.add(leftRail, rightRail);

  const baseCenterGeo = new THREE.BoxGeometry(0.32, 0.11, 0.34);
  geometries.push(baseCenterGeo);
  const baseCenter = new THREE.Mesh(baseCenterGeo, darkTrimMat);
  baseCenter.position.set(0, 0.095, 0);
  yawGroup.add(baseCenter);

  // Rounded side hub domes + orange base slit LEDs
  const sideHubGeo = new THREE.CylinderGeometry(0.155, 0.165, 0.09, 20, 1, false, 0, Math.PI);
  sideHubGeo.rotateZ(Math.PI / 2);
  geometries.push(sideHubGeo);

  const hubL = new THREE.Mesh(sideHubGeo, armorMat);
  hubL.rotation.x = -Math.PI / 2;
  hubL.position.set(-0.295, 0.045, 0);
  hubL.rotation.y = Math.PI;
  const hubR = new THREE.Mesh(sideHubGeo, armorMat);
  hubR.rotation.x = -Math.PI / 2;
  hubR.position.set(0.295, 0.045, 0);
  yawGroup.add(hubL, hubR);

  const slitLedGeo = new THREE.BoxGeometry(0.025, 0.024, 0.055);
  geometries.push(slitLedGeo);
  const slitL = new THREE.Mesh(slitLedGeo, ledMat);
  slitL.position.set(-0.345, 0.072, 0.04);
  const slitR = new THREE.Mesh(slitLedGeo, ledMat);
  slitR.position.set(0.345, 0.072, 0.04);
  yawGroup.add(slitL, slitR);

  // 3. Twin articulated blue-grey hydraulic leg struts
  const lowerStrutGeo = new THREE.BoxGeometry(0.068, 0.21, 0.088);
  const upperStrutGeo = new THREE.BoxGeometry(0.074, 0.2, 0.092);
  const jointPinGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.096, 14);
  jointPinGeo.rotateZ(Math.PI / 2);
  geometries.push(lowerStrutGeo, upperStrutGeo, jointPinGeo);

  for (const side of [-1, 1]) {
    const xPos = side * 0.115;
    const lowerStrut = new THREE.Mesh(lowerStrutGeo, blueSteelMat);
    lowerStrut.position.set(xPos, 0.20, -0.05);
    lowerStrut.rotation.x = -0.58;
    yawGroup.add(lowerStrut);

    const kneePin = new THREE.Mesh(jointPinGeo, blueSteelMat);
    kneePin.position.set(xPos, 0.285, -0.11);
    yawGroup.add(kneePin);

    const upperStrut = new THREE.Mesh(upperStrutGeo, blueSteelMat);
    upperStrut.position.set(xPos, 0.37, -0.05);
    upperStrut.rotation.x = 0.56;
    yawGroup.add(upperStrut);
  }

  // 4. Main blocky sloped armored turret head (centered at y = 0.56)
  headGroup.position.set(0, 0.55, 0.02);

  // Side-profile main chassis extruded along X
  const headProfile = new THREE.Shape();
  headProfile.moveTo(-0.32, -0.09);
  headProfile.lineTo(0.28, -0.09);
  headProfile.lineTo(0.38, -0.02);
  headProfile.lineTo(0.38, 0.05);
  headProfile.lineTo(0.22, 0.14);
  headProfile.lineTo(-0.30, 0.15);
  headProfile.lineTo(-0.34, 0.09);
  headProfile.closePath();

  const headCoreGeo = new THREE.ExtrudeGeometry(headProfile, {
    depth: 0.26,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 2,
  });
  headCoreGeo.translate(0, 0, -0.13);
  headCoreGeo.rotateY(-Math.PI / 2); // Now profile runs along +Z!
  geometries.push(headCoreGeo);
  const headCore = new THREE.Mesh(headCoreGeo, armorMat);
  headGroup.add(headCore);

  // Rear left & right chunky rectangular armor cheek pods
  const podGeo = new THREE.BoxGeometry(0.13, 0.21, 0.34);
  geometries.push(podGeo);
  const podL = new THREE.Mesh(podGeo, armorMat);
  podL.position.set(-0.20, 0.025, -0.14);
  const podR = new THREE.Mesh(podGeo, armorMat);
  podR.position.set(0.20, 0.025, -0.14);
  headGroup.add(podL, podR);

  // Neck block underneath head with orange status LED dots on both cheeks
  const neckGeo = new THREE.BoxGeometry(0.22, 0.08, 0.26);
  geometries.push(neckGeo);
  const neckMesh = new THREE.Mesh(neckGeo, darkTrimMat);
  neckMesh.position.set(0, -0.11, -0.02);
  headGroup.add(neckMesh);

  const neckLedGeo = new THREE.BoxGeometry(0.024, 0.024, 0.024);
  geometries.push(neckLedGeo);
  const neckLedL = new THREE.Mesh(neckLedGeo, ledMat);
  neckLedL.position.set(-0.115, -0.105, 0.05);
  const neckLedR = new THREE.Mesh(neckLedGeo, ledMat);
  neckLedR.position.set(0.115, -0.105, 0.05);
  headGroup.add(neckLedL, neckLedR);

  // Forward rectangular cheek/stabilizer guards flanking the barrel root
  const cheekGuardGeo = new THREE.BoxGeometry(0.055, 0.075, 0.22);
  geometries.push(cheekGuardGeo);
  const cheekL = new THREE.Mesh(cheekGuardGeo, armorMat);
  cheekL.position.set(-0.11, 0.005, 0.35);
  const cheekR = new THREE.Mesh(cheekGuardGeo, armorMat);
  cheekR.position.set(0.11, 0.005, 0.35);
  headGroup.add(cheekL, cheekR);

  // 5. Long tapered barrel + thick cylindrical muzzle brake (+Z)
  barrelGroup.position.set(0, 0.005, 0.30);

  const collarSleeveGeo = new THREE.CylinderGeometry(0.076, 0.084, 0.14, 16);
  collarSleeveGeo.rotateX(Math.PI / 2);
  geometries.push(collarSleeveGeo);
  const collarSleeve = new THREE.Mesh(collarSleeveGeo, armorMat);
  collarSleeve.position.z = 0.07;
  barrelGroup.add(collarSleeve);

  const barrelGeo = new THREE.CylinderGeometry(0.044, 0.064, 0.62, 16);
  barrelGeo.rotateX(Math.PI / 2);
  geometries.push(barrelGeo);
  const barrelMesh = new THREE.Mesh(barrelGeo, armorMat);
  barrelMesh.position.z = 0.42;
  barrelGroup.add(barrelMesh);

  const muzzleBrakeGeo = new THREE.CylinderGeometry(0.068, 0.078, 0.24, 16);
  muzzleBrakeGeo.rotateX(Math.PI / 2);
  geometries.push(muzzleBrakeGeo);
  const muzzleBrake = new THREE.Mesh(muzzleBrakeGeo, muzzleMat);
  muzzleBrake.position.z = 0.84;
  barrelGroup.add(muzzleBrake);

  const muzzleBoreGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.04, 14);
  muzzleBoreGeo.rotateX(Math.PI / 2);
  geometries.push(muzzleBoreGeo);
  const muzzleBore = new THREE.Mesh(muzzleBoreGeo, darkTrimMat);
  muzzleBore.position.z = 0.95;
  barrelGroup.add(muzzleBore);

  muzzlePoint.position.set(0, 0, 0.99);
  barrelGroup.add(muzzlePoint);

  let laserMesh: THREE.Mesh | null = null;
  let laserMat: THREE.MeshBasicMaterial | null = null;
  if (!isGhost) {
    const laserGeo = new THREE.CylinderGeometry(0.005, 0.005, 1, 8);
    laserGeo.rotateX(Math.PI / 2);
    laserGeo.translate(0, 0, 0.5);
    laserMat = new THREE.MeshBasicMaterial({
      color: 0xff2424,
      transparent: true,
      opacity: 0.065,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    laserMesh = new THREE.Mesh(laserGeo, laserMat);
    laserMesh.scale.set(1, 1, 24);
    laserMesh.castShadow = false;
    laserMesh.receiveShadow = false;
    // Prevent weapon placement / M1 hit raycasts from striking the laser beam itself
    laserMesh.raycast = () => {};
    muzzlePoint.add(laserMesh);
    geometries.push(laserGeo);
    materials.push(laserMat);
  }

  if (isGhost) {
    materials.push(...applyGhostMaterials(group));
  } else {
    enableShadows(group);
  }

  return {
    group,
    mountGroup,
    yawGroup,
    headGroup,
    barrelGroup,
    muzzlePoint,
    ledMat,
    laserMesh,
    laserMat,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/**
 * Small silver/brass-tipped projectile shell shown beside the Turret in image_ba1074f0.png
 */
export function buildTurretShellMesh(textures: WeaponTextureSet): {
  group: THREE.Group;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const bodyGeo = new THREE.CylinderGeometry(0.036, 0.042, 0.14, 12);
  bodyGeo.rotateX(Math.PI / 2);
  const tipGeo = new THREE.SphereGeometry(0.036, 12, 10);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.turretShellMap,
    roughness: 0.32,
    metalness: 0.78,
  });
  const body = new THREE.Mesh(bodyGeo, mat);
  const tip = new THREE.Mesh(tipGeo, mat);
  tip.position.z = 0.07;
  group.add(body, tip);

  return {
    group,
    dispose: () => {
      bodyGeo.dispose();
      tipGeo.dispose();
      mat.dispose();
    },
  };
}

/**
 * Sonar (LRAD Acoustic Cannon) faithful to image_9e7024e1.png, image_f17783f6.png, image_112da26b.png:
 * Pedestal -> U-shaped yoke bracket with black star knobs & red clamps ->
 * Ribbed rear light-grey cylindrical speaker drum with rear lifting handle ->
 * Beveled front rim with radial vent clusters & rivets ->
 * Perforated honeycomb acoustic grille & bolted center transducer cap.
 */
export function buildSonarModel(textures: WeaponTextureSet, isGhost = false): SonarModelRig {
  const group = new THREE.Group();
  const yawGroup = new THREE.Group();
  const pitchGroup = new THREE.Group();
  const emitterPoint = new THREE.Object3D();

  group.add(yawGroup);
  yawGroup.add(pitchGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.sonarBodyMap,
    roughnessMap: textures.sonarBodyRoughness,
    roughness: 0.56,
    metalness: 0.36,
    envMapIntensity: 0.8,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x6a717a,
    roughness: 0.44,
    metalness: 0.62,
  });
  const grilleMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.sonarGrilleMap,
    bumpMap: textures.sonarGrilleBump,
    bumpScale: 0.015,
    roughness: 0.5,
    metalness: 0.45,
    envMapIntensity: 0.75,
  });
  const blackKnobMat = new THREE.MeshStandardMaterial({
    color: 0x1c1e22,
    roughness: 0.48,
    metalness: 0.15,
  });
  const redClampMat = new THREE.MeshStandardMaterial({
    color: 0xb82222,
    roughness: 0.35,
    metalness: 0.12,
  });
  materials.push(bodyMat, trimMat, grilleMat, blackKnobMat, redClampMat);

  // 1. Pedestal base on ground (y = 0)
  const basePlateGeo = new THREE.CylinderGeometry(0.26, 0.29, 0.04, 20);
  const stemGeo = new THREE.CylinderGeometry(0.065, 0.08, 0.11, 16);
  geometries.push(basePlateGeo, stemGeo);

  const basePlate = new THREE.Mesh(basePlateGeo, trimMat);
  basePlate.position.y = 0.02;
  const stem = new THREE.Mesh(stemGeo, bodyMat);
  stem.position.y = 0.085;
  group.add(basePlate, stem);

  // 2. U-shaped mounting yoke / fork bracket inside yawGroup
  const yokeBottomGeo = new THREE.BoxGeometry(0.62, 0.055, 0.13);
  const yokeDiagGeo = new THREE.BoxGeometry(0.24, 0.055, 0.12);
  const yokeSideGeo = new THREE.BoxGeometry(0.055, 0.48, 0.12);
  geometries.push(yokeBottomGeo, yokeDiagGeo, yokeSideGeo);

  const yokeBottom = new THREE.Mesh(yokeBottomGeo, bodyMat);
  yokeBottom.position.y = 0.14;
  yawGroup.add(yokeBottom);

  for (const side of [-1, 1]) {
    const diag = new THREE.Mesh(yokeDiagGeo, bodyMat);
    diag.position.set(side * 0.37, 0.21, 0);
    diag.rotation.z = side * 0.65;
    yawGroup.add(diag);

    const arm = new THREE.Mesh(yokeSideGeo, bodyMat);
    arm.position.set(side * 0.46, 0.48, 0);
    yawGroup.add(arm);

    // Side trunnion pivot hub + black star clamping knob + small red tension lever
    const trunnionGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.08, 14);
    trunnionGeo.rotateZ(Math.PI / 2);
    const knobGeo = new THREE.CylinderGeometry(0.058, 0.052, 0.05, 8);
    knobGeo.rotateZ(Math.PI / 2);
    const leverGeo = new THREE.CylinderGeometry(0.012, 0.016, 0.07, 8);
    geometries.push(trunnionGeo, knobGeo, leverGeo);

    const trunnion = new THREE.Mesh(trunnionGeo, trimMat);
    trunnion.position.set(side * 0.43, 0.67, 0);
    yawGroup.add(trunnion);

    const knob = new THREE.Mesh(knobGeo, blackKnobMat);
    knob.position.set(side * 0.505, 0.67, 0);
    yawGroup.add(knob);

    const redLever = new THREE.Mesh(leverGeo, redClampMat);
    redLever.position.set(side * 0.50, 0.59, 0.01);
    redLever.rotation.z = side * 0.15;
    yawGroup.add(redLever);
  }

  // 3. Speaker drum assembly inside pitchGroup (pivots at y = 0.67)
  pitchGroup.position.set(0, 0.67, 0);

  // Main outer cylindrical drum
  const drumGeo = new THREE.CylinderGeometry(0.415, 0.395, 0.26, 28);
  drumGeo.rotateX(Math.PI / 2);
  geometries.push(drumGeo);
  const drumMesh = new THREE.Mesh(drumGeo, bodyMat);
  drumMesh.position.z = -0.02;
  pitchGroup.add(drumMesh);

  // Rear beveled backplate
  const rearCapGeo = new THREE.CylinderGeometry(0.36, 0.395, 0.05, 24);
  rearCapGeo.rotateX(Math.PI / 2);
  geometries.push(rearCapGeo);
  const rearCap = new THREE.Mesh(rearCapGeo, bodyMat);
  rearCap.position.z = -0.17;
  pitchGroup.add(rearCap);

  // 12 radial axial structural ribs wrapping the drum sides (from image_112da26b.png)
  const ribGeo = new THREE.BoxGeometry(0.072, 0.026, 0.22);
  geometries.push(ribGeo);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rib = new THREE.Mesh(ribGeo, bodyMat);
    rib.position.set(Math.cos(a) * 0.405, Math.sin(a) * 0.405, -0.04);
    rib.rotation.z = a + Math.PI / 2;
    pitchGroup.add(rib);
  }

  // Rear tubular lifting handle at top-back & junction box underneath
  const handleGeo = new THREE.TorusGeometry(0.08, 0.015, 8, 16, Math.PI);
  handleGeo.rotateY(Math.PI / 2);
  geometries.push(handleGeo);
  const handle = new THREE.Mesh(handleGeo, bodyMat);
  handle.position.set(0, 0.36, -0.16);
  handle.rotation.x = -0.35;
  pitchGroup.add(handle);

  const junctionGeo = new THREE.BoxGeometry(0.18, 0.11, 0.14);
  geometries.push(junctionGeo);
  const junction = new THREE.Mesh(junctionGeo, trimMat);
  junction.position.set(0, -0.39, -0.06);
  pitchGroup.add(junction);

  // Front circular beveled bezel rim (ring around acoustic grille)
  const bezelGeo = new THREE.TorusGeometry(0.40, 0.032, 12, 32);
  geometries.push(bezelGeo);
  const bezel = new THREE.Mesh(bezelGeo, bodyMat);
  bezel.position.z = 0.112;
  pitchGroup.add(bezel);

  // Perimeter rivets & radial vent marks around front bezel
  const rivetGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.016, 8);
  rivetGeo.rotateX(Math.PI / 2);
  geometries.push(rivetGeo);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rivet = new THREE.Mesh(rivetGeo, trimMat);
    rivet.position.set(Math.cos(a) * 0.398, Math.sin(a) * 0.398, 0.138);
    pitchGroup.add(rivet);
  }

  // Front perforated honeycomb acoustic grille disc
  const grilleGeo = new THREE.CylinderGeometry(0.385, 0.385, 0.016, 32);
  grilleGeo.rotateX(Math.PI / 2);
  geometries.push(grilleGeo);
  const grilleMesh = new THREE.Mesh(grilleGeo, grilleMat);
  grilleMesh.position.z = 0.118;
  pitchGroup.add(grilleMesh);

  // Central transducer cap + outer bolt ring matching image_f17783f6.png
  const capRingGeo = new THREE.TorusGeometry(0.118, 0.016, 10, 24);
  const capDiscGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.018, 24);
  capDiscGeo.rotateX(Math.PI / 2);
  geometries.push(capRingGeo, capDiscGeo);

  const capRing = new THREE.Mesh(capRingGeo, bodyMat);
  capRing.position.z = 0.132;
  const capDisc = new THREE.Mesh(capDiscGeo, trimMat);
  capDisc.position.z = 0.128;
  pitchGroup.add(capRing, capDisc);

  emitterPoint.position.set(0, 0, 0.16);
  pitchGroup.add(emitterPoint);

  if (isGhost) {
    materials.push(...applyGhostMaterials(group));
  } else {
    enableShadows(group);
  }

  return {
    group,
    yawGroup,
    pitchGroup,
    emitterPoint,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/**
 * Faca Tática Realista:
 * Cabo texturizado escuro com pomo metálico, guarda cruzada em aço e lâmina chanfrada de aço escovado.
 * Orientada ao longo do eixo +Y (ponta para cima/frente quando empunhada).
 */
export function buildKnifeModel(_textures: WeaponTextureSet, isGhost = false): KnifeModelRig {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x1d2026,
    roughness: 0.78,
    metalness: 0.14,
  });
  const guardMat = new THREE.MeshStandardMaterial({
    color: 0x2c313a,
    roughness: 0.42,
    metalness: 0.78,
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0xc5cdd6,
    roughness: 0.24,
    metalness: 0.88,
    envMapIntensity: 1.0,
  });
  const edgeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.16,
    metalness: 0.94,
  });
  materials.push(gripMat, guardMat, bladeMat, edgeMat);

  // Pommel cap
  const pommelGeo = new THREE.CylinderGeometry(0.024, 0.020, 0.028, 12);
  geometries.push(pommelGeo);
  const pommel = new THREE.Mesh(pommelGeo, guardMat);
  pommel.position.y = -0.14;
  group.add(pommel);

  // Ergonomic grip
  const gripGeo = new THREE.CylinderGeometry(0.022, 0.021, 0.16, 12);
  gripGeo.scale(0.86, 1, 1.25);
  geometries.push(gripGeo);
  const grip = new THREE.Mesh(gripGeo, gripMat);
  grip.position.y = -0.05;
  group.add(grip);

  // Subtle grip ribs
  const ribGeo = new THREE.CylinderGeometry(0.0245, 0.0245, 0.012, 12);
  ribGeo.scale(0.88, 1, 1.26);
  geometries.push(ribGeo);
  for (let i = 0; i < 4; i++) {
    const rib = new THREE.Mesh(ribGeo, guardMat);
    rib.position.y = -0.105 + i * 0.036;
    group.add(rib);
  }

  // Crossguard
  const guardGeo = new THREE.BoxGeometry(0.036, 0.020, 0.098);
  geometries.push(guardGeo);
  const guard = new THREE.Mesh(guardGeo, guardMat);
  guard.position.y = 0.04;
  group.add(guard);

  // Main blade spine + body (extruded clip-point profile)
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0, 0);
  bladeShape.lineTo(0.044, 0);
  bladeShape.lineTo(0.044, 0.18);
  bladeShape.lineTo(0.024, 0.255);
  bladeShape.lineTo(0.002, 0.295);
  bladeShape.lineTo(0, 0.295);
  bladeShape.closePath();

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.0025,
    bevelSegments: 1,
  });
  bladeGeo.translate(-0.022, 0.05, -0.004);
  bladeGeo.rotateY(Math.PI / 2);
  geometries.push(bladeGeo);

  const blade = new THREE.Mesh(bladeGeo, bladeMat);
  group.add(blade);

  // Sharpened bevel edge highlight along front edge
  const edgeGeo = new THREE.BoxGeometry(0.0035, 0.23, 0.010);
  geometries.push(edgeGeo);
  const edge = new THREE.Mesh(edgeGeo, edgeMat);
  edge.position.set(0, 0.165, 0.023);
  group.add(edge);

  if (isGhost) {
    materials.push(...applyGhostMaterials(group));
  } else {
    enableShadows(group);
  }

  return {
    group,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

export interface GenericItemModelRig {
  group: THREE.Group;
  dispose: () => void;
}

export function buildBandageModel(): GenericItemModelRig {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const clothMat = new THREE.MeshStandardMaterial({
    color: 0xdfdad0,
    roughness: 0.92,
    metalness: 0.02,
  });
  const crossMat = new THREE.MeshStandardMaterial({
    color: 0x8a2024,
    roughness: 0.85,
    metalness: 0.05,
  });
  materials.push(clothMat, crossMat);

  // Roll / pack of bandages
  const rollGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.12, 18);
  geometries.push(rollGeo);
  const rollMesh = new THREE.Mesh(rollGeo, clothMat);
  rollMesh.rotation.z = Math.PI / 2;
  group.add(rollMesh);

  // Red cross marker
  const c1Geo = new THREE.BoxGeometry(0.045, 0.012, 0.085);
  const c2Geo = new THREE.BoxGeometry(0.015, 0.042, 0.085);
  geometries.push(c1Geo, c2Geo);
  const c1 = new THREE.Mesh(c1Geo, crossMat);
  const c2 = new THREE.Mesh(c2Geo, crossMat);
  c1.position.y = 0.042;
  c2.position.y = 0.042;
  group.add(c1, c2);

  enableShadows(group);
  return {
    group,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

export function buildSplintModel(): GenericItemModelRig {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x6e523b,
    roughness: 0.88,
    metalness: 0.05,
  });
  const strapMat = new THREE.MeshStandardMaterial({
    color: 0x24282c,
    roughness: 0.9,
    metalness: 0.1,
  });
  materials.push(woodMat, strapMat);

  const plankGeo = new THREE.BoxGeometry(0.035, 0.28, 0.015);
  geometries.push(plankGeo);
  const p1 = new THREE.Mesh(plankGeo, woodMat);
  p1.position.x = -0.04;
  const p2 = new THREE.Mesh(plankGeo, woodMat);
  p2.position.x = 0.04;
  group.add(p1, p2);

  // 3 straps wrapping the splint
  for (let i = -1; i <= 1; i++) {
    const strapGeo = new THREE.BoxGeometry(0.12, 0.024, 0.026);
    geometries.push(strapGeo);
    const strap = new THREE.Mesh(strapGeo, strapMat);
    strap.position.y = i * 0.09;
    group.add(strap);
  }

  enableShadows(group);
  return {
    group,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

export function buildSurgicalKitModel(): GenericItemModelRig {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const metalCaseMat = new THREE.MeshStandardMaterial({
    color: 0x3b4046,
    roughness: 0.82,
    metalness: 0.25,
  });
  const steelToolMat = new THREE.MeshStandardMaterial({
    color: 0x9aa2aa,
    roughness: 0.54,
    metalness: 0.62,
  });
  materials.push(metalCaseMat, steelToolMat);

  const boxGeo = new THREE.BoxGeometry(0.18, 0.045, 0.12);
  geometries.push(boxGeo);
  const boxMesh = new THREE.Mesh(boxGeo, metalCaseMat);
  group.add(boxMesh);

  // Scalpel & tweezer shapes on top
  const scalpelGeo = new THREE.BoxGeometry(0.01, 0.01, 0.14);
  geometries.push(scalpelGeo);
  const scalpel = new THREE.Mesh(scalpelGeo, steelToolMat);
  scalpel.position.set(-0.035, 0.028, 0);
  scalpel.rotation.y = 0.15;

  const tweezerGeo = new THREE.BoxGeometry(0.016, 0.008, 0.11);
  geometries.push(tweezerGeo);
  const tweezer = new THREE.Mesh(tweezerGeo, steelToolMat);
  tweezer.position.set(0.035, 0.028, 0);
  tweezer.rotation.y = -0.15;
  group.add(scalpel, tweezer);

  enableShadows(group);
  return {
    group,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

export function buildItemModelByKind(
  kind: WeaponKind,
  textures: WeaponTextureSet,
  isGhost = false,
): GenericItemModelRig {
  switch (kind) {
    case 'faca':
      return buildKnifeModel(textures, isGhost);
    case 'mina':
      return buildMinaModel(textures, isGhost);
    case 'turret':
      return buildTurretModel(textures, isGhost);
    case 'pulso':
      return buildPulsoModel(textures, isGhost);
    case 'sonar':
      return buildSonarModel(textures, isGhost);
    case 'bandagem':
      return buildBandageModel();
    case 'tala':
      return buildSplintModel();
    case 'cirurgico':
      return buildSurgicalKitModel();
  }
}


