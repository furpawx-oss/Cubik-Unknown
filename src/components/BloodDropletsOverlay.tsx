import { useEffect, useRef } from 'react';
import { BloodDripState, stepBloodScreenDrip } from '../scene/gameplayMath';

export interface BloodOverlayVisualState {
  bloodHitCounter: number;
  totalBleedRatio: number;
  overallDamageRatio: number;
  blindnessAmount: number;
  eyelidCloseAmount: number;
  sadnessAmount: number;
  rageAmount: number;
}

interface BloodDropletsOverlayProps {
  visible: boolean;
  state: BloodOverlayVisualState;
}

const BLOOD_SCREEN_GIF_URL = '/assets/aistudio/sangue_na_tela_87c8d71b.gif';

export function BloodDropletsOverlay({ visible, state }: BloodDropletsOverlayProps) {
  const bloodGifRef = useRef<HTMLImageElement>(null);
  const dripStateRef = useRef<BloodDripState>({ progress: 0, opacity: 0 });
  const bleedRatioRef = useRef(0);
  const visibleRef = useRef(visible);

  bleedRatioRef.current = visible ? state.totalBleedRatio : 0;
  visibleRef.current = visible;

  // Smooth per-frame interpolation of blood GIF descent (max ~40% height) & slow fade-out when treated
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.08, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const bleed = visibleRef.current ? bleedRatioRef.current : 0;
      const next = stepBloodScreenDrip(dripStateRef.current, bleed, dt);
      dripStateRef.current = next;

      const imgEl = bloodGifRef.current;
      if (imgEl) {
        if (next.opacity <= 0.002) {
          imgEl.style.opacity = '0';
          imgEl.style.transform = 'translate3d(0, -58%, 0)';
        } else {
          // norm 0..1 smoothly brings dripping tendrils from -52% (top edge) down to 0% (40% screen height)
          const norm = Math.min(1, next.progress / 0.4);
          const translatePct = -52 + norm * 52;
          imgEl.style.opacity = next.opacity.toFixed(3);
          imgEl.style.transform = `translate3d(0, ${translatePct.toFixed(2)}%, 0)`;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  if (!visible) return null;

  const bleedTintOpacity =
    state.totalBleedRatio > 0.015
      ? Math.min(0.16, 0.03 + state.totalBleedRatio * 0.13)
      : state.overallDamageRatio > 0.05
        ? Math.min(0.1, state.overallDamageRatio * 0.08)
        : 0;

  const lid = Math.min(1, Math.max(0, state.eyelidCloseAmount));
  const clearRadiusPct = Math.max(0, (1 - lid) * 74);
  const midRadiusPct = Math.max(0, (1 - lid) * 98);
  const centerBlackAlpha = lid >= 0.96 ? 1 : lid * 0.36;
  const midBlackAlpha = Math.min(1, lid * 1.45);
  const eyelidBlurPx = lid > 0.02 ? lid * 10 : 0;

  const blindAlpha = Math.min(0.98, Math.max(0, state.blindnessAmount));
  const sadAlpha = Math.min(0.55, Math.max(0, state.sadnessAmount * 0.55));
  const rageAlpha = Math.min(0.75, Math.max(0, state.rageAmount * 0.75));

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-20 overflow-hidden select-none"
    >
      {/* Cold melancholy desaturation tint (Situação Miserável) */}
      {sadAlpha > 0.01 && (
        <div
          className="absolute inset-0 transition-opacity duration-500"
          style={{
            opacity: sadAlpha,
            background:
              'radial-gradient(circle at center, rgba(30, 48, 82, 0.25) 20%, rgba(12, 22, 42, 0.85) 100%)',
            backdropFilter: `saturate(${Math.max(0.32, 1 - state.sadnessAmount * 0.65).toFixed(2)})`,
          }}
        />
      )}

      {/* Subtle crimson tint while bleeding/hurt */}
      <div
        className="absolute inset-0 transition-opacity duration-700 ease-out pointer-events-none"
        style={{
          opacity: bleedTintOpacity,
          backgroundColor: 'rgba(130, 12, 14, 0.72)',
        }}
      />

      {/* Blood screen GIF: starts faint at top, creeps down up to ~40% viewport height while bleeding, fades up on treatment */}
      <img
        ref={bloodGifRef}
        src={BLOOD_SCREEN_GIF_URL}
        alt=""
        draggable={false}
        className="absolute left-0 top-0 w-full h-[40vh] object-cover object-top pointer-events-none select-none will-change-transform"
        style={{
          opacity: 0,
          transform: 'translate3d(0, -58%, 0)',
          WebkitMaskImage:
            'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.92) 76%, rgba(0,0,0,0) 100%)',
          maskImage:
            'linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.92) 76%, rgba(0,0,0,0) 100%)',
        }}
      />

      {/* Adrenaline / Rage peripheral crimson pulse */}
      {rageAlpha > 0.01 && (
        <div
          className="absolute inset-0 transition-opacity duration-300 animate-pulse"
          style={{
            opacity: rageAlpha,
            boxShadow: 'inset 0 0 110px 26px rgba(220, 20, 20, 0.72)',
          }}
        />
      )}

      {/* Blindness dark veil (Cegueira) */}
      {blindAlpha > 0.01 && (
        <div
          className="absolute inset-0 transition-opacity duration-300"
          style={{
            opacity: blindAlpha,
            background:
              'radial-gradient(circle at center, rgba(2, 3, 6, 0.94) 18%, rgba(0, 0, 0, 0.99) 75%)',
          }}
        />
      )}

      {/* Circular eyelid closing vignette */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          opacity: lid > 0.01 ? 1 : 0,
          background:
            lid >= 0.98
              ? 'rgba(0, 0, 0, 1)'
              : `radial-gradient(circle at center, rgba(0, 0, 0, ${centerBlackAlpha.toFixed(3)}) ${clearRadiusPct.toFixed(1)}%, rgba(0, 0, 0, ${midBlackAlpha.toFixed(3)}) ${midRadiusPct.toFixed(1)}%, rgba(0, 0, 0, 1) 100%)`,
          backdropFilter: eyelidBlurPx > 0.1 ? `blur(${eyelidBlurPx.toFixed(1)}px)` : undefined,
          transition: 'opacity 450ms ease-in-out, backdrop-filter 450ms ease-in-out',
        }}
      />
    </div>
  );
}
