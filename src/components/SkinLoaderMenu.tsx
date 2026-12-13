import { DragEvent, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Upload, X } from 'lucide-react';
import { createSteveModel, SteveModelRig } from '../scene/steveModel';
import { createMinecraftSkinTexture } from '../scene/steveSkin';
import { SavedSkinEntry } from '../scene/skinStorage';

interface SkinLoaderMenuProps {
  isOpen: boolean;
  playerName: string;
  activeSkinId: string | null;
  skinCanvas: HTMLCanvasElement;
  isSlimArms: boolean;
  isCustomSkin: boolean;
  savedSkins: SavedSkinEntry[];
  onSelectFileClick: () => void;
  onFileDrop: (file: File) => void;
  onSelectSavedSkin: (entry: SavedSkinEntry) => void;
  onDeleteSavedSkin: (skinId: string) => void;
  onClose: () => void;
}

export function SkinLoaderMenu({
  isOpen,
  playerName,
  activeSkinId,
  skinCanvas,
  isSlimArms,
  isCustomSkin,
  savedSkins,
  onSelectFileClick,
  onFileDrop,
  onSelectSavedSkin,
  onDeleteSavedSkin,
  onClose,
}: SkinLoaderMenuProps) {
  const previewMountRef = useRef<HTMLDivElement>(null);
  const steveRef = useRef<SteveModelRig | null>(null);
  const previewTexRef = useRef<THREE.CanvasTexture | null>(null);
  const loopControlRef = useRef<{ start: () => void; stop: () => void } | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  // Initialize lightweight 3D turntable preview once
  useEffect(() => {
    const mount = previewMountRef.current;
    if (!mount) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = mount.clientWidth || 240;
    const height = mount.clientHeight || 220;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.65;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 50);
    camera.position.set(0, 1.02, 3.6);
    camera.lookAt(0, 0.92, 0);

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
    let yaw = Math.PI + 0.35;
    steve.root.rotation.y = yaw;
    scene.add(steve.root);
    steveRef.current = steve;

    let frameId = 0;
    let disposed = false;
    let running = false;
    let lastTime = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed || !running) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed || !running) return;

      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      yaw += dt * 0.45;
      steve.updateLocomotion({
        dt,
        aimYaw: yaw,
        aimPitch: 0,
        localForward: 0.12,
        localRight: 0,
        moveSpeedNorm: 0.12,
        grounded: true,
        landingDip: 0,
        thirdPersonBlend: 1,
        lockBodyToAim: true,
      });
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    const start = () => {
      if (running || disposed) return;
      running = true;
      lastTime = performance.now();
      tick();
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
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      loopControlRef.current?.start();
    } else {
      setIsDragOver(false);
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

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onFileDrop(file);
    }
  };

  const displayPlayerName = playerName.trim() || 'Player';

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
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => e.preventDefault()}
    >
      <div
        className={`relative w-[280px] sm:w-[296px] rounded-2xl bg-[#10141d]/85 border border-white/15 p-4 shadow-2xl text-white select-none transition-transform duration-200 ease-out ${
          isOpen ? 'scale-100' : 'scale-95'
        }`}
      >
        <div className="mb-2.5 px-1 flex items-center justify-between gap-2 text-xs text-white/80">
          <span className="font-semibold truncate">{displayPlayerName}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            {savedSkins.length > 0 && (
              <span className="text-[10px] text-white/50 tabular-nums">
                {savedSkins.length} {savedSkins.length === 1 ? 'skin' : 'skins'}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="w-5 h-5 rounded-md hover:bg-white/10 text-white/60 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Small 3D rotating player preview */}
        <div
          ref={previewMountRef}
          className="w-full h-[215px] rounded-xl bg-white/[0.04] border border-white/10 overflow-hidden"
        />

        {/* Minimal PNG drag-and-drop / click area */}
        <div className="mt-3">
          <div
            role="button"
            tabIndex={0}
            onClick={onSelectFileClick}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectFileClick();
              }
            }}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`w-full h-11 rounded-xl border border-dashed flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              isDragOver
                ? 'border-white/75 bg-white/15 text-white'
                : 'border-white/25 bg-white/[0.05] hover:border-white/45 hover:bg-white/[0.09] text-white/85'
            }`}
          >
            <Upload className="w-4 h-4" />
            <span className="text-xs font-semibold tracking-wider">Adicionar skin (.PNG)</span>
          </div>
        </div>

        {/* Saved skins row stored side-by-side right next to the current active one */}
        <div className="mt-3 pt-2.5 border-t border-white/10">
          <div className="flex items-center justify-between mb-2 px-0.5">
            <span className="text-[11px] font-semibold text-white/80">
              Skins salvas ({savedSkins.length})
            </span>
            {isCustomSkin && (
              <span className="text-[10px] text-emerald-400 font-medium">
                Ativa no jogo
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 overflow-x-auto py-1 px-1 scrollbar-thin">
            {savedSkins.length === 0 ? (
              <div className="text-[11px] text-white/50 py-1.5 px-1 text-center w-full">
                Envie um .PNG acima para salvar na sua coleção!
              </div>
            ) : (
              savedSkins.map((entry) => {
                const isCurrent =
                  isCustomSkin &&
                  (activeSkinId ? entry.id === activeSkinId : entry.id === savedSkins[0]?.id);
                return (
                  <div key={entry.id} className="relative group shrink-0">
                    <button
                      type="button"
                      title={isCurrent ? `${entry.name} (Skin atual)` : entry.name}
                      onClick={() => onSelectSavedSkin(entry)}
                      className={`relative w-11 h-11 rounded-xl overflow-hidden border-2 transition-all hover:scale-105 cursor-pointer bg-black/50 block ${
                        isCurrent
                          ? 'border-emerald-400 ring-2 ring-emerald-400/50 shadow-md shadow-emerald-950/50'
                          : 'border-white/20 opacity-80 hover:opacity-100 hover:border-white/50'
                      }`}
                    >
                      {entry.headIconUrl ? (
                        <img
                          src={entry.headIconUrl}
                          alt={entry.name}
                          draggable={false}
                          className="w-full h-full object-cover"
                          style={{ imageRendering: 'pixelated' }}
                        />
                      ) : (
                        <span className="text-[10px] font-bold text-white/80 flex items-center justify-center w-full h-full">
                          {entry.name.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      {isCurrent && (
                        <div className="absolute bottom-0 inset-x-0 bg-emerald-500/90 text-[7px] font-bold tracking-tighter text-white text-center py-0.5">
                          ATUAL
                        </div>
                      )}
                    </button>
                    <button
                      type="button"
                      title="Remover esta skin"
                      aria-label="Remover esta skin"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSavedSkin(entry.id);
                      }}
                      className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-md cursor-pointer z-10"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
