/**
 * Inventário Radial (Wheel) com slots genéricos (sem vínculo fixo de item/nome)
 * e ghost 3D ortográfico ao arrastar qualquer item.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { buildItemModelByKind, WeaponKind } from '../scene/weaponsModels';
import { createWeaponTextureSet } from '../scene/weaponsTextures';
import { INVENTORY_SLOT_COUNT, ITEM_DISPLAY_META } from '../scene/inventorySlots';

// ═══════════════════════════════════════════════════════════════════════════
// CONSTANTES EDITÁVEIS DO INVENTÁRIO WHEEL E DRAG 3D
// ═══════════════════════════════════════════════════════════════════════════
const WHEEL_SIZE = 380;
const WHEEL_CENTER = WHEEL_SIZE / 2;
const WHEEL_SLOT_PREVIEW_BOX = 86;
const WHEEL_ITEM_SPIN_IDLE = 0.52;
const WHEEL_ITEM_SPIN_HOVER = 1.55;
const DRAG_GHOST_CANVAS_SIZE = 92;
const DRAG_GHOST_SPIN_SPEED = 2.1;
const DRAG_THRESHOLD_PX = 6;

const ALL_KINDS: WeaponKind[] = [
  'faca',
  'mina',
  'turret',
  'pulso',
  'sonar',
  'bandagem',
  'tala',
  'cirurgico',
];

export interface ItemDragEventPayload {
  active: boolean;
  itemKind: WeaponKind | null;
  x: number;
  y: number;
  droppedAt?: { x: number; y: number };
}

export interface InventoryWheelProps {
  isOpen: boolean;
  slots: (WeaponKind | null)[];
  rightHandItemId: WeaponKind | null;
  leftHandItemId: WeaponKind | null;
  rightArmLost: boolean;
  leftArmLost: boolean;
  onEquipItem: (itemId: WeaponKind, hand: 'right' | 'left') => void;
  onUnequipItem: (hand: 'right' | 'left') => void;
  onMoveSlot: (fromIndex: number, toIndex: number) => void;
  onDropSlotItem: (slotIndex: number) => void;
  onDragItemChange?: (drag: ItemDragEventPayload) => void;
  onKnifeDragStateChange?: (drag: ItemDragEventPayload) => void;
  onClose?: () => void;
}

function createAnnularWedgePath(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startAngleRad: number,
  endAngleRad: number,
): string {
  const x1 = cx + rOuter * Math.cos(startAngleRad);
  const y1 = cy + rOuter * Math.sin(startAngleRad);
  const x2 = cx + rOuter * Math.cos(endAngleRad);
  const y2 = cy + rOuter * Math.sin(endAngleRad);
  const x3 = cx + rInner * Math.cos(endAngleRad);
  const y3 = cy + rInner * Math.sin(endAngleRad);
  const x4 = cx + rInner * Math.cos(startAngleRad);
  const y4 = cy + rInner * Math.sin(startAngleRad);

  return [
    `M ${x1} ${y1}`,
    `A ${rOuter} ${rOuter} 0 0 1 ${x2} ${y2}`,
    `L ${x3} ${y3}`,
    `A ${rInner} ${rInner} 0 0 0 ${x4} ${y4}`,
    'Z',
  ].join(' ');
}

interface ItemShowcaseAsset {
  kind: WeaponKind;
  scene: THREE.Scene;
  pivot: THREE.Group;
  currentScale: number;
  currentSpeed: number;
}

function detectSoftwareWebGL(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

function buildShowcaseAssetForKind(
  kind: WeaponKind,
  textures: ReturnType<typeof createWeaponTextureSet>,
  boxTmp: THREE.Box3,
  sizeTmp: THREE.Vector3,
  centerTmp: THREE.Vector3,
): { asset: ItemShowcaseAsset; dispose: () => void } {
  const subScene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight(0xeeeade, 0x2c3029, 1.65);
  const key = new THREE.DirectionalLight(0xfff6e8, 1.85);
  key.position.set(1.6, 2.4, 2.2);
  const rim = new THREE.DirectionalLight(0xa8b4be, 0.9);
  rim.position.set(-1.8, 0.8, -1.6);
  subScene.add(hemi, key, rim);

  const rig = buildItemModelByKind(kind, textures, false);

  const maybeLaser = (rig as { laserMesh?: THREE.Object3D | null }).laserMesh;
  if (maybeLaser) {
    maybeLaser.parent?.remove(maybeLaser);
  }

  rig.group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = false;
      obj.receiveShadow = false;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial) {
          m.roughness = Math.max(m.roughness, 0.45);
          m.metalness = Math.min(m.metalness, 0.65);
        }
      }
    }
  });

  const pivot = new THREE.Group();
  const modelWrap = new THREE.Group();
  modelWrap.add(rig.group);

  if (kind === 'faca') {
    modelWrap.rotation.set(0.25, 0, -Math.PI * 0.25);
  } else if (kind === 'mina' || kind === 'pulso') {
    modelWrap.rotation.set(0.42, 0, 0);
  } else if (kind === 'turret' || kind === 'sonar') {
    modelWrap.rotation.set(0.18, 0.42, 0);
  } else {
    modelWrap.rotation.set(0.35, 0.2, 0);
  }

  modelWrap.updateMatrixWorld(true);
  boxTmp.setFromObject(modelWrap);
  boxTmp.getSize(sizeTmp);
  boxTmp.getCenter(centerTmp);
  const maxDim = Math.max(0.05, sizeTmp.x, sizeTmp.y, sizeTmp.z);
  const fitScale = 0.62 / maxDim;
  modelWrap.scale.setScalar(fitScale);
  modelWrap.position.set(
    -centerTmp.x * fitScale,
    -centerTmp.y * fitScale,
    -centerTmp.z * fitScale,
  );

  pivot.add(modelWrap);
  subScene.add(pivot);

  return {
    asset: {
      kind,
      scene: subScene,
      pivot,
      currentScale: 1.0,
      currentSpeed: WHEEL_ITEM_SPIN_IDLE,
    },
    dispose: rig.dispose,
  };
}

/**
 * Miniatura 3D real com câmera ortográfica acompanhando o ponteiro durante o arraste.
 */
function DragModel3DGhost({ itemKind, x, y }: { itemKind: WeaponKind; x: number; y: number }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const kindRef = useRef(itemKind);
  kindRef.current = itemKind;

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(DRAG_GHOST_CANVAS_SIZE, DRAG_GHOST_CANVAS_SIZE);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const orthoCamera = new THREE.OrthographicCamera(-0.46, 0.46, 0.46, -0.46, 0.05, 10);
    orthoCamera.position.set(0, 0.25, 1.5);
    orthoCamera.lookAt(0, 0, 0);

    const textures = createWeaponTextureSet(isSoftwareGl ? 1 : 2);
    const disposers: (() => void)[] = [];
    const assets = new Map<WeaponKind, ItemShowcaseAsset>();
    const boxTmp = new THREE.Box3();
    const sizeTmp = new THREE.Vector3();
    const centerTmp = new THREE.Vector3();

    for (const k of ALL_KINDS) {
      const built = buildShowcaseAssetForKind(k, textures, boxTmp, sizeTmp, centerTmp);
      assets.set(k, built.asset);
      disposers.push(built.dispose);
    }

    let rafId = 0;
    let timeoutId = 0;
    let cancelled = false;
    let lastTime = performance.now();

    const tick = (now: number) => {
      if (cancelled) return;
      const dt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;

      const asset = assets.get(kindRef.current);
      if (asset) {
        asset.pivot.rotation.y += DRAG_GHOST_SPIN_SPEED * dt;
        asset.pivot.rotation.x = Math.sin(now * 0.004) * 0.08;
        renderer.clear();
        renderer.render(asset.scene, orthoCamera);
      }

      if (isSoftwareGl) {
        timeoutId = window.setTimeout(() => tick(performance.now()), 65);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      timeoutId = window.setTimeout(() => tick(performance.now()), 10);
    } else {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
      for (const d of disposers) d();
      textures.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      data-testid="drag-3d-ghost"
      aria-hidden="true"
      className="fixed z-50 pointer-events-none select-none drop-shadow-[0_10px_18px_rgba(0,0,0,0.85)]"
      style={{
        left: x,
        top: y,
        width: DRAG_GHOST_CANVAS_SIZE,
        height: DRAG_GHOST_CANVAS_SIZE,
        transform: 'translate(-50%, -50%)',
      }}
    >
      <div ref={hostRef} className="w-full h-full" />
    </div>
  );
}

export function InventoryWheel({
  isOpen,
  slots,
  rightHandItemId,
  leftHandItemId,
  rightArmLost,
  leftArmLost,
  onEquipItem,
  onUnequipItem,
  onMoveSlot,
  onDropSlotItem,
  onDragItemChange,
  onKnifeDragStateChange,
}: InventoryWheelProps) {
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const wheelBoxRef = useRef<HTMLDivElement>(null);

  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    index: number;
    x: number;
    y: number;
  } | null>(null);

  const [dragState, setDragState] = useState<{
    fromIndex: number;
    itemKind: WeaponKind;
    x: number;
    y: number;
  } | null>(null);

  const normalizedSlots = useMemo(() => {
    const out: (WeaponKind | null)[] = new Array(INVENTORY_SLOT_COUNT).fill(null);
    for (let i = 0; i < INVENTORY_SLOT_COUNT; i++) {
      out[i] = slots[i] ?? null;
    }
    return out;
  }, [slots]);

  const hoveredIndexRef = useRef<number | null>(null);
  hoveredIndexRef.current = hoveredIndex;
  const slotsRef = useRef(normalizedSlots);
  slotsRef.current = normalizedSlots;
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  // Clear transient states when closed
  useEffect(() => {
    if (!isOpen) {
      setContextMenu(null);
      setHoveredIndex(null);
      setDragState(null);
      onDragItemChange?.({ active: false, itemKind: null, x: 0, y: 0 });
      onKnifeDragStateChange?.({ active: false, itemKind: null, x: 0, y: 0 });
    }
  }, [isOpen, onDragItemChange, onKnifeDragStateChange]);

  // Close context menu on outside pointerdown
  useEffect(() => {
    if (!contextMenu) return;
    const closeMenu = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-wheel-context-menu]')) return;
      setContextMenu(null);
    };
    window.addEventListener('pointerdown', closeMenu);
    return () => window.removeEventListener('pointerdown', closeMenu);
  }, [contextMenu]);

  // Single-renderer Three.js generic 3D asset pool (1 shared asset per WeaponKind)
  const threeStateRef = useRef<{
    renderer: THREE.WebGLRenderer;
    camera: THREE.PerspectiveCamera;
    assets: Map<WeaponKind, ItemShowcaseAsset>;
    textures: ReturnType<typeof createWeaponTextureSet>;
    disposers: (() => void)[];
  } | null>(null);

  useEffect(() => {
    const container = canvasHostRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(WHEEL_SIZE, WHEEL_SIZE);
    renderer.setScissorTest(true);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.pointerEvents = 'none';
    container.appendChild(renderer.domElement);

    const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 12);
    camera.position.set(0, 0.32, 1.48);
    camera.lookAt(0, 0, 0);

    const textures = createWeaponTextureSet(isSoftwareGl ? 1 : 2);
    const disposers: (() => void)[] = [];
    const assets = new Map<WeaponKind, ItemShowcaseAsset>();

    const boxTmp = new THREE.Box3();
    const sizeTmp = new THREE.Vector3();
    const centerTmp = new THREE.Vector3();

    for (const kind of ALL_KINDS) {
      const built = buildShowcaseAssetForKind(kind, textures, boxTmp, sizeTmp, centerTmp);
      assets.set(kind, built.asset);
      disposers.push(built.dispose);
    }

    threeStateRef.current = {
      renderer,
      camera,
      assets,
      textures,
      disposers,
    };

    (container as HTMLDivElement & { __isSoftwareGl?: boolean }).__isSoftwareGl = isSoftwareGl;

    return () => {
      for (const d of disposers) d();
      textures.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      threeStateRef.current = null;
    };
  }, []);

  // Render loop strictly active ONLY while TAB / wheel is open
  useEffect(() => {
    if (!isOpen) return;
    let rafId = 0;
    let timeoutId = 0;
    let cancelled = false;
    let lastTime = performance.now();
    const isSoftwareGl = Boolean(
      (canvasHostRef.current as (HTMLDivElement & { __isSoftwareGl?: boolean }) | null)
        ?.__isSoftwareGl,
    );

    const tick = (now: number) => {
      if (cancelled || !isOpenRef.current) return;
      const dt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;

      const state = threeStateRef.current;
      if (state) {
        const { renderer, camera, assets } = state;
        renderer.setScissorTest(false);
        renderer.clear();
        renderer.setScissorTest(true);

        const sliceDeg = 360 / INVENTORY_SLOT_COUNT;
        const hIdx = hoveredIndexRef.current;
        const currentSlots = slotsRef.current;

        // Rotate unique asset pool smoothly once per frame
        for (const asset of assets.values()) {
          asset.pivot.rotation.y += asset.currentSpeed * dt;
        }

        for (let i = 0; i < INVENTORY_SLOT_COUNT; i++) {
          const itemKind = currentSlots[i];
          if (!itemKind) continue;
          const asset = assets.get(itemKind);
          if (!asset) continue;

          const isHovered = hIdx === i;
          const neighborDist =
            hIdx === null
              ? 9
              : Math.min(
                  Math.abs(i - hIdx),
                  INVENTORY_SLOT_COUNT - Math.abs(i - hIdx),
                );
          const neighborShift = neighborDist === 1 ? -4 : 0;

          const targetScale = isHovered ? 1.18 : 1.0;
          const targetSpeed = isHovered ? WHEEL_ITEM_SPIN_HOVER : WHEEL_ITEM_SPIN_IDLE;
          asset.currentScale = THREE.MathUtils.damp(asset.currentScale, targetScale, 12, dt);
          asset.currentSpeed = THREE.MathUtils.damp(asset.currentSpeed, targetSpeed, 9, dt);
          asset.pivot.scale.setScalar(asset.currentScale);

          const midAngle = ((i + 0.5) * sliceDeg - 90) * (Math.PI / 180);
          const itemR = (isHovered ? 120 : 114) + neighborShift;
          const cx = WHEEL_CENTER + itemR * Math.cos(midAngle);
          const cy = WHEEL_CENTER + itemR * Math.sin(midAngle);

          const vx = Math.round(cx - WHEEL_SLOT_PREVIEW_BOX * 0.5);
          const vy = Math.round(WHEEL_SIZE - (cy + WHEEL_SLOT_PREVIEW_BOX * 0.5));

          renderer.setViewport(vx, vy, WHEEL_SLOT_PREVIEW_BOX, WHEEL_SLOT_PREVIEW_BOX);
          renderer.setScissor(vx, vy, WHEEL_SLOT_PREVIEW_BOX, WHEEL_SLOT_PREVIEW_BOX);
          renderer.render(asset.scene, camera);
        }
      }

      if (isSoftwareGl) {
        timeoutId = window.setTimeout(() => tick(performance.now()), 95);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      timeoutId = window.setTimeout(() => tick(performance.now()), 16);
    } else {
      rafId = requestAnimationFrame(tick);
    }
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
    };
  }, [isOpen]);

  const hitTestWheelSlot = (clientX: number, clientY: number): number | null => {
    const rect = wheelBoxRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const dx = clientX - (rect.left + WHEEL_CENTER);
    const dy = clientY - (rect.top + WHEEL_CENTER);
    const r = Math.hypot(dx, dy);
    if (r < 54 || r > 180) return null;
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    while (deg < 0) deg += 360;
    while (deg >= 360) deg -= 360;
    const idx = Math.floor(deg / (360 / INVENTORY_SLOT_COUNT));
    return idx >= 0 && idx < INVENTORY_SLOT_COUNT ? idx : null;
  };

  const handleSlicePointerDown = (e: React.PointerEvent, index: number) => {
    if (e.button === 2) return;
    if (e.button !== 0) return;

    const itemKind = normalizedSlots[index];
    if (!itemKind) return;

    setContextMenu(null);

    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;

    const onMove = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (!dragging && dist > DRAG_THRESHOLD_PX) {
        dragging = true;
      }
      if (dragging) {
        setDragState({
          fromIndex: index,
          itemKind,
          x: ev.clientX,
          y: ev.clientY,
        });
        onDragItemChange?.({
          active: true,
          itemKind,
          x: ev.clientX,
          y: ev.clientY,
        });
        onKnifeDragStateChange?.({
          active: true,
          itemKind,
          x: ev.clientX,
          y: ev.clientY,
        });
      }
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);

      if (dragging) {
        const dropSlot = hitTestWheelSlot(ev.clientX, ev.clientY);
        if (dropSlot !== null && dropSlot !== index) {
          onMoveSlot(index, dropSlot);
        }
        onDragItemChange?.({
          active: false,
          itemKind,
          x: ev.clientX,
          y: ev.clientY,
          droppedAt: { x: ev.clientX, y: ev.clientY },
        });
        onKnifeDragStateChange?.({
          active: false,
          itemKind,
          x: ev.clientX,
          y: ev.clientY,
          droppedAt: { x: ev.clientX, y: ev.clientY },
        });
        setDragState(null);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleContextMenu = (e: React.MouseEvent, index: number) => {
    e.preventDefault();
    e.stopPropagation();
    const itemKind = normalizedSlots[index];
    if (!itemKind) {
      setContextMenu(null);
      return;
    }
    const rect = wheelBoxRef.current?.getBoundingClientRect();
    const localX = rect ? e.clientX - rect.left : WHEEL_CENTER;
    const localY = rect ? e.clientY - rect.top : WHEEL_CENTER;
    setContextMenu({
      index,
      x: Math.min(WHEEL_SIZE - 150, Math.max(8, localX)),
      y: Math.min(WHEEL_SIZE - 140, Math.max(8, localY)),
    });
  };

  const totalSlices = INVENTORY_SLOT_COUNT;
  const sliceAngleDeg = 360 / totalSlices;
  const hoveredKind = hoveredIndex !== null ? normalizedSlots[hoveredIndex] : null;
  const ctxKind = contextMenu !== null ? normalizedSlots[contextMenu.index] : null;

  return (
    <>
      <div
        data-testid="inventory-wheel"
        aria-hidden={!isOpen}
        className={`fixed right-8 top-1/2 -translate-y-1/2 z-40 select-none transition-all duration-200 ease-out origin-center ${
          isOpen
            ? 'opacity-100 scale-100 pointer-events-auto'
            : 'opacity-0 scale-95 pointer-events-none'
        }`}
        style={{ fontFamily: "'Courier New', ui-monospace, monospace" }}
      >
        <div
          ref={wheelBoxRef}
          className="relative"
          style={{ width: WHEEL_SIZE, height: WHEEL_SIZE }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <svg
            viewBox={`0 0 ${WHEEL_SIZE} ${WHEEL_SIZE}`}
            className="w-full h-full overflow-visible drop-shadow-[0_14px_30px_rgba(0,0,0,0.72)]"
          >
            <circle
              cx={WHEEL_CENTER}
              cy={WHEEL_CENTER}
              r={174}
              fill="rgba(14, 16, 15, 0.84)"
              stroke="rgba(154, 158, 146, 0.28)"
              strokeWidth="2"
            />

            {normalizedSlots.map((slotKind, index) => {
              const isOccupied = slotKind !== null;
              const isHovered = hoveredIndex === index;
              const neighborDist =
                hoveredIndex === null
                  ? 9
                  : Math.min(
                      Math.abs(index - hoveredIndex),
                      totalSlices - Math.abs(index - hoveredIndex),
                    );

              const baseGapDeg = 2.0;
              const gapBoost = neighborDist === 1 ? 1.4 : 0;
              let startOffset = 0;
              let endOffset = 0;
              if (hoveredIndex !== null && neighborDist === 1) {
                const isNext = (hoveredIndex + 1) % totalSlices === index;
                if (isNext) startOffset = gapBoost;
                else endOffset = -gapBoost;
              }

              const startAngle =
                (index * sliceAngleDeg - 90 + baseGapDeg / 2 + startOffset) * (Math.PI / 180);
              const endAngle =
                ((index + 1) * sliceAngleDeg - 90 - baseGapDeg / 2 + endOffset) * (Math.PI / 180);
              const midAngle = ((index + 0.5) * sliceAngleDeg - 90) * (Math.PI / 180);

              const rInner = isHovered ? 58 : 62;
              const rOuter = isHovered ? 174 : 164;

              const pathD = createAnnularWedgePath(
                WHEEL_CENTER,
                WHEEL_CENTER,
                rInner,
                rOuter,
                startAngle,
                endAngle,
              );

              const isRightHeld = isOccupied && rightHandItemId === slotKind;
              const isLeftHeld = isOccupied && leftHandItemId === slotKind;

              let fill = 'rgba(26, 29, 26, 0.90)';
              let stroke = 'rgba(130, 134, 122, 0.34)';
              if (!isOccupied) {
                fill = isHovered ? 'rgba(22, 24, 22, 0.82)' : 'rgba(15, 16, 15, 0.72)';
                stroke = isHovered ? 'rgba(120, 122, 114, 0.42)' : 'rgba(72, 74, 68, 0.24)';
              } else if (isHovered) {
                fill = 'rgba(54, 58, 50, 0.94)';
                stroke = 'rgba(210, 206, 190, 0.72)';
              } else if (isRightHeld || isLeftHeld) {
                fill = 'rgba(38, 42, 36, 0.94)';
                stroke = 'rgba(178, 164, 130, 0.58)';
              }

              const tagR = 152;
              const tagX = WHEEL_CENTER + tagR * Math.cos(midAngle);
              const tagY = WHEEL_CENTER + tagR * Math.sin(midAngle);

              const textR = 114;
              const textX = WHEEL_CENTER + textR * Math.cos(midAngle);
              const textY = WHEEL_CENTER + textR * Math.sin(midAngle);

              return (
                <g
                  key={index}
                  data-wheel-slot-index={index}
                  data-wheel-slot={slotKind ?? 'vazio'}
                  className={isOccupied ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'}
                  onMouseEnter={() => setHoveredIndex(index)}
                  onMouseLeave={() => setHoveredIndex((cur) => (cur === index ? null : cur))}
                  onPointerDown={(e) => handleSlicePointerDown(e, index)}
                  onContextMenu={(e) => handleContextMenu(e, index)}
                >
                  <path
                    d={pathD}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={isHovered ? 2.2 : 1.4}
                    style={{ transition: 'all 140ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                  />

                  {!isOccupied && (
                    <text
                      x={textX}
                      y={textY + 3}
                      textAnchor="middle"
                      fill="rgba(130, 127, 116, 0.55)"
                      fontSize="10"
                      fontWeight="600"
                      className="pointer-events-none"
                    >
                      Vazio
                    </text>
                  )}

                  {(isRightHeld || isLeftHeld) && (
                    <g transform={`translate(${tagX}, ${tagY})`} className="pointer-events-none">
                      <rect
                        x={isRightHeld && isLeftHeld ? -15 : -8}
                        y={-7}
                        width={isRightHeld && isLeftHeld ? 30 : 16}
                        height={14}
                        rx={2}
                        fill="rgba(22, 20, 18, 0.92)"
                        stroke="rgba(180, 162, 128, 0.65)"
                        strokeWidth={1}
                      />
                      <text
                        x={0}
                        y={3.5}
                        textAnchor="middle"
                        fill="#d8ccb4"
                        fontSize="9"
                        fontWeight="700"
                      >
                        {isLeftHeld && isRightHeld ? 'E·D' : isLeftHeld ? 'E' : 'D'}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            <circle
              cx={WHEEL_CENTER}
              cy={WHEEL_CENTER}
              r={58}
              fill="rgba(15, 17, 16, 0.96)"
              stroke="rgba(148, 152, 140, 0.42)"
              strokeWidth="2"
            />
          </svg>

          <div ref={canvasHostRef} className="absolute inset-0 pointer-events-none" />

          {/* Hub Central: apenas o nome do item presente ou "Vazio" */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-[104px] text-center px-1">
              {hoveredIndex !== null ? (
                hoveredKind ? (
                  <div className="text-[11px] font-bold tracking-wide text-[#dcd6c8] uppercase truncate">
                    {ITEM_DISPLAY_META[hoveredKind].name}
                  </div>
                ) : (
                  <div className="text-[11px] font-semibold tracking-wide text-[#8c887c] uppercase">
                    Vazio
                  </div>
                )
              ) : (
                <div className="text-[10px] uppercase tracking-widest text-[#7f7b70]">
                  Mochila
                </div>
              )}
            </div>
          </div>

          {/* Menu Contextual (Botão Direito no Slot Ocupado) */}
          {contextMenu && ctxKind && (
            <div
              data-wheel-context-menu
              className="absolute z-50 w-[144px] rounded border border-[#7c786c]/55 bg-[#141715]/95 shadow-2xl p-1 flex flex-col gap-0.5 text-[11px]"
              style={{ left: contextMenu.x, top: contextMenu.y }}
            >
              <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-[#9d9686] border-b border-white/10 truncate">
                {ITEM_DISPLAY_META[ctxKind].name}
              </div>
              <button
                type="button"
                disabled={leftArmLost}
                onClick={() => {
                  if (leftHandItemId === ctxKind) {
                    onUnequipItem('left');
                  } else {
                    onEquipItem(ctxKind, 'left');
                  }
                  setContextMenu(null);
                }}
                className="w-full text-left px-2 py-1.5 rounded text-[#dad4c6] hover:bg-[#2a2e29] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer flex items-center justify-between"
              >
                <span>Mão esquerda</span>
                {leftHandItemId === ctxKind && (
                  <span className="text-[9px] text-[#b89f6d]">●</span>
                )}
              </button>
              <button
                type="button"
                disabled={rightArmLost}
                onClick={() => {
                  if (rightHandItemId === ctxKind) {
                    onUnequipItem('right');
                  } else {
                    onEquipItem(ctxKind, 'right');
                  }
                  setContextMenu(null);
                }}
                className="w-full text-left px-2 py-1.5 rounded text-[#dad4c6] hover:bg-[#2a2e29] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer flex items-center justify-between"
              >
                <span>Mão direita</span>
                {rightHandItemId === ctxKind && (
                  <span className="text-[9px] text-[#b89f6d]">●</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  onDropSlotItem(contextMenu.index);
                  setContextMenu(null);
                }}
                className="w-full text-left px-2 py-1.5 rounded text-[#c9928d] hover:bg-[#32201f] border-t border-white/10 mt-0.5 cursor-pointer"
              >
                Dropar
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Modelo 3D real em miniatura com rotação acompanhando o cursor durante o arraste */}
      {dragState && (
        <DragModel3DGhost itemKind={dragState.itemKind} x={dragState.x} y={dragState.y} />
      )}
    </>
  );
}
