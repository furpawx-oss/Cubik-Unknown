import * as THREE from 'three';
import { createBaseplateTextures, BaseplateTextureSet } from './textures';

export interface BaseplateRig {
  group: THREE.Group;
  halfSize: number;
  dispose: () => void;
}

/**
 * Builds a clean, uncluttered architectural 3D baseplate with beveled plinth edges,
 * procedural PBR maps, and full shadow casting/receiving support.
 */
export function createBaseplate(maxAnisotropy: number): BaseplateRig {
  const size = 160;
  const halfSize = size / 2;
  const tileSize = 4; // 4m major tile (with 1m sub-grid)
  const repeatCount = size / tileSize;

  const group = new THREE.Group();
  const textures: BaseplateTextureSet = createBaseplateTextures(maxAnisotropy, repeatCount);

  // 1. Clean top playfield surface (y = 0)
  const topGeo = new THREE.PlaneGeometry(size, size);
  topGeo.rotateX(-Math.PI / 2);

  const topMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.map,
    normalMap: textures.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: textures.roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
    envMapIntensity: 0.75,
  });

  const topMesh = new THREE.Mesh(topGeo, topMat);
  topMesh.position.y = 0.002;
  topMesh.receiveShadow = true;
  topMesh.castShadow = false;
  topMat.polygonOffset = true;
  topMat.polygonOffsetFactor = -1.0;
  topMat.polygonOffsetUnits = -4.0;
  group.add(topMesh);

  // 2. Solid beveled structural slab beneath top plane (y = -1.6 to -0.015)
  const slabThickness = 1.585;
  const slabGeo = new THREE.BoxGeometry(size, slabThickness, size);
  const slabMat = new THREE.MeshStandardMaterial({
    color: 0x3b4048,
    roughness: 0.72,
    metalness: 0.14,
    envMapIntensity: 0.6,
  });
  const slabMesh = new THREE.Mesh(slabGeo, slabMat);
  slabMesh.position.y = -slabThickness / 2 - 0.015;
  slabMesh.castShadow = true;
  slabMesh.receiveShadow = true;
  group.add(slabMesh);

  // 3. Subtle flush perimeter trim frame so slab edges catch crisp specular highlights
  const trimHeight = 0.12;
  const trimDepth = 0.22;
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x565d68,
    roughness: 0.42,
    metalness: 0.48,
    envMapIntensity: 0.9,
  });

  const trimGeoNS = new THREE.BoxGeometry(size + trimDepth * 2, trimHeight, trimDepth);
  const trimGeoEW = new THREE.BoxGeometry(trimDepth, trimHeight, size);

  const trimNorth = new THREE.Mesh(trimGeoNS, trimMat);
  trimNorth.position.set(0, -trimHeight / 2 - 0.005, -halfSize - trimDepth / 2);
  trimNorth.castShadow = true;
  trimNorth.receiveShadow = true;

  const trimSouth = new THREE.Mesh(trimGeoNS, trimMat);
  trimSouth.position.set(0, -trimHeight / 2 - 0.005, halfSize + trimDepth / 2);
  trimSouth.castShadow = true;
  trimSouth.receiveShadow = true;

  const trimWest = new THREE.Mesh(trimGeoEW, trimMat);
  trimWest.position.set(-halfSize - trimDepth / 2, -trimHeight / 2 - 0.005, 0);
  trimWest.castShadow = true;
  trimWest.receiveShadow = true;

  const trimEast = new THREE.Mesh(trimGeoEW, trimMat);
  trimEast.position.set(halfSize + trimDepth / 2, -trimHeight / 2 - 0.005, 0);
  trimEast.castShadow = true;
  trimEast.receiveShadow = true;

  group.add(trimNorth, trimSouth, trimWest, trimEast);

  // 4. Simple test wall near spawn (visible landmark for quick gameplay checks)
  const wallWidth = 14;
  const wallHeight = 3;
  const wallDepth = 0.5;
  const wallGeo = new THREE.BoxGeometry(wallWidth, wallHeight, wallDepth);
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x8b8f98,
    roughness: 0.92,
    metalness: 0.04,
    envMapIntensity: 0.55,
  });
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.position.set(0, wallHeight / 2, -2);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  group.add(wallMesh);

  // 5. Expansive lower horizon plane below the baseplate so the baseplate slab casts
  //    real-time shadows at its edges and fades smoothly into atmospheric fog
  const horizonGeo = new THREE.PlaneGeometry(1400, 1400);
  horizonGeo.rotateX(-Math.PI / 2);
  const horizonMat = new THREE.MeshStandardMaterial({
    color: 0x2b3038,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.35,
  });
  const horizonMesh = new THREE.Mesh(horizonGeo, horizonMat);
  horizonMesh.position.y = -1.62;
  horizonMesh.receiveShadow = true;
  horizonMesh.castShadow = false;
  group.add(horizonMesh);

  return {
    group,
    halfSize,
    dispose: () => {
      topGeo.dispose();
      topMat.dispose();
      slabGeo.dispose();
      slabMat.dispose();
      trimGeoNS.dispose();
      trimGeoEW.dispose();
      trimMat.dispose();
      wallGeo.dispose();
      wallMat.dispose();
      horizonGeo.dispose();
      horizonMat.dispose();
      textures.dispose();
    },
  };
}
