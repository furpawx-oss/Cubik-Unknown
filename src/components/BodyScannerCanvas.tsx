import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { createSteveModel, SteveModelRig } from '../scene/steveModel';
import { createMinecraftSkinTexture } from '../scene/steveSkin';
import {
  BODY_PART_LABELS,
  BODY_PART_ORDER,
  BodyPartId,
  MedicalHudState,
  PartGoreVisual,
} from '../scene/medicalSystem';

interface BodyScannerCanvasProps {
  isOpen: boolean;
  skinCanvas: HTMLCanvasElement;
  isSlimArms: boolean;
  medicalState: MedicalHudState;
  selectedPart: BodyPartId;
  knifeDragHoveredPart?: BodyPartId | null;
  onSelectPart: (part: BodyPartId) => void;
}

export interface LimbOverlaySpec {
  id: BodyPartId;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

// Normalized coordinates matching the Orthographic T-Pose framing
export const LIMB_HITZONES: LimbOverlaySpec[] = [
  { id: 'cabeca', xPct: 39, yPct: 4, wPct: 22, hPct: 23 },
  { id: 'tronco', xPct: 38, yPct: 28, wPct: 24, hPct: 32 },
  { id: 'bracoDireito', xPct: 8, yPct: 26, wPct: 28, hPct: 16 },
  { id: 'bracoEsquerdo', xPct: 64, yPct: 26, wPct: 28, hPct: 16 },
  { id: 'pernaDireita', xPct: 37, yPct: 61, wPct: 13, hPct: 35 },
  { id: 'pernaEsquerda', xPct: 50, yPct: 61, wPct: 13, hPct: 35 },
];

export function hitTestScannerLimb(
  containerRect: DOMRect,
  clientX: number,
  clientY: number,
  medicalState: MedicalHudState,
): BodyPartId | null {
  if (
    clientX < containerRect.left ||
    clientX > containerRect.right ||
    clientY < containerRect.top ||
    clientY > containerRect.bottom ||
    containerRect.width <= 0 ||
    containerRect.height <= 0
  ) {
    return null;
  }

  const xPct = ((clientX - containerRect.left) / containerRect.width) * 100;
  const yPct = ((clientY - containerRect.top) / containerRect.height) * 100;

  for (const zone of LIMB_HITZONES) {
    if (
      xPct >= zone.xPct &&
      xPct <= zone.xPct + zone.wPct &&
      yPct >= zone.yPct &&
      yPct <= zone.yPct + zone.hPct
    ) {
      if (medicalState.parts[zone.id].limbLoss === 'full') {
        return null;
      }
      return zone.id;
    }
  }
  return null;
}

export function BodyScannerCanvas({
  isOpen,
  skinCanvas,
  isSlimArms,
  medicalState,
  selectedPart,
  knifeDragHoveredPart = null,
  onSelectPart,
}: BodyScannerCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rigRef = useRef<SteveModelRig | null>(null);
  const texRef = useRef<THREE.CanvasTexture | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  const partVisuals = useMemo(() => {
    const out = {} as Record<BodyPartId, PartGoreVisual>;
    for (const partId of BODY_PART_ORDER) {
      const p = medicalState.parts[partId];
      out[partId] = {
        bruise: Math.min(1, Math.max(0, p.hematoma / 100)),
        cut: Math.min(1, Math.max(0, p.deepCut / 100)),
        bleed: Math.min(1, Math.max(0, p.bleedAmount / 100)),
        burn: Math.min(1, Math.max(0, p.burn / 100)),
        exposedBone: p.fracture === 'exposed' || p.limbLoss !== 'none',
        splinted: p.splinted,
        limbLoss: p.limbLoss,
      };
    }
    return out;
  }, [medicalState]);

  // Initialize orthographic 3D T-Pose scanner once
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(228, 252);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    // Orthographic camera framed tightly on Steve's 1.8m tall T-Pose
    const aspect = 228 / 252;
    const halfH = 1.04;
    const camera = new THREE.OrthographicCamera(
      -halfH * aspect,
      halfH * aspect,
      halfH,
      -halfH,
      0.1,
      20,
    );
    camera.position.set(0, 0.9, -4.0);
    camera.lookAt(0, 0.9, 0);
    cameraRef.current = camera;

    const hemi = new THREE.HemisphereLight(0xdcdad0, 0x1d201c, 1.25);
    const key = new THREE.DirectionalLight(0xfff4e0, 1.3);
    key.position.set(-1.6, 2.5, -3.2);
    const rim = new THREE.DirectionalLight(0x9ca49c, 0.55);
    rim.position.set(1.8, 1.4, 2.8);
    scene.add(hemi, key, rim);

    const tex = createMinecraftSkinTexture(skinCanvas);
    texRef.current = tex;
    const rig = createSteveModel(tex, isSlimArms);
    rig.setFirstPersonMode(false);
    rig.applyTPose();
    rig.setHighlightedPart(knifeDragHoveredPart ?? selectedPart);
    rig.updateMedicalGore(partVisuals);
    scene.add(rig.root);
    rigRef.current = rig;

    renderer.render(scene, camera);

    return () => {
      rig.dispose();
      tex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      rigRef.current = null;
      texRef.current = null;
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-sync live skin texture and slim arm geometry whenever player edits skin
  useEffect(() => {
    const rig = rigRef.current;
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!rig || !renderer || !scene || !camera) return;

    const prev = texRef.current;
    const next = createMinecraftSkinTexture(skinCanvas);
    texRef.current = next;
    rig.setSkinTexture(next);
    rig.setSlimArms(isSlimArms);
    rig.applyTPose();
    prev?.dispose();

    if (isOpenRef.current) {
      renderer.render(scene, camera);
    }
  }, [skinCanvas, isSlimArms]);

  // Sync direct 3D mesh highlight & wound/limb-loss state on selection, knife hover, or injury changes
  useEffect(() => {
    const rig = rigRef.current;
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!rig || !renderer || !scene || !camera) return;

    rig.setHighlightedPart(knifeDragHoveredPart ?? selectedPart);
    rig.updateMedicalGore(partVisuals);
    rig.applyTPose();

    if (isOpen) {
      renderer.render(scene, camera);
    }
  }, [isOpen, selectedPart, knifeDragHoveredPart, partVisuals, skinCanvas, isSlimArms]);

  return (
    <div
      data-body-scanner-root
      className="relative w-[228px] h-[252px] mx-auto select-none"
    >
      {/* Crisp Orthographic 3D Steve T-Pose Canvas */}
      <div ref={hostRef} className="w-full h-full" />

      {/* Transparent clickable hitzones + subtle contour highlight when knife hovers */}
      {LIMB_HITZONES.map((zone) => {
        const part = medicalState.parts[zone.id];
        const isLost = part.limbLoss === 'full';
        const isKnifeHover = knifeDragHoveredPart === zone.id && !isLost;
        return (
          <button
            key={zone.id}
            type="button"
            data-limb-hitzone={zone.id}
            onClick={() => onSelectPart(zone.id)}
            aria-label={`Selecionar ${BODY_PART_LABELS[zone.id]} (${part.health}%)`}
            title={`${BODY_PART_LABELS[zone.id]} (${part.health}%)`}
            className="absolute bg-transparent p-0 cursor-pointer focus:outline-none transition-all duration-150 rounded"
            style={{
              left: `${zone.xPct}%`,
              top: `${zone.yPct}%`,
              width: `${zone.wPct}%`,
              height: `${zone.hPct}%`,
              border: isKnifeHover
                ? '1.5px solid rgba(196, 84, 72, 0.85)'
                : '1px solid transparent',
              boxShadow: isKnifeHover
                ? '0 0 14px rgba(155, 42, 42, 0.45), inset 0 0 8px rgba(175, 58, 52, 0.25)'
                : 'none',
            }}
          />
        );
      })}
    </div>
  );
}
