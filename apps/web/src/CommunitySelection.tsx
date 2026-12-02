import type { AssessmentMethod, Commune } from './types';
import { Badge } from './ui';
import AssessmentSummary from './AssessmentSummary';

export default function CommunitySelection({
  communes,
  selected,
  onSelect,
  children,
  allowAll = false,
  method,
}: {
  communes: Commune[];
  selected?: string;
  onSelect: (id: string) => void;
  children?: React.ReactNode;
  allowAll?: boolean;
  method?: AssessmentMethod;
}) {
  const commune = communes.find((c) => c.id === selected);
  return (
    <div className="community-selection">
      <div className="community-selection-row">
        <label>
          Comunidad
          <select value={selected ?? ''} onChange={(e) => onSelect(e.target.value)}>
            {allowAll && <option value="">Todas las áreas de reporte</option>}
            {communes.map((c) => (
              <option value={c.id} key={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {commune && (
          <div className="assessment-badges">
            <Badge state={commune.risk} />
            <Badge state={commune.priority} />
          </div>
        )}
        <div className="community-facts">{children}</div>
      </div>
      <details className="community-reference">
        <summary>Referencia territorial</summary>
        <p className="boundary-note">
          {commune?.boundary ? (
            <>
              <a href={commune.boundary.source} target="_blank" rel="noopener noreferrer">
                {commune.name}: referencia distrital
              </a>
              ; sus localidades se consultan en el catálogo.
            </>
          ) : commune ? (
            <>{commune.name}: referencia puntual, sin perímetro propio acreditado.</>
          ) : (
            'Las localidades y la huella histórica se consultan por separado.'
          )}
        </p>
      </details>
      {commune && <AssessmentSummary commune={commune} method={method} />}
    </div>
  );
}
