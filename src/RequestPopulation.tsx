import './request-population.css';
import { useId } from 'react';
import IntegerInput from './IntegerInput';
import { FieldError } from './ui';

export default function RequestPopulation({ value, unknown, change, setUnknown, error }: { value: string; unknown: boolean; change: (value: string) => void; setUnknown: (value: boolean) => void; error: unknown }) {
  const id = useId();
  return <fieldset className="request-population"><legend>Personas afectadas</legend><div>
    <IntegerInput id={id} name="population" required={!unknown} disabled={unknown} min={1} value={unknown ? '' : value} onValueChange={change} placeholder={unknown ? 'Por confirmar' : 'Número aproximado'} aria-label="Personas afectadas, estimación" aria-describedby="error-population"/>
    <label className="check"><input type="checkbox" checked={unknown} onChange={event => { setUnknown(event.target.checked); if (!event.target.checked) requestAnimationFrame(() => document.getElementById(id)?.focus({ preventScroll: true })); }}/>Por confirmar</label>
  </div><FieldError error={error} field="population"/></fieldset>;
}
