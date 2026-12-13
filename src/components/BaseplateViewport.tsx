import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { createBaseplate } from '../scene/baseplate';
import { createDynamicLighting } from '../scene/skyAndLighting';
import { createFirstPersonController, FirstPersonController } from '../scene/firstPersonController';
import {
  AnimationClip,
  BUILTIN_ANIMATIONS,
  getClipTotalDurationSec,
} from '../scene/animationClips';
import { createSteveModel, SteveModelRig } from '../scene/steveModel';
import {
  HandSide,
  InventoryStateSnapshot,
  WeaponsManager,
  WeaponTargetEntity,
} from '../scene/weaponsManager';
import { WeaponKind } from '../scene/weaponsModels';
import {
  createDefaultSteveCanvas,
  createMinecraftSkinTexture,
  detectSlimArms,
  extractHeadFaceDataUrl,
  normalizeMinecraftSkinImage,
} from '../scene/steveSkin';
import {
  addSavedSkinForPlayer,
  deleteSavedSkinById,
  getActiveSkinForPlayer,
  getActiveSkinIdForPlayer,
  getSavedSkinsForPlayer,
  loadSavedSkinCanvas,
  normalizeSkinOwnerKey,
  SavedSkinEntry,
  setActiveSkinIdForPlayer,
} from '../scene/skinStorage';
import { SkinLoaderMenu } from './SkinLoaderMenu';
import { EmoteMenu } from './EmoteMenu';
import { IntroSplash } from './IntroSplash';
import { TitleScreen } from './TitleScreen';
import { PasswordPromptRequest, ServerListHud } from './ServerListHud';
import { GameChatHud, HudChatMessage } from './GameChatHud';
import { PlayerTabList, TabPlayerEntry } from './PlayerTabList';
import { KnifeDragInput, MedicalBodyPanel } from './MedicalBodyPanel';
import { InventoryWheel } from './InventoryWheel';
import {
  addItemToGenericSlots,
  createInitialInventorySlots,
  moveOrSwapGenericSlots,
  removeItemAtGenericSlot,
  removeOneKindFromGenericSlots,
  InventorySlotArray,
} from '../scene/inventorySlots';
import { ActiveEffectsHud } from './ActiveEffectsHud';
import { BloodDropletsOverlay, BloodOverlayVisualState } from './BloodDropletsOverlay';
import { BodyPartId, MedicalHudState, MedicalSystem } from '../scene/medicalSystem';
import { hasResenhaTrigger } from '../scene/resenhaEyes';
import {
  canvasToCompactSkinUrl,
  ChatMessageEvent,
  MultiplayerSession,
  PublicServerInfo,
  RemotePlayerState,
} from '../network/multiplayerClient';
import { useAuthPresence } from '../context/AuthPresenceProvider';

const DEFAULT_SKIN_URL = '/assets/aistudio/Chameleon-on-planetminecraft-com_ea1ff5d2.png';
const INTRO_MUSIC_URL = '/assets/aistudio/Brisk_Brass_Sting_cf400eb3.mp3';
const TITLE_MUSIC_URL = '/assets/aistudio/Before_the_First_Block_47224a4f.mp3';
const SKELETON_SFX_URL = '/assets/aistudio/skeleton-running-across-screen_9ba7991d.mp3';
const VINE_BOOM_SFX_URL = '/assets/aistudio/vine-boom-meme_cCCpxZG_c4dadbc0.mp3';
const RESENHA_EYES_DURATION_MS = 20000;
const STORAGE_CUSTOM_ANIMS_KEY = 'cubik_custom_animations_v2';
const STORAGE_WHEEL_SLOTS_KEY = 'cubik_wheel_slots_v2';
const STORAGE_PLAYER_NAME_KEY = 'cubik_player_name_v1';
const DEFAULT_WHEEL_SLOTS: (string | null)[] = [
  'cozy_sit',
  null,
  'vibe_bounce',
  null,
  'wave',
  null,
  't_pose',
  null,
];

export function BaseplateViewport() {
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const controllerRef = useRef<FirstPersonController | null>(null);
  const steveRef = useRef<SteveModelRig | null>(null);
  const worldSkinTexRef = useRef<THREE.CanvasTexture | null>(null);
  const defaultSkinCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const defaultSkinSlimRef = useRef(false);
  const hasCustomSkinRef = useRef(false);
  const fadeIntroMusicRef = useRef<(() => void) | null>(null);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const weaponsRef = useRef<WeaponsManager | null>(null);
  const damageOverlayRef = useRef<HTMLDivElement>(null);
  const darknessOverlayRef = useRef<HTMLDivElement>(null);
  const mpSessionRef = useRef<MultiplayerSession | null>(null);

  interface RemotePlayerRenderEntry {
    state: RemotePlayerState;
    rig: SteveModelRig;
    skinTex: THREE.CanvasTexture;
    nameSprite: THREE.Sprite;
    nameTex: THREE.CanvasTexture;
    currentPos: THREE.Vector3;
    targetPos: THREE.Vector3;
    currentYaw: number;
    targetYaw: number;
    currentPitch: number;
    targetPitch: number;
    swingProgress: number;
    emoteTime: number;
    lastEmoteId: string | null;
    eyesUntil: number;
    headIconUrl: string;
  }
  const remotePlayersRef = useRef<Map<string, RemotePlayerRenderEntry>>(new Map());

  const initialQueryMode = useMemo(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return {
        autostart: params.get('autostart') === '1',
        view: params.get('view') || '',
      };
    } catch {
      return { autostart: false, view: '' };
    }
  }, []);

  const [showIntro, setShowIntro] = useState(
    () => !initialQueryMode.autostart && initialQueryMode.view !== 'serverlist' && initialQueryMode.view !== 'title',
  );
  const showIntroRef = useRef(true);
  showIntroRef.current = showIntro;

  const [isTitleScreen, setIsTitleScreen] = useState(
    () => initialQueryMode.view === 'title',
  );
  const isTitleScreenRef = useRef(false);
  isTitleScreenRef.current = isTitleScreen;

  const [isServerListOpen, setIsServerListOpen] = useState(
    () => initialQueryMode.view === 'serverlist',
  );
  const isServerListOpenRef = useRef(false);
  isServerListOpenRef.current = isServerListOpen;

  const {
    displayName: playerName,
    setDisplayNameDraft,
    commitDisplayName,
    updatePresenceStatus,
  } = useAuthPresence();

  const [activeRoom, setActiveRoom] = useState<PublicServerInfo | null>(null);
  const isHostingRoomRef = useRef(false);
  const [remoteCount, setRemoteCount] = useState(0);
  const [mpNotice, setMpNotice] = useState<string | null>(null);
  const [mpToast, setMpToast] = useState<{ id: number; message: string; type: 'join' | 'leave' } | null>(null);

  const showMpToast = useCallback((message: string, type: 'join' | 'leave') => {
    const id = Date.now();
    setMpToast({ id, message, type });
    window.setTimeout(() => {
      setMpToast((cur) => (cur?.id === id ? null : cur));
    }, 4000);
  }, []);

  const [initialRoomCode] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const code = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      return code.length >= 4 ? code : null;
    } catch {
      return null;
    }
  });
  const [promptPassword, setPromptPassword] = useState<PasswordPromptRequest | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const isMenuOpenRef = useRef(false);
  isMenuOpenRef.current = isMenuOpen;

  const [isEmoteMenuOpen, setIsEmoteMenuOpen] = useState(false);
  const isEmoteMenuOpenRef = useRef(false);
  isEmoteMenuOpenRef.current = isEmoteMenuOpen;

  const [isEscMenuOpen, setIsEscMenuOpen] = useState(false);
  const isEscMenuOpenRef = useRef(false);
  isEscMenuOpenRef.current = isEscMenuOpen;

  const [isChatOpen, setIsChatOpen] = useState(false);
  const isChatOpenRef = useRef(false);
  isChatOpenRef.current = isChatOpen;

  const [isInventoryOpen, setIsInventoryOpen] = useState(false);
  const isInventoryOpenRef = useRef(false);
  isInventoryOpenRef.current = isInventoryOpen;

  const [knifeDragState, setKnifeDragState] = useState<KnifeDragInput | null>(null);

  const [inventoryState, setInventoryState] = useState<InventoryStateSnapshot>({
    ownedItems: ['mina', 'turret', 'pulso', 'sonar', 'bandagem', 'tala', 'cirurgico'],
    leftHandItem: null,
    rightHandItem: 'mina',
    activeHand: 'right',
    canHoldLeftHand: true,
    canHoldRightHand: true,
  });

  const [inventorySlots, setInventorySlots] = useState<InventorySlotArray>(() =>
    createInitialInventorySlots(inventoryState.ownedItems)
  );
  const inventorySlotsRef = useRef(inventorySlots);
  inventorySlotsRef.current = inventorySlots;

  const [isTabOpen, setIsTabOpen] = useState(false);
  const isTabOpenRef = useRef(false);
  isTabOpenRef.current = isTabOpen;
  const tabDownAtRef = useRef<number | null>(null);
  const isTabLockedOpenRef = useRef(false);

  const [medicalHudState, setMedicalHudState] = useState<MedicalHudState>(() =>
    new MedicalSystem(1.2).buildHudState(),
  );
  const [bloodOverlayState, setBloodOverlayState] = useState<BloodOverlayVisualState>({
    bloodHitCounter: 0,
    totalBleedRatio: 0,
    overallDamageRatio: 0,
    blindnessAmount: 0,
    eyelidCloseAmount: 0,
    sadnessAmount: 0,
    rageAmount: 0,
  });
  const bloodOverlayRef = useRef<BloodOverlayVisualState>(bloodOverlayState);

  const [remoteListVersion, setRemoteListVersion] = useState(0);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [isJoiningTransition, setIsJoiningTransition] = useState(false);
  const isJoiningTransitionRef = useRef(false);
  isJoiningTransitionRef.current = isJoiningTransition;
  const joinTransitionTimerRef = useRef<number | null>(null);
  const joinTransitionSafetyTimerRef = useRef<number | null>(null);
  const joinTransitionStartedAtRef = useRef<number>(0);

  const resetPlayerSpawn = useCallback(() => {
    activeEmoteRef.current = null;
    setActiveClipId(null);
    localEyesUntilRef.current = 0;
    weaponsRef.current?.resetHealthAndState();
    const controller = controllerRef.current;
    if (controller) {
      controller.resetSpawn(0, 0, 0);
    }
  }, []);

  const clearJoinTimers = useCallback(() => {
    if (joinTransitionTimerRef.current !== null) {
      window.clearTimeout(joinTransitionTimerRef.current);
      joinTransitionTimerRef.current = null;
    }
    if (joinTransitionSafetyTimerRef.current !== null) {
      window.clearTimeout(joinTransitionSafetyTimerRef.current);
      joinTransitionSafetyTimerRef.current = null;
    }
  }, []);

  const beginJoinTransition = useCallback(() => {
    clearJoinTimers();
    joinTransitionStartedAtRef.current = performance.now();
    resetPlayerSpawn();
    setIsJoiningTransition(true);
    // Guarantee the loading overlay never hangs forever if network/relay stalls
    joinTransitionSafetyTimerRef.current = window.setTimeout(() => {
      joinTransitionSafetyTimerRef.current = null;
      if (isJoiningTransitionRef.current) {
        if (mpSessionRef.current) {
          mpSessionRef.current.disconnect();
          mpSessionRef.current = null;
        }
        isHostingRoomRef.current = false;
        setIsJoiningTransition(false);
        setMpNotice('Connection timed out. Please try again.');
        setIsServerListOpen(true);
      }
    }, 12000);
  }, [clearJoinTimers, resetPlayerSpawn]);

  const finishJoinTransition = useCallback(() => {
    clearJoinTimers();
    const elapsedMs = performance.now() - joinTransitionStartedAtRef.current;
    const remaining = Math.max(0, 420 - elapsedMs);
    if (remaining === 0) {
      setIsJoiningTransition(false);
    } else {
      joinTransitionTimerRef.current = window.setTimeout(() => {
        joinTransitionTimerRef.current = null;
        setIsJoiningTransition(false);
      }, remaining);
    }
  }, [clearJoinTimers]);

  const cancelJoinTransition = useCallback(() => {
    clearJoinTimers();
    setIsJoiningTransition(false);
  }, [clearJoinTimers]);

  const [chatMessages, setChatMessages] = useState<HudChatMessage[]>([]);
  const [chatMutedUntil, setChatMutedUntil] = useState(0);
  const chatMutedUntilRef = useRef(0);
  chatMutedUntilRef.current = chatMutedUntil;
  const localPlayerIdRef = useRef<string>('local');
  const localEyesUntilRef = useRef<number>(0);
  const localChatRateRef = useRef<{
    times: number[];
    lastText: string;
    lastTime: number;
    repeatCount: number;
  }>({ times: [], lastText: '', lastTime: 0, repeatCount: 0 });

  const [isEmoteLoop, setIsEmoteLoop] = useState(true);
  const isEmoteLoopRef = useRef(true);
  isEmoteLoopRef.current = isEmoteLoop;
  const allAnimations = BUILTIN_ANIMATIONS;

  const [wheelSlots, setWheelSlots] = useState<(string | null)[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_WHEEL_SLOTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length === 8) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_WHEEL_SLOTS;
  });

  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const activeEmoteRef = useRef<{ clip: AnimationClip; time: number; loop: boolean } | null>(null);

  const [skinCanvas, setSkinCanvas] = useState<HTMLCanvasElement>(() => createDefaultSteveCanvas());
  const [isSlimArms, setIsSlimArms] = useState(false);
  const [isCustomSkin, setIsCustomSkin] = useState(false);
  const [activeSkinId, setActiveSkinId] = useState<string | null>(() =>
    getActiveSkinIdForPlayer(playerName),
  );
  const [savedSkins, setSavedSkins] = useState<SavedSkinEntry[]>(() =>
    getSavedSkinsForPlayer(playerName),
  );
  const playerNameRef = useRef(playerName);
  playerNameRef.current = playerName;
  const loadedSkinOwnerKeyRef = useRef<string>(normalizeSkinOwnerKey(playerName));
  const skinHydratedRef = useRef(false);



  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_WHEEL_SLOTS_KEY, JSON.stringify(wheelSlots));
    } catch {
      // ignore quota errors
    }
  }, [wheelSlots]);

  // Intro music playback with autoplay unlock & smooth fade-out synced to full intro duration
  useEffect(() => {
    if (initialQueryMode.autostart || initialQueryMode.view === 'serverlist' || initialQueryMode.view === 'title') {
      return;
    }
    const baseVolume = 0.85;
    const audio = new Audio(INTRO_MUSIC_URL);
    audio.preload = 'auto';
    audio.volume = baseVolume;

    let disposed = false;
    let fadeStarted = false;
    let fadeRaf = 0;
    let tailMonitorRaf = 0;

    const removeUnlockListeners = () => {
      window.removeEventListener('pointerdown', tryUnlockAudio, true);
      window.removeEventListener('keydown', tryUnlockAudio, true);
    };

    const cleanupAudio = () => {
      cancelAnimationFrame(fadeRaf);
      cancelAnimationFrame(tailMonitorRaf);
      removeUnlockListeners();
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    };

    const startFadeOut = (durationMs = 1150) => {
      if (disposed || fadeStarted) return;
      fadeStarted = true;
      cancelAnimationFrame(tailMonitorRaf);
      removeUnlockListeners();

      if (audio.paused || audio.ended) {
        cleanupAudio();
        return;
      }

      const startVol = audio.volume;
      const startTime = performance.now();

      const stepFade = (now: number) => {
        if (disposed) return;
        const t = Math.min((now - startTime) / durationMs, 1);
        const eased = (1 - t) * (1 - t);
        audio.volume = Math.max(0, startVol * eased);

        if (t < 1 && !audio.ended) {
          fadeRaf = requestAnimationFrame(stepFade);
        } else {
          cleanupAudio();
        }
      };

      fadeRaf = requestAnimationFrame(stepFade);
    };

    const startTailMonitor = () => {
      cancelAnimationFrame(tailMonitorRaf);
      const monitor = () => {
        if (disposed || fadeStarted) return;
        if (!audio.paused && Number.isFinite(audio.duration) && audio.duration > 1.5) {
          const remaining = audio.duration - audio.currentTime;
          if (remaining <= 1.25) {
            startFadeOut(Math.max(remaining * 1000, 350));
            return;
          }
        }
        tailMonitorRaf = requestAnimationFrame(monitor);
      };
      tailMonitorRaf = requestAnimationFrame(monitor);
    };

    function tryUnlockAudio() {
      if (disposed || fadeStarted) {
        removeUnlockListeners();
        return;
      }
      audio
        .play()
        .then(() => {
          removeUnlockListeners();
          startTailMonitor();
        })
        .catch(() => {
          // Keep listener until a valid gesture unlocks playback
        });
    }

    audio.addEventListener('ended', cleanupAudio);

    // Attempt immediate autoplay on mount; fallback to first interaction if blocked
    audio
      .play()
      .then(() => {
        if (disposed) {
          cleanupAudio();
        } else {
          startTailMonitor();
        }
      })
      .catch(() => {
        if (!disposed && !fadeStarted) {
          window.addEventListener('pointerdown', tryUnlockAudio, { capture: true });
          window.addEventListener('keydown', tryUnlockAudio, { capture: true });
        }
      });

    fadeIntroMusicRef.current = () => startFadeOut(1150);

    return () => {
      disposed = true;
      fadeIntroMusicRef.current = null;
      audio.removeEventListener('ended', cleanupAudio);
      cleanupAudio();
    };
  }, []);

  // Load Chameleon default skin PNG and restore active skin for current player on mount
  useEffect(() => {
    let cancelled = false;
    const active = getActiveSkinForPlayer(playerNameRef.current);
    if (active) {
      hasCustomSkinRef.current = true;
      setActiveSkinId(active.id);
      loadSavedSkinCanvas(active)
        .then(({ canvas, isSlimArms: slim }) => {
          if (cancelled) return;
          if (normalizeSkinOwnerKey(playerNameRef.current) !== active.ownerKey) return;
          hasCustomSkinRef.current = true;
          setSkinCanvas(canvas);
          setIsSlimArms(slim);
          setIsCustomSkin(true);
        })
        .catch(() => {
          if (cancelled) return;
          hasCustomSkinRef.current = false;
          setActiveSkinId(null);
          if (defaultSkinCanvasRef.current) {
            setSkinCanvas(defaultSkinCanvasRef.current);
            setIsSlimArms(defaultSkinSlimRef.current);
            setIsCustomSkin(false);
          }
        })
        .finally(() => {
          skinHydratedRef.current = true;
        });
    } else {
      setActiveSkinId(null);
      skinHydratedRef.current = true;
    }

    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const normalized = normalizeMinecraftSkinImage(img);
      const slim = detectSlimArms(normalized);
      defaultSkinCanvasRef.current = normalized;
      defaultSkinSlimRef.current = slim;
      if (!hasCustomSkinRef.current) {
        setSkinCanvas(normalized);
        setIsSlimArms(slim);
      }
    };
    img.src = DEFAULT_SKIN_URL;
    return () => {
      cancelled = true;
    };
  }, []);

  // Automatically load the saved skin collection and active skin when switching playerName
  useEffect(() => {
    if (!skinHydratedRef.current) return;
    const nextKey = normalizeSkinOwnerKey(playerName);
    if (nextKey === loadedSkinOwnerKeyRef.current) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      loadedSkinOwnerKeyRef.current = nextKey;
      const playerSkins = getSavedSkinsForPlayer(playerName);
      setSavedSkins(playerSkins);

      const active = getActiveSkinForPlayer(playerName);
      if (active) {
        hasCustomSkinRef.current = true;
        setActiveSkinId(active.id);
        loadSavedSkinCanvas(active)
          .then(({ canvas, isSlimArms: slim }) => {
            if (cancelled) return;
            if (normalizeSkinOwnerKey(playerNameRef.current) !== nextKey) return;
            hasCustomSkinRef.current = true;
            setSkinCanvas(canvas);
            setIsSlimArms(slim);
            setIsCustomSkin(true);
          })
          .catch(() => {
            if (cancelled) return;
            hasCustomSkinRef.current = false;
            setActiveSkinId(null);
            setSkinCanvas(defaultSkinCanvasRef.current ?? createDefaultSteveCanvas());
            setIsSlimArms(defaultSkinSlimRef.current);
            setIsCustomSkin(false);
          });
      } else {
        hasCustomSkinRef.current = false;
        setActiveSkinId(null);
        setSkinCanvas(defaultSkinCanvasRef.current ?? createDefaultSteveCanvas());
        setIsSlimArms(defaultSkinSlimRef.current);
        setIsCustomSkin(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [playerName]);

  // Title screen & Server List ambient music: "Before the First Block" with soft volume, fade-in, fade-out near end, and loop
  const isMenuMusicActive = isTitleScreen || isServerListOpen;
  useEffect(() => {
    if (!isMenuMusicActive) return;

    const TARGET_VOLUME = 0.22; // gentle, low volume as requested
    const FADE_IN_SEC = 3.5;
    const FADE_OUT_SEC = 4.0;

    const audio = new Audio(TITLE_MUSIC_URL);
    audio.preload = 'auto';
    audio.volume = 0.0;

    let disposed = false;
    let monitorRaf = 0;

    const tryPlay = () => {
      if (disposed) return;
      audio.play().catch(() => {
        const unlock = () => {
          if (!disposed) {
            audio.play().catch(() => {});
          }
          window.removeEventListener('pointerdown', unlock);
          window.removeEventListener('keydown', unlock);
        };
        window.addEventListener('pointerdown', unlock, { once: true });
        window.addEventListener('keydown', unlock, { once: true });
      });
    };

    tryPlay();

    const monitorLoop = () => {
      if (disposed) return;

      const duration = audio.duration;
      const current = audio.currentTime;

      if (duration && duration > 0 && !audio.paused) {
        // 1. Fade in at start
        if (current < FADE_IN_SEC) {
          const progress = Math.max(0, current / FADE_IN_SEC);
          audio.volume = Math.min(TARGET_VOLUME, progress * TARGET_VOLUME);
        }
        // 2. Fade out near end of track
        else if (duration - current <= FADE_OUT_SEC) {
          const remaining = Math.max(0, duration - current);
          const progress = remaining / FADE_OUT_SEC;
          audio.volume = Math.max(0, progress * TARGET_VOLUME);

          // Near track end, loop back smoothly
          if (remaining <= 0.25) {
            audio.currentTime = 0;
            audio.volume = 0.0;
            audio.play().catch(() => {});
          }
        }
        // 3. Steady gentle volume
        else {
          audio.volume = TARGET_VOLUME;
        }
      }

      monitorRaf = requestAnimationFrame(monitorLoop);
    };

    monitorRaf = requestAnimationFrame(monitorLoop);

    audio.onended = () => {
      if (disposed) return;
      audio.currentTime = 0;
      audio.volume = 0.0;
      audio.play().catch(() => {});
    };

    return () => {
      disposed = true;
      cancelAnimationFrame(monitorRaf);
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    };
  }, [isMenuMusicActive]);

  // Sync controller input block with menus, inventory (stops camera & frees cursor), pause, and Chat
  useEffect(() => {
    controllerRef.current?.setInputBlocked(
      showIntro ||
        isTitleScreen ||
        isServerListOpen ||
        isJoiningTransition ||
        isMenuOpen ||
        isEmoteMenuOpen ||
        isEscMenuOpen ||
        isChatOpen ||
        isInventoryOpen,
    );
  }, [
    showIntro,
    isTitleScreen,
    isServerListOpen,
    isJoiningTransition,
    isMenuOpen,
    isEmoteMenuOpen,
    isEscMenuOpen,
    isChatOpen,
    isInventoryOpen,
  ]);

  // Press TAB to toggle Medical Body Panel + Inventory Wheel together (frees cursor & pauses camera), P for Multiplayer List, C Skin, H Emote, T Chat, ESC Pause
  useEffect(() => {
    const closeTabOverlay = () => {
      setIsTabOpen(false);
      isTabLockedOpenRef.current = false;
      tabDownAtRef.current = null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (showIntroRef.current || isTitleScreenRef.current || isServerListOpenRef.current) return;

      if (e.code === 'Tab') {
        e.preventDefault();
        if (
          !e.repeat &&
          !isChatOpenRef.current &&
          !isMenuOpenRef.current &&
          !isEmoteMenuOpenRef.current &&
          !isEscMenuOpenRef.current
        ) {
          setIsInventoryOpen((prev) => {
            const next = !prev;
            if (next && document.pointerLockElement) {
              document.exitPointerLock?.();
            }
            return next;
          });
        }
        return;
      }

      if ((e.code === 'KeyP' || e.key.toLowerCase() === 'p') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (
          !e.repeat &&
          !isChatOpenRef.current &&
          !isMenuOpenRef.current &&
          !isEmoteMenuOpenRef.current &&
          !isEscMenuOpenRef.current
        ) {
          e.preventDefault();
          if (isTabOpenRef.current && isTabLockedOpenRef.current) {
            setIsTabOpen(false);
            isTabLockedOpenRef.current = false;
            tabDownAtRef.current = null;
          } else {
            tabDownAtRef.current = performance.now();
            isTabLockedOpenRef.current = false;
            setIsTabOpen(true);
          }
        }
        return;
      }

      if (isChatOpenRef.current) {
        if (e.code === 'Escape' && !e.repeat) {
          e.preventDefault();
          setIsChatOpen(false);
        }
        return;
      }

      if (e.code === 'KeyT' && !e.repeat && !isMenuOpenRef.current && !isEmoteMenuOpenRef.current && !isEscMenuOpenRef.current) {
        e.preventDefault();
        setIsTabOpen(false);
        setIsInventoryOpen(false);
        isTabLockedOpenRef.current = false;
        if (document.pointerLockElement) {
          document.exitPointerLock();
        }
        setIsChatOpen(true);
      } else if (e.code === 'KeyC' && !e.repeat) {
        setIsEmoteMenuOpen(false);
        setIsEscMenuOpen(false);
        setIsTabOpen(false);
        setIsInventoryOpen(false);
        isTabLockedOpenRef.current = false;
        if (!isMenuOpenRef.current && document.pointerLockElement) {
          document.exitPointerLock();
        }
        setIsMenuOpen((prev) => !prev);
      } else if (e.code === 'KeyH' && !e.repeat) {
        setIsMenuOpen(false);
        setIsEscMenuOpen(false);
        setIsTabOpen(false);
        isTabLockedOpenRef.current = false;
        setIsInventoryOpen(false);
        setIsEmoteMenuOpen((prev) => !prev);
      } else if (e.code === 'Escape' && !e.repeat) {
        if (isInventoryOpenRef.current) {
          setIsInventoryOpen(false);
        } else if (isTabOpenRef.current) {
          setIsTabOpen(false);
          isTabLockedOpenRef.current = false;
          tabDownAtRef.current = null;
        } else if (isEmoteMenuOpenRef.current || isMenuOpenRef.current) {
          setIsEmoteMenuOpen(false);
          setIsMenuOpen(false);
        } else if (isEscMenuOpenRef.current) {
          setIsEscMenuOpen(false);
        } else {
          setIsEscMenuOpen(true);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyP' || e.key.toLowerCase() === 'p') {
        if (tabDownAtRef.current !== null) {
          const heldMs = performance.now() - tabDownAtRef.current;
          tabDownAtRef.current = null;
          if (heldMs >= 220) {
            setIsTabOpen(false);
            isTabLockedOpenRef.current = false;
          } else {
            isTabLockedOpenRef.current = true;
          }
        }
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        closeTabOverlay();
        setIsInventoryOpen(false);
        setIsEmoteMenuOpen(false);
        setIsEscMenuOpen(false);
        setIsChatOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', closeTabOverlay);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', closeTabOverlay);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // Main WebGL scene lifecycle
  useEffect(() => {
    const container = containerRef.current;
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

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      console.error('WebGL initialization failed:', err);
      setWebglError('3D graphics could not initialize in this browser tab. Please reload or enable hardware acceleration.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 0.45 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.outline = 'none';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const aspect =
      (container.clientWidth || window.innerWidth) /
      (container.clientHeight || window.innerHeight);
    const camera = new THREE.PerspectiveCamera(72, aspect, 0.1, 1200);

    const maxAnisotropy = isSoftwareGl ? 1 : renderer.capabilities.getMaxAnisotropy();
    const baseplate = createBaseplate(maxAnisotropy);
    scene.add(baseplate.group);

    const lighting = createDynamicLighting(scene, renderer, isSoftwareGl);

    const initialTex = createMinecraftSkinTexture(skinCanvas);
    worldSkinTexRef.current = initialTex;
    const steve = createSteveModel(initialTex, isSlimArms);
    steve.setFirstPersonMode(true);
    scene.add(steve.root);
    steveRef.current = steve;

    const controller = createFirstPersonController(camera, renderer.domElement, baseplate.halfSize);
    const startInMenu = showIntroRef.current || isTitleScreenRef.current || isServerListOpenRef.current;
    controller.setInputBlocked(startInMenu);
    if (!startInMenu) {
      controller.resetSpawn(0, 0, 0);
    }
    controllerRef.current = controller;

    const remoteTargetsScratch: WeaponTargetEntity[] = [];
    const ragdollTorsoScratch = new THREE.Vector3();
    const standUpHeadPosScratch = new THREE.Vector3();
    const standUpHeadQuatScratch = new THREE.Quaternion();
    const weapons = new WeaponsManager({
      scene,
      camera,
      baseplateGroup: baseplate.group,
      boundHalfSize: baseplate.halfSize,
      maxAnisotropy,
      controller,
      steve,
      getRemoteTargets: () => {
        remoteTargetsScratch.length = 0;
        for (const [id, remote] of remotePlayersRef.current.entries()) {
          remoteTargetsScratch.push({
            id,
            position: remote.currentPos,
            isLocal: false,
            root: remote.rig.root,
          });
        }
        return remoteTargetsScratch;
      },
      onPlayerRespawn: () => {
        activeEmoteRef.current = null;
        setActiveClipId(null);
        localEyesUntilRef.current = 0;
        controller.resetSpawn(0, 0, 0);
      },
    });
    weaponsRef.current = weapons;
    const unsubscribeHud = weapons.subscribeHUD((estadoDoJogador) => {
      setMedicalHudState(estadoDoJogador);
    });
    const unsubscribeInv = weapons.subscribeInventory((snap) => {
      setInventoryState(snap);
    });
    const unsubscribePickup = weapons.subscribeItemPickup((kind) => {
      setInventorySlots((slots) => addItemToGenericSlots(slots, kind).slots);
    });
    const unsubscribeDrop = weapons.subscribeItemDrop((kind) => {
      setInventorySlots((slots) => {
        const idx = slots.indexOf(kind);
        return idx >= 0 ? removeItemAtGenericSlot(slots, idx).slots : slots;
      });
    });

    const isGameplayInputReady = () =>
      !showIntroRef.current &&
      !isTitleScreenRef.current &&
      !isServerListOpenRef.current &&
      !isJoiningTransitionRef.current &&
      !isMenuOpenRef.current &&
      !isEmoteMenuOpenRef.current &&
      !isEscMenuOpenRef.current &&
      !isChatOpenRef.current &&
      !isInventoryOpenRef.current;

    const onWeaponKeyDown = (e: KeyboardEvent) => {
      if (!isGameplayInputReady() || e.repeat) return;
      if (e.code === 'Digit1') {
        weapons.selectSlot(0);
      } else if (e.code === 'Digit2') {
        weapons.selectSlot(1);
      } else if (e.code === 'Digit3') {
        weapons.selectSlot(2);
      } else if (e.code === 'Digit4') {
        weapons.selectSlot(3);
      } else if (e.code === 'Digit5') {
        weapons.selectSlot(4);
      } else if (e.code === 'Digit6') {
        weapons.selectSlot(5);
      } else if (e.code === 'Digit7') {
        weapons.selectSlot(6);
      } else if (e.code === 'Digit8') {
        weapons.selectSlot(7);
      } else if (e.code === 'Digit0') {
        weapons.setSelectedKind(null);
      } else if (e.code === 'KeyR') {
        weapons.toggleTurretDirection();
      } else if (e.code === 'KeyE') {
        weapons.tryInteractOrPlace();
      }
    };

    const onWeaponWheel = (e: WheelEvent) => {
      if (!isGameplayInputReady()) return;
      if (Math.abs(e.deltaY) > 1) {
        weapons.cycleSlot(e.deltaY > 0 ? 1 : -1);
      }
    };

    const onWeaponPointerDown = (e: PointerEvent) => {
      if (!isGameplayInputReady()) return;
      if (e.button === 2) {
        weapons.handleSecondaryAction();
      } else if (e.button === 0) {
        weapons.handlePrimaryHit();
      }
    };

    const onWeaponContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    window.addEventListener('keydown', onWeaponKeyDown);
    renderer.domElement.addEventListener('wheel', onWeaponWheel, { passive: true });
    renderer.domElement.addEventListener('pointerdown', onWeaponPointerDown);
    renderer.domElement.addEventListener('contextmenu', onWeaponContextMenu);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let lastTime = performance.now();
    let lastNetSend = 0;
    let elapsed = 0;
    let frameId = 0;
    let disposed = false;

    const animById = new Map<string, AnimationClip>();
    for (const clip of BUILTIN_ANIMATIONS) {
      animById.set(clip.id, clip);
    }

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 24);
        } else {
          if (sync) gl.deleteSync(sync);
          const delayMs = isTitleScreenRef.current || isServerListOpenRef.current ? 750 : 350;
          frameId = window.setTimeout(cb, delayMs);
        }
      };
      frameId = window.setTimeout(poll, 24);
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(rawDt, 0.05);
      elapsed += dt;

      controller.update(dt);
      const tel = controller.getTelemetry();

      const activeEmote = activeEmoteRef.current;
      if (activeEmote) {
        if (tel.hasMovementInput) {
          activeEmoteRef.current = null;
          setActiveClipId(null);
        } else {
          activeEmote.time += dt;
          if (
            !activeEmote.loop &&
            activeEmote.time >= getClipTotalDurationSec(activeEmote.clip, false)
          ) {
            activeEmoteRef.current = null;
            setActiveClipId(null);
          }
        }
      }

      const isMenuOrbit =
        showIntroRef.current || isTitleScreenRef.current || isServerListOpenRef.current;
      const weaponState = weapons.update(dt, !isMenuOrbit);

      // Sync throttled screen blood GIF & circular eyelid vignette overlays
      const medA = weaponState.medicalAnim;
      const prevOvl = bloodOverlayRef.current;
      const qBleed = isMenuOrbit ? 0 : Math.round(medA.totalBleedRatio * 20) / 20;
      const qDamage = isMenuOrbit ? 0 : Math.round(medA.overallDamageRatio * 20) / 20;
      const qBlind = isMenuOrbit ? 0 : Math.round(medA.blindnessAmount * 20) / 20;
      const qLid = isMenuOrbit ? 0 : Math.round(medA.eyelidCloseAmount * 50) / 50;
      const qSad = isMenuOrbit ? 0 : Math.round(medA.sadnessAmount * 20) / 20;
      const qRage = isMenuOrbit ? 0 : Math.round(medA.rageAmount * 20) / 20;
      if (
        prevOvl.bloodHitCounter !== weaponState.bloodHitCounter ||
        prevOvl.totalBleedRatio !== qBleed ||
        prevOvl.overallDamageRatio !== qDamage ||
        prevOvl.blindnessAmount !== qBlind ||
        prevOvl.eyelidCloseAmount !== qLid ||
        prevOvl.sadnessAmount !== qSad ||
        prevOvl.rageAmount !== qRage
      ) {
        const nextOvl: BloodOverlayVisualState = {
          bloodHitCounter: weaponState.bloodHitCounter,
          totalBleedRatio: qBleed,
          overallDamageRatio: qDamage,
          blindnessAmount: qBlind,
          eyelidCloseAmount: qLid,
          sadnessAmount: qSad,
          rageAmount: qRage,
        };
        bloodOverlayRef.current = nextOvl;
        setBloodOverlayState(nextOvl);
      }

      const invSnap = weapons.getInventoryState();
      document.body.dataset.inventoryOpen = isInventoryOpenRef.current ? '1' : '0';
      document.body.dataset.crawling = medA.isCrawling ? '1' : '0';
      document.body.dataset.hasKnife = invSnap.ownedItems.includes('faca') ? '1' : '0';
      document.body.dataset.eyelid = qLid.toFixed(2);

      if (container) {
        const blurPx = weaponState.confusionBlur > 0.01 ? weaponState.confusionBlur * 5.0 : 0;
        const nextFilter = blurPx > 0.05 ? `blur(${blurPx.toFixed(2)}px)` : '';
        if (container.style.filter !== nextFilter) {
          container.style.filter = nextFilter;
        }
      }
      if (damageOverlayRef.current) {
        const redAlpha = weaponState.isDead
          ? Math.max(0.45, weaponState.damageFlash * 0.72)
          : weaponState.damageFlash * 0.65;
        damageOverlayRef.current.style.opacity = redAlpha.toFixed(3);
      }
      if (darknessOverlayRef.current) {
        const darkAlpha = weaponState.isDead
          ? 0.86
          : weaponState.darknessVignette;
        darknessOverlayRef.current.style.opacity = darkAlpha.toFixed(3);
      }

      if (isMenuOrbit) {
        // Oculta o personagem na tela de título e na tela de Server List ("sem player nenhum")
        steve.root.visible = false;

        if (!isJoiningTransitionRef.current) {
          // O mapa girando no meio da tela com órbita cinematográfica suave (pausa estático no loading)
          const orbitSpeed = 0.045;
          const orbitAngle = elapsed * orbitSpeed;
          const orbitRadius = 125.0;
          const orbitHeight = 52.0;
          camera.position.set(
            Math.sin(orbitAngle) * orbitRadius,
            orbitHeight,
            Math.cos(orbitAngle) * orbitRadius,
          );
          camera.lookAt(0, 3.0, 0);

          // Ciclo de dia e noite continua rolando normalmente focado no mapa
          lighting.update(elapsed, 0, 0);
        }
      } else {
        steve.root.visible = true;
        steve.setFirstPersonMode(tel.thirdPersonBlend < 0.15);
        steve.setResenhaEyes(localEyesUntilRef.current > now);
        steve.updateMedicalGore(medA.partVisuals);

        const bodyPos = weaponState.ragdollActive
          ? weapons.ragdoll.getTorsoWorldPosition(ragdollTorsoScratch)
          : tel.position;

        if (weaponState.ragdollActive && activeEmoteRef.current) {
          activeEmoteRef.current = null;
          setActiveClipId(null);
        }

        if (!weaponState.ragdollActive) {
          steve.root.position.copy(tel.position);
          steve.updateLocomotion({
            dt,
            aimYaw: tel.yaw,
            aimPitch: tel.pitch,
            localForward: tel.localForward,
            localRight: tel.localRight,
            moveSpeedNorm: tel.moveSpeedNorm,
            grounded: tel.grounded,
            landingDip: tel.landingDip,
            thirdPersonBlend: tel.thirdPersonBlend,
            swingProgress: tel.swingProgress,
            isSwinging: tel.isSwinging,
            throwCharge: weaponState.throwCharge,
            throwHand: weaponState.throwHand,
            hasLeftItem: weaponState.hasLeftItem,
            hasRightItem: weaponState.hasRightItem,
            medical: weaponState.medicalAnim,
            emote: activeEmoteRef.current
              ? {
                  clip: activeEmoteRef.current.clip,
                  time: activeEmoteRef.current.time,
                  loop: activeEmoteRef.current.loop,
                }
              : null,
          });
          controller.setStandingUp(steve.isStandingUp());
          controller.setExternalEyeDip(steve.getEyeDip());
          if (steve.isStandingUp()) {
            steve.getHeadWorldPose(standUpHeadPosScratch, standUpHeadQuatScratch);
            controller.applyStandUpCamera(
              steve.getStandUpProgress(),
              standUpHeadPosScratch,
              standUpHeadQuatScratch,
            );
          }
        } else {
          controller.setExternalEyeDip(0);
        }

        lighting.update(elapsed, bodyPos.x, bodyPos.z);

        // Broadcast local player state to multiplayer room (~60Hz / 16ms)
        if (mpSessionRef.current && now - lastNetSend >= 16) {
          lastNetSend = now;
          mpSessionRef.current.sendState({
            x: bodyPos.x,
            y: weaponState.ragdollActive ? Math.max(0, bodyPos.y - 0.85) : tel.position.y,
            z: bodyPos.z,
            yaw: tel.yaw,
            pitch: tel.pitch,
            localForward: tel.localForward,
            localRight: tel.localRight,
            moveSpeedNorm: tel.moveSpeedNorm,
            grounded: tel.grounded,
            isSwinging: tel.isSwinging,
            emoteId: activeEmoteRef.current?.clip.id ?? null,
            emoteLoop: activeEmoteRef.current?.loop ?? isEmoteLoopRef.current,
            leftHandItem: weaponState.leftHandItem,
            rightHandItem: weaponState.rightHandItem,
            ragdollActive: weaponState.ragdollActive,
          });
        }
      }

      // Update remote multiplayer characters
      for (const remote of remotePlayersRef.current.values()) {
        remote.rig.root.visible = !isMenuOrbit;
        if (isMenuOrbit) continue;

        const lerpAlpha = 1 - Math.exp(-22 * dt);
        remote.currentPos.lerp(remote.targetPos, lerpAlpha);
        remote.currentYaw = THREE.MathUtils.damp(remote.currentYaw, remote.targetYaw, 16, dt);
        remote.currentPitch = THREE.MathUtils.damp(remote.currentPitch, remote.targetPitch, 16, dt);

        if (remote.state.isSwinging) {
          remote.swingProgress = (remote.swingProgress + dt / 0.27) % 1;
        } else {
          remote.swingProgress = 0;
        }

        const emoteClip = remote.state.emoteId ? animById.get(remote.state.emoteId) ?? null : null;
        if (emoteClip) {
          if (remote.lastEmoteId !== emoteClip.id) {
            remote.emoteTime = 0;
            remote.lastEmoteId = emoteClip.id;
          } else {
            remote.emoteTime += dt;
          }
        } else {
          remote.lastEmoteId = null;
          remote.emoteTime = 0;
        }

        remote.rig.root.position.copy(remote.currentPos);
        remote.rig.setResenhaEyes(remote.eyesUntil > now);
        remote.rig.updateLocomotion({
          dt,
          aimYaw: remote.currentYaw,
          aimPitch: remote.currentPitch,
          localForward: remote.state.localForward,
          localRight: remote.state.localRight,
          moveSpeedNorm: remote.state.moveSpeedNorm,
          grounded: remote.state.grounded,
          landingDip: 0,
          thirdPersonBlend: 1,
          swingProgress: remote.swingProgress,
          isSwinging: remote.state.isSwinging,
          emote: emoteClip
            ? {
                clip: emoteClip,
                time: remote.emoteTime,
                loop: remote.state.emoteLoop,
              }
            : null,
        });
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.setPixelRatio(isSoftwareGl ? 0.45 : Math.min(window.devicePixelRatio, 2));
    };

    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onWeaponKeyDown);
      renderer.domElement.removeEventListener('wheel', onWeaponWheel);
      renderer.domElement.removeEventListener('pointerdown', onWeaponPointerDown);
      renderer.domElement.removeEventListener('contextmenu', onWeaponContextMenu);
      unsubscribeHud();
      unsubscribeInv();
      weapons.dispose();
      weaponsRef.current = null;
      controller.dispose();
      controllerRef.current = null;
      steve.dispose();
      steveRef.current = null;
      worldSkinTexRef.current?.dispose();
      worldSkinTexRef.current = null;
      for (const remote of remotePlayersRef.current.values()) {
        scene.remove(remote.rig.root);
        remote.rig.dispose();
        remote.skinTex.dispose();
        remote.nameTex.dispose();
        (remote.nameSprite.material as THREE.SpriteMaterial).dispose();
      }
      remotePlayersRef.current.clear();
      sceneRef.current = null;
      baseplate.dispose();
      lighting.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Update in-world character model texture & arm width whenever skin changes
  useEffect(() => {
    const steve = steveRef.current;
    if (!steve) return;
    const prev = worldSkinTexRef.current;
    const next = createMinecraftSkinTexture(skinCanvas);
    worldSkinTexRef.current = next;
    steve.setSkinTexture(next);
    steve.setSlimArms(isSlimArms);
    prev?.dispose();

    mpSessionRef.current?.sendSkin(isSlimArms, canvasToCompactSkinUrl(skinCanvas));
  }, [skinCanvas, isSlimArms]);

  const applySkinFile = useCallback((file: File) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const normalized = normalizeMinecraftSkinImage(img);
      const slim = detectSlimArms(normalized);
      hasCustomSkinRef.current = true;
      loadedSkinOwnerKeyRef.current = normalizeSkinOwnerKey(playerNameRef.current);
      setSkinCanvas(normalized);
      setIsSlimArms(slim);
      setIsCustomSkin(true);

      const { playerSkins, activeEntry } = addSavedSkinForPlayer(
        playerNameRef.current,
        normalized,
        slim,
      );
      setSavedSkins(playerSkins);
      setActiveSkinId(activeEntry.id);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
    };
    img.src = objectUrl;
  }, []);

  const handleFileChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (file) {
        applySkinFile(file);
      }
    },
    [applySkinFile],
  );

  const handleSelectFileClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleSelectSavedSkin = useCallback((entry: SavedSkinEntry) => {
    loadSavedSkinCanvas(entry)
      .then(({ canvas, isSlimArms: slim }) => {
        hasCustomSkinRef.current = true;
        loadedSkinOwnerKeyRef.current = normalizeSkinOwnerKey(playerNameRef.current);
        setActiveSkinIdForPlayer(playerNameRef.current, entry.id);
        setActiveSkinId(entry.id);
        setSkinCanvas(canvas);
        setIsSlimArms(slim);
        setIsCustomSkin(true);
      })
      .catch(() => {
        // ignore invalid saved entry
      });
  }, []);

  const handleDeleteSavedSkin = useCallback((skinId: string) => {
    const { playerSkins, nextActive } = deleteSavedSkinById(skinId, playerNameRef.current);
    setSavedSkins(playerSkins);

    if (nextActive) {
      setActiveSkinId(nextActive.id);
      loadSavedSkinCanvas(nextActive)
        .then(({ canvas, isSlimArms: slim }) => {
          hasCustomSkinRef.current = true;
          setSkinCanvas(canvas);
          setIsSlimArms(slim);
          setIsCustomSkin(true);
        })
        .catch(() => {
          hasCustomSkinRef.current = false;
          setActiveSkinId(null);
          setSkinCanvas(defaultSkinCanvasRef.current ?? createDefaultSteveCanvas());
          setIsSlimArms(defaultSkinSlimRef.current);
          setIsCustomSkin(false);
        });
    } else {
      hasCustomSkinRef.current = false;
      setActiveSkinId(null);
      setSkinCanvas(defaultSkinCanvasRef.current ?? createDefaultSteveCanvas());
      setIsSlimArms(defaultSkinSlimRef.current);
      setIsCustomSkin(false);
    }
  }, []);

  const handleToggleEmoteLoop = useCallback(() => {
    setIsEmoteLoop((prev) => {
      const next = !prev;
      if (activeEmoteRef.current) {
        activeEmoteRef.current.loop = next;
      }
      return next;
    });
  }, []);

  const handlePlayClip = useCallback(
    (clip: AnimationClip) => {
      if (activeEmoteRef.current?.clip.id === clip.id) {
        activeEmoteRef.current = null;
        setActiveClipId(null);
      } else {
        const shouldLoop = clip.source === 'builtin' ? isEmoteLoop : isEmoteLoop ? clip.isLoop : false;
        activeEmoteRef.current = { clip, time: 0, loop: shouldLoop };
        setActiveClipId(clip.id);
      }
      setIsEmoteMenuOpen(false);
    },
    [isEmoteLoop],
  );

  const handleAssignSlot = useCallback((slotIndex: number, clipId: string | null) => {
    setWheelSlots((prev) => {
      const next = [...prev];
      next[slotIndex] = clipId;
      return next;
    });
  }, []);

  const handleCloseEmoteMenu = useCallback(() => {
    setIsEmoteMenuOpen(false);
  }, []);

  const clearRemotePlayers = useCallback(() => {
    const scene = sceneRef.current;
    for (const remote of remotePlayersRef.current.values()) {
      scene?.remove(remote.rig.root);
      remote.rig.dispose();
      remote.skinTex.dispose();
      remote.nameTex.dispose();
      (remote.nameSprite.material as THREE.SpriteMaterial).dispose();
    }
    remotePlayersRef.current.clear();
    setRemoteCount(0);
    setRemoteListVersion((v) => v + 1);
  }, []);

  const createNameSprite = useCallback((name: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.font = '600 22px "Minecraft", monospace';
      const textWidth = Math.min(220, ctx.measureText(name).width + 24);
      const boxX = (canvas.width - textWidth) / 2;
      ctx.fillStyle = 'rgba(15, 19, 28, 0.72)';
      ctx.beginPath();
      ctx.roundRect(boxX, 14, textWidth, 36, 10);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(name, canvas.width / 2, 32, 208);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(1.8, 0.45, 1);
    sprite.position.set(0, 2.25, 0);
    return { sprite, tex };
  }, []);

  const applyRemoteSkin = useCallback(
    (
      entry: { rig: SteveModelRig; skinTex: THREE.CanvasTexture; headIconUrl: string },
      isSlim: boolean,
      skinDataUrl: string | null,
    ) => {
      entry.rig.setSlimArms(isSlim);
      if (
        !skinDataUrl ||
        skinDataUrl.length > 32768 ||
        !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(skinDataUrl)
      ) {
        return;
      }
      const img = new Image();
      img.onload = () => {
        const normalized = normalizeMinecraftSkinImage(img);
        const nextTex = createMinecraftSkinTexture(normalized);
        const prevTex = entry.skinTex;
        entry.skinTex = nextTex;
        entry.rig.setSkinTexture(nextTex);
        entry.headIconUrl = extractHeadFaceDataUrl(normalized);
        setRemoteListVersion((v) => v + 1);
        prevTex.dispose();
      };
      img.src = skinDataUrl;
    },
    [],
  );

  const spawnRemotePlayer = useCallback(
    (player: RemotePlayerState) => {
      const scene = sceneRef.current;
      if (!scene || remotePlayersRef.current.has(player.id)) return;

      const baseCanvas = defaultSkinCanvasRef.current ?? createDefaultSteveCanvas();
      const skinTex = createMinecraftSkinTexture(baseCanvas);
      const rig = createSteveModel(skinTex, player.isSlimArms);
      rig.setFirstPersonMode(false);
      rig.root.position.set(player.x, player.y, player.z);

      const { sprite, tex: nameTex } = createNameSprite(player.name);
      rig.root.add(sprite);
      scene.add(rig.root);

      const entry = {
        state: player,
        rig,
        skinTex,
        nameSprite: sprite,
        nameTex,
        currentPos: new THREE.Vector3(player.x, player.y, player.z),
        targetPos: new THREE.Vector3(player.x, player.y, player.z),
        currentYaw: player.yaw,
        targetYaw: player.yaw,
        currentPitch: player.pitch,
        targetPitch: player.pitch,
        swingProgress: 0,
        emoteTime: 0,
        lastEmoteId: null,
        eyesUntil: 0,
        headIconUrl: extractHeadFaceDataUrl(baseCanvas),
      };
      remotePlayersRef.current.set(player.id, entry);
      if (player.skinDataUrl) {
        applyRemoteSkin(entry, player.isSlimArms, player.skinDataUrl);
      }
      setRemoteCount(remotePlayersRef.current.size);
      setRemoteListVersion((v) => v + 1);
    },
    [applyRemoteSkin, createNameSprite],
  );

  const playMemeAudio = useCallback((url: string, volume = 0.72) => {
    try {
      const audio = new Audio(url);
      audio.volume = volume;
      audio.play().catch(() => {
        // ignore browser autoplay errors if any
      });
    } catch {
      // ignore audio init errors
    }
  }, []);

  const triggerChatMute = useCallback((remainingSec: number) => {
    const sec = Math.max(1, Math.round(remainingSec));
    const until = Date.now() + sec * 1000;
    setChatMutedUntil(until);
    setChatMessages((prev) => [
      ...prev.slice(-79),
      {
        id: `sys_mute_${Date.now()}_${Math.random()}`,
        senderId: 'system',
        senderName: 'Anti-Spam',
        text: `[Anti-Spam] Muted for ${sec}s due to spamming.`,
        timestamp: Date.now(),
        isSystem: true,
      },
    ]);
  }, []);

  const handleIncomingChatMessage = useCallback(
    (msg: ChatMessageEvent) => {
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev.slice(-79), msg];
      });

      if (hasResenhaTrigger(msg.text)) {
        const now = performance.now();
        const isSelf = msg.senderId === localPlayerIdRef.current || msg.senderId === 'local';
        let wasActive = false;

        if (isSelf) {
          wasActive = localEyesUntilRef.current > now;
          localEyesUntilRef.current = now + RESENHA_EYES_DURATION_MS;
        } else {
          const remote = remotePlayersRef.current.get(msg.senderId);
          wasActive = (remote?.eyesUntil ?? 0) > now;
          if (remote) {
            remote.eyesUntil = now + RESENHA_EYES_DURATION_MS;
          }
        }

        if (wasActive) {
          playMemeAudio(VINE_BOOM_SFX_URL, 0.75);
        } else {
          playMemeAudio(SKELETON_SFX_URL, 0.7);
        }
      }
    },
    [playMemeAudio],
  );

  const handleSendChatMessage = useCallback(
    (rawText: string) => {
      const text = rawText.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
      if (!text) return;

      const now = Date.now();
      if (now < chatMutedUntilRef.current) return;

      const rate = localChatRateRef.current;
      rate.times = rate.times.filter((t) => now - t < 4500);
      rate.times.push(now);

      if (text === rate.lastText && now - rate.lastTime < 10000) {
        rate.repeatCount += 1;
      } else {
        rate.lastText = text;
        rate.repeatCount = 1;
      }
      rate.lastTime = now;

      if (rate.times.length > 3 || rate.repeatCount >= 3) {
        rate.times = [];
        rate.repeatCount = 0;
        triggerChatMute(15);
        return;
      }

      if (mpSessionRef.current) {
        mpSessionRef.current.sendChat(text);
      } else {
        handleIncomingChatMessage({
          id: `local_${now}_${Math.random().toString(36).slice(2, 7)}`,
          senderId: 'local',
          senderName: playerName.trim() || 'Player',
          text,
          timestamp: now,
        });
      }
    },
    [handleIncomingChatMessage, playerName, triggerChatMute],
  );

  const disconnectMultiplayer = useCallback(() => {
    if (mpSessionRef.current) {
      mpSessionRef.current.disconnect();
      mpSessionRef.current = null;
    }
    isHostingRoomRef.current = false;
    clearRemotePlayers();
    weaponsRef.current?.clearPlacedItems();
    weaponsRef.current?.resetHealthAndState();
    localPlayerIdRef.current = 'local';
    localEyesUntilRef.current = 0;
    setActiveRoom(null);
    void updatePresenceStatus('lobby', '');
  }, [clearRemotePlayers, updatePresenceStatus]);

  useEffect(() => {
    return () => {
      clearJoinTimers();
      disconnectMultiplayer();
    };
  }, [clearJoinTimers, disconnectMultiplayer]);

  const createMpSession = useCallback(() => {
    return new MultiplayerSession({
      onJoined: ({ playerId, server: joinedServer, players }) => {
        localPlayerIdRef.current = playerId;
        resetPlayerSpawn();
        setActiveRoom(joinedServer);
        setLinkCopied(false);
        setIsServerListOpen(false);
        setIsTitleScreen(false);
        for (const p of players) {
          spawnRemotePlayer(p);
        }
        finishJoinTransition();
        void updatePresenceStatus(
          isHostingRoomRef.current || playerId === 'host' ? 'hosting' : 'in-game',
          joinedServer.code,
        );

        handleIncomingChatMessage({
          id: `sys_${Date.now()}`,
          senderId: 'system',
          senderName: 'Multiplayer',
          text: `Conectado à sala "${joinedServer.name}" (${joinedServer.code}).`,
          timestamp: Date.now(),
        });
        showMpToast(`Entrou na sala: ${joinedServer.name}`, 'join');
      },
      onPlayerJoined: (player) => {
        spawnRemotePlayer(player);
        const pName = player.name || 'Jogador';
        handleIncomingChatMessage({
          id: `sys_${Date.now()}_${Math.random()}`,
          senderId: 'system',
          senderName: 'Multiplayer',
          text: `${pName} entrou no jogo.`,
          timestamp: Date.now(),
        });
        showMpToast(`${pName} entrou no jogo`, 'join');
      },
      onPlayerState: (update) => {
        const entry = remotePlayersRef.current.get(update.id);
        if (!entry) return;
        if (typeof update.x === 'number' && typeof update.y === 'number' && typeof update.z === 'number') {
          entry.targetPos.set(update.x, update.y, update.z);
        }
        if (typeof update.yaw === 'number') entry.targetYaw = update.yaw;
        if (typeof update.pitch === 'number') entry.targetPitch = update.pitch;
        if (typeof update.localForward === 'number') entry.state.localForward = update.localForward;
        if (typeof update.localRight === 'number') entry.state.localRight = update.localRight;
        if (typeof update.moveSpeedNorm === 'number') entry.state.moveSpeedNorm = update.moveSpeedNorm;
        if (typeof update.grounded === 'boolean') entry.state.grounded = update.grounded;
        if (typeof update.isSwinging === 'boolean') entry.state.isSwinging = update.isSwinging;
        if (update.emoteId !== undefined) entry.state.emoteId = update.emoteId;
        if (typeof update.emoteLoop === 'boolean') entry.state.emoteLoop = update.emoteLoop;
      },
      onPlayerSkin: ({ id, isSlimArms: slim, skinDataUrl }) => {
        const entry = remotePlayersRef.current.get(id);
        if (entry) {
          applyRemoteSkin(entry, slim, skinDataUrl);
        }
      },
      onPlayerLeft: (playerId, playerName) => {
        const entry = remotePlayersRef.current.get(playerId);
        const pName = playerName || entry?.state.name || 'Jogador';
        if (entry) {
          sceneRef.current?.remove(entry.rig.root);
          entry.rig.dispose();
          entry.skinTex.dispose();
          entry.nameTex.dispose();
          (entry.nameSprite.material as THREE.SpriteMaterial).dispose();
          remotePlayersRef.current.delete(playerId);
          setRemoteCount(remotePlayersRef.current.size);
          setRemoteListVersion((v) => v + 1);
        }
        handleIncomingChatMessage({
          id: `sys_${Date.now()}_${Math.random()}`,
          senderId: 'system',
          senderName: 'Multiplayer',
          text: `${pName} saiu do jogo.`,
          timestamp: Date.now(),
        });
        showMpToast(`${pName} saiu do jogo`, 'leave');
      },
      onPasswordRequired: (code, server, errorMessage) => {
        cancelJoinTransition();
        disconnectMultiplayer();
        setIsServerListOpen(true);
        setPromptPassword({ code, server, errorMessage });
      },
      onChatMessage: (chatMsg) => {
        handleIncomingChatMessage(chatMsg);
      },
      onChatMuted: (remainingSec) => {
        triggerChatMute(remainingSec);
      },
      onError: (msg) => {
        cancelJoinTransition();
        setMpNotice(msg);
        disconnectMultiplayer();
        setIsServerListOpen(true);
      },
      onClose: () => {
        cancelJoinTransition();
        clearRemotePlayers();
        localPlayerIdRef.current = 'local';
        localEyesUntilRef.current = 0;
        setActiveRoom(null);
      },
    });
  }, [
    applyRemoteSkin,
    cancelJoinTransition,
    clearRemotePlayers,
    disconnectMultiplayer,
    finishJoinTransition,
    handleIncomingChatMessage,
    resetPlayerSpawn,
    showMpToast,
    spawnRemotePlayer,
    triggerChatMute,
  ]);

  const handleJoinServer = useCallback(
    (server: PublicServerInfo, password?: string, isHost?: boolean) => {
      beginJoinTransition();
      disconnectMultiplayer();
      setMpNotice(null);
      isHostingRoomRef.current = Boolean(isHost);

      const session = createMpSession();
      mpSessionRef.current = session;
      session.connect({
        server,
        isHost,
        password,
        playerName: playerName.trim() || 'Player',
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        pitch: -0.05,
        isSlimArms,
        skinDataUrl: canvasToCompactSkinUrl(skinCanvas),
      });
    },
    [beginJoinTransition, createMpSession, disconnectMultiplayer, isSlimArms, playerName, skinCanvas],
  );

  const handleJoinByCode = useCallback(
    (code: string, password?: string) => {
      beginJoinTransition();
      disconnectMultiplayer();
      setMpNotice(null);
      isHostingRoomRef.current = false;

      const session = createMpSession();
      mpSessionRef.current = session;
      session.connectByCode({
        code,
        password,
        playerName: playerName.trim() || 'Player',
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        pitch: -0.05,
        isSlimArms,
        skinDataUrl: canvasToCompactSkinUrl(skinCanvas),
      });
    },
    [beginJoinTransition, createMpSession, disconnectMultiplayer, isSlimArms, playerName, skinCanvas],
  );

  const handlePlayClick = useCallback(() => {
    beginJoinTransition();
    disconnectMultiplayer();
    setIsServerListOpen(false);
    setIsTitleScreen(false);
    finishJoinTransition();
  }, [beginJoinTransition, disconnectMultiplayer, finishJoinTransition]);

  const handleTogetherClick = useCallback(() => {
    setMpNotice(null);
    setIsTitleScreen(false);
    setIsServerListOpen(true);
  }, []);

  const handleBackFromServerList = useCallback(() => {
    setIsServerListOpen(false);
    setIsTitleScreen(true);
  }, []);

  const handleIntroFadeStart = useCallback(() => {
    fadeIntroMusicRef.current?.();
    if (initialRoomCode) {
      setIsServerListOpen(true);
      setIsTitleScreen(false);
    } else {
      setIsTitleScreen(true);
    }
  }, [initialRoomCode]);

  const handleIntroComplete = useCallback(() => {
    fadeIntroMusicRef.current?.();
    setShowIntro(false);
    if (initialRoomCode) {
      setIsServerListOpen(true);
      setIsTitleScreen(false);
    } else {
      setIsTitleScreen(true);
    }
  }, [initialRoomCode]);

  const localHeadIconUrl = useMemo(() => extractHeadFaceDataUrl(skinCanvas), [skinCanvas]);

  const tabPlayers = useMemo<TabPlayerEntry[]>(() => {
    const list: TabPlayerEntry[] = [
      {
        id: localPlayerIdRef.current || 'local',
        name: `${playerName.trim() || 'Player'} (Você)`,
        headIconUrl: localHeadIconUrl,
        isLocal: true,
      },
    ];
    for (const remote of remotePlayersRef.current.values()) {
      list.push({
        id: remote.state.id,
        name: remote.state.name,
        headIconUrl: remote.headIconUrl,
      });
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerName, localHeadIconUrl, remoteListVersion, remoteCount]);

  return (
    <>
      <div
        ref={containerRef}
        className="fixed inset-0 w-screen h-screen overflow-hidden select-none bg-[#c8d8e8]"
      />
      <div
        ref={damageOverlayRef}
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-20"
        style={{
          opacity: 0,
          background:
            'radial-gradient(circle at center, rgba(160, 12, 12, 0) 42%, rgba(185, 16, 16, 0.78) 100%)',
        }}
      />
      <div
        ref={darknessOverlayRef}
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-20"
        style={{
          opacity: 0,
          background:
            'radial-gradient(circle at center, rgba(4, 6, 10, 0.12) 28%, rgba(2, 4, 8, 0.94) 100%)',
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      {isMenuOpen && (
        <SkinLoaderMenu
          isOpen={isMenuOpen}
          playerName={playerName}
          activeSkinId={activeSkinId}
          skinCanvas={skinCanvas}
          isSlimArms={isSlimArms}
          isCustomSkin={isCustomSkin}
          savedSkins={savedSkins}
          onSelectFileClick={handleSelectFileClick}
          onFileDrop={applySkinFile}
          onSelectSavedSkin={handleSelectSavedSkin}
          onDeleteSavedSkin={handleDeleteSavedSkin}
          onClose={() => setIsMenuOpen(false)}
        />
      )}
      {isEmoteMenuOpen && (
        <EmoteMenu
          isOpen={isEmoteMenuOpen}
          isLoop={isEmoteLoop}
          activeClipId={activeClipId}
          animations={allAnimations}
          wheelSlots={wheelSlots}
          skinCanvas={skinCanvas}
          isSlimArms={isSlimArms}
          onToggleLoop={handleToggleEmoteLoop}
          onPlayClip={handlePlayClip}
          onAssignSlot={handleAssignSlot}
          onClose={handleCloseEmoteMenu}
        />
      )}
      {isTitleScreen && (
        <TitleScreen
          isVisible={isTitleScreen}
          onPlayClick={handlePlayClick}
          onTogetherClick={handleTogetherClick}
        />
      )}
      {isServerListOpen && (
        <ServerListHud
          isOpen={isServerListOpen}
          playerName={playerName}
          initialRoomCode={initialRoomCode}
          promptPassword={promptPassword}
          onClearPromptPassword={() => setPromptPassword(null)}
          onPlayerNameChange={setDisplayNameDraft}
          onPlayerNameCommit={(n) => void commitDisplayName(n)}
          onBackToMenu={handleBackFromServerList}
          onJoinServer={handleJoinServer}
          onJoinByCode={handleJoinByCode}
        />
      )}
      {isChatOpen && (
        <GameChatHud
          isOpen={isChatOpen}
          isAllowedInWorld={!showIntro && !isTitleScreen && !isServerListOpen}
          messages={chatMessages}
          mutedUntil={chatMutedUntil}
          onSendMessage={handleSendChatMessage}
          onClose={() => setIsChatOpen(false)}
        />
      )}
      <PlayerTabList
        isOpen={isTabOpen && !showIntro && !isTitleScreen && !isServerListOpen && !isEscMenuOpen}
        players={tabPlayers}
      />
      <MedicalBodyPanel
        isOpen={
          isInventoryOpen &&
          !showIntro &&
          !isTitleScreen &&
          !isServerListOpen &&
          !isJoiningTransition &&
          !isEscMenuOpen
        }
        skinCanvas={skinCanvas}
        isSlimArms={isSlimArms}
        medicalState={medicalHudState}
        knifeEquipped={inventoryState.rightHandItem === 'faca' || inventoryState.leftHandItem === 'faca'}
        knifeDragState={knifeDragState}
        onKnifeCutPart={(parte: BodyPartId) =>
          weaponsRef.current?.amputateWithKnife(parte) ?? false
        }
        onEstancarSangramento={(parte: BodyPartId) =>
          weaponsRef.current?.estancarSangramento(parte)
        }
        onReposicionarOsso={(parte: BodyPartId) => weaponsRef.current?.reposicionarOsso(parte)}
        onColocarTala={(parte: BodyPartId) => weaponsRef.current?.colocarTala(parte)}
        onTratarFerimento={(parte: BodyPartId, tipo?: string) =>
          weaponsRef.current?.tratarFerimento(parte, tipo)
        }
        onExtrairBala={(parte: BodyPartId) => weaponsRef.current?.extrairBala(parte)}
        onCurarCompleto={() => weaponsRef.current?.curarCompleto()}
        onClose={() => setIsInventoryOpen(false)}
      />

      <InventoryWheel
        isOpen={
          isInventoryOpen &&
          !showIntro &&
          !isTitleScreen &&
          !isServerListOpen &&
          !isJoiningTransition &&
          !isEscMenuOpen
        }
        slots={inventorySlots}
        rightHandItemId={inventoryState.rightHandItem}
        leftHandItemId={inventoryState.leftHandItem}
        rightArmLost={!inventoryState.canHoldRightHand}
        leftArmLost={!inventoryState.canHoldLeftHand}
        onEquipItem={(itemId, hand) => {
          weaponsRef.current?.equipItemToHand(itemId as WeaponKind, hand);
        }}
        onUnequipItem={(hand) => {
          weaponsRef.current?.equipItemToHand(null, hand);
        }}
        onMoveSlot={(from, to) => {
          setInventorySlots((slots) => moveOrSwapGenericSlots(slots, from, to));
        }}
        onDropSlotItem={(index) => {
          const item = inventorySlots[index];
          if (item) {
            weaponsRef.current?.dropItemFromInventory(item as WeaponKind);
          }
          setInventorySlots((slots) => removeItemAtGenericSlot(slots, index).slots);
        }}
        onKnifeDragStateChange={setKnifeDragState}
        onClose={() => setIsInventoryOpen(false)}
      />

      <BloodDropletsOverlay
        visible={
          !showIntro &&
          !isTitleScreen &&
          !isServerListOpen &&
          !isJoiningTransition
        }
        state={bloodOverlayState}
      />
      <ActiveEffectsHud
        effects={medicalHudState.effects}
        visible={
          !showIntro &&
          !isTitleScreen &&
          !isServerListOpen &&
          !isJoiningTransition &&
          !isEscMenuOpen
        }
      />
      {/* Live discreet room indicator when in-game */}
      {!showIntro && !isTitleScreen && !isServerListOpen && !isJoiningTransition && !isEscMenuOpen && (
        <div
          className="fixed top-3 left-3 z-30 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-black/80 border border-white/20 backdrop-blur-sm text-white select-none shadow-lg text-xs"
          style={{ fontFamily: "'Minecraft', monospace" }}
        >
          {activeRoom ? (
            <>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="font-semibold text-emerald-300 truncate max-w-[140px] sm:max-w-[200px]">
                {activeRoom.name}
              </span>
              <span className="text-white/40">·</span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard
                    ?.writeText(activeRoom.code)
                    .then(() => {
                      setLinkCopied(true);
                      window.setTimeout(() => setLinkCopied(false), 1600);
                    })
                    .catch(() => {});
                }}
                title="Clique para copiar o código"
                className="font-mono text-amber-300 hover:text-amber-200 transition-colors cursor-pointer bg-white/10 px-1.5 py-0.5 rounded text-[11px]"
              >
                {linkCopied ? 'COPIADO!' : activeRoom.code}
              </button>
              <span className="text-white/40">·</span>
              <span className="text-white/80 tabular-nums">
                {tabPlayers.length} online
              </span>
              <span className="text-[10px] text-white/50 hidden sm:inline">(P: lista)</span>
            </>
          ) : (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
              <span className="text-white/80">Singleplayer</span>
              <span className="text-white/40">·</span>
              <span className="text-white/50 text-[11px]">(P: lista)</span>
            </>
          )}
        </div>
      )}

      {/* On-screen Multiplayer Toast Banner for player joins/leaves */}
      {mpToast && (
        <div
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl text-xs font-semibold shadow-2xl backdrop-blur-sm flex items-center gap-2 select-none pointer-events-none transition-all duration-200 ${
            mpToast.type === 'join'
              ? 'bg-black/90 border border-emerald-400/70 text-emerald-300 shadow-[0_4px_24px_rgba(16,185,129,0.35)]'
              : 'bg-black/90 border border-amber-400/70 text-amber-300 shadow-[0_4px_24px_rgba(245,158,11,0.35)]'
          }`}
          style={{ fontFamily: "'Minecraft', monospace" }}
        >
          <span className="font-bold text-sm">{mpToast.type === 'join' ? '+' : '-'}</span>
          <span>{mpToast.message}</span>
        </div>
      )}
      {mpNotice && isServerListOpen && (
        <div
          className="fixed bottom-5 right-5 z-40 px-4 py-2.5 rounded-xl bg-rose-950/90 text-white text-xs font-medium shadow-xl border border-rose-400/30"
          style={{ fontFamily: "'Minecraft', monospace" }}
        >
          {mpNotice}
        </div>
      )}
      {showIntro && (
        <IntroSplash onFadeStart={handleIntroFadeStart} onComplete={handleIntroComplete} />
      )}
      {isEscMenuOpen && (
        <div className="fixed inset-0 z-40 backdrop-blur-md bg-black/30 flex flex-col items-center justify-center transition-opacity duration-300 select-none">
          {activeRoom && (
            <button
              type="button"
              onClick={() => {
                navigator.clipboard
                  ?.writeText(activeRoom.code)
                  .then(() => {
                    setLinkCopied(true);
                    window.setTimeout(() => setLinkCopied(false), 1600);
                  })
                  .catch(() => {});
              }}
              title="Click to copy code"
              className="fixed top-5 right-5 px-4 py-2 rounded-xl bg-black/55 hover:bg-black/70 border border-white/20 text-white font-mono text-sm font-bold tracking-[0.2em] shadow-lg transition-colors cursor-pointer"
            >
              {linkCopied ? 'COPIED' : activeRoom.code}
            </button>
          )}
          <div className="flex flex-col items-center gap-6 animate-in fade-in zoom-in-95 duration-300">
            <button
              type="button"
              onClick={() => {
                setIsEscMenuOpen(false);
                resetPlayerSpawn();
                if (activeRoom) {
                  disconnectMultiplayer();
                  setIsServerListOpen(true);
                } else {
                  setIsTitleScreen(true);
                }
              }}
              className="group relative p-0 bg-transparent border-none cursor-pointer focus:outline-none transition-transform duration-300 hover:scale-105 active:scale-95"
              title="Menu"
            >
              <img
                src="/assets/aistudio/tremelique-vivo-640x640__8__e89c94f9.gif"
                alt="Menu"
                draggable={false}
                className="w-48 sm:w-56 md:w-64 h-auto object-contain select-none drop-shadow-[0_4px_20px_rgba(0,0,0,0.5)] transition-opacity duration-300 opacity-90 group-hover:opacity-100"
              />
            </button>
            <button
              type="button"
              onClick={() => setIsEscMenuOpen(false)}
              className="group relative p-0 bg-transparent border-none cursor-pointer focus:outline-none transition-transform duration-300 hover:scale-105 active:scale-95"
              title="Continuar"
            >
              <img
                src="/assets/aistudio/tremelique-vivo-640x640__9__660f3394.gif"
                alt="Continue"
                draggable={false}
                className="w-48 sm:w-56 md:w-64 h-auto object-contain select-none drop-shadow-[0_4px_20px_rgba(0,0,0,0.5)] transition-opacity duration-300 opacity-90 group-hover:opacity-100"
              />
            </button>
          </div>
        </div>
      )}
      <div
        aria-hidden={!isJoiningTransition}
        className={`fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex flex-col items-center justify-center select-none transition-opacity duration-200 ${
          isJoiningTransition ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <img
          src="/assets/aistudio/tremelique-vivo-960x640__16__714e4dc2.gif"
          alt="Loading..."
          draggable={false}
          className="w-64 sm:w-80 h-auto object-contain select-none drop-shadow-2xl"
        />
      </div>
      {webglError && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/95 p-6 text-white"
          style={{ fontFamily: "'Minecraft', monospace" }}
        >
          <div className="max-w-md w-full rounded-2xl bg-slate-900 border border-white/15 p-6 shadow-2xl">
            <h2 className="text-lg font-bold text-amber-300">Graphics Context Unavailable</h2>
            <p className="mt-2 text-xs text-slate-300 leading-relaxed">{webglError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 px-4 py-2 rounded-xl bg-white text-slate-950 text-xs font-semibold hover:bg-slate-200 transition-colors cursor-pointer"
            >
              Reload Game
            </button>
          </div>
        </div>
      )}
    </>
  );
}
