import { evaluateCrawlAndHands } from './crawlMath';

export type BodyPartId =
  | 'cabeca'
  | 'tronco'
  | 'bracoEsquerdo'
  | 'bracoDireito'
  | 'pernaEsquerda'
  | 'pernaDireita';

export const BODY_PART_ORDER: BodyPartId[] = [
  'cabeca',
  'tronco',
  'bracoEsquerdo',
  'bracoDireito',
  'pernaEsquerda',
  'pernaDireita',
];

export const BODY_PART_LABELS: Record<BodyPartId, string> = {
  cabeca: 'Cabeça',
  tronco: 'Tronco',
  bracoEsquerdo: 'Braço Esq.',
  bracoDireito: 'Braço Dir.',
  pernaEsquerda: 'Perna Esq.',
  pernaDireita: 'Perna Dir.',
};

export type LimbLossStage = 'none' | 'distal' | 'full';

export type ConditionKind =
  | 'hematoma'
  | 'corte_raso'
  | 'corte_profundo'
  | 'sangramento_leve'
  | 'sangramento_moderado'
  | 'sangramento_severo'
  | 'sangramento_catastrofico'
  | 'hemorragia_interna'
  | 'hemotorax'
  | 'fratura'
  | 'fratura_exposta'
  | 'fratura_cranio'
  | 'dano_cerebral'
  | 'morte_cerebral'
  | 'deslocamento'
  | 'concussao'
  | 'perda_auditiva_temporaria'
  | 'perda_auditiva_permanente'
  | 'bala_alojada'
  | 'membro_perdido'
  | 'infeccao'
  | 'queimadura'
  | 'confuso'
  | 'dor'
  | 'adrenalina'
  | 'choque'
  | 'hipoxemia'
  | 'tala'
  | 'regeneracao'
  | 'cego'
  | 'olhos_fechados'
  | 'com_sono'
  | 'dormindo'
  | 'situacao_miseravel'
  | 'raiva'
  | 'feliz';

export type PlayerHealthStage =
  | 'saudavel'
  | 'ferido'
  | 'debilitado'
  | 'critico'
  | 'inconsciente'
  | 'morto';

export type DamageSourceKind =
  | 'mina'
  | 'turret'
  | 'pulso'
  | 'sonar_lvl1'
  | 'sonar_lvl2'
  | 'sonar_lvl3'
  | 'sound_cannon'
  | 'queda'
  | 'impacto_ragdoll'
  | 'faca'
  | 'generico';

export interface ActiveCondition {
  id: string;
  kind: ConditionKind;
  part: BodyPartId | 'sistemico';
  label: string;
  severity: number; // 1 (mild) .. 10 (critical)
  intensity: number; // 0 .. 100
  duration: number; // total expected duration in seconds (0 = permanent/until treated)
  remaining: number; // remaining seconds (0 = permanent/until treated)
  isPositive: boolean;
  treated: boolean;
  naturalHealRate: number;
  worsenRate: number;
  createdAt: number;
}

export interface BodyPartState {
  id: BodyPartId;
  label: string;
  health: number; // 0 .. 100
  maxHealth: number;
  resistance: number;
  bleedAmount: number; // 0 .. 100
  internalBleedAmount: number; // 0 .. 100
  pain: number; // 0 .. 100
  fracture: 'none' | 'simple' | 'exposed';
  dislocated: boolean;
  splinted: boolean;
  burn: number; // 0 .. 100
  hematoma: number; // 0 .. 100
  shallowCut: number; // 0 .. 100
  deepCut: number; // 0 .. 100
  infection: number; // 0 .. 100
  concussion: number; // 0 .. 100 (head)
  earTrauma: 'none' | 'temp' | 'perm';
  limbLoss: LimbLossStage;
  lodgedBullets: number;
  conditions: ActiveCondition[];
}

export interface HudEffectItem {
  key: string; // grouped by condition kind
  kind: ConditionKind;
  label: string;
  description: string;
  partLabels: string[];
  stackCount: number;
  severity: number; // max severity 1..10
  intensity: number; // 0..100
  remainingRatio: number; // 0..1 (1 if persistent until treated)
  remainingSec: number;
  isPersistent: boolean;
  isPositive: boolean;
  isCritical: boolean;
  latestCreatedAt: number;
}

export interface BodyPartVisualSummary {
  id: BodyPartId;
  label: string;
  health: number;
  bleedAmount: number;
  internalBleedAmount: number;
  pain: number;
  fracture: 'none' | 'simple' | 'exposed';
  dislocated: boolean;
  splinted: boolean;
  burn: number;
  hematoma: number;
  deepCut: number;
  infection: number;
  concussion: number;
  earTrauma: 'none' | 'temp' | 'perm';
  limbLoss: LimbLossStage;
  lodgedBullets: number;
  conditions: ActiveCondition[];
  needsBleedCare: boolean;
  needsBoneReset: boolean;
  needsSplint: boolean;
  needsBulletExtraction: boolean;
  needsWoundCare: boolean;
}

export interface MedicalHudState {
  stage: PlayerHealthStage;
  bloodVolumeL: number; // 0 .. 7.5 (ideal 5.0)
  bloodLossPerMin: number;
  bloodPressureSys: number;
  bloodPressureDia: number;
  spo2: number; // 0 .. 100
  consciousness: number; // 0 .. 100
  shock: number; // 0 .. 100
  pain: number; // 0 .. 120
  adrenaline: number; // 0 .. 100
  temperatureC: number;
  hemothorax: number; // 0 .. 100
  brainDamage: number; // 0 .. 100
  brainDead: boolean;
  resistenciaGeral: number;
  isCriticalHeadOrTrunk: boolean;
  canStandUpMedically: boolean;
  effects: HudEffectItem[];
  parts: Record<BodyPartId, BodyPartVisualSummary>;
  revision: number;
}

export interface PartGoreVisual {
  bruise: number; // 0..1
  cut: number; // 0..1
  bleed: number; // 0..1
  burn: number; // 0..1
  exposedBone: boolean;
  splinted: boolean;
  limbLoss: LimbLossStage;
}

export interface MedicalAnimationParams {
  limpIntensity: number; // 0 .. 1
  limpSide: -1 | 0 | 1; // -1 left, 1 right
  injuredRightArm: number; // 0 .. 1
  injuredLeftArm: number; // 0 .. 1
  trunkHunch: number; // 0 .. 1
  breathRate: number; // Hz-ish angular frequency
  breathDepth: number; // 0 .. 1
  painFlinch: number; // 0 .. 1
  speedMultiplier: number; // 0.10 .. 1.0
  canJump: boolean;
  isCrawling: boolean;
  canHoldWeaponFirmly: boolean;
  canHoldLeftHand: boolean;
  canHoldRightHand: boolean;
  shouldStumble: boolean;
  cameraTremor: number; // 0 .. 1
  dizzyAmount: number; // 0 .. 1
  blurAmount: number; // 0 .. 1
  darknessVignette: number; // 0 .. 1
  redFlashVignette: number; // 0 .. 1
  blindnessAmount: number; // 0 .. 1
  eyelidCloseAmount: number; // 0 .. 1
  sadnessAmount: number; // 0 .. 1
  rageAmount: number; // 0 .. 1
  totalBleedRatio: number; // 0 .. 1
  overallDamageRatio: number; // 0 .. 1
  heartbeatBpm: number; // 65 .. 168
  breathingEffort: number; // 0 .. 1
  earMuffle: number; // 0 .. 1
  tinnitusLevel: number; // 0 .. 1
  headPain: number; // 0 .. 100
  perceivedPain: number; // 0 .. 125
  earTrauma: 'none' | 'temp' | 'perm';
  partVisuals: Record<BodyPartId, PartGoreVisual>;
}

export interface HitReport {
  part: BodyPartId;
  absorbedDamage: number;
  triggeredAdrenaline: boolean;
  newConditions: ConditionKind[];
  flinchStrength: number;
}

export interface SeveredEvent {
  part: BodyPartId;
  level: 'distal' | 'full';
  fromKnife?: boolean;
}

const CONDITION_LABELS: Record<ConditionKind, string> = {
  hematoma: 'Hematoma',
  corte_raso: 'Corte Raso',
  corte_profundo: 'Corte Profundo',
  sangramento_leve: 'Sangramento Leve',
  sangramento_moderado: 'Sangramento Moderado',
  sangramento_severo: 'Sangramento Severo',
  sangramento_catastrofico: 'Sangramento Catastrófico',
  hemorragia_interna: 'Hemorragia Interna',
  hemotorax: 'Hemotórax',
  fratura: 'Osso Quebrado',
  fratura_exposta: 'Fratura Exposta',
  fratura_cranio: 'Fratura no Crânio',
  dano_cerebral: 'Dano Cerebral',
  morte_cerebral: 'Morte Cerebral',
  deslocamento: 'Osso Deslocado',
  concussao: 'Concussão',
  perda_auditiva_temporaria: 'Perda Auditiva Temp.',
  perda_auditiva_permanente: 'Perda Auditiva Perm.',
  bala_alojada: 'Bala Alojada',
  membro_perdido: 'Membro Perdido',
  infeccao: 'Infecção',
  queimadura: 'Queimadura',
  confuso: 'Confuso',
  dor: 'Dor Aguda',
  adrenalina: 'Adrenalina',
  choque: 'Choque',
  hipoxemia: 'Hipoxemia',
  tala: 'Tala Imobilizadora',
  regeneracao: 'Estabilização',
  cego: 'Cegueira',
  olhos_fechados: 'Olhos Fechados',
  com_sono: 'Com Sono',
  dormindo: 'Dormindo',
  situacao_miseravel: 'Situação Miserável',
  raiva: 'Raiva',
  feliz: 'Feliz',
};

const CONDITION_DESCRIPTIONS: Record<ConditionKind, string> = {
  hematoma: 'Contusão sob a pele causando dor leve e inchaço.',
  corte_raso: 'Ferimento superficial sangrando pouco e cicatrizando sozinho.',
  corte_profundo: 'Laceração aberta com sangramento contínuo; precisa de cuidado.',
  sangramento_leve: 'Pequena perda de sangue que coagula aos poucos.',
  sangramento_moderado: 'Perda de sangue constante; estanque antes que piore.',
  sangramento_severo: 'Hemorragia grave derrubando pressão e oxigênio.',
  sangramento_catastrofico: 'Sangramento arterial crítico! Risco imediato de choque.',
  hemorragia_interna: 'Sangramento interno oculto comprimindo órgãos vitais.',
  hemotorax: 'Acúmulo de sangue no tórax dificultando a respiração.',
  fratura: 'Osso quebrado limitando movimento e causando dor forte.',
  fratura_exposta: 'Osso rompendo a pele com sangramento e risco de infecção.',
  fratura_cranio: 'Fissura óssea crítica no crânio/pescoço pressionando o cérebro.',
  dano_cerebral: 'Lesão neurológica grave causando desorientação e risco vital.',
  morte_cerebral: 'Falência neurológica irreversível e parada vital.',
  deslocamento: 'Articulação fora do lugar; precisa reposicionar o osso.',
  concussao: 'Trauma na cabeça causando tontura e visão turva.',
  perda_auditiva_temporaria: 'Zumbido intenso como alerta após onda sonora; proteja-se.',
  perda_auditiva_permanente: 'Dano severo no ouvido interno; audição reduzida.',
  bala_alojada: 'Projétil pesado preso no tecido; extraia no painel médico.',
  membro_perdido: 'Amputação traumática irreversível com hemorragia arterial severa.',
  infeccao: 'Ferida contaminada gerando febre e perda lenta de vida.',
  queimadura: 'Tecido queimado ardendo com dor contínua.',
  confuso: 'Desorientação sensorial afetando equilíbrio e mira.',
  dor: 'Dor intensa provocando tremores e reflexos de recuo.',
  adrenalina: 'Descarga de adrenalina reduzindo a dor percebida.',
  choque: 'Queda brusca de pressão; pode causar desmaio.',
  hipoxemia: 'Baixo oxigênio no sangue deixando a visão escurecida.',
  tala: 'Membro imobilizado com tala para consolidar a fratura.',
  regeneracao: 'Ferimentos tratados recuperando integridade gradualmente.',
  cego: 'Trauma ocular ou falta de sangue bloqueando sua visão.',
  olhos_fechados: 'Dor aguda ou clarão forçando suas pálpebras a fecharem.',
  com_sono: 'Fadiga pesada e exaustão diminuindo seus reflexos.',
  dormindo: 'Consciência apagada; aguardando estabilização para acordar.',
  situacao_miseravel: 'Estado irreversível e angustiante sem volta para cura completa.',
  raiva: 'Fúria de sobrevivência elevando pulso e tolerância à dor.',
  feliz: 'Alívio físico e estabilidade acelerando sua recuperação.',
};

const CONDITION_BASE_SEVERITY: Record<ConditionKind, number> = {
  feliz: 1,
  regeneracao: 1,
  tala: 1,
  adrenalina: 2,
  hematoma: 2,
  corte_raso: 2,
  raiva: 3,
  olhos_fechados: 4,
  confuso: 4,
  perda_auditiva_temporaria: 5,
  sangramento_leve: 4,
  com_sono: 5,
  dor: 5,
  queimadura: 5,
  corte_profundo: 6,
  deslocamento: 6,
  sangramento_moderado: 6,
  bala_alojada: 7,
  concussao: 7,
  fratura: 7,
  infeccao: 7,
  cego: 8,
  perda_auditiva_permanente: 8,
  hemotorax: 8,
  hipoxemia: 8,
  situacao_miseravel: 8,
  dormindo: 9,
  choque: 9,
  fratura_exposta: 9,
  fratura_cranio: 9,
  dano_cerebral: 9,
  hemorragia_interna: 9,
  sangramento_severo: 9,
  membro_perdido: 10,
  sangramento_catastrofico: 10,
  morte_cerebral: 10,
};

export interface IrrecoverableCheckInput {
  stage: PlayerHealthStage;
  bloodVolumeL: number;
  spo2: number;
  earTrauma: 'none' | 'temp' | 'perm';
  brainDamage: number;
  brainDead: boolean;
  hasPermanentLimbLoss: boolean;
  perceivedPain: number;
}

/**
 * "Situação Miserável" only triggers when the player is deeply distressed/sad
 * AND has suffered irreversible damage ("não tem volta pra me curar").
 */
export function isPlayerIrrecoverable(input: IrrecoverableCheckInput): boolean {
  const hasIrreversibleDamage =
    input.hasPermanentLimbLoss ||
    input.earTrauma === 'perm' ||
    input.brainDamage >= 60 ||
    input.brainDead ||
    (input.bloodVolumeL <= 1.95 && input.spo2 < 52);

  if (!hasIrreversibleDamage) return false;

  const isVerySad =
    input.perceivedPain >= 38 ||
    input.stage === 'debilitado' ||
    input.stage === 'critico' ||
    input.stage === 'inconsciente' ||
    input.stage === 'morto' ||
    input.hasPermanentLimbLoss ||
    input.brainDamage >= 60 ||
    input.brainDead;

  return isVerySad;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class MedicalSystem {
  private resistenciaGeral = 1.2; // Balanced tough endurance (player absorbs blows well)
  private parts: Record<BodyPartId, BodyPartState>;

  private bloodVolumeL = 5.0; // Ideal 5.0 L, range 0 .. 7.5 L
  private bloodLossPerMin = 0;
  private bloodPressureSys = 120;
  private bloodPressureDia = 80;
  private spo2 = 99;
  private consciousness = 100;
  private shock = 0; // Recovers 10 / sec; > 10 triggers ragdoll collapse
  private adrenaline = 0;
  private adrenalineTimer = 0;
  private temperatureC = 36.7;
  private hemothorax = 0;
  private perceivedPain = 0;
  private stage: PlayerHealthStage = 'saudavel';

  private elapsed = 0;
  private condCounter = 1;
  private flinchImpulse = 0;
  private redFlash = 0;
  private stumbleCooldown = 0;
  private stumblePending = false;
  private lowSpo2Timer = 0;
  private lowConsciousnessTimer = 0;
  private brainTraumaAccum = 0;
  private brainDead = false;
  private sonarLvl1Hits = 0;
  private pendingSeveredEvents: SeveredEvent[] = [];
  private blindnessTimer = 0;
  private blindnessIntensity = 0;
  private eyesClosedTimer = 0;
  private eyesClosedIntensity = 0;
  private rageTimer = 0;
  private rageIntensity = 0;
  private happyTimer = 0;
  private happyIntensity = 0;

  private hudSubscribers = new Set<(state: MedicalHudState) => void>();
  private hudRevision = 0;
  private lastHudSignature = '';
  private hudCheckTimer = 0;

  constructor(resistenciaGeral = 1.2) {
    this.resistenciaGeral = resistenciaGeral;
    this.parts = this.createFreshParts();
  }

  private createPart(id: BodyPartId, resistance: number): BodyPartState {
    return {
      id,
      label: BODY_PART_LABELS[id],
      health: 100,
      maxHealth: 100,
      resistance,
      bleedAmount: 0,
      internalBleedAmount: 0,
      pain: 0,
      fracture: 'none',
      dislocated: false,
      splinted: false,
      burn: 0,
      hematoma: 0,
      shallowCut: 0,
      deepCut: 0,
      infection: 0,
      concussion: 0,
      earTrauma: 'none',
      limbLoss: 'none',
      lodgedBullets: 0,
      conditions: [],
    };
  }

  private createFreshParts(): Record<BodyPartId, BodyPartState> {
    return {
      cabeca: this.createPart('cabeca', 0.96),
      tronco: this.createPart('tronco', 1.18),
      bracoEsquerdo: this.createPart('bracoEsquerdo', 1.05),
      bracoDireito: this.createPart('bracoDireito', 1.05),
      pernaEsquerda: this.createPart('pernaEsquerda', 1.1),
      pernaDireita: this.createPart('pernaDireita', 1.1),
    };
  }

  public setResistenciaGeral(val: number): void {
    this.resistenciaGeral = clamp(val, 0.5, 3.0);
    this.emitHudIfChanged(true);
  }

  public getResistenciaGeral(): number {
    return this.resistenciaGeral;
  }

  public subscribeHUD(cb: (state: MedicalHudState) => void): () => void {
    this.hudSubscribers.add(cb);
    cb(this.buildHudState());
    return () => {
      this.hudSubscribers.delete(cb);
    };
  }

  public resetAll(): void {
    this.parts = this.createFreshParts();
    this.bloodVolumeL = 5.0;
    this.bloodLossPerMin = 0;
    this.bloodPressureSys = 120;
    this.bloodPressureDia = 80;
    this.spo2 = 99;
    this.consciousness = 100;
    this.shock = 0;
    this.adrenaline = 0;
    this.adrenalineTimer = 0;
    this.temperatureC = 36.7;
    this.hemothorax = 0;
    this.perceivedPain = 0;
    this.stage = 'saudavel';
    this.flinchImpulse = 0;
    this.redFlash = 0;
    this.stumbleCooldown = 0;
    this.stumblePending = false;
    this.lowSpo2Timer = 0;
    this.lowConsciousnessTimer = 0;
    this.brainTraumaAccum = 0;
    this.brainDead = false;
    this.sonarLvl1Hits = 0;
    this.pendingSeveredEvents.length = 0;
    this.blindnessTimer = 0;
    this.blindnessIntensity = 0;
    this.eyesClosedTimer = 0;
    this.eyesClosedIntensity = 0;
    this.rageTimer = 0;
    this.rageIntensity = 0;
    this.happyTimer = 0;
    this.happyIntensity = 0;
    this.emitHudIfChanged(true);
  }

  private addOrBoostCondition(
    part: BodyPartState,
    kind: ConditionKind,
    intensity: number,
    duration: number,
    options?: { naturalHealRate?: number; worsenRate?: number },
  ): ActiveCondition | null {
    const existing = part.conditions.find((c) => c.kind === kind);
    if (existing) {
      existing.intensity = clamp(Math.max(existing.intensity, intensity), 1, 100);
      if (duration > 0) {
        existing.duration = Math.max(existing.duration, duration);
        existing.remaining = Math.max(existing.remaining, duration);
      }
      existing.treated = false;
      existing.createdAt = this.elapsed;
      return existing;
    }

    const cond: ActiveCondition = {
      id: `cond_${this.condCounter++}`,
      kind,
      part: part.id,
      label: CONDITION_LABELS[kind],
      severity: CONDITION_BASE_SEVERITY[kind],
      intensity: clamp(intensity, 1, 100),
      duration,
      remaining: duration,
      isPositive:
        kind === 'adrenalina' ||
        kind === 'tala' ||
        kind === 'regeneracao' ||
        kind === 'feliz',
      treated: false,
      naturalHealRate: options?.naturalHealRate ?? 0,
      worsenRate: options?.worsenRate ?? 0,
      createdAt: this.elapsed,
    };
    part.conditions.push(cond);
    return cond;
  }

  private removeConditionKind(part: BodyPartState, kind: ConditionKind): boolean {
    const idx = part.conditions.findIndex((c) => c.kind === kind);
    if (idx !== -1) {
      part.conditions.splice(idx, 1);
      return true;
    }
    return false;
  }

  private syncBleedCondition(part: BodyPartState): void {
    this.removeConditionKind(part, 'sangramento_leve');
    this.removeConditionKind(part, 'sangramento_moderado');
    this.removeConditionKind(part, 'sangramento_severo');
    this.removeConditionKind(part, 'sangramento_catastrofico');

    if (part.bleedAmount < 2) {
      part.bleedAmount = 0;
      return;
    }
    let kind: ConditionKind = 'sangramento_leve';
    if (part.bleedAmount >= 74) kind = 'sangramento_catastrofico';
    else if (part.bleedAmount >= 46) kind = 'sangramento_severo';
    else if (part.bleedAmount >= 20) kind = 'sangramento_moderado';

    this.addOrBoostCondition(part, kind, part.bleedAmount, 0);
  }

  public applyHitToPart(
    partId: BodyPartId,
    rawImpact: number,
    source: DamageSourceKind,
    options?: {
      sharp?: number; // 0..1 cut probability multiplier
      heat?: number; // 0..1 burn intensity
      blunt?: number; // 0..1 fracture/bruise bias
      concussive?: number; // 0..1 head/inner-ear trauma bias
    },
  ): HitReport {
    const report: HitReport = {
      part: partId,
      absorbedDamage: 0,
      triggeredAdrenaline: false,
      newConditions: [],
      flinchStrength: 0,
    };
    if (this.stage === 'morto' || rawImpact <= 0.4) return report;

    const part = this.parts[partId];
    const sharp = options?.sharp ?? 0.25;
    const heat = options?.heat ?? 0;
    const blunt = options?.blunt ?? 0.7;
    const concussive = options?.concussive ?? 0.2;

    // 1. Absorption: muscle, skin, and current adrenaline cushion light/medium blows
    const adrenalineShield = 1 + (this.adrenaline / 100) * 0.22;
    const effectiveRes = part.resistance * this.resistenciaGeral * adrenalineShield;
    const flatSkinShield = 2.6 * this.resistenciaGeral;
    const reduced = Math.max(0, rawImpact - flatSkinShield) / effectiveRes;
    const absorbed = clamp(reduced * 0.88, 0, 52);

    report.absorbedDamage = absorbed;
    if (absorbed <= 0.35 && heat <= 0.1) {
      return report;
    }

    // Apply part health loss gently (single hit never deletes a whole limb instantly unless extreme direct blast)
    part.health = clamp(part.health - absorbed * 0.78, 0, part.maxHealth);
    if (partId === 'cabeca') {
      this.brainTraumaAccum = clamp(this.brainTraumaAccum + absorbed * (0.45 + concussive * 0.55), 0, 100);
    }

    this.redFlash = clamp(this.redFlash + absorbed / 48, 0, 1);
    const flinch = clamp(absorbed / 36, 0.12, 1.0);
    this.flinchImpulse = Math.max(this.flinchImpulse, flinch);
    report.flinchStrength = flinch;

    // 2. Pain & Adrenaline burst
    const painAdded = absorbed * (partId === 'cabeca' || partId === 'tronco' ? 1.05 : 0.92);
    part.pain = clamp(part.pain + painAdded, 0, 100);

    if (absorbed >= 12 || rawImpact >= 22) {
      const adrGain = clamp(18 + absorbed * 1.4, 18, 65);
      this.adrenaline = clamp(Math.max(this.adrenaline, this.adrenaline + adrGain * 0.55), 0, 100);
      this.adrenalineTimer = Math.max(this.adrenalineTimer, 7.5 + absorbed * 0.2);
      report.triggeredAdrenaline = true;
    }

    // 3. Mild-to-medium outcome below severe threshold -> bruise/hematoma or shallow self-sealing scratch
    const hematomaGain = absorbed * (0.5 + blunt * 0.65);
    if (hematomaGain >= 3.5) {
      const prevH = part.hematoma;
      part.hematoma = clamp(part.hematoma + hematomaGain, 0, 100);
      this.addOrBoostCondition(part, 'hematoma', part.hematoma, 26 + part.hematoma * 0.35, {
        naturalHealRate: 2.2,
      });
      if (prevH < 2) report.newConditions.push('hematoma');
    }

    if (sharp > 0.25 && absorbed >= 4 && absorbed < 17) {
      if (Math.random() < 0.45 * sharp) {
        part.shallowCut = clamp(part.shallowCut + absorbed * 1.6, 8, 65);
        this.addOrBoostCondition(part, 'corte_raso', part.shallowCut, 22, { naturalHealRate: 3.0 });
        part.bleedAmount = clamp(part.bleedAmount + 4 + absorbed * 0.35, 0, 100);
        this.syncBleedCondition(part);
        report.newConditions.push('corte_raso');
      }
    }

    // 4. Severe injury thresholds & probabilities (NEVER 100% on medium blows)
    // Deep Cut & Heavy Bleeding
    if (absorbed >= 16 && sharp > 0.25) {
      const cutChance = clamp(((absorbed - 14) / 30) * sharp, 0, 0.72);
      if (Math.random() < cutChance) {
        part.deepCut = clamp(part.deepCut + 20 + absorbed * 0.9, 15, 100);
        this.addOrBoostCondition(part, 'corte_profundo', part.deepCut, 0, { naturalHealRate: 0.15 });
        const bleedAdd = 14 + absorbed * 0.95;
        part.bleedAmount = clamp(part.bleedAmount + bleedAdd, 0, 100);
        this.syncBleedCondition(part);
        report.newConditions.push('corte_profundo');
      }
    }

    // Fracture / Exposed Fracture (limbs & trunk ribs)
    if (absorbed >= 19 && partId !== 'cabeca') {
      const fracThreshold = source === 'queda' || source === 'impacto_ragdoll' ? 18 : 22;
      if (absorbed >= fracThreshold && part.fracture === 'none') {
        const fracChance = clamp(((absorbed - fracThreshold + 4) / 28) * (0.45 + blunt * 0.55), 0, 0.68);
        if (Math.random() < fracChance) {
          const isExposed = absorbed >= 32 && Math.random() < 0.26;
          part.fracture = isExposed ? 'exposed' : 'simple';
          part.splinted = false;
          if (isExposed) {
            this.addOrBoostCondition(part, 'fratura_exposta', 75, 0);
            part.bleedAmount = clamp(part.bleedAmount + 24, 0, 100);
            this.syncBleedCondition(part);
            report.newConditions.push('fratura_exposta');
          } else {
            this.addOrBoostCondition(part, 'fratura', 58, 0);
            report.newConditions.push('fratura');
          }
          part.pain = clamp(part.pain + 22, 0, 100);
          this.shock = clamp(this.shock + (isExposed ? 14 : 9), 0, 100);
        }
      }
    }

    // Joint Dislocation (arms & legs)
    if (
      absorbed >= 15 &&
      (partId === 'bracoEsquerdo' ||
        partId === 'bracoDireito' ||
        partId === 'pernaEsquerda' ||
        partId === 'pernaDireita') &&
      !part.dislocated
    ) {
      const dislChance = clamp(((absorbed - 13) / 34) * (0.4 + blunt * 0.5), 0, 0.55);
      if (Math.random() < dislChance) {
        part.dislocated = true;
        this.addOrBoostCondition(part, 'deslocamento', 62, 0);
        part.pain = clamp(part.pain + 16, 0, 100);
        report.newConditions.push('deslocamento');
      }
    }

    // Internal Bleeding (trunk & head)
    if ((partId === 'tronco' || partId === 'cabeca') && absorbed >= 21) {
      const intChance = clamp(((absorbed - 19) / 30) * (0.45 + blunt * 0.5), 0, 0.65);
      if (Math.random() < intChance) {
        part.internalBleedAmount = clamp(part.internalBleedAmount + 6 + absorbed * 0.48, 0, 100);
        this.addOrBoostCondition(part, 'hemorragia_interna', part.internalBleedAmount, 0, {
          naturalHealRate: 0.25,
        });
        report.newConditions.push('hemorragia_interna');
      }
    }

    // Head Concussion, Skull Fracture, Brain Damage & Confusion
    if (partId === 'cabeca' && (absorbed >= 12 || concussive >= 0.45)) {
      const concChance = clamp(((absorbed - 10) / 26) * (0.35 + concussive * 0.65), 0, 0.78);
      if (Math.random() < concChance) {
        part.concussion = clamp(part.concussion + 22 + absorbed * 1.1, 20, 100);
        this.addOrBoostCondition(part, 'concussao', part.concussion, 14 + part.concussion * 0.16, {
          naturalHealRate: 2.2,
        });
        this.addOrBoostCondition(part, 'confuso', Math.min(90, part.concussion * 0.85), 9, {
          naturalHealRate: 3.5,
        });
        report.newConditions.push('concussao');
      }
      if (absorbed >= 26 && part.fracture === 'none' && Math.random() < clamp((absorbed - 22) / 22, 0.2, 0.72)) {
        part.fracture = absorbed >= 38 ? 'exposed' : 'simple';
        part.splinted = false;
        this.addOrBoostCondition(part, 'fratura_cranio', 82, 0);
        this.brainTraumaAccum = clamp(this.brainTraumaAccum + 24, 0, 100);
        report.newConditions.push('fratura_cranio');
      }
      if (this.brainTraumaAccum >= 52) {
        this.addOrBoostCondition(part, 'dano_cerebral', this.brainTraumaAccum, 0);
        report.newConditions.push('dano_cerebral');
      }
    }

    // Catastrophic / mangled limb dismemberment on massive direct trauma
    if (
      part.limbLoss !== 'full' &&
      (source === 'mina' || source === 'turret') &&
      partId !== 'cabeca' &&
      partId !== 'tronco' &&
      absorbed >= 31 &&
      part.health <= 18
    ) {
      const severLevel: 'distal' | 'full' = absorbed >= 42 || part.limbLoss === 'distal' ? 'full' : 'distal';
      if (this.severPart(partId, severLevel)) {
        report.newConditions.push('membro_perdido');
      }
    } else if (
      part.limbLoss === 'none' &&
      (partId === 'cabeca' || partId === 'tronco') &&
      source === 'mina' &&
      absorbed >= 46 &&
      part.health <= 0
    ) {
      this.severPart(partId, 'full');
      report.newConditions.push('membro_perdido');
    }

    // Burns (explosions / Mina / Turret)
    if (heat > 0.15 && absorbed >= 6) {
      const burnAmt = clamp(absorbed * heat * 1.4, 8, 85);
      const prevBurn = part.burn;
      part.burn = clamp(part.burn + burnAmt, 0, 100);
      this.addOrBoostCondition(part, 'queimadura', part.burn, 18 + part.burn * 0.25, {
        naturalHealRate: 1.4,
      });
      if (prevBurn < 2) report.newConditions.push('queimadura');
    }

    // Mild shock contribution (scaled by adrenaline buffer)
    const shockGain = Math.max(0, absorbed - 10) * (0.42 - (this.adrenaline / 100) * 0.18);
    if (shockGain > 0) {
      this.shock = clamp(this.shock + shockGain, 0, 100);
    }

    // Sensory & emotional triggers: closed eyes wince, temporary blindness, rage burst
    if (absorbed >= 16 || painAdded >= 14) {
      this.eyesClosedTimer = Math.max(this.eyesClosedTimer, 2.8 + Math.min(2.6, absorbed * 0.08));
      this.eyesClosedIntensity = Math.max(this.eyesClosedIntensity, clamp(45 + absorbed * 1.4, 45, 95));
      this.happyTimer = 0;
      this.happyIntensity = 0;
    }

    if (partId === 'cabeca' && (absorbed >= 17 || heat > 0.3)) {
      const blindChance = clamp((absorbed - 12) / 28 + heat * 0.35, 0, 0.72);
      if (Math.random() < blindChance) {
        this.blindnessTimer = Math.max(this.blindnessTimer, 5.5 + absorbed * 0.16);
        this.blindnessIntensity = Math.max(this.blindnessIntensity, clamp(55 + absorbed * 1.1, 55, 96));
        report.newConditions.push('cego');
      }
    }

    if (absorbed >= 14 && (source === 'turret' || source === 'mina' || source === 'pulso' || Math.random() < 0.45)) {
      this.rageTimer = Math.max(this.rageTimer, 7.5);
      this.rageIntensity = clamp(Math.max(this.rageIntensity, 42 + absorbed * 1.25), 0, 100);
    }

    this.recomputeSystemVitals(0);
    this.emitHudIfChanged(true);
    return report;
  }

  public applySonarTrauma(level: 1 | 2 | 3, transmission: number): {
    tempHearingLoss: boolean;
    permHearingLoss: boolean;
    confused: boolean;
    concussion: boolean;
    forceCollapse: boolean;
  } {
    const out = {
      tempHearingLoss: false,
      permHearingLoss: false,
      confused: false,
      concussion: false,
      forceCollapse: false,
    };
    if (this.stage === 'morto' || transmission <= 0.12) return out;

    const head = this.parts.cabeca;
    const t = clamp(transmission, 0.1, 1.0);

    if (level === 1) {
      // Level 1 (zona mais perigosa/próxima): trauma auditivo severo, concussão, risco de perda de braço e explosão da cabeça após múltiplos disparos
      this.sonarLvl1Hits += 1;
      this.applyHitToPart('cabeca', 28 * t, 'sonar_lvl1', { blunt: 0.45, sharp: 0.1, concussive: 1.0 });
      this.applyHitToPart('bracoDireito', 22 * t, 'sonar_lvl1', { blunt: 0.65, concussive: 0.7 });
      this.applyHitToPart('bracoEsquerdo', 20 * t, 'sonar_lvl1', { blunt: 0.65, concussive: 0.7 });
      if (t > 0.68 && Math.random() < 0.38 * t) {
        head.earTrauma = 'perm';
        this.removeConditionKind(head, 'perda_auditiva_temporaria');
        this.addOrBoostCondition(head, 'perda_auditiva_permanente', 85 * t, 0);
        out.permHearingLoss = true;
      } else {
        if (head.earTrauma !== 'perm') head.earTrauma = 'temp';
        this.addOrBoostCondition(head, 'perda_auditiva_temporaria', 78 * t, 18 * t, { naturalHealRate: 2.0 });
        out.tempHearingLoss = true;
      }
      head.concussion = clamp(head.concussion + 46 * t, 25, 92);
      this.addOrBoostCondition(head, 'concussao', head.concussion, 14 * t, { naturalHealRate: 2.4 });
      this.addOrBoostCondition(head, 'confuso', 76 * t, 8.5 * t, { naturalHealRate: 3.5 });
      out.concussion = true;
      out.confused = true;
      if (t > 0.35) {
        this.shock = clamp(this.shock + 15 * t, 0, 100);
        out.forceCollapse = true;
      }
      // Amputação progressiva de braço e explosão da cabeça por múltiplos tiros na zona mais perigosa
      if (this.sonarLvl1Hits >= 2 && t > 0.5) {
        const armTarget = this.parts.bracoDireito.limbLoss === 'full' ? 'bracoEsquerdo' : 'bracoDireito';
        const armLvl = this.parts[armTarget].limbLoss === 'distal' || this.sonarLvl1Hits >= 3 ? 'full' : 'distal';
        this.severPart(armTarget, armLvl);
      }
      if ((this.sonarLvl1Hits >= 3 || (this.sonarLvl1Hits >= 2 && head.health <= 32)) && t > 0.45) {
        this.severPart('cabeca', 'full');
      }
    } else if (level === 2) {
      // Level 2: Tinnitus, dizziness, confusion
      this.applyHitToPart('cabeca', 10 * t, 'sonar_lvl2', { blunt: 0.2, sharp: 0, concussive: 0.65 });
      if (head.earTrauma === 'none') {
        head.earTrauma = 'temp';
      }
      this.addOrBoostCondition(head, 'perda_auditiva_temporaria', 52 * t, 11 * t, { naturalHealRate: 2.8 });
      this.addOrBoostCondition(head, 'confuso', 58 * t, 6.5 * t, { naturalHealRate: 4.5 });
      out.tempHearingLoss = true;
      out.confused = true;
    } else {
      // Level 3: Vibration ragdoll collapse with zero/minimal injury
      this.addOrBoostCondition(head, 'confuso', 32 * t, 4.2 * t, { naturalHealRate: 6.0 });
      out.confused = true;
      if (t > 0.3) {
        this.shock = clamp(this.shock + 12 * t, 0, 100);
        out.forceCollapse = true;
      }
    }

    this.recomputeSystemVitals(0);
    this.emitHudIfChanged(true);
    return out;
  }

  public applyExplosionArea(
    source: 'mina' | 'turret' | 'soundCannon',
    falloff: number,
  ): HitReport[] {
    const reports: HitReport[] = [];
    if (falloff <= 0.05) return reports;

    if (source === 'soundCannon') {
      // Sound Cannon destruction explosion -> far stronger & wider than Mina
      const trunkDmg = 62 * falloff;
      const limbDmg = 56 * falloff;
      const headDmg = 48 * falloff;

      reports.push(
        this.applyHitToPart('tronco', trunkDmg, 'sound_cannon', { sharp: 0.72, heat: 0.75, blunt: 0.95, concussive: 0.8 }),
        this.applyHitToPart('pernaEsquerda', limbDmg, 'sound_cannon', { sharp: 0.7, heat: 0.7, blunt: 0.9 }),
        this.applyHitToPart('pernaDireita', limbDmg, 'sound_cannon', { sharp: 0.7, heat: 0.7, blunt: 0.9 }),
        this.applyHitToPart('bracoEsquerdo', limbDmg, 'sound_cannon', { sharp: 0.65, heat: 0.65, blunt: 0.85 }),
        this.applyHitToPart('bracoDireito', limbDmg, 'sound_cannon', { sharp: 0.65, heat: 0.65, blunt: 0.85 }),
        this.applyHitToPart('cabeca', headDmg, 'sound_cannon', { sharp: 0.45, heat: 0.52, concussive: 1.0 }),
      );
      if (falloff >= 0.56) {
        const legLevel: 'distal' | 'full' = falloff >= 0.78 ? 'full' : 'distal';
        this.severPart('pernaEsquerda', legLevel);
        this.severPart('pernaDireita', legLevel);
        if (falloff >= 0.72) {
          this.severPart('bracoDireito', falloff >= 0.88 ? 'full' : 'distal');
          this.severPart('bracoEsquerdo', falloff >= 0.9 ? 'full' : 'distal');
        }
      }
      if (this.parts.cabeca.health <= 0 || (falloff >= 0.9 && this.parts.cabeca.health <= 60)) {
        this.severPart('cabeca', 'full');
      }
      this.shock = clamp(this.shock + 32 * falloff, 0, 100);
    } else if (source === 'mina') {
      const legsDmg = 46 * falloff;
      const trunkDmg = 34 * falloff;
      const armsDmg = 20 * falloff;
      const headDmg = 18 * falloff;

      reports.push(
        this.applyHitToPart('pernaEsquerda', legsDmg, 'mina', { sharp: 0.62, heat: 0.65, blunt: 0.85 }),
        this.applyHitToPart('pernaDireita', legsDmg, 'mina', { sharp: 0.62, heat: 0.65, blunt: 0.85 }),
        this.applyHitToPart('tronco', trunkDmg, 'mina', { sharp: 0.45, heat: 0.55, blunt: 0.8 }),
        this.applyHitToPart('bracoEsquerdo', armsDmg, 'mina', { sharp: 0.35, heat: 0.45, blunt: 0.65 }),
        this.applyHitToPart('bracoDireito', armsDmg, 'mina', { sharp: 0.35, heat: 0.45, blunt: 0.65 }),
        this.applyHitToPart('cabeca', headDmg, 'mina', { sharp: 0.18, heat: 0.32, concussive: 0.72 }),
      );
      if (falloff >= 0.72) {
        const legLevel: 'distal' | 'full' = falloff >= 0.88 ? 'full' : 'distal';
        this.severPart('pernaEsquerda', legLevel);
        this.severPart('pernaDireita', legLevel);
        if (falloff >= 0.84) {
          this.severPart('bracoDireito', falloff >= 0.94 ? 'full' : 'distal');
        }
        if (falloff >= 0.90) {
          this.severPart('bracoEsquerdo', falloff >= 0.96 ? 'full' : 'distal');
        }
      }
      if (this.parts.cabeca.health <= 0 || (falloff >= 0.95 && this.parts.cabeca.health <= 50)) {
        this.severPart('cabeca', 'full');
      }
      this.shock = clamp(this.shock + 18 * falloff, 0, 100);
    } else {
      // Turret self-destruct: bem mais destrutivo que antes, mantendo-se abaixo da Mina
      reports.push(
        this.applyHitToPart('tronco', 28 * falloff, 'turret', { sharp: 0.56, heat: 0.52, blunt: 0.72 }),
        this.applyHitToPart('pernaEsquerda', 22 * falloff, 'turret', { sharp: 0.48, heat: 0.42, blunt: 0.62 }),
        this.applyHitToPart('pernaDireita', 22 * falloff, 'turret', { sharp: 0.48, heat: 0.42, blunt: 0.62 }),
        this.applyHitToPart('bracoEsquerdo', 18 * falloff, 'turret', { sharp: 0.44, heat: 0.38, blunt: 0.56 }),
        this.applyHitToPart('bracoDireito', 20 * falloff, 'turret', { sharp: 0.44, heat: 0.38, blunt: 0.56 }),
        this.applyHitToPart('cabeca', 14 * falloff, 'turret', { sharp: 0.25, heat: 0.28, concussive: 0.55 }),
      );
      if (falloff >= 0.86) {
        this.severPart('pernaDireita', 'distal');
      }
      this.shock = clamp(this.shock + 16 * falloff, 0, 100);
    }

    this.recomputeSystemVitals(0);
    this.emitHudIfChanged(true);
    return reports;
  }

  public severPart(partId: BodyPartId, level: 'distal' | 'full'): boolean {
    const part = this.parts[partId];
    if (!part) return false;
    const effectiveLevel: 'distal' | 'full' =
      partId === 'cabeca' || partId === 'tronco' ? 'full' : level;

    if (part.limbLoss === 'full' || (effectiveLevel === 'distal' && part.limbLoss === 'distal')) {
      return false;
    }

    part.limbLoss = effectiveLevel;
    if (effectiveLevel === 'full') {
      part.splinted = false;
      part.dislocated = false;
      part.health = 0;
    } else {
      part.health = Math.min(part.health, 16);
    }

    this.addOrBoostCondition(part, 'membro_perdido', effectiveLevel === 'full' ? 100 : 80, 0);
    part.bleedAmount = clamp(
      Math.max(part.bleedAmount + 36, effectiveLevel === 'full' ? 88 : 70),
      0,
      100,
    );
    this.syncBleedCondition(part);
    part.pain = clamp(part.pain + (effectiveLevel === 'full' ? 62 : 46), 0, 100);
    this.shock = clamp(this.shock + (effectiveLevel === 'full' ? 34 : 22), 0, 100);
    this.redFlash = 1.0;
    this.flinchImpulse = 1.0;

    if (partId === 'cabeca' || partId === 'tronco') {
      this.brainDead = true;
      this.brainTraumaAccum = 100;
      this.addOrBoostCondition(this.parts.cabeca, 'morte_cerebral', 100, 0);
      this.stage = 'morto';
      this.consciousness = 0;
    }

    this.pendingSeveredEvents.push({ part: partId, level: effectiveLevel });
    this.recomputeSystemVitals(0);
    this.emitHudIfChanged(true);
    return true;
  }

  /**
   * Ataque cortante de faca: provoca corte profundo, sangramento e amputação caso o membro ceda.
   */
  public applyKnifeAttack(partId: BodyPartId, damage = 36): HitReport {
    const report = this.applyHitToPart(partId, damage, 'faca', {
      sharp: 1.0,
      blunt: 0.08,
      concussive: 0,
    });
    const part = this.parts[partId];
    if (part && part.limbLoss !== 'full') {
      if (part.health <= 24 || part.limbLoss === 'distal') {
        const nextLevel: 'distal' | 'full' =
          partId === 'cabeca' || partId === 'tronco' || part.limbLoss === 'distal' || part.health <= 8
            ? 'full'
            : 'distal';
        this.severPart(partId, nextLevel);
      }
    }
    return report;
  }

  /**
   * Amputação intencional direta com a faca (reaproveita o sistema completo de perda de membros).
   */
  public amputatePartWithKnife(partId: BodyPartId): boolean {
    const part = this.parts[partId];
    if (!part || this.stage === 'morto') return false;
    const prevShock = this.shock;
    const nextLevel: 'distal' | 'full' =
      partId === 'cabeca' || partId === 'tronco' || part.limbLoss === 'distal' ? 'full' : 'distal';
    const didSever = this.severPart(partId, nextLevel);
    if (didSever) {
      const lastEv = this.pendingSeveredEvents[this.pendingSeveredEvents.length - 1];
      if (lastEv && lastEv.part === partId) {
        lastEv.fromKnife = true;
      }
      if (partId !== 'cabeca' && partId !== 'tronco') {
        // Adrenaline keeps shock below faint threshold so player stays conscious to crawl/treat
        this.shock = Math.min(this.shock, Math.max(prevShock, 8));
        this.adrenaline = clamp(this.adrenaline + 24, 0, 100);
        this.recomputeSystemVitals(0);
        this.emitHudIfChanged(true);
      }
    }
    return didSever;
  }

  public consumeSeveredEvents(): SeveredEvent[] {
    if (this.pendingSeveredEvents.length === 0) return [];
    const out = this.pendingSeveredEvents.slice();
    this.pendingSeveredEvents.length = 0;
    return out;
  }

  public applyLodgedBullet(partId: BodyPartId, intensity = 65): void {
    const part = this.parts[partId];
    if (!part || part.limbLoss === 'full' || this.stage === 'morto') return;
    part.lodgedBullets += 1;
    part.pain = clamp(part.pain + 14, 0, 100);
    part.internalBleedAmount = clamp(part.internalBleedAmount + 12, 0, 100);
    this.addOrBoostCondition(part, 'bala_alojada', clamp(intensity, 35, 100), 0);
    this.recomputeSystemVitals(0);
    this.emitHudIfChanged(true);
  }

  public extrairBala(parte: BodyPartId): boolean {
    const part = this.parts[parte];
    if (!part || part.lodgedBullets <= 0) return false;
    part.lodgedBullets = Math.max(0, part.lodgedBullets - 1);
    if (part.lodgedBullets === 0) {
      this.removeConditionKind(part, 'bala_alojada');
    }
    // Bullet extraction causes sharp brief pain & acute bleeding before relief
    this.flinchImpulse = Math.max(this.flinchImpulse, 0.65);
    part.pain = Math.max(8, part.pain * 0.52);
    part.bleedAmount = clamp(part.bleedAmount + 14, 0, 100);
    this.syncBleedCondition(part);
    this.addOrBoostCondition(part, 'regeneracao', 50, 5.5);
    this.recomputeSystemVitals(0);
    this.emitHudIfChanged(true);
    return true;
  }

  public applyNeckWhipInjury(severity: 'dislocate' | 'break'): void {
    if (this.stage === 'morto') return;
    const head = this.parts.cabeca;

    if (severity === 'dislocate') {
      head.dislocated = true;
      head.health = clamp(head.health - 24, 0, head.maxHealth);
      head.pain = clamp(head.pain + 38, 0, 100);
      head.concussion = clamp(head.concussion + 28, 25, 100);
      this.brainTraumaAccum = clamp(this.brainTraumaAccum + 22, 0, 100);
      this.shock = clamp(this.shock + 16, 0, 100);
      this.redFlash = Math.max(this.redFlash, 0.68);
      this.flinchImpulse = Math.max(this.flinchImpulse, 0.85);
      this.addOrBoostCondition(head, 'deslocamento', 78, 0);
      this.addOrBoostCondition(head, 'concussao', head.concussion, 14, { naturalHealRate: 2.0 });
      this.addOrBoostCondition(head, 'confuso', 75, 8.5, { naturalHealRate: 3.5 });
    } else {
      head.dislocated = true;
      head.fracture = 'simple';
      head.splinted = false;
      head.health = clamp(head.health - 56, 0, head.maxHealth);
      head.pain = clamp(head.pain + 68, 0, 100);
      head.concussion = clamp(head.concussion + 58, 45, 100);
      this.brainTraumaAccum = clamp(this.brainTraumaAccum + 58, 0, 100);
      this.shock = clamp(this.shock + 34, 0, 100);
      this.redFlash = 1.0;
      this.flinchImpulse = 1.0;
      this.addOrBoostCondition(head, 'fratura_cranio', 92, 0);
      this.addOrBoostCondition(head, 'deslocamento', 86, 0);
      this.addOrBoostCondition(head, 'concussao', head.concussion, 18, { naturalHealRate: 1.6 });
      this.addOrBoostCondition(head, 'confuso', 90, 11, { naturalHealRate: 2.8 });
      if (this.brainTraumaAccum >= 52) {
        this.addOrBoostCondition(head, 'dano_cerebral', this.brainTraumaAccum, 0);
      }
      if (this.brainTraumaAccum >= 92 || head.health <= 0) {
        this.brainDead = true;
        this.addOrBoostCondition(head, 'morte_cerebral', 100, 0);
      }
    }

    this.recomputeSystemVitals(0);
    this.emitHudIfChanged(true);
  }

  public applyFallImpact(impactSpeed: number): void {
    if (impactSpeed < 14.5) return;
    const excess = impactSpeed - 14.0;
    const legLoad = clamp(excess * 3.1, 6, 44);
    this.applyHitToPart('pernaEsquerda', legLoad * (0.9 + Math.random() * 0.2), 'queda', { blunt: 1.0, sharp: 0.08 });
    this.applyHitToPart('pernaDireita', legLoad * (0.9 + Math.random() * 0.2), 'queda', { blunt: 1.0, sharp: 0.08 });
    if (excess > 7) {
      this.applyHitToPart('tronco', excess * 1.4, 'queda', { blunt: 0.95, sharp: 0.02 });
    }
    this.shock = clamp(this.shock + clamp(excess * 1.15, 4, 22), 0, 100);
    this.recomputeSystemVitals(0);
    this.emitHudIfChanged(true);
  }

  public update(dt: number, activity: { isMoving: boolean; isSprinting: boolean }): void {
    if (dt <= 0) return;
    this.elapsed += dt;

    if (this.redFlash > 0) {
      this.redFlash = Math.max(0, this.redFlash - dt * 1.85);
    }
    if (this.flinchImpulse > 0) {
      this.flinchImpulse = Math.max(0, this.flinchImpulse - dt * 3.6);
    }
    if (this.stumbleCooldown > 0) {
      this.stumbleCooldown = Math.max(0, this.stumbleCooldown - dt);
    }

    if (this.stage === 'morto') {
      this.consciousness = 0;
      this.emitHudIfChanged(false);
      return;
    }

    // Adrenaline, rage, happiness, blindness & eyelid reflex decay
    if (this.adrenalineTimer > 0) {
      this.adrenalineTimer = Math.max(0, this.adrenalineTimer - dt);
    } else if (this.adrenaline > 0) {
      this.adrenaline = Math.max(0, this.adrenaline - dt * 8.5);
    }

    if (this.rageTimer > 0) {
      this.rageTimer = Math.max(0, this.rageTimer - dt);
    } else if (this.rageIntensity > 0) {
      this.rageIntensity = Math.max(0, this.rageIntensity - dt * 11.0);
    }

    if (this.happyTimer > 0) {
      this.happyTimer = Math.max(0, this.happyTimer - dt);
    } else if (this.happyIntensity > 0) {
      this.happyIntensity = Math.max(0, this.happyIntensity - dt * 9.0);
    }

    if (this.blindnessTimer > 0) {
      this.blindnessTimer = Math.max(0, this.blindnessTimer - dt);
    } else if (this.blindnessIntensity > 0) {
      this.blindnessIntensity = Math.max(0, this.blindnessIntensity - dt * 12.0);
    }

    if (this.eyesClosedTimer > 0) {
      this.eyesClosedTimer = Math.max(0, this.eyesClosedTimer - dt);
    } else if (this.eyesClosedIntensity > 0) {
      this.eyesClosedIntensity = Math.max(0, this.eyesClosedIntensity - dt * 22.0);
    }

    // Shock recovers naturally at 10 per second (except during extreme low blood/hypoxemia spikes)
    if (this.shock > 0) {
      const recoveryRate = this.bloodVolumeL < 2.6 ? 4.5 : 10.0;
      this.shock = Math.max(0, this.shock - recoveryRate * dt);
    }

    // Per-part evolution, natural healing, movement stress on un-splinted fractures, infection growth
    let totalExternalBleedRate = 0;
    let totalInternalBleedRate = 0;
    let totalInfection = 0;

    for (const partId of BODY_PART_ORDER) {
      const part = this.parts[partId];

      // Natural pain decay when no severe untreated injury
      const ongoingInjuryPain =
        part.bleedAmount * 0.25 +
        (part.fracture !== 'none' ? (part.splinted ? 12 : 34) : 0) +
        (part.dislocated ? 28 : 0) +
        (part.limbLoss === 'full' ? 32 : part.limbLoss === 'distal' ? 24 : 0) +
        part.lodgedBullets * 14 +
        part.burn * 0.32 +
        part.infection * 0.28 +
        part.deepCut * 0.16;
      if (part.pain > ongoingInjuryPain) {
        part.pain = Math.max(ongoingInjuryPain, part.pain - dt * 4.2);
      } else if (part.pain < ongoingInjuryPain) {
        part.pain = Math.min(ongoingInjuryPain, part.pain + dt * 5.0);
      }

      // Shallow cuts seal over time
      if (part.shallowCut > 0) {
        part.shallowCut = Math.max(0, part.shallowCut - dt * 2.8);
        if (part.shallowCut <= 0) {
          this.removeConditionKind(part, 'corte_raso');
        }
      }

      // Hematomas fade
      if (part.hematoma > 0) {
        part.hematoma = Math.max(0, part.hematoma - dt * 1.4);
        if (part.hematoma <= 0) {
          this.removeConditionKind(part, 'hematoma');
        }
      }

      // Burns slowly cool & calm unless untreated deep burn
      if (part.burn > 0) {
        const burnDrain = part.burn > 45 ? 0.12 : 0.04;
        part.health = clamp(part.health - burnDrain * dt, 0, part.maxHealth);
        part.burn = Math.max(0, part.burn - dt * 1.15);
        if (part.burn <= 0) {
          this.removeConditionKind(part, 'queimadura');
        }
      }

      // Concussion recovers gradually (slower if brain damaged)
      if (part.concussion > 0) {
        const concRecRate = this.brainTraumaAccum >= 52 ? 0.75 : 1.9;
        part.concussion = Math.max(0, part.concussion - dt * concRecRate);
        if (part.concussion <= 0) {
          this.removeConditionKind(part, 'concussao');
        }
      }
      if (partId === 'cabeca' && this.brainTraumaAccum > 0 && part.concussion <= 1 && this.brainTraumaAccum < 60) {
        this.brainTraumaAccum = Math.max(0, this.brainTraumaAccum - dt * 0.55);
        if (this.brainTraumaAccum < 48) {
          this.removeConditionKind(part, 'dano_cerebral');
        }
      }

      // Lodged bullets keep irritating tissue, oozing blood, and risking infection
      if (part.lodgedBullets > 0) {
        if (part.bleedAmount < 18) {
          part.bleedAmount = clamp(part.bleedAmount + dt * 0.35 * part.lodgedBullets, 0, 22);
        }
        if (Math.random() < dt * 0.045 * part.lodgedBullets) {
          part.infection = clamp(part.infection + 8, 0, 100);
          this.addOrBoostCondition(part, 'infeccao', part.infection, 0);
        }
      }

      // Movement stress on un-splinted broken leg / dislocated leg
      const isLeg = partId === 'pernaEsquerda' || partId === 'pernaDireita';
      if (isLeg && activity.isMoving && (part.fracture !== 'none' || part.dislocated) && !part.splinted) {
        const stress = activity.isSprinting ? 2.4 : 0.9;
        part.pain = clamp(part.pain + stress * dt * 2.8, 0, 100);
        part.health = clamp(part.health - stress * dt * 0.7, 0, part.maxHealth);
        if (part.fracture === 'exposed') {
          part.bleedAmount = clamp(part.bleedAmount + stress * dt * 1.5, 0, 100);
        }
      }

      // Untreated open wounds (deep cut / exposed fracture) can develop infection slowly
      const hasOpenUntreatedWound =
        (part.deepCut > 12 || part.fracture === 'exposed' || part.limbLoss !== 'none') &&
        !part.conditions.some((c) => c.kind === 'tala' && part.fracture === 'simple');
      if (hasOpenUntreatedWound && Math.random() < dt * 0.025) {
        part.infection = clamp(part.infection + 8, 0, 100);
        this.addOrBoostCondition(part, 'infeccao', part.infection, 0);
      }
      if (part.infection > 0) {
        part.infection = clamp(part.infection + dt * 0.35, 0, 100);
        part.health = clamp(part.health - dt * (0.18 + (part.infection / 100) * 0.35), 0, part.maxHealth);
        totalInfection += part.infection;
      }

      // Minor bleeding clots slowly over time; severe/catastrophic needs treatment
      if (part.bleedAmount > 0) {
        if (part.bleedAmount < 18) {
          part.bleedAmount = Math.max(0, part.bleedAmount - dt * 0.65);
        } else if (part.bleedAmount < 45) {
          part.bleedAmount = Math.max(0, part.bleedAmount - dt * 0.14);
        }
        this.syncBleedCondition(part);
        totalExternalBleedRate += part.bleedAmount * 0.011; // L/min scale
      }

      if (part.internalBleedAmount > 0) {
        part.internalBleedAmount = Math.max(0, part.internalBleedAmount - dt * 0.16);
        totalInternalBleedRate += part.internalBleedAmount * 0.008;
        if (part.internalBleedAmount <= 1.5) {
          part.internalBleedAmount = 0;
          this.removeConditionKind(part, 'hemorragia_interna');
        }
      }

      // Update timed conditions on this part
      for (let i = part.conditions.length - 1; i >= 0; i--) {
        const c = part.conditions[i];
        if (c.kind === 'hematoma') c.intensity = part.hematoma;
        else if (c.kind === 'corte_raso') c.intensity = part.shallowCut;
        else if (c.kind === 'queimadura') c.intensity = part.burn;
        else if (c.kind === 'concussao') c.intensity = part.concussion;
        else if (c.kind === 'infeccao') c.intensity = part.infection;
        else if (c.kind === 'hemorragia_interna') c.intensity = part.internalBleedAmount;
        else if (c.kind === 'dano_cerebral') c.intensity = this.brainTraumaAccum;

        if (c.duration > 0) {
          c.remaining = Math.max(0, c.remaining - dt);
          if (c.remaining <= 0) {
            if (c.kind === 'perda_auditiva_temporaria' && part.earTrauma === 'temp') {
              part.earTrauma = 'none';
            }
            part.conditions.splice(i, 1);
          }
        }
      }

      // Slow natural health regeneration when part has no bleeding/infection/untreated fracture/amputation
      if (
        part.limbLoss === 'none' &&
        part.lodgedBullets === 0 &&
        part.health < part.maxHealth &&
        part.bleedAmount <= 0 &&
        part.infection <= 0 &&
        part.internalBleedAmount <= 0 &&
        part.fracture === 'none'
      ) {
        const happyBoost = this.happyIntensity > 10 ? 1.55 : 1.0;
        part.health = Math.min(part.maxHealth, part.health + dt * 0.65 * happyBoost);
      }
    }

    // Hemothorax forms when trunk internal bleeding > 5
    const trunkInternal = this.parts.tronco.internalBleedAmount;
    if (trunkInternal > 5) {
      this.hemothorax = clamp(
        this.hemothorax + (trunkInternal - 5) * 0.12 * dt,
        0,
        100,
      );
      this.addOrBoostCondition(this.parts.tronco, 'hemotorax', this.hemothorax, 0);
    } else if (this.hemothorax > 0) {
      this.hemothorax = Math.max(0, this.hemothorax - dt * 1.4);
      if (this.hemothorax <= 1) {
        this.hemothorax = 0;
        this.removeConditionKind(this.parts.tronco, 'hemotorax');
      }
    }

    // Blood volume (L) & fever update
    this.bloodLossPerMin = totalExternalBleedRate + totalInternalBleedRate;
    if (this.bloodLossPerMin > 0) {
      this.bloodVolumeL = clamp(this.bloodVolumeL - (this.bloodLossPerMin / 60) * dt, 0, 7.5);
    } else if (this.bloodVolumeL < 5.0) {
      // Gradual natural plasma recovery when bleeding is stopped
      const happyPlasmaBoost = this.happyIntensity > 10 ? 1.45 : 1.0;
      this.bloodVolumeL = Math.min(5.0, this.bloodVolumeL + dt * 0.018 * happyPlasmaBoost);
    }

    // Temperature: infection causes fever; severe blood loss causes mild hypothermia
    const targetTemp =
      36.7 +
      clamp(totalInfection * 0.022, 0, 3.2) -
      clamp(Math.max(0, 4.2 - this.bloodVolumeL) * 0.55, 0, 1.8);
    this.temperatureC += (targetTemp - this.temperatureC) * Math.min(1, dt * 0.5);

    this.recomputeSystemVitals(dt);

    // Random stumble while debilitated and sprinting/moving fast
    if (
      (this.stage === 'debilitado' || this.stage === 'critico') &&
      activity.isMoving &&
      this.stumbleCooldown <= 0
    ) {
      const brokenLegCount =
        (this.parts.pernaEsquerda.fracture !== 'none' && !this.parts.pernaEsquerda.splinted ? 1 : 0) +
        (this.parts.pernaDireita.fracture !== 'none' && !this.parts.pernaDireita.splinted ? 1 : 0);
      const chancePerSec = brokenLegCount > 0 ? 0.14 : activity.isSprinting ? 0.07 : 0.025;
      if (Math.random() < chancePerSec * dt) {
        this.stumblePending = true;
        this.stumbleCooldown = 6.5;
      }
    }

    // Periodic quantized HUD sync check (~8Hz) for smooth timers/bars without spamming React
    this.hudCheckTimer += dt;
    if (this.hudCheckTimer >= 0.12) {
      this.hudCheckTimer = 0;
      this.emitHudIfChanged(false);
    }
  }

  private recomputeSystemVitals(dt: number): void {
    // Perceived pain across parts minus adrenaline suppression
    let rawPain = 0;
    let limbCount = 0;
    for (const partId of BODY_PART_ORDER) {
      rawPain += this.parts[partId].pain * (partId === 'cabeca' || partId === 'tronco' ? 0.38 : 0.25);
      limbCount++;
    }
    void limbCount;
    if (this.hemothorax > 5) rawPain += this.hemothorax * 0.25;
    const suppression = 1 - clamp((this.adrenaline / 100) * 0.45 + (this.rageIntensity / 100) * 0.14, 0, 0.56);
    this.perceivedPain = clamp(rawPain * suppression, 0, 125);

    // Blood pressure (120/80 normal)
    const bloodRatio = clamp(this.bloodVolumeL / 5.0, 0.2, 1.3);
    const adrBoost = (this.adrenaline / 100) * 18;
    const shockDrop = (this.shock / 100) * 32;
    this.bloodPressureSys = Math.round(clamp(120 * bloodRatio + adrBoost - shockDrop, 45, 175));
    this.bloodPressureDia = Math.round(clamp(80 * bloodRatio + adrBoost * 0.45 - shockDrop * 0.65, 28, 115));

    // Oxygenation SpO2 (0..100%)
    const targetSpo2 = clamp(
      99 -
        Math.max(0, 4.1 - this.bloodVolumeL) * 21 -
        this.hemothorax * 0.44 -
        this.shock * 0.22,
      15,
      100,
    );
    if (dt > 0) {
      this.spo2 += (targetSpo2 - this.spo2) * Math.min(1, dt * 1.4);
    } else {
      this.spo2 = targetSpo2;
    }

    // Consciousness (0..100%)
    const headConscPenalty = this.parts.cabeca.concussion * 0.42 + this.brainTraumaAccum * 0.35;
    const painFaintPenalty = Math.max(0, this.perceivedPain - 82) * 2.1;
    const bloodFaintPenalty = Math.max(0, 3.6 - this.bloodVolumeL) * 42;
    const spo2FaintPenalty = Math.max(0, 82 - this.spo2) * 1.65;
    const shockPenalty = Math.max(0, this.shock - 8) * 1.15;
    const targetConsciousness = clamp(
      100 -
        headConscPenalty -
        painFaintPenalty -
        bloodFaintPenalty -
        spo2FaintPenalty -
        shockPenalty +
        this.adrenaline * 0.18,
      0,
      100,
    );
    if (dt > 0) {
      this.consciousness += (targetConsciousness - this.consciousness) * Math.min(1, dt * 2.2);
    } else {
      this.consciousness = targetConsciousness;
    }

    // Cumulative system failure death conditions ONLY (no 1-hit limb death)
    if (dt > 0) {
      this.lowSpo2Timer = this.spo2 < 26 ? this.lowSpo2Timer + dt : Math.max(0, this.lowSpo2Timer - dt * 0.5);
      this.lowConsciousnessTimer =
        this.consciousness <= 4 && this.bloodVolumeL < 2.3
          ? this.lowConsciousnessTimer + dt
          : Math.max(0, this.lowConsciousnessTimer - dt * 0.5);
    }

    const headDead =
      this.brainDead ||
      this.parts.cabeca.limbLoss !== 'none' ||
      this.parts.tronco.limbLoss !== 'none' ||
      (this.parts.cabeca.health <= 0 && (this.brainTraumaAccum >= 84 || this.spo2 < 38));
    const trunkDead =
      this.parts.tronco.health <= 0 && this.hemothorax >= 62 && this.spo2 < 45;
    const exsanguinated = this.bloodVolumeL <= 1.65;
    const suffocated = this.lowSpo2Timer >= 4.5 || this.lowConsciousnessTimer >= 6.0;

    if (exsanguinated || headDead || trunkDead || suffocated) {
      this.brainDead = true;
      this.addOrBoostCondition(this.parts.cabeca, 'morte_cerebral', 100, 0);
      this.stage = 'morto';
      this.consciousness = 0;
      return;
    }

    // Graduated status stages: saudavel -> ferido -> debilitado -> critico -> inconsciente
    const minPartHealth = Math.min(
      this.parts.cabeca.health,
      this.parts.tronco.health,
      this.parts.bracoEsquerdo.health,
      this.parts.bracoDireito.health,
      this.parts.pernaEsquerda.health,
      this.parts.pernaDireita.health,
    );
    const hasSevereInjury = BODY_PART_ORDER.some((id) => {
      const p = this.parts[id];
      return (
        p.limbLoss !== 'none' ||
        p.lodgedBullets > 0 ||
        p.fracture !== 'none' ||
        p.dislocated ||
        p.bleedAmount >= 22 ||
        p.internalBleedAmount >= 10 ||
        p.infection >= 20
      );
    });

    if (this.consciousness <= 18 || this.perceivedPain > 99 || this.shock > 24) {
      this.stage = 'inconsciente';
    } else if (
      this.bloodVolumeL < 3.1 ||
      this.spo2 < 72 ||
      this.parts.cabeca.health < 28 ||
      this.parts.tronco.health < 28 ||
      this.hemothorax > 35 ||
      this.brainTraumaAccum >= 60
    ) {
      this.stage = 'critico';
    } else if (
      this.bloodVolumeL < 4.15 ||
      minPartHealth < 56 ||
      hasSevereInjury ||
      this.perceivedPain > 46
    ) {
      this.stage = 'debilitado';
    } else if (
      minPartHealth < 94 ||
      this.bloodLossPerMin > 0.05 ||
      this.perceivedPain > 12 ||
      BODY_PART_ORDER.some((id) => this.parts[id].conditions.length > 0)
    ) {
      this.stage = 'ferido';
    } else {
      this.stage = 'saudavel';
    }
  }

  // --- EXPOSED TREATMENT & RECOVERY FUNCTIONS ---

  public estancarSangramento(parte: BodyPartId): boolean {
    const part = this.parts[parte];
    if (!part) return false;
    let changed = false;

    if (part.bleedAmount > 0 || part.deepCut > 0 || part.shallowCut > 0) {
      part.bleedAmount = 0;
      part.deepCut = Math.max(0, part.deepCut * 0.25);
      part.shallowCut = 0;
      this.removeConditionKind(part, 'corte_raso');
      if (part.deepCut < 6) {
        part.deepCut = 0;
        this.removeConditionKind(part, 'corte_profundo');
      }
      this.syncBleedCondition(part);
      changed = true;
    }

    if (part.internalBleedAmount > 0) {
      part.internalBleedAmount = Math.max(0, part.internalBleedAmount - 28);
      if (part.internalBleedAmount <= 2) {
        part.internalBleedAmount = 0;
        this.removeConditionKind(part, 'hemorragia_interna');
      }
      changed = true;
    }

    if (parte === 'tronco' && this.hemothorax > 0) {
      this.hemothorax = Math.max(0, this.hemothorax - 35);
      if (this.hemothorax <= 2) {
        this.hemothorax = 0;
        this.removeConditionKind(part, 'hemotorax');
      }
      changed = true;
    }

    if (changed) {
      this.addOrBoostCondition(part, 'regeneracao', 45, 5.5);
      this.happyTimer = Math.max(this.happyTimer, 7.0);
      this.happyIntensity = Math.max(this.happyIntensity, 58);
      this.recomputeSystemVitals(0);
      this.emitHudIfChanged(true);
    }
    return changed;
  }

  public reposicionarOsso(parte: BodyPartId): boolean {
    const part = this.parts[parte];
    if (!part || !part.dislocated) return false;
    part.dislocated = false;
    this.removeConditionKind(part, 'deslocamento');
    // Brief sharp sting on bone snap then fast pain relief
    this.flinchImpulse = Math.max(this.flinchImpulse, 0.55);
    part.pain = Math.max(4, part.pain * 0.45);
    this.addOrBoostCondition(part, 'regeneracao', 55, 6.0);
    this.happyTimer = Math.max(this.happyTimer, 7.5);
    this.happyIntensity = Math.max(this.happyIntensity, 64);
    this.recomputeSystemVitals(0);
    this.emitHudIfChanged(true);
    return true;
  }

  public colocarTala(parte: BodyPartId): boolean {
    const part = this.parts[parte];
    if (!part || part.fracture === 'none' || part.splinted) return false;
    part.splinted = true;
    this.removeConditionKind(part, 'fratura_cranio');
    if (part.fracture === 'exposed') {
      // Stabilizes exposed fracture down toward manageable healing once bled/treated
      part.fracture = 'simple';
      this.removeConditionKind(part, 'fratura_exposta');
      this.addOrBoostCondition(part, 'fratura', 35, 28, { naturalHealRate: 2.0 });
    } else {
      const f = part.conditions.find((c) => c.kind === 'fratura');
      if (f) {
        f.duration = 24;
        f.remaining = 24;
      } else if (parte === 'cabeca') {
        this.addOrBoostCondition(part, 'fratura', 35, 24, { naturalHealRate: 2.0 });
      }
    }
    part.pain = Math.max(5, part.pain * 0.52);
    this.addOrBoostCondition(part, 'tala', 70, 24);
    this.recomputeSystemVitals(0);
    this.emitHudIfChanged(true);
    return true;
  }

  public tratarFerimento(parte: BodyPartId, tipo?: string): boolean {
    const part = this.parts[parte];
    if (!part) return false;
    let changed = false;

    const treatAll = !tipo || tipo === 'geral';

    if (treatAll || tipo === 'sangramento' || tipo === 'corte_profundo') {
      if (this.estancarSangramento(parte)) changed = true;
      if (part.deepCut > 0) {
        part.deepCut = 0;
        this.removeConditionKind(part, 'corte_profundo');
        changed = true;
      }
    }
    if (treatAll || tipo === 'infeccao') {
      if (part.infection > 0) {
        part.infection = 0;
        this.removeConditionKind(part, 'infeccao');
        changed = true;
      }
    }
    if (treatAll || tipo === 'queimadura') {
      if (part.burn > 0) {
        part.burn = 0;
        this.removeConditionKind(part, 'queimadura');
        changed = true;
      }
    }
    if (treatAll || tipo === 'hematoma') {
      if (part.hematoma > 0) {
        part.hematoma = 0;
        this.removeConditionKind(part, 'hematoma');
        changed = true;
      }
    }
    if (treatAll || tipo === 'concussao' || tipo === 'ouvido') {
      if (part.concussion > 0) {
        part.concussion = Math.max(0, part.concussion - 55);
        if (part.concussion <= 2) {
          part.concussion = 0;
          this.removeConditionKind(part, 'concussao');
        }
        changed = true;
      }
      if (part.earTrauma === 'temp') {
        part.earTrauma = 'none';
        this.removeConditionKind(part, 'perda_auditiva_temporaria');
        changed = true;
      }
      this.removeConditionKind(part, 'confuso');
      this.blindnessTimer = 0;
      this.blindnessIntensity = 0;
    }

    if (changed || (part.limbLoss === 'none' && part.health < part.maxHealth)) {
      if (part.limbLoss === 'none') {
        part.health = Math.min(part.maxHealth, part.health + 24);
      }
      part.pain = Math.max(0, part.pain - 22);
      this.bloodVolumeL = Math.min(5.0, this.bloodVolumeL + 0.35);
      this.addOrBoostCondition(part, 'regeneracao', 68, 7.0);
      this.happyTimer = Math.max(this.happyTimer, 9.5);
      this.happyIntensity = Math.max(this.happyIntensity, 82);
      this.recomputeSystemVitals(0);
      this.emitHudIfChanged(true);
      return true;
    }
    return false;
  }

  public curarCompleto(): void {
    this.resetAll();
    this.happyTimer = 8.0;
    this.happyIntensity = 90;
    this.emitHudIfChanged(true);
  }

  public shouldCollapseRagdoll(): boolean {
    if (this.stage === 'morto') return true;
    const crawlEval = evaluateCrawlAndHands({
      isDead: false,
      shock: this.shock,
      perceivedPain: this.perceivedPain,
      consciousness: this.consciousness,
      leftLegLoss: this.parts.pernaEsquerda.limbLoss,
      rightLegLoss: this.parts.pernaDireita.limbLoss,
      leftArmLoss: this.parts.bracoEsquerdo.limbLoss,
      rightArmLoss: this.parts.bracoDireito.limbLoss,
    });
    return crawlEval.shouldFaint;
  }

  public canStandUpMedically(): boolean {
    if (this.stage === 'morto') return false;
    const crawlEval = evaluateCrawlAndHands({
      isDead: false,
      shock: this.shock,
      perceivedPain: this.perceivedPain,
      consciousness: this.consciousness,
      leftLegLoss: this.parts.pernaEsquerda.limbLoss,
      rightLegLoss: this.parts.pernaDireita.limbLoss,
      leftArmLoss: this.parts.bracoEsquerdo.limbLoss,
      rightArmLoss: this.parts.bracoDireito.limbLoss,
    });
    // Permite sair do ragdoll tanto para ficar em pé quanto para rastejar sem pernas se suportar a dor
    return crawlEval.canStandUp || crawlEval.isCrawling;
  }

  public consumeStumble(): boolean {
    if (!this.stumblePending) return false;
    this.stumblePending = false;
    return true;
  }

  public getAnimationParams(): MedicalAnimationParams {
    const leftLeg = this.parts.pernaEsquerda;
    const rightLeg = this.parts.pernaDireita;
    const leftArm = this.parts.bracoEsquerdo;
    const rightArm = this.parts.bracoDireito;
    const head = this.parts.cabeca;
    const trunk = this.parts.tronco;

    const legInjuryScore = (p: BodyPartState) =>
      (p.limbLoss !== 'none' ? 1.0 : 0) +
      (100 - p.health) * 0.008 +
      (p.fracture !== 'none' ? (p.splinted ? 0.35 : 0.72) : 0) +
      (p.dislocated ? 0.58 : 0) +
      p.pain * 0.003;

    const lScore = clamp(legInjuryScore(leftLeg), 0, 1);
    const rScore = clamp(legInjuryScore(rightLeg), 0, 1);
    const limpIntensity = Math.max(lScore, rScore);
    const limpSide: -1 | 0 | 1 =
      limpIntensity < 0.14 ? 0 : rScore >= lScore ? 1 : -1;

    const armInjuryScore = (p: BodyPartState) =>
      clamp(
        (p.limbLoss !== 'none' ? 1.0 : 0) +
          (100 - p.health) * 0.006 +
          (p.fracture !== 'none' ? (p.splinted ? 0.55 : 0.92) : 0) +
          (p.dislocated ? 0.85 : 0) +
          p.pain * 0.0025,
        0,
        1,
      );

    const injuredRightArm = armInjuryScore(rightArm);
    const injuredLeftArm = armInjuryScore(leftArm);

    const trunkHunch = clamp(
      (100 - trunk.health) * 0.007 +
        (this.perceivedPain / 100) * 0.35 +
        (this.hemothorax / 100) * 0.45 +
        Math.max(0, 4.0 - this.bloodVolumeL) * 0.25,
      0,
      1,
    );

    const effort = clamp(
      this.adrenaline * 0.007 +
        (100 - this.spo2) * 0.032 +
        (this.perceivedPain / 100) * 0.45 +
        (this.hemothorax / 100) * 0.55,
      0,
      1,
    );

    const crawlEval = evaluateCrawlAndHands({
      isDead: this.stage === 'morto',
      shock: this.shock,
      perceivedPain: this.perceivedPain,
      consciousness: this.consciousness,
      leftLegLoss: leftLeg.limbLoss,
      rightLegLoss: rightLeg.limbLoss,
      leftArmLoss: leftArm.limbLoss,
      rightArmLoss: rightArm.limbLoss,
    });

    const anyLegLoss = leftLeg.limbLoss !== 'none' || rightLeg.limbLoss !== 'none';
    const rawSpeedMultiplier = crawlEval.isCrawling
      ? crawlEval.crawlSpeedMultiplier
      : clamp(
          1.0 -
            limpIntensity * 0.48 -
            (anyLegLoss ? 0.16 : 0) -
            Math.max(0, 88 - this.spo2) * 0.008 -
            clamp(this.perceivedPain - 45, 0, 55) * 0.004,
          0.24,
          1.0,
        );

    const canJump =
      !crawlEval.isCrawling &&
      this.stage !== 'morto' &&
      this.stage !== 'inconsciente' &&
      leftLeg.limbLoss === 'none' &&
      rightLeg.limbLoss === 'none' &&
      !(leftLeg.fracture !== 'none' && !leftLeg.splinted) &&
      !(rightLeg.fracture !== 'none' && !rightLeg.splinted) &&
      !leftLeg.dislocated &&
      !rightLeg.dislocated;

    const canHoldLeftHand = crawlEval.canHoldLeftHand;
    const canHoldRightHand = crawlEval.canHoldRightHand;
    const canHoldWeaponFirmly =
      (canHoldRightHand && rightArm.fracture === 'none' && !rightArm.dislocated && rightArm.health > 28) ||
      (canHoldLeftHand && leftArm.fracture === 'none' && !leftArm.dislocated && leftArm.health > 28);

    const confusedCond = head.conditions.find((c) => c.kind === 'confuso');
    const dizzyAmount = clamp(
      (head.concussion / 100) * 0.72 +
        (confusedCond ? confusedCond.intensity / 100 : 0) * 0.68 +
        Math.max(0, 3.6 - this.bloodVolumeL) * 0.35,
      0,
      1,
    );

    const blurAmount = clamp(
      (head.concussion / 100) * 0.85 +
        (confusedCond ? 0.35 : 0) +
        Math.max(0, 75 - this.spo2) * 0.015,
      0,
      1,
    );

    const darknessVignette = clamp(
      Math.max(0, 4.1 - this.bloodVolumeL) * 0.36 +
        Math.max(0, 85 - this.spo2) * 0.018 +
        Math.max(0, 60 - this.consciousness) * 0.014,
      0,
      0.92,
    );

    const cameraTremor = clamp(
      Math.max(0, this.perceivedPain - 18) * 0.0075 + (this.shock / 100) * 0.4,
      0,
      1,
    );

    const heartbeatBpm = clamp(
      68 +
        this.adrenaline * 0.72 +
        this.perceivedPain * 0.42 +
        Math.max(0, 4.5 - this.bloodVolumeL) * 18,
      65,
      172,
    );

    const earMuffle =
      head.earTrauma === 'perm'
        ? 0.78
        : head.earTrauma === 'temp'
          ? 0.58
          : 0;
    const tinnitusLevel =
      head.earTrauma === 'temp'
        ? 0.9
        : head.earTrauma === 'perm'
          ? 0.26
          : 0;

    const drowsiness = clamp(
      Math.max(0, 3.95 - this.bloodVolumeL) * 0.55 +
        (head.concussion / 100) * 0.45 +
        Math.max(0, 88 - this.spo2) * 0.025,
      0,
      1,
    );
    const isSleeping = this.stage === 'inconsciente' || this.consciousness <= 22;
    const blindnessAmount = clamp(
      Math.max(
        this.blindnessIntensity / 100,
        Math.max(0, 2.5 - this.bloodVolumeL) * 0.9,
      ),
      0,
      0.96,
    );
    const eyelidCloseAmount = clamp(
      isSleeping
        ? 0.95
        : Math.max(
            (this.eyesClosedIntensity / 100) * 0.78,
            drowsiness > 0.32 ? drowsiness * (0.28 + 0.3 * Math.max(0, Math.sin(this.elapsed * 1.4))) : 0,
          ),
      0,
      0.96,
    );
    const hasPermanentLimbLoss = BODY_PART_ORDER.some((id) => this.parts[id].limbLoss !== 'none');
    const isMiserable = isPlayerIrrecoverable({
      stage: this.stage,
      bloodVolumeL: this.bloodVolumeL,
      spo2: this.spo2,
      earTrauma: head.earTrauma,
      brainDamage: this.brainTraumaAccum,
      brainDead: this.brainDead,
      hasPermanentLimbLoss,
      perceivedPain: this.perceivedPain,
    });
    const sadnessAmount = isMiserable
      ? clamp(
          (this.perceivedPain / 100) * 0.55 +
            Math.max(0, 4.2 - this.bloodVolumeL) * 0.3 +
            (hasPermanentLimbLoss ? 0.35 : 0),
          0.35,
          0.95,
        )
      : 0;
    const rageAmount = clamp(this.rageIntensity / 100, 0, 1);

    let maxBleed = 0;
    const partVisuals = {} as Record<BodyPartId, PartGoreVisual>;
    for (const partId of BODY_PART_ORDER) {
      const p = this.parts[partId];
      maxBleed = Math.max(maxBleed, p.bleedAmount);
      partVisuals[partId] = {
        bruise: clamp(p.hematoma / 100, 0, 1),
        cut: clamp((p.shallowCut * 0.5 + p.deepCut) / 100, 0, 1),
        bleed: clamp(p.bleedAmount / 100, 0, 1),
        burn: clamp(p.burn / 100, 0, 1),
        exposedBone: p.fracture === 'exposed' || p.limbLoss !== 'none',
        splinted: p.splinted,
        limbLoss: p.limbLoss,
      };
    }

    let totalPartHealth = 0;
    for (const partId of BODY_PART_ORDER) {
      totalPartHealth += this.parts[partId].health;
    }
    const avgHealthNorm = totalPartHealth / (BODY_PART_ORDER.length * 100);
    const bloodDeficitNorm = clamp((5.0 - this.bloodVolumeL) / 2.6, 0, 1);
    const overallDamageRatio = clamp(
      Math.max(1 - avgHealthNorm, bloodDeficitNorm, maxBleed / 100),
      0,
      1,
    );

    return {
      limpIntensity,
      limpSide,
      injuredRightArm,
      injuredLeftArm,
      trunkHunch,
      breathRate: 1.8 + effort * 3.1,
      breathDepth: 0.18 + effort * 0.82,
      painFlinch: this.flinchImpulse,
      speedMultiplier: crawlEval.isCrawling
        ? rawSpeedMultiplier
        : clamp(rawSpeedMultiplier - drowsiness * 0.12 - sadnessAmount * 0.08, 0.32, 1.0),
      canJump,
      isCrawling: crawlEval.isCrawling,
      canHoldWeaponFirmly,
      canHoldLeftHand,
      canHoldRightHand,
      shouldStumble: this.stumblePending,
      cameraTremor,
      dizzyAmount,
      blurAmount,
      darknessVignette,
      redFlashVignette: this.redFlash,
      blindnessAmount,
      eyelidCloseAmount,
      sadnessAmount,
      rageAmount,
      totalBleedRatio: clamp(maxBleed / 100, 0, 1),
      overallDamageRatio,
      heartbeatBpm,
      breathingEffort: effort,
      earMuffle,
      tinnitusLevel,
      headPain: head.pain,
      perceivedPain: this.perceivedPain,
      earTrauma: head.earTrauma,
      partVisuals,
    };
  }

  private buildGroupedEffects(): HudEffectItem[] {
    const grouped = new Map<ConditionKind, HudEffectItem>();

    const pushEffect = (
      kind: ConditionKind,
      partLabel: string,
      intensity: number,
      remainingSec: number,
      durationSec: number,
      isPositive: boolean,
      createdAt: number,
    ) => {
      const existing = grouped.get(kind);
      const sev = CONDITION_BASE_SEVERITY[kind];
      const remRatio = durationSec > 0 ? clamp(remainingSec / durationSec, 0, 1) : 1;
      if (existing) {
        existing.stackCount += 1;
        if (!existing.partLabels.includes(partLabel)) {
          existing.partLabels.push(partLabel);
        }
        existing.intensity = Math.max(existing.intensity, intensity);
        existing.remainingSec = Math.max(existing.remainingSec, remainingSec);
        existing.remainingRatio = Math.max(existing.remainingRatio, remRatio);
        existing.isPersistent = existing.isPersistent || durationSec <= 0;
        existing.latestCreatedAt = Math.max(existing.latestCreatedAt, createdAt);
        existing.isCritical = existing.isCritical || existing.severity >= 8 || existing.intensity >= 72;
      } else {
        grouped.set(kind, {
          key: kind,
          kind,
          label: CONDITION_LABELS[kind],
          description: CONDITION_DESCRIPTIONS[kind],
          partLabels: [partLabel],
          stackCount: 1,
          severity: sev,
          intensity,
          remainingRatio: remRatio,
          remainingSec,
          isPersistent: durationSec <= 0,
          isPositive,
          isCritical: sev >= 8 || intensity >= 72,
          latestCreatedAt: createdAt,
        });
      }
    };

    for (const partId of BODY_PART_ORDER) {
      const part = this.parts[partId];
      for (const c of part.conditions) {
        pushEffect(c.kind, part.label, c.intensity, c.remaining, c.duration, c.isPositive, c.createdAt);
      }
    }

    // Systemic physiological, sensory & emotional HUD indicators
    if (this.happyIntensity > 12) {
      pushEffect('feliz', 'Sistêmico', this.happyIntensity, this.happyTimer, 9.5, true, this.elapsed);
    }
    if (this.adrenaline > 12) {
      pushEffect(
        'adrenalina',
        'Sistêmico',
        this.adrenaline,
        this.adrenalineTimer,
        12,
        true,
        this.elapsed,
      );
    }
    if (this.rageIntensity > 15) {
      pushEffect('raiva', 'Sistêmico', this.rageIntensity, this.rageTimer, 7.5, false, this.elapsed);
    }
    if (this.perceivedPain > 18) {
      pushEffect('dor', 'Sistêmico', clamp(this.perceivedPain, 0, 100), 0, 0, false, this.elapsed);
    }
    if (this.eyesClosedIntensity > 14 && this.stage !== 'inconsciente') {
      pushEffect(
        'olhos_fechados',
        'Cabeça',
        this.eyesClosedIntensity,
        this.eyesClosedTimer,
        4.0,
        false,
        this.elapsed,
      );
    }
    if (this.blindnessIntensity > 18 || this.bloodVolumeL < 2.45) {
      pushEffect(
        'cego',
        'Cabeça',
        Math.max(this.blindnessIntensity, clamp((2.6 - this.bloodVolumeL) * 90, 0, 100)),
        this.blindnessTimer,
        8.0,
        false,
        this.elapsed,
      );
    }
    const drowsyScore = clamp(
      Math.max(0, 3.95 - this.bloodVolumeL) * 55 +
        (this.parts.cabeca.concussion / 100) * 45 +
        Math.max(0, 88 - this.spo2) * 2.5,
      0,
      100,
    );
    if (drowsyScore >= 24 && this.stage !== 'inconsciente') {
      pushEffect('com_sono', 'Sistêmico', drowsyScore, 0, 0, false, this.elapsed);
    }
    if (this.stage === 'inconsciente' || this.consciousness <= 22) {
      pushEffect('dormindo', 'Sistêmico', 95, 0, 0, false, this.elapsed);
    }
    const hasPermanentLimbLoss = BODY_PART_ORDER.some((id) => this.parts[id].limbLoss !== 'none');
    if (
      isPlayerIrrecoverable({
        stage: this.stage,
        bloodVolumeL: this.bloodVolumeL,
        spo2: this.spo2,
        earTrauma: this.parts.cabeca.earTrauma,
        brainDamage: this.brainTraumaAccum,
        brainDead: this.brainDead,
        hasPermanentLimbLoss,
        perceivedPain: this.perceivedPain,
      })
    ) {
      pushEffect(
        'situacao_miseravel',
        'Sistêmico',
        clamp(
          this.perceivedPain * 0.7 +
            Math.max(0, 4.2 - this.bloodVolumeL) * 28 +
            (hasPermanentLimbLoss ? 45 : 0) +
            this.brainTraumaAccum * 0.4,
          40,
          100,
        ),
        0,
        0,
        false,
        this.elapsed,
      );
    }
    if (this.shock > 6) {
      pushEffect('choque', 'Sistêmico', this.shock, this.shock / 10, 10, false, this.elapsed);
    }
    if (this.spo2 < 88) {
      pushEffect(
        'hipoxemia',
        'Sistêmico',
        clamp((92 - this.spo2) * 2.1, 10, 100),
        0,
        0,
        false,
        this.elapsed,
      );
    }

    // Ordered so most severe / newest sits closest to the right edge in horizontal R->L strip
    const list = Array.from(grouped.values());
    list.sort((a, b) => {
      if (a.isPositive !== b.isPositive) return a.isPositive ? -1 : 1; // positive left, negative/severe right
      if (a.severity !== b.severity) return a.severity - b.severity; // ascending -> most severe at rightmost end
      return a.latestCreatedAt - b.latestCreatedAt;
    });
    return list;
  }

  public buildHudState(): MedicalHudState {
    const partsOut = {} as Record<BodyPartId, BodyPartVisualSummary>;
    for (const partId of BODY_PART_ORDER) {
      const p = this.parts[partId];
      partsOut[partId] = {
        id: p.id,
        label: p.label,
        health: Math.round(p.health),
        bleedAmount: Math.round(p.bleedAmount),
        internalBleedAmount: Math.round(p.internalBleedAmount),
        pain: Math.round(p.pain),
        fracture: p.fracture,
        dislocated: p.dislocated,
        splinted: p.splinted,
        burn: Math.round(p.burn),
        hematoma: Math.round(p.hematoma),
        deepCut: Math.round(p.deepCut),
        infection: Math.round(p.infection),
        concussion: Math.round(p.concussion),
        earTrauma: p.earTrauma,
        limbLoss: p.limbLoss,
        lodgedBullets: p.lodgedBullets,
        conditions: p.conditions.map((c) => ({ ...c })),
        needsBleedCare: p.bleedAmount > 0 || p.internalBleedAmount > 0 || (partId === 'tronco' && this.hemothorax > 0),
        needsBoneReset: p.dislocated,
        needsSplint: p.fracture !== 'none' && !p.splinted,
        needsBulletExtraction: p.lodgedBullets > 0,
        needsWoundCare: p.deepCut > 0 || p.infection > 0 || p.burn > 0 || p.concussion > 12 || p.earTrauma === 'temp',
      };
    }

    const headCrit =
      this.parts.cabeca.health < 45 || this.parts.cabeca.concussion > 45 || this.brainTraumaAccum >= 52;
    const trunkCrit =
      this.parts.tronco.health < 45 || this.hemothorax > 25 || this.parts.tronco.internalBleedAmount > 15;

    return {
      stage: this.stage,
      bloodVolumeL: Number(this.bloodVolumeL.toFixed(2)),
      bloodLossPerMin: Number(this.bloodLossPerMin.toFixed(2)),
      bloodPressureSys: this.bloodPressureSys,
      bloodPressureDia: this.bloodPressureDia,
      spo2: Math.round(this.spo2),
      consciousness: Math.round(this.consciousness),
      shock: Math.round(this.shock),
      pain: Math.round(this.perceivedPain),
      adrenaline: Math.round(this.adrenaline),
      temperatureC: Number(this.temperatureC.toFixed(1)),
      hemothorax: Math.round(this.hemothorax),
      brainDamage: Math.round(this.brainTraumaAccum),
      brainDead: this.brainDead,
      resistenciaGeral: this.resistenciaGeral,
      isCriticalHeadOrTrunk: headCrit || trunkCrit || this.stage === 'critico' || this.stage === 'inconsciente',
      canStandUpMedically: this.canStandUpMedically(),
      effects: this.buildGroupedEffects(),
      parts: partsOut,
      revision: this.hudRevision,
    };
  }

  private emitHudIfChanged(force: boolean): void {
    const state = this.buildHudState();
    const sig = [
      state.stage,
      Math.round(state.bloodVolumeL * 10),
      Math.round(state.spo2 / 2),
      Math.round(state.consciousness / 4),
      Math.round(state.shock / 2),
      Math.round(state.pain / 4),
      Math.round(state.adrenaline / 5),
      Math.round(state.hemothorax / 4),
      Math.round(state.brainDamage / 4),
      state.brainDead ? 1 : 0,
      Math.round(this.blindnessIntensity / 10),
      Math.round(this.eyesClosedIntensity / 10),
      Math.round(this.rageIntensity / 10),
      Math.round(this.happyIntensity / 10),
      state.effects.map((e) => `${e.key}:${e.stackCount}:${Math.round(e.intensity / 5)}`).join(','),
      BODY_PART_ORDER.map((id) => {
        const p = state.parts[id];
        return `${id}:${Math.round(p.health / 3)}:${p.fracture}:${p.dislocated ? 1 : 0}:${p.splinted ? 1 : 0}:${p.limbLoss}:${p.lodgedBullets}:${Math.round(p.bleedAmount / 5)}:${Math.round(p.infection / 5)}`;
      }).join('|'),
    ].join(';');

    if (force || sig !== this.lastHudSignature) {
      this.lastHudSignature = sig;
      this.hudRevision += 1;
      state.revision = this.hudRevision;
      for (const cb of this.hudSubscribers) {
        cb(state);
      }
    }
  }
}
