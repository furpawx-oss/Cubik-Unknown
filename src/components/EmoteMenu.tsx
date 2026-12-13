import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  MinusCircle,
  Plus,
  Repeat,
  Repeat1,
  Search,
  X,
} from 'lucide-react';
import { AnimationClip, getClipTotalDurationSec } from '../scene/animationClips';
import { createSteveModel, SteveModelRig } from '../scene/steveModel';
import { createMinecraftSkinTexture } from '../scene/steveSkin';

interface EmoteMenuProps {
  isOpen: boolean;
  isLoop: boolean;
  activeClipId: string | null;
  animations: AnimationClip[];
  wheelSlots: (string | null)[]; // 8 radial slot animation IDs
  skinCanvas: HTMLCanvasElement;
  isSlimArms: boolean;
  onToggleLoop: () => void;
  onPlayClip: (clip: AnimationClip) => void;
  onAssignSlot: (slotIndex: number, clipId: string | null) => void;
  onClose: () => void;
}

const SLOT_ANGLES_DEG = [-90, -45, 0, 45, 90, 135, 180, 225];
const WHEEL_RADIUS = 156;

export function EmoteMenu({
  isOpen,
  isLoop,
  activeClipId,
  animations,
  wheelSlots,
  skinCanvas,
  isSlimArms,
  onToggleLoop,
  onPlayClip,
  onAssignSlot,
  onClose,
}: EmoteMenuProps) {
  const [editingSlot, setEditingSlot] = useState<number | null>(null);
  const [isRemoveMode, setIsRemoveMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const slotCanvasRefs = useRef<(HTMLCanvasElement | null)[]>(
    new Array(SLOT_ANGLES_DEG.length).fill(null),
  );
  const steveRef = useRef<SteveModelRig | null>(null);
  const previewTexRef = useRef<THREE.CanvasTexture | null>(null);
  const loopControlRef = useRef<{ start: () => void; stop: () => void } | null>(null);

  const animationsMap = useMemo(() => {
    const map = new Map<string, AnimationClip>();
    for (const anim of animations) {
      map.set(anim.id, anim);
    }
    return map;
  }, [animations]);

  const wheelClipsRef = useRef<(AnimationClip | null)[]>(
    new Array(SLOT_ANGLES_DEG.length).fill(null),
  );
  wheelClipsRef.current = wheelSlots.map((id) => (id ? animationsMap.get(id) ?? null : null));

  const filteredAnimations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return animations;
    return animations.filter((a) => a.name.toLowerCase().includes(q));
  }, [animations, searchQuery]);

  // Reset drawer and remove mode when menu closes
  useEffect(() => {
    if (!isOpen) {
      setEditingSlot(null);
      setIsRemoveMode(false);
      setSearchQuery('');
    }
  }, [isOpen]);

  // Single shared offscreen WebGL renderer for all populated wheel slot previews
  useEffect(() => {
    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const size = 136;
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(1);
    renderer.setSize(size, size);

    const scene = new THREE.Scene();
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.65;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
    camera.position.set(0, 1.0, 3.35);
    camera.lookAt(0, 0.72, 0);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 2.2);
    keyLight.position.set(2.5, 4, 3.5);
    scene.add(keyLight);

    const hemiLight = new THREE.HemisphereLight(0xaad0f5, 0x3b4048, 0.9);
    scene.add(hemiLight);

    const tex = createMinecraftSkinTexture(skinCanvas);
    previewTexRef.current = tex;

    const steve = createSteveModel(tex, isSlimArms);
    steve.setFirstPersonMode(false);
    steve.root.position.set(0, 0, 0);
    scene.add(steve.root);
    steveRef.current = steve;

    let frameId = 0;
    let disposed = false;
    let running = false;
    let startTime = performance.now();

    const renderFrame = () => {
      if (disposed || !running) return;

      const elapsed = (performance.now() - startTime) / 1000;
      const yaw = Math.PI + 0.35 + elapsed * 0.5;
      const clips = wheelClipsRef.current;

      for (let i = 0; i < SLOT_ANGLES_DEG.length; i++) {
        const clip = clips[i];
        const targetCanvas = slotCanvasRefs.current[i];
        if (!clip || !targetCanvas) continue;

        const previewLoop = clip.source === 'builtin' ? true : clip.isLoop;
        const previewTime = previewLoop
          ? elapsed
          : elapsed % Math.max(0.4, getClipTotalDurationSec(clip, false));

        steve.updateLocomotion({
          dt: 1.0, // snap cleanly per slot so slots never bleed pose history
          aimYaw: yaw,
          aimPitch: 0,
          localForward: 0,
          localRight: 0,
          moveSpeedNorm: 0,
          grounded: true,
          landingDip: 0,
          thirdPersonBlend: 1,
          lockBodyToAim: true,
          emote: { clip, time: previewTime, loop: previewLoop },
        });
        renderer.render(scene, camera);

        const ctx2d = targetCanvas.getContext('2d');
        if (ctx2d) {
          ctx2d.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
          ctx2d.drawImage(renderer.domElement, 0, 0, targetCanvas.width, targetCanvas.height);
        }
      }

      if (isSoftwareGl) {
        frameId = window.setTimeout(renderFrame, 90);
      } else {
        frameId = requestAnimationFrame(renderFrame);
      }
    };

    const start = () => {
      if (running || disposed) return;
      running = true;
      startTime = performance.now();
      renderFrame();
    };

    const stop = () => {
      running = false;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
    };

    loopControlRef.current = { start, stop };

    return () => {
      disposed = true;
      stop();
      loopControlRef.current = null;
      steve.dispose();
      previewTexRef.current?.dispose();
      envTarget.dispose();
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      loopControlRef.current?.start();
    } else {
      const timer = window.setTimeout(() => {
        loopControlRef.current?.stop();
      }, 210);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen]);

  useEffect(() => {
    const steve = steveRef.current;
    if (!steve) return;
    const prev = previewTexRef.current;
    const next = createMinecraftSkinTexture(skinCanvas);
    previewTexRef.current = next;
    steve.setSkinTexture(next);
    steve.setSlimArms(isSlimArms);
    prev?.dispose();
  }, [skinCanvas, isSlimArms]);

  return (
    <div
      className={`fixed inset-0 z-20 flex items-center justify-center transition-all duration-200 ease-out ${
        isOpen
          ? 'opacity-100 pointer-events-auto bg-black/45 backdrop-blur-md'
          : 'opacity-0 pointer-events-none bg-black/0 backdrop-blur-none'
      }`}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className={`relative flex items-center justify-center gap-6 transition-transform duration-200 ease-out select-none ${
          isOpen ? 'scale-100' : 'scale-95'
        }`}
      >
        {/* Side Animation Name List (opens on right-click or '+' click) */}
        {editingSlot !== null && (
          <div className="w-[248px] h-[360px] rounded-2xl bg-[#0e121b]/88 border border-white/15 shadow-2xl p-3 flex flex-col text-white">
            {/* Search & Close row */}
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-white/45 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search..."
                  className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-white/[0.06] border border-white/12 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-white/35"
                />
              </div>
              <button
                type="button"
                onClick={() => setEditingSlot(null)}
                aria-label="Fechar lista"
                className="h-8 w-8 rounded-lg bg-white/[0.06] hover:bg-white/15 border border-white/12 text-white/75 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Name-only Animation List */}
            <div className="mt-2.5 flex-1 overflow-y-auto pr-0.5 space-y-1">
              {filteredAnimations.map((clip) => {
                const isInTargetSlot = wheelSlots[editingSlot] === clip.id;
                return (
                  <div
                    key={clip.id}
                    className={`group flex items-center rounded-lg border transition-colors ${
                      isInTargetSlot
                        ? 'bg-white/15 border-white/35 text-white'
                        : 'bg-white/[0.04] border-white/8 hover:bg-white/[0.1] hover:border-white/20 text-white/85'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onAssignSlot(editingSlot, clip.id)}
                      className="flex-1 text-left px-3 py-2 text-xs font-medium truncate cursor-pointer"
                    >
                      {clip.name}
                    </button>
                  </div>
                );
              })}

              {wheelSlots[editingSlot] && (
                <button
                  type="button"
                  onClick={() => onAssignSlot(editingSlot, null)}
                  className="w-full text-left px-3 py-2 rounded-lg border border-white/10 bg-white/[0.02] hover:bg-white/[0.08] text-xs text-white/55 hover:text-white/85 transition-colors cursor-pointer"
                >
                  —
                </button>
              )}
            </div>
          </div>
        )}

        {/* 8-Slot Emote Wheel */}
        <div className="relative w-[410px] h-[410px] flex items-center justify-center">
          {/* Outer Circular Track Ring */}
          <div
            className="absolute rounded-full border-[24px] border-[#0b0e16]/85 shadow-[0_0_45px_rgba(0,0,0,0.5)] pointer-events-none"
            style={{ width: WHEEL_RADIUS * 2, height: WHEEL_RADIUS * 2 }}
          />

          {/* Center Controls: Loop / 1x + Remove from Wheel */}
          <div className="relative z-10 flex flex-col items-center gap-2.5">
            <button
              type="button"
              onClick={onToggleLoop}
              className={`h-8 px-3.5 rounded-full border text-xs font-semibold tracking-wide flex items-center gap-1.5 transition-colors cursor-pointer ${
                isLoop
                  ? 'bg-[#151b28]/90 border-white/35 text-white'
                  : 'bg-[#10141d]/80 border-white/15 text-white/75 hover:border-white/30'
              }`}
            >
              {isLoop ? <Repeat className="w-3.5 h-3.5" /> : <Repeat1 className="w-3.5 h-3.5" />}
              <span>{isLoop ? 'Loop' : '1x'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsRemoveMode((prev) => !prev)}
              className={`h-8 px-3 rounded-full border text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                isRemoveMode
                  ? 'bg-rose-500/25 border-rose-400/75 text-rose-100'
                  : 'bg-[#151b28]/85 hover:bg-white/15 border-white/20 text-white/75'
              }`}
            >
              <MinusCircle className="w-3 h-3" />
              <span>Remover</span>
            </button>
          </div>

          {/* 8 Radial Emote Slots */}
          {SLOT_ANGLES_DEG.map((deg, idx) => {
            const rad = (deg * Math.PI) / 180;
            const x = Math.cos(rad) * WHEEL_RADIUS;
            const y = Math.sin(rad) * WHEEL_RADIUS;
            const clipId = wheelSlots[idx];
            const clip = clipId ? animationsMap.get(clipId) ?? null : null;
            const isEditing = editingSlot === idx;
            const isPlaying = clip !== null && activeClipId === clip.id;

            return (
              <div
                key={idx}
                style={{
                  transform: `translate(${x}px, ${y}px)`,
                }}
                className="absolute z-10 flex flex-col items-center"
              >
                {clip ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (isRemoveMode) {
                        onAssignSlot(idx, null);
                      } else {
                        onPlayClip(clip);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsRemoveMode(false);
                      setEditingSlot(idx);
                    }}
                    className={`group relative flex flex-col items-center justify-center rounded-2xl p-1 transition-all cursor-pointer ${
                      isRemoveMode
                        ? 'ring-2 ring-rose-400/75 bg-rose-500/10 hover:bg-rose-500/25'
                        : isEditing
                          ? 'ring-2 ring-white bg-white/15'
                          : isPlaying
                            ? 'ring-2 ring-emerald-400/80 bg-white/12'
                            : 'hover:bg-white/10'
                    }`}
                  >
                    <div className="relative w-[74px] h-[74px] rounded-xl bg-[#0e131d]/90 border border-white/20 overflow-hidden shadow-lg">
                      <canvas
                        ref={(el) => {
                          slotCanvasRefs.current[idx] = el;
                        }}
                        width={136}
                        height={136}
                        className="w-full h-full block"
                      />
                      {isRemoveMode && (
                        <div className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-500/90 text-white flex items-center justify-center shadow">
                          <X className="w-2.5 h-2.5 stroke-[3]" />
                        </div>
                      )}
                    </div>
                    <span className="mt-1 px-1.5 py-0.5 rounded bg-black/75 text-[11px] font-medium text-white max-w-[92px] truncate shadow">
                      {clip.name}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setIsRemoveMode(false);
                      setEditingSlot(idx);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsRemoveMode(false);
                      setEditingSlot(idx);
                    }}
                    aria-label="Adicionar emote"
                    className={`w-12 h-12 rounded-full border-2 flex items-center justify-center transition-all cursor-pointer shadow-lg ${
                      isEditing
                        ? 'bg-white/25 border-white text-white scale-105'
                        : 'bg-[#0e131d]/95 border-white/75 text-white hover:bg-white/15 hover:scale-105'
                    }`}
                  >
                    <Plus className="w-5 h-5 stroke-[2.5]" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
