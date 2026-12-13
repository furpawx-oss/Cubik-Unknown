import { ConditionKind } from '../scene/medicalSystem';

const GIF_SPRITES: Partial<Record<ConditionKind, string>> = {
  corte_raso: '/assets/aistudio/corte_8bbae7be.gif',
  corte_profundo: '/assets/aistudio/corte_8bbae7be.gif',
  queimadura: '/assets/aistudio/fogo_45c77b81.gif',
  hematoma: '/assets/aistudio/hematoma_d2e5c043.gif',
  hemotorax: '/assets/aistudio/sangue_no_pulm_o_15809536.gif',
  fratura_cranio: '/assets/aistudio/fratura_no_cranio_7fdc0828.gif',
  dano_cerebral: '/assets/aistudio/dano_cerebral_fbee9026.gif',
  morte_cerebral: '/assets/aistudio/morte_cerebral_aa8364cb.gif',
  choque: '/assets/aistudio/alerta_3f5df577.gif',
  confuso: '/assets/aistudio/confuso_1aaaa315.gif',
  deslocamento: '/assets/aistudio/osso_deslocado_0a2d8c78.gif',
  hemorragia_interna: '/assets/aistudio/Sangramento_interno_3150ad04.gif',
  sangramento_catastrofico: '/assets/aistudio/sangramento_catastrofico_d852b1a0.gif',
  fratura: '/assets/aistudio/osso_quebrado_117f699a.gif',
  fratura_exposta: '/assets/aistudio/osso_quebrado_117f699a.gif',
  sangramento_severo: '/assets/aistudio/sangramento_severo_b35626aa.gif',
  sangramento_moderado: '/assets/aistudio/sangramento_moderado_b8705c04.gif',
  sangramento_leve: '/assets/aistudio/sangramento_leve_120a011d.gif',
  perda_auditiva_temporaria: '/assets/aistudio/perda_auditiva_temporaria_e5780d62.gif',
  perda_auditiva_permanente: '/assets/aistudio/perda_auditiva_permanente_49b549e9.gif',
  situacao_miseravel: '/assets/aistudio/situa__o_miseravel_eb8a804b.gif',
  dor: '/assets/aistudio/sentindo_dor_6c78d6aa.gif',
  dormindo: '/assets/aistudio/dormindo_4ea20062.gif',
  com_sono: '/assets/aistudio/com_sono_62ea45aa.gif',
  cego: '/assets/aistudio/cego_5ee2a7ac.gif',
  adrenalina: '/assets/aistudio/adrenalina_7d02565b.gif',
  olhos_fechados: '/assets/aistudio/olhos_fechados_b4017254.gif',
  raiva: '/assets/aistudio/raiva_5d2a5b76.gif',
  feliz: '/assets/aistudio/feliz_2b40bf91.gif',
  membro_perdido: '/assets/aistudio/perda_de_membro_303aca6c.gif',
  bala_alojada: '/assets/aistudio/bala_alojada_26f51647.gif',
  concussao: '/assets/aistudio/concuss_o_0d00ed14.gif',
  hipoxemia: '/assets/aistudio/falta_de_oxigenio_2c5820b8.gif',
  infeccao: '/assets/aistudio/infec__o_24331413.gif',
  regeneracao: '/assets/aistudio/estabiliza__o_8bdba62a.gif',
  tala: '/assets/aistudio/tala_1c20916c.gif',
};

export interface ConditionIconProps {
  kind: ConditionKind;
  className?: string;
}

export function ConditionIcon({ kind, className = 'w-14 h-14' }: ConditionIconProps) {
  const gifUrl = GIF_SPRITES[kind];
  if (gifUrl) {
    return (
      <div className={`relative rounded-full overflow-hidden ${className}`}>
        <img
          src={gifUrl}
          alt={kind}
          draggable={false}
          className="w-full h-full object-cover scale-[1.11] select-none pointer-events-none"
        />
        {kind === 'fratura_exposta' && (
          <span
            className="absolute bottom-0.5 right-0.5 w-3 h-3 rounded-full bg-red-600 border-2 border-white shadow"
            aria-hidden="true"
          />
        )}
      </div>
    );
  }

  // Round white bubble SVGs matching the hand-drawn GIF bubble aesthetic
  const renderSvg = () => {
    switch (kind) {
      case 'bala_alojada':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full text-amber-700" fill="none">
            <path
              d="M7 17L13.5 10.5C15.2 8.8 18 8 19 9C20 10 19.2 12.8 17.5 14.5L11 21L7 17Z"
              fill="currentColor"
              fillOpacity="0.28"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinejoin="round"
            />
            <path d="M5 5L9 9M9 5L5 9" stroke="#dc2626" strokeWidth="2" strokeLinecap="round" />
          </svg>
        );
      case 'membro_perdido':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full text-red-700" fill="none">
            <path
              d="M7 5V13C7 14.5 8 15.5 9.5 15.5H14.5C16 15.5 17 14.5 17 13V5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path d="M12 15.5V19.5M9.5 19.5H14.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M5 10.5H19" stroke="#dc2626" strokeWidth="2" strokeDasharray="2 2" />
          </svg>
        );
      case 'choque':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full text-rose-600" fill="none">
            <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.9" strokeDasharray="3 2" />
            <path d="M12 7.5V12.5M12 16V16.2" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        );
      case 'hemotorax':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full text-red-600" fill="none">
            <path
              d="M8.5 5C6.2 7 5 9.8 5 13C5 16.5 7 18.5 9.5 18.5C10.5 18.5 11 17.8 11 16.5V7.5C11 5.8 9.8 4.4 8.5 5Z"
              fill="currentColor"
              fillOpacity="0.28"
              stroke="currentColor"
              strokeWidth="1.8"
            />
            <path
              d="M15.5 5C17.8 7 19 9.8 19 13C19 16.5 17 18.5 14.5 18.5C13.5 18.5 13 17.8 13 16.5V7.5C13 5.8 14.2 4.4 15.5 5Z"
              stroke="currentColor"
              strokeWidth="1.8"
            />
            <path d="M5.5 14.5H10.5" stroke="#dc2626" strokeWidth="2" />
          </svg>
        );
      case 'hipoxemia':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full text-sky-600" fill="none">
            <path
              d="M12 4C8.5 8.5 6.5 11.8 6.5 14.8C6.5 17.8 9 20 12 20C15 20 17.5 17.8 17.5 14.8C17.5 11.8 15.5 8.5 12 4Z"
              fill="currentColor"
              fillOpacity="0.22"
              stroke="currentColor"
              strokeWidth="1.8"
            />
            <path d="M9.5 14.5H14.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
          </svg>
        );
      case 'infeccao':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full text-lime-600" fill="none">
            <circle cx="12" cy="12" r="4.2" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.8" />
            <path
              d="M12 4V7.5M12 16.5V20M4 12H7.5M16.5 12H20M6.4 6.4L8.8 8.8M15.2 15.2L17.6 17.6M17.6 6.4L15.2 8.8M8.8 15.2L6.4 17.6"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        );
      case 'queimadura':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full text-orange-600" fill="none">
            <path
              d="M12.5 3.5C12.5 7 9.5 8.6 9.5 11.5C9.5 12.4 10 13.2 10.6 13.7C10.3 12.6 11 11.4 12.2 10.8C12 12.4 13.8 13.5 13.8 15.2C13.8 16.8 12.6 18.2 11.3 18.7C14.8 19.1 17.5 16.5 17.5 12.8C17.5 8.8 14.5 6.4 12.5 3.5Z"
              fill="currentColor"
              fillOpacity="0.3"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <path
              d="M8.8 9.8C7.2 11.2 6.5 13 6.5 14.8C6.5 17.7 8.8 20 12 20"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          </svg>
        );
      case 'hematoma':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full text-purple-700" fill="none">
            <circle cx="11.5" cy="12" r="6.2" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1.8" />
            <circle cx="14.5" cy="14" r="2.6" fill="currentColor" fillOpacity="0.5" />
          </svg>
        );
      case 'corte_raso':
      case 'corte_profundo':
        return (
          <svg
            viewBox="0 0 24 24"
            className={`w-full h-full ${kind === 'corte_profundo' ? 'text-red-700' : 'text-rose-600'}`}
            fill="none"
          >
            <path
              d="M5.5 18.5L18.5 5.5"
              stroke="currentColor"
              strokeWidth={kind === 'corte_profundo' ? '2.6' : '1.9'}
              strokeLinecap="round"
            />
            <path d="M9 12L12 15M12 9L15 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        );
      case 'concussao':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full text-amber-600" fill="none">
            <circle cx="12" cy="13" r="5.2" stroke="currentColor" strokeWidth="1.8" />
            <path d="M5 7.5C8 5.2 16 5.2 19 7.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M7.5 10.5L10 9M16.5 10.5L14 9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        );
      case 'tala':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full text-cyan-600" fill="none">
            <rect x="8.5" y="4" width="7" height="16" rx="2" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.8" />
            <path d="M8.5 8.5H15.5M8.5 15.5H15.5" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        );
      case 'regeneracao':
      default:
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full text-emerald-600" fill="none">
            <path d="M12 5V19M5 12H19" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
          </svg>
        );
    }
  };

  return (
    <div
      className={`relative rounded-full bg-white border-2 border-neutral-900 flex items-center justify-center p-1 shadow-sm ${className}`}
    >
      {renderSvg()}
    </div>
  );
}
