import './request-population.css';
import { useId } from 'react';
import IntegerInput from './IntegerInput';
import { FieldError } from './ui';
import { QuickChips } from './QuickChips';

const presets = ['Por confirmar', '10', '25', '50', '100'] as const;

export default function RequestPopulation({
  value,
  unknown,
  change,
  setUnknown,
  onUpdate,
  error,
}: {
  value: string;
  unknown: boolean;
  change: (value: string) => void;
  setUnknown: (value: boolean) => void;
  onUpdate?: (next: { population: string; populationUnknown: boolean }) => void;
  error: unknown;
}) {
  const id = useId();
  const normalized = value.trim();
  const active =
    unknown || !normalized
      ? 'Por confirmar'
      : presets.includes(normalized as (typeof presets)[number])
        ? normalized
        : '';

  function commit(population: string, populationUnknown: boolean) {
    if (onUpdate) {
      onUpdate({ population, populationUnknown });
      return;
    }
    setUnknown(populationUnknown);
    change(population);
  }

  return (
    <fieldset className="request-population">
      <legend>Personas afectadas</legend>
      <QuickChips
        label="Personas afectadas aproximadas"
        options={presets}
        value={active}
        onSelect={(picked) => {
          if (!picked || picked === 'Por confirmar') {
            commit('', true);
            return;
          }
          commit(picked, false);
        }}
      />
      <div className="request-population-manual">
        <label htmlFor={id}>
          <span>Otro número aproximado</span>
          <IntegerInput
            id={id}
            name="population"
            min={1}
            max={1_000_000}
            value={unknown ? '' : value}
            onValueChange={(next) => {
              const cleaned = next.trim();
              if (!cleaned) {
                commit('', true);
                return;
              }
              commit(cleaned, false);
            }}
            placeholder="Ej. 35, 150…"
            aria-label="Personas afectadas, estimación"
            aria-describedby="error-population"
          />
        </label>
      </div>
      <FieldError error={error} field="population" />
    </fieldset>
  );
}
