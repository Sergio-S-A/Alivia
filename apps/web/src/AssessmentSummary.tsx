import { useEffect, useId, useRef, useState } from 'react';
import type { AssessmentMethod, Commune, PriorityAssessment } from './types';

export function PriorityReason({
  assessment,
  context,
}: {
  assessment?: PriorityAssessment;
  context?: string;
}) {
  const id = useId(),
    panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event.target instanceof Node && panel.current?.contains(event.target)) return;
      panel.current?.hidePopover();
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);
  if (!assessment) return null;
  return (
    <span className="priority-help">
      <button
        type="button"
        className="priority-help-trigger"
        popoverTarget={id}
        aria-expanded={open}
        aria-label={`Motivo de prioridad${context ? ` de ${context}` : ''}`}
        onClick={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (panel.current) {
            const viewport = document.documentElement,
              width = Math.min(320, viewport.clientWidth - 16);
            panel.current.style.width = `${width}px`;
            panel.current.style.left = `${Math.max(8, Math.min(viewport.clientWidth - width - 8, bounds.left))}px`;
            panel.current.style.top = `${Math.max(8, Math.min(viewport.clientHeight - 220, bounds.bottom + 8))}px`;
          }
        }}
      >
        ¿Por qué?
      </button>
      <div
        id={id}
        popover="auto"
        ref={panel}
        className="priority-popover"
        onToggle={() => setOpen(panel.current?.matches(':popover-open') ?? false)}
      >
        <strong>Motivo de prioridad{context && ` · ${context}`}</strong>
        <p>{assessment.reasons.join(' ')}</p>
        <button
          type="button"
          className="btn secondary"
          popoverTarget={id}
          popoverTargetAction="hide"
        >
          Cerrar
        </button>
      </div>
    </span>
  );
}

export default function AssessmentSummary({
  commune,
  method,
}: {
  commune: Commune;
  method?: AssessmentMethod;
}) {
  const risk = commune.riskAssessment,
    attention = commune.priorityAssessment;
  if (!risk || !attention) return null;
  const access: Record<string, string> = {
    NORMAL: 'Normal',
    LIMITADO: 'Limitado',
    AISLADO: 'Aislado',
    SIN_DATOS: 'Sin datos',
  };
  return (
    <details className="assessment-details">
      <summary>Evaluación territorial y necesidades</summary>
      <div className="assessment-columns">
        <div>
          <strong>Riesgo territorial estimado</strong>
          <p>{risk.reasons.join(' ')}</p>
        </div>
        <div>
          <strong>Prioridad de atención</strong>
          <p>{attention.reasons.join(' ')}</p>
          <p>
            Accesibilidad: {access[attention.factors.access] ?? attention.factors.access}. Personas
            reportadas: {attention.factors.population ?? 'Por confirmar'}.
          </p>
          <small>
            {attention.factors.displacedPeople ?? 'Sin dato de'} personas desplazadas ·{' '}
            {attention.factors.vulnerablePeople ?? 'sin dato de'} personas vulnerables.
          </small>
        </div>
      </div>
      {method && (
        <>
          <p className="assessment-limitation">
            Clasificación orientativa. Consulta la evaluación oficial para decisiones de seguridad.
          </p>
          <div className="territory-links">
            <a href={method.riskSource} target="_blank" rel="noopener noreferrer">
              CENEPRED · referencia metodológica
            </a>
            <a href={method.prioritySource} target="_blank" rel="noopener noreferrer">
              INDECI · EDAN
            </a>
          </div>
        </>
      )}
    </details>
  );
}
