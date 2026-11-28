import './request-population.css';
import { useId } from 'react';
import IntegerInput from './IntegerInput';
import { FieldError } from './ui';
import { QuickChips } from './QuickChips';

const presets = ['Por confirmar', '10', '25', '50', '100'] as const;

export default function RequestPopulation({ value, unknown, change, setUnknown, error }: { value: string; unknown: boolean; change: (value: string) => void; setUnknown: (value: boolean) => void; error: unknown }) {
  const id = useId();
  const active = unknown ? 'Por confirmar' : presets.includes(value as typeof presets[number]) ? value : '';
  return <fieldset className="request-population"><legend>Personas afectadas</legend>
    <QuickChips label="Personas afectadas aproximadas" options={presets} value={active} onSelect={picked => {
      if (!picked || picked === 'Por confirmar') { setUnknown(true); return; }
      setUnknown(false); change(picked);
    }}/>
    {!unknown && <IntegerInput id={id} name="population" required min={1} value={value} onValueChange={change} placeholder="Otro número aproximado" aria-label="Personas afectadas, estimación" aria-describedby="error-population"/>}
    <FieldError error={error} field="population"/>
  </fieldset>;
}
