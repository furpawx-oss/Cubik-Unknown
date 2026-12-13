import { useEffect, useRef, useState } from 'react';

interface IntroSplashProps {
  onFadeStart?: () => void;
  onComplete: () => void;
}

type IntroPhase = 'replay' | 'vivo' | 'bomi' | 'fading' | 'done';

export function IntroSplash({ onFadeStart, onComplete }: IntroSplashProps) {
  const [phase, setPhase] = useState<IntroPhase>('replay');
  const [entered, setEntered] = useState(false);
  const [showText, setShowText] = useState(false);
  const [showBomi, setShowBomi] = useState(false);
  const [boilSeed, setBoilSeed] = useState(1);

  const videoRef = useRef<HTMLVideoElement>(null);
  const fadeStartedRef = useRef(false);
  const completedRef = useRef(false);

  const advanceToVivo = () => {
    setPhase((prev) => (prev === 'replay' ? 'vivo' : prev));
  };

  const skipIntro = () => {
    if (!completedRef.current) {
      completedRef.current = true;
      onFadeStart?.();
      onComplete();
      setPhase('done');
    }
  };

  // Gentle initial fade-in & video start, plus click/key skip support
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
        skipIntro();
      }
    };
    window.addEventListener('keydown', handleKey);
    const enterRaf = requestAnimationFrame(() => setEntered(true));
    const video = videoRef.current;
    if (video) {
      video.playbackRate = 0.92;
      video.play().catch(() => {
        advanceToVivo();
      });
    }

    const safetyTimer = window.setTimeout(advanceToVivo, 4800);
    return () => {
      window.removeEventListener('keydown', handleKey);
      cancelAnimationFrame(enterRaf);
      window.clearTimeout(safetyTimer);
    };
  }, []);

  // Classic hand-drawn "tremelique" line-boil cadence (~7.5 fps)
  useEffect(() => {
    if (phase === 'done') return;
    const boilInterval = window.setInterval(() => {
      setBoilSeed((prev) => (prev % 4) + 1);
    }, 135);
    return () => window.clearInterval(boilInterval);
  }, [phase]);

  // Sequence: replay (~2.41s) -> vivo + "Cubik" (2.55s) -> "MADE BY: Bomi" GIF (2.75s) -> soft dissolve (1.15s) = ~8.86s total
  useEffect(() => {
    if (phase === 'vivo') {
      const textTimer = window.setTimeout(() => {
        setShowText(true);
      }, 180);

      const bomiTimer = window.setTimeout(() => {
        setPhase('bomi');
      }, 2550);

      return () => {
        window.clearTimeout(textTimer);
        window.clearTimeout(bomiTimer);
      };
    }

    if (phase === 'bomi') {
      const revealTimer = window.setTimeout(() => {
        setShowBomi(true);
      }, 280);

      const fadeTimer = window.setTimeout(() => {
        setPhase('fading');
      }, 2750);

      return () => {
        window.clearTimeout(revealTimer);
        window.clearTimeout(fadeTimer);
      };
    }

    if (phase === 'fading') {
      if (!fadeStartedRef.current) {
        fadeStartedRef.current = true;
        onFadeStart?.();
      }
      const fadeTimer = window.setTimeout(() => {
        setPhase('done');
        if (!completedRef.current) {
          completedRef.current = true;
          onComplete();
        }
      }, 1150);
      return () => window.clearTimeout(fadeTimer);
    }
  }, [phase, onFadeStart, onComplete]);

  if (phase === 'done') return null;

  const isCubikVisible = phase === 'replay' || phase === 'vivo';

  return (
    <div
      onClick={skipIntro}
      role="button"
      tabIndex={0}
      aria-label="Skip intro"
      className={`fixed inset-0 z-50 flex items-center justify-center bg-[#fcfcfb] select-none cursor-pointer transition-opacity duration-[1150ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        phase === 'fading' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Stage 1 & 2: Cubik Logo + "Cubik" Tremelique Wordmark */}
      <div
        className={`absolute flex flex-col items-center transition-all duration-[650ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          !isCubikVisible
            ? 'opacity-0 scale-[0.96] pointer-events-none'
            : entered
              ? 'opacity-100 scale-100'
              : 'opacity-0 scale-[0.95]'
        }`}
      >
        <div className="relative w-[min(260px,58vw)] h-[min(260px,58vw)] flex items-center justify-center">
          <video
            ref={videoRef}
            src="/assets/aistudio/tremelique-replay_7fc3719f.webm"
            autoPlay
            muted
            playsInline
            preload="metadata"
            onEnded={advanceToVivo}
            onError={advanceToVivo}
            className={`absolute inset-0 w-full h-full object-contain mix-blend-multiply transition-all duration-[550ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
              phase === 'replay' ? 'opacity-100 scale-100' : 'opacity-0 scale-[0.98]'
            }`}
          />

          <img
            src="/assets/aistudio/tremelique-vivo-640x640_4def4e1c.gif"
            alt="Cubik"
            draggable={false}
            className={`absolute inset-0 w-full h-full object-contain mix-blend-multiply transition-all duration-[550ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
              phase === 'replay' ? 'opacity-0 scale-[0.96]' : 'opacity-100 scale-100'
            }`}
          />
        </div>

        <div
          className={`mt-1 transition-all duration-[750ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            showText ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2.5'
          }`}
        >
          <svg
            viewBox="0 0 220 60"
            className="w-[min(190px,44vw)] h-auto overflow-visible mix-blend-multiply"
            aria-label="Cubik"
          >
            <defs>
              <filter id="tremelique-ink" x="-12%" y="-18%" width="124%" height="136%">
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency="0.055 0.065"
                  numOctaves="2"
                  seed={boilSeed}
                  result="noise"
                />
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="noise"
                  scale="2.5"
                  xChannelSelector="R"
                  yChannelSelector="G"
                />
              </filter>
            </defs>
            <text
              x="110"
              y="42"
              textAnchor="middle"
              fill="#121212"
              filter="url(#tremelique-ink)"
              style={{
                fontFamily: "'Minecraft', monospace",
                fontSize: '38px',
                fontWeight: 800,
                letterSpacing: '0.06em',
              }}
            >
              Cubik
            </text>
          </svg>
        </div>
      </div>

      {/* Stage 3: "MADE BY: Bomi" GIF */}
      <div
        className={`absolute flex items-center justify-center transition-all duration-[800ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          phase === 'fading'
            ? 'opacity-0 scale-[1.03]'
            : phase === 'bomi' && showBomi
              ? 'opacity-100 scale-100'
              : 'opacity-0 scale-[0.96]'
        }`}
      >
        <img
          src="/assets/aistudio/tremelique-vivo-640x640__1__bf17a598.gif"
          alt="Made by Bomi"
          draggable={false}
          className="w-[min(300px,68vw)] h-[min(300px,68vw)] -translate-y-8 object-contain mix-blend-multiply"
        />
      </div>
    </div>
  );
}
