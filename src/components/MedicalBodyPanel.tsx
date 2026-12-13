/**
 * Painel Médico e de Auto-Intervenção com Faca (Cortar vs Arrancar com confirmação).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActiveCondition,
  BODY_PART_LABELS,
  BODY_PART_ORDER,
  BodyPartId,
  MedicalHudState,
  PlayerHealthStage,
} from '../scene/medicalSystem';
import type { WeaponKind } from '../scene/weaponsModels';
import { BodyScannerCanvas, hitTestScannerLimb } from './BodyScannerCanvas';
import { ConditionIcon } from './ConditionIcon';

// ═══════════════════════════════════════════════════════════════════════════
// CONSTANTES EDITÁVEIS DO PAINEL MÉDICO
// ═══════════════════════════════════════════════════════════════════════════
const CUT_FLASH_ANIMATION_MS = 240;

export interface KnifeDragInput {
  active: boolean;
  itemKind?: WeaponKind | null;
  x: number;
  y: number;
  droppedAt?: { x: number; y: number };
}

export interface MedicalBodyPanelProps {
  isOpen: boolean;
  skinCanvas: HTMLCanvasElement;
  isSlimArms: boolean;
  medicalState: MedicalHudState;
  knifeEquipped: boolean;
  knifeDragState?: KnifeDragInput | null;
  onKnifeCutPart?: (parte: BodyPartId) => boolean;
  onKnifeAmputatePart?: (parte: BodyPartId) => boolean;
  onEstancarSangramento: (parte: BodyPartId) => void;
  onReposicionarOsso: (parte: BodyPartId) => void;
  onColocarTala: (parte: BodyPartId) => void;
  onTratarFerimento: (parte: BodyPartId, tipo?: string) => void;
  onExtrairBala: (parte: BodyPartId) => void;
  onCurarCompleto: () => void;
  onClose: () => void;
}

const STAGE_META: Record<PlayerHealthStage, { label: string; tone: string }> = {
  saudavel: { label: 'Saudável', tone: 'text-[#b7c4a5] border-[#6b785c]/45 bg-[#1b2218]/65' },
  ferido: { label: 'Ferido', tone: 'text-[#d1b47b] border-[#8b7346]/45 bg-[#241f15]/65' },
  debilitado: { label: 'Debilitado', tone: 'text-[#cc8f63] border-[#8c5a37]/50 bg-[#271b14]/70' },
  critico: { label: 'Crítico', tone: 'text-[#cc7272] border-[#883a3a]/55 bg-[#291515]/75' },
  inconsciente: { label: 'Inconsciente', tone: 'text-[#d49696] border-[#964242]/60 bg-[#2b1416]/80' },
  morto: { label: 'Óbito', tone: 'text-[#a3a198] border-[#6b6962]/50 bg-[#1a1b19]/85' },
};

function resolveConditionAura(cond: ActiveCondition): { primary: string; soft: string } | null {
  if (cond.isPositive) return null;

  if (cond.kind === 'infeccao') {
    return {
      primary: 'rgba(79, 110, 45, 0.44)',
      soft: 'rgba(68, 96, 38, 0.14)',
    };
  }
  if (cond.kind === 'hematoma') {
    return {
      primary: 'rgba(90, 45, 94, 0.44)',
      soft: 'rgba(78, 38, 82, 0.14)',
    };
  }

  const isSevere =
    cond.severity >= 6 ||
    cond.intensity >= 45 ||
    cond.kind === 'sangramento_severo' ||
    cond.kind === 'sangramento_catastrofico' ||
    cond.kind === 'hemorragia_interna' ||
    cond.kind === 'hemotorax' ||
    cond.kind === 'fratura_exposta' ||
    cond.kind === 'membro_perdido' ||
    cond.kind === 'choque';

  if (!isSevere) return null;

  return {
    primary: 'rgba(124, 34, 34, 0.44)',
    soft: 'rgba(104, 28, 28, 0.14)',
  };
}

export function MedicalBodyPanel({
  isOpen,
  skinCanvas,
  isSlimArms,
  medicalState,
  knifeEquipped,
  knifeDragState = null,
  onKnifeCutPart,
  onKnifeAmputatePart,
  onEstancarSangramento,
  onReposicionarOsso,
  onColocarTala,
  onTratarFerimento,
  onExtrairBala,
  onCurarCompleto,
  onClose,
}: MedicalBodyPanelProps) {
  const [selectedPart, setSelectedPart] = useState<BodyPartId>('tronco');
  const [cutFlashId, setCutFlashId] = useState(0);
  const [knifeActionMenu, setKnifeActionMenu] = useState<{
    part: BodyPartId;
    x: number;
    y: number;
    confirmArrancar: boolean;
  } | null>(null);

  const panelRef = useRef<HTMLElement>(null);
  const lastHandledDropRef = useRef<{ x: number; y: number } | null>(null);

  const activePart = medicalState.parts[selectedPart];
  const stageMeta = STAGE_META[medicalState.stage];

  const bloodPct = useMemo(
    () => Math.min(100, Math.max(0, (medicalState.bloodVolumeL / 5.0) * 100)),
    [medicalState.bloodVolumeL],
  );

  const hitTestPointForCut = (x: number, y: number): BodyPartId | null => {
    const panelEl = panelRef.current;
    if (!panelEl) return null;

    const scannerRoot = panelEl.querySelector('[data-body-scanner-root]') as HTMLElement | null;
    if (scannerRoot) {
      const partOnBody = hitTestScannerLimb(
        scannerRoot.getBoundingClientRect(),
        x,
        y,
        medicalState,
      );
      if (partOnBody) return partOnBody;
    }

    const limbButtons = panelEl.querySelectorAll<HTMLButtonElement>('[data-body-part-btn]');
    for (const btn of limbButtons) {
      const r = btn.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        const partId = btn.dataset.bodyPartBtn as BodyPartId | undefined;
        if (partId && medicalState.parts[partId]?.limbLoss !== 'full') {
          return partId;
        }
      }
    }

    return null;
  };

  const isDraggingKnife =
    isOpen &&
    knifeEquipped &&
    Boolean(knifeDragState?.active) &&
    knifeDragState?.itemKind === 'faca';

  const knifeDragHoveredPart: BodyPartId | null = isDraggingKnife && knifeDragState
    ? hitTestPointForCut(knifeDragState.x, knifeDragState.y)
    : null;

  useEffect(() => {
    if (!isOpen) {
      setKnifeActionMenu(null);
    }
  }, [isOpen]);

  // Close knife menu on outside pointerdown
  useEffect(() => {
    if (!knifeActionMenu) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-knife-action-menu]')) return;
      setKnifeActionMenu(null);
    };
    window.addEventListener('pointerdown', onOutside);
    return () => window.removeEventListener('pointerdown', onOutside);
  }, [knifeActionMenu]);

  // Handle knife release over highlighted valid limb when knife is equipped
  useEffect(() => {
    const dropped = knifeDragState?.droppedAt;
    if (!dropped || !isOpen || !knifeEquipped || knifeDragState?.itemKind !== 'faca') return;
    if (
      lastHandledDropRef.current &&
      lastHandledDropRef.current.x === dropped.x &&
      lastHandledDropRef.current.y === dropped.y
    ) {
      return;
    }
    lastHandledDropRef.current = dropped;

    const targetPart = hitTestPointForCut(dropped.x, dropped.y);
    if (!targetPart || medicalState.parts[targetPart]?.limbLoss === 'full') return;

    const panelRect = panelRef.current?.getBoundingClientRect();
    const localX = panelRect ? Math.min(panelRect.width - 178, Math.max(12, dropped.x - panelRect.left)) : 120;
    const localY = panelRect ? Math.min(panelRect.height - 110, Math.max(48, dropped.y - panelRect.top)) : 120;

    setSelectedPart(targetPart);
    setKnifeActionMenu({
      part: targetPart,
      x: localX,
      y: localY,
      confirmArrancar: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [knifeDragState?.droppedAt, isOpen, knifeEquipped]);

  const handleCutOption = () => {
    if (!knifeActionMenu || !knifeEquipped) return;
    const didCut = onKnifeCutPart?.(knifeActionMenu.part) ?? false;
    setKnifeActionMenu(null);
    if (didCut) {
      setCutFlashId((k) => k + 1);
    }
  };

  const handleConfirmAmputate = () => {
    if (!knifeActionMenu || !knifeEquipped) return;
    const didAmp = onKnifeAmputatePart?.(knifeActionMenu.part) ?? false;
    setKnifeActionMenu(null);
    if (didAmp) {
      setCutFlashId((k) => k + 1);
    }
  };

  return (
    <aside
      ref={panelRef}
      data-testid="medical-body-panel"
      aria-hidden={!isOpen}
      className={`fixed top-14 left-6 bottom-16 z-30 w-[560px] max-w-[calc(100vw-3rem)] rounded-xl border border-[#7e7a6d]/38 shadow-[0_24px_60px_rgba(0,0,0,0.74)] text-[#dcd7c9] flex flex-col overflow-hidden select-none transition-all duration-200 ease-out origin-left ${
        isOpen
          ? 'opacity-100 scale-100 pointer-events-auto'
          : 'opacity-0 scale-95 pointer-events-none'
      }`}
      style={{
        backgroundColor: 'rgba(15, 17, 15, 0.92)',
        fontFamily: "'Courier New', ui-monospace, monospace",
      }}
    >
      {cutFlashId > 0 && (
        <div
          key={cutFlashId}
          aria-hidden="true"
          className="absolute inset-0 z-50 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 24% 48%, rgba(168, 38, 38, 0.52) 0%, rgba(120, 22, 22, 0.24) 55%, rgba(20, 12, 12, 0) 100%)',
            animation: `cutFlashFade ${CUT_FLASH_ANIMATION_MS}ms ease-out forwards`,
          }}
        />
      )}

      {/* Menu flutuante de escolha ao soltar a faca sobre um membro */}
      {knifeActionMenu && knifeEquipped && (
        <div
          data-knife-action-menu
          className="absolute z-50 w-[168px] rounded-md border border-[#8e514b]/75 bg-[#161313]/95 shadow-2xl p-1.5 flex flex-col gap-1 text-[11px]"
          style={{ left: knifeActionMenu.x, top: knifeActionMenu.y }}
        >
          <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[#d9c1bc] border-b border-white/10 truncate">
            {BODY_PART_LABELS[knifeActionMenu.part]}
          </div>

          {!knifeActionMenu.confirmArrancar ? (
            <>
              <button
                type="button"
                data-testid="knife-action-cortar"
                onClick={handleCutOption}
                className="w-full text-left px-2.5 py-1.5 rounded bg-[#2a1d1c] hover:bg-[#3a2624] text-[#ebe2df] border border-[#8a5853]/45 cursor-pointer font-semibold"
              >
                Cortar
              </button>
              <button
                type="button"
                data-testid="knife-action-arrancar"
                onClick={() =>
                  setKnifeActionMenu((prev) =>
                    prev ? { ...prev, confirmArrancar: true } : null,
                  )
                }
                className="w-full text-left px-2.5 py-1.5 rounded bg-[#3b1515] hover:bg-[#521d1d] text-[#f2dada] border border-[#a84545]/60 cursor-pointer font-bold"
              >
                Arrancar
              </button>
            </>
          ) : (
            <div className="flex flex-col gap-1 pt-0.5">
              <div className="px-1.5 py-0.5 text-[10px] font-bold text-[#e2b4b4] uppercase">
                Confirmar?
              </div>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  data-testid="knife-confirm-arrancar"
                  onClick={handleConfirmAmputate}
                  className="px-2 py-1.5 rounded bg-[#6b1d1d] hover:bg-[#872424] text-white font-bold text-[10.5px] cursor-pointer"
                >
                  Sim
                </button>
                <button
                  type="button"
                  data-testid="knife-cancel-arrancar"
                  onClick={() => setKnifeActionMenu(null)}
                  className="px-2 py-1.5 rounded bg-[#232622] hover:bg-[#313530] text-[#cfc9ba] text-[10.5px] cursor-pointer"
                >
                  Não
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Header */}
      <div className="px-4 py-2.5 border-b border-[#7e7a6d]/25 flex items-center justify-between gap-3 bg-[#191c18]/75">
        <div className="flex items-center gap-2.5">
          <span className="text-[11px] uppercase tracking-[0.16em] text-[#9b9687] font-bold">
            Prontuário Físico
          </span>
          <span className={`text-[11px] font-bold px-2 py-0.5 rounded border ${stageMeta.tone}`}>
            {stageMeta.label}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCurarCompleto}
            className="px-2.5 py-1 rounded text-[11px] font-semibold bg-[#22291f] hover:bg-[#2d3629] text-[#c1ccb0] border border-[#6e7d5d]/40 transition-colors cursor-pointer"
          >
            Estabilizar
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar painel médico e inventário"
            className="px-2 py-1 rounded text-[11px] text-[#9b9687] hover:text-[#e6e1d3] hover:bg-white/10 transition-colors cursor-pointer"
          >
            TAB
          </button>
        </div>
      </div>

      {/* Systemic Vitals Grid */}
      <div className="px-4 py-2.5 border-b border-[#7e7a6d]/20 grid grid-cols-4 gap-2 text-xs tabular-nums bg-black/30">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-[#8e897b]">Sangue</div>
          <div className={`font-bold ${medicalState.bloodVolumeL < 3.6 ? 'text-[#c96a6a]' : 'text-[#ded9cb]'}`}>
            {medicalState.bloodVolumeL.toFixed(2)}L
          </div>
          <div className="h-1 mt-1 rounded bg-white/10 overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${bloodPct < 68 ? 'bg-[#a63a3a]' : 'bg-[#8f4c4c]'}`}
              style={{ width: `${bloodPct}%` }}
            />
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-[#8e897b]">SpO₂ / PA</div>
          <div className={`font-bold ${medicalState.spo2 < 88 ? 'text-[#89abbd]' : 'text-[#ded9cb]'}`}>
            {medicalState.spo2}% · {medicalState.bloodPressureSys}/{medicalState.bloodPressureDia}
          </div>
          <div className="text-[10px] text-[#8e897b]">
            Perda {medicalState.bloodLossPerMin.toFixed(2)} L/m
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-[#8e897b]">Consciência</div>
          <div className={`font-bold ${medicalState.consciousness < 45 ? 'text-[#ccb078]' : 'text-[#ded9cb]'}`}>
            {medicalState.consciousness}%
          </div>
          <div className="text-[10px] text-[#8e897b]">
            Choque {medicalState.shock}%
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-[#8e897b]">Dor / Temp</div>
          <div className={`font-bold ${medicalState.pain > 65 ? 'text-[#c9966b]' : 'text-[#ded9cb]'}`}>
            {medicalState.pain} · {medicalState.temperatureC.toFixed(1)}°C
          </div>
          <div className="text-[10px] text-[#9eb58a]">
            Adrenalina {medicalState.adrenaline}%
          </div>
        </div>
      </div>

      {/* Main Split */}
      <div className="flex-1 min-h-0 grid grid-cols-[268px_1fr] divide-x divide-[#7e7a6d]/20">
        <div className="p-3 flex flex-col justify-between bg-gradient-to-b from-[#151814]/80 to-[#0e100e]/90">
          <BodyScannerCanvas
            isOpen={isOpen}
            skinCanvas={skinCanvas}
            isSlimArms={isSlimArms}
            medicalState={medicalState}
            selectedPart={selectedPart}
            knifeDragHoveredPart={knifeDragHoveredPart}
            onSelectPart={setSelectedPart}
          />

          <div className="grid grid-cols-2 gap-1.5 mt-2">
            {BODY_PART_ORDER.map((id) => {
              const part = medicalState.parts[id];
              const isSel = selectedPart === id;
              const isKnifeHover = knifeDragHoveredPart === id && part.limbLoss !== 'full';
              const isAlert =
                part.bleedAmount > 0 ||
                part.fracture !== 'none' ||
                part.dislocated ||
                part.infection > 0 ||
                part.internalBleedAmount > 0 ||
                part.lodgedBullets > 0 ||
                part.limbLoss !== 'none';
              return (
                <button
                  key={id}
                  type="button"
                  data-body-part-btn={id}
                  onClick={() => setSelectedPart(id)}
                  className={`px-1.5 py-1 rounded text-left text-[10.5px] border transition-colors cursor-pointer flex items-center justify-between gap-1 ${
                    isKnifeHover
                      ? 'bg-[#4f1e1e]/85 border-[#c45650]/85 text-[#f0dedc]'
                      : isSel
                        ? 'bg-[#2c3029] border-[#b4af9d]/60 text-[#ece7d8]'
                        : isAlert
                          ? 'bg-[#2a1717]/65 border-[#823a3a]/45 text-[#d8b8b8] hover:bg-[#351c1c]/75'
                          : 'bg-[#1a1d19]/65 border-[#6c695e]/25 text-[#b5b0a2] hover:bg-[#242822]'
                  }`}
                >
                  <span className="whitespace-nowrap">{BODY_PART_LABELS[id]}</span>
                  <span className="tabular-nums font-bold shrink-0">{part.health}%</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-3.5 flex flex-col min-h-0">
          <div className="flex items-center justify-between gap-2 border-b border-[#7e7a6d]/25 pb-2 mb-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-nowrap">
                <h3 className="text-sm font-bold text-[#eae5d7] whitespace-nowrap">{activePart.label}</h3>
                {activePart.limbLoss !== 'none' && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#361616] text-[#d9abab] border border-[#8c3d3d]/55 whitespace-nowrap shrink-0">
                    {activePart.limbLoss === 'full' ? 'Perdido' : 'Amp. Parcial'}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#9b9687] tabular-nums">
                Integridade {activePart.health}% · Dor {activePart.pain}
                {activePart.lodgedBullets > 0 ? ` · ${activePart.lodgedBullets} bala(s)` : ''}
              </p>
            </div>
            <div className="w-16 h-1.5 rounded bg-white/10 overflow-hidden">
              <div
                className={`h-full transition-all duration-200 ${
                  activePart.health < 35
                    ? 'bg-[#9e3e3e]'
                    : activePart.health < 70
                      ? 'bg-[#b38c4e]'
                      : 'bg-[#6f8f5c]'
                }`}
                style={{ width: `${activePart.health}%` }}
              />
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
            {activePart.conditions.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#736f64]">
                Sem lesões ativas nesta região.
              </div>
            ) : (
              activePart.conditions.map((cond) => {
                const aura = resolveConditionAura(cond);
                return (
                  <div
                    key={cond.id}
                    className={`relative overflow-hidden px-2.5 py-2 rounded border flex items-center gap-2.5 ${
                      cond.isPositive
                        ? 'bg-[#1b2419]/75 border-[#627a56]/40'
                        : 'bg-[#211918]/80 border-[#73423f]/42'
                    }`}
                  >
                    {aura && (
                      <div
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 top-0 pointer-events-none"
                        style={{
                          background: `linear-gradient(to top, ${aura.primary} 0%, ${aura.soft} 54%, rgba(0, 0, 0, 0) 100%)`,
                          animation: 'auraRiseSlow 3.4s ease-in-out infinite',
                        }}
                      />
                    )}
                    <ConditionIcon kind={cond.kind} className="w-7 h-7 shrink-0 relative z-10" />
                    <div className="min-w-0 flex-1 relative z-10">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#e6e1d4] truncate">
                          {cond.label}
                        </span>
                        <span className="text-[10px] tabular-nums text-[#a6a194] shrink-0">
                          {cond.duration > 0 ? `${Math.ceil(cond.remaining)}s` : `${Math.round(cond.intensity)}%`}
                        </span>
                      </div>
                      <div className="h-1 mt-1 rounded bg-black/45 overflow-hidden">
                        <div
                          className={`h-full ${cond.isPositive ? 'bg-[#739463]' : 'bg-[#a64b4b]'}`}
                          style={{ width: `${Math.min(100, Math.max(6, cond.intensity))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="pt-2.5 mt-2.5 border-t border-[#7e7a6d]/25 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={!activePart.needsBleedCare}
              onClick={() => onEstancarSangramento(activePart.id)}
              className="px-2.5 py-1.5 rounded text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed bg-[#331a1a]/80 hover:bg-[#422222] border-[#824444]/50 text-[#e0c1c1]"
            >
              Estancar Sangue
            </button>
            <button
              type="button"
              disabled={!activePart.needsBoneReset}
              onClick={() => onReposicionarOsso(activePart.id)}
              className="px-2.5 py-1.5 rounded text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed bg-[#302618]/80 hover:bg-[#3f3220] border-[#826842]/50 text-[#e0d0b4]"
            >
              Reposicionar Osso
            </button>
            <button
              type="button"
              disabled={!activePart.needsSplint}
              onClick={() => onColocarTala(activePart.id)}
              className="px-2.5 py-1.5 rounded text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed bg-[#1b272c]/80 hover:bg-[#233339] border-[#4d6f7c]/50 text-[#c2d4db]"
            >
              Colocar Tala
            </button>
            <button
              type="button"
              disabled={!activePart.needsWoundCare && activePart.health >= 99}
              onClick={() => onTratarFerimento(activePart.id)}
              className="px-2.5 py-1.5 rounded text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed bg-[#1d291e]/80 hover:bg-[#263628] border-[#587453]/50 text-[#c8dac3]"
            >
              Tratar Ferimento
            </button>
            {activePart.lodgedBullets > 0 && (
              <button
                type="button"
                onClick={() => onExtrairBala(activePart.id)}
                className="col-span-2 px-2.5 py-1.5 rounded text-[11px] font-bold border transition-colors cursor-pointer bg-[#382316]/85 hover:bg-[#492e1d] border-[#9c613b]/55 text-[#e6ccb8]"
              >
                Extrair Bala ({activePart.lodgedBullets})
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
