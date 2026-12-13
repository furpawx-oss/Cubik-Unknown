import { useEffect, useState } from 'react';
import { HudEffectItem } from '../scene/medicalSystem';
import { ConditionIcon } from './ConditionIcon';

interface ActiveEffectsHudProps {
  effects: HudEffectItem[];
  visible: boolean;
}

const MAX_VISIBLE_EFFECTS = 8;

interface DisplaySlot {
  item: HudEffectItem;
  phase: 'entering' | 'active' | 'exiting';
}

export function ActiveEffectsHud({ effects, visible }: ActiveEffectsHudProps) {
  const [slots, setSlots] = useState<DisplaySlot[]>([]);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const capped = effects.slice(-MAX_VISIBLE_EFFECTS);
  const overflowCount = Math.max(0, effects.length - MAX_VISIBLE_EFFECTS);

  // Sync smooth enter-from-right and fade-collapse-on-expiry transitions
  useEffect(() => {
    const incomingMap = new Map<string, HudEffectItem>();
    for (const item of capped) {
      incomingMap.set(item.key, item);
    }

    setSlots((prev) => {
      const next: DisplaySlot[] = [];
      const seen = new Set<string>();

      for (const s of prev) {
        const updated = incomingMap.get(s.item.key);
        if (updated) {
          seen.add(updated.key);
          next.push({ item: updated, phase: 'active' });
        } else if (s.phase !== 'exiting') {
          next.push({ item: s.item, phase: 'exiting' });
        } else {
          next.push(s);
        }
      }

      for (const item of capped) {
        if (!seen.has(item.key)) {
          next.push({ item, phase: 'entering' });
        }
      }

      // Preserve severity ordering (most severe nearest right end)
      next.sort((a, b) => {
        if (a.item.isPositive !== b.item.isPositive) return a.item.isPositive ? -1 : 1;
        if (a.item.severity !== b.item.severity) return a.item.severity - b.item.severity;
        return a.item.latestCreatedAt - b.item.latestCreatedAt;
      });
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effects]);

  // Promote 'entering' slots to 'active' next frame and remove 'exiting' slots after fade collapse
  useEffect(() => {
    const hasEntering = slots.some((s) => s.phase === 'entering');
    const hasExiting = slots.some((s) => s.phase === 'exiting');
    if (!hasEntering && !hasExiting) return;

    let rafId = 0;
    let timerId = 0;

    if (hasEntering) {
      rafId = requestAnimationFrame(() => {
        setSlots((prev) =>
          prev.map((s) => (s.phase === 'entering' ? { ...s, phase: 'active' } : s)),
        );
      });
    }
    if (hasExiting) {
      timerId = window.setTimeout(() => {
        setSlots((prev) => prev.filter((s) => s.phase !== 'exiting'));
      }, 240);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (timerId) window.clearTimeout(timerId);
    };
  }, [slots]);

  // Clear hover state if hovered effect vanishes or HUD hides
  useEffect(() => {
    if (!visible) {
      setHoveredKey(null);
      return;
    }
    if (hoveredKey && !slots.some((s) => s.item.key === hoveredKey && s.phase !== 'exiting')) {
      setHoveredKey(null);
    }
  }, [hoveredKey, slots, visible]);

  if (!visible || (slots.length === 0 && overflowCount === 0)) {
    return null;
  }

  return (
    <div
      className="fixed bottom-4 left-4 z-30 pointer-events-none flex items-end gap-2.5 select-none"
      style={{ fontFamily: "'Minecraft', monospace" }}
    >
      {overflowCount > 0 && (
        <div
          className="w-14 h-14 rounded-full border-2 border-white/30 bg-black/65 text-white text-xs font-bold tabular-nums flex items-center justify-center shadow-lg"
        >
          +{overflowCount}
        </div>
      )}

      {/* Round hand-drawn effect bubbles directly without any black rectangular card or timer bar */}
      <div className="flex flex-row items-end gap-2.5">
        {slots.map(({ item, phase }, idx) => {
          const isPositive = item.isPositive;
          const isHovered = hoveredKey === item.key && phase !== 'exiting';
          const dropGlow = isPositive
            ? 'drop-shadow(0 0 8px rgba(16, 185, 129, 0.52))'
            : item.isCritical
              ? 'drop-shadow(0 0 10px rgba(239, 68, 68, 0.7))'
              : 'drop-shadow(0 3px 8px rgba(0, 0, 0, 0.55))';

          // Clamp leftmost bubble tooltip left-aligned so it never clips off-screen
          const tooltipPosClass =
            idx === 0
              ? 'left-0'
              : 'left-1/2 -translate-x-1/2';

          return (
            <div
              key={item.key}
              onMouseEnter={() => setHoveredKey(item.key)}
              onMouseLeave={() => setHoveredKey((prev) => (prev === item.key ? null : prev))}
              onFocus={() => setHoveredKey(item.key)}
              onBlur={() => setHoveredKey((prev) => (prev === item.key ? null : prev))}
              tabIndex={0}
              className={`relative pointer-events-auto cursor-help focus:outline-none transition-all duration-200 ease-out ${
                item.isCritical && phase === 'active' ? 'animate-pulse' : ''
              }`}
              style={{
                width: phase === 'exiting' ? 0 : 60,
                height: 60,
                opacity: phase === 'active' ? 1 : 0,
                transform:
                  phase === 'entering'
                    ? 'translateX(14px) scale(0.86)'
                    : isHovered
                      ? 'translateY(-3px) scale(1.08)'
                      : 'translateX(0) scale(1)',
                filter: dropGlow,
              }}
            >
              {/* Hover tooltip directly above the hovered effect bubble */}
              {isHovered && (
                <div
                  role="tooltip"
                  className={`absolute bottom-full mb-3 ${tooltipPosClass} z-50 w-56 rounded-xl border px-3 py-2.5 shadow-2xl pointer-events-none ${
                    isPositive
                      ? 'bg-[#0a1412]/95 border-emerald-400/55 text-emerald-50'
                      : item.isCritical
                        ? 'bg-[#19090b]/95 border-red-400/70 text-red-50'
                        : 'bg-[#0d1017]/95 border-white/25 text-zinc-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] leading-tight tracking-wide text-white">
                      {item.label}
                    </span>
                    {item.stackCount > 1 && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/15 text-amber-300 tabular-nums">
                        x{item.stackCount}
                      </span>
                    )}
                  </div>
                  {item.partLabels.length > 0 && (
                    <div
                      className={`mt-1 text-[10px] leading-snug ${
                        isPositive ? 'text-emerald-300' : 'text-amber-300'
                      }`}
                    >
                      {item.partLabels.join(' · ')}
                    </div>
                  )}
                  <p className="mt-1 text-[10px] leading-relaxed text-zinc-300">
                    {item.description}
                  </p>
                </div>
              )}

              {/* Large circular effect bubble */}
              <ConditionIcon kind={item.kind} className="w-[60px] h-[60px]" />

              {/* Stack Counter (x2, x3...) */}
              {item.stackCount > 1 && (
                <span className="absolute -top-0.5 -right-0.5 px-1.5 py-0.5 rounded-full bg-black/85 text-[10px] font-bold tabular-nums text-white border border-white/30 leading-none shadow">
                  x{item.stackCount}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
