import { useEffect, useId, useRef, useState, type InputHTMLAttributes } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'inputMode' | 'value' | 'onChange' | 'min' | 'max'> & {
  value: string | number;
  onValueChange: (value: string) => void;
  min?: number;
  max?: number;
  excludeZero?: boolean;
  validationMessage?: string;
};

export default function IntegerInput({ value, onValueChange, min = 0, max = 1_000_000_000, excludeZero = false, validationMessage, ...props }: Props) {
  const [text, setText] = useState(String(value)), [notice, setNotice] = useState('');
  const input = useRef<HTMLInputElement>(null), messageId = useId();
  const signed = min < 0, syntax = signed ? /^-?\d+$/ : /^\d+$/;
  const rangeMessage = validationMessage ?? (excludeZero ? `Indica un entero distinto de cero. Puedes reducir hasta ${Math.abs(min)}.` : max >= 1_000_000_000 ? min > 1 ? `Indica una cantidad entera de ${min} o más.` : min === 1 ? 'Indica un número entero mayor que cero.' : 'Indica un número entero igual o mayor que cero.' : `Indica un número entero entre ${min} y ${max}.`);
  const invalid = text !== '' && (!syntax.test(text) || !Number.isSafeInteger(Number(text)) || Number(text) < min || Number(text) > max || excludeZero && Number(text) === 0);
  const message = notice || (invalid ? rangeMessage : '');

  useEffect(() => {
    setText(current => typeof value === 'number' && Number(current) === value ? current : String(value));
    setNotice('');
  }, [value]);
  useEffect(() => { input.current?.setCustomValidity(invalid ? rangeMessage : ''); }, [invalid, rangeMessage]);

  return <>
    <input {...props} ref={input} type="text" inputMode={signed ? 'text' : 'numeric'} pattern={signed ? '-?[0-9]+' : '[0-9]+'} value={text}
      aria-invalid={Boolean(message) || props['aria-invalid'] || undefined}
      aria-describedby={[props['aria-describedby'], message ? messageId : ''].filter(Boolean).join(' ') || undefined}
      onChange={event => {
        const next = event.target.value;
        // A positive prefix can be below a reservation minimum while the user types.
        const belowMinimum = Number(next) < min && !(min > 1 && Number(next) > 0);
        if (next !== '' && !(signed && next === '-') && (!syntax.test(next) || !Number.isSafeInteger(Number(next)) || belowMinimum || Number(next) > max || excludeZero && Number(next) === 0)) {
          setNotice(rangeMessage); return;
        }
        setText(next); setNotice(''); onValueChange(next);
      }}/>
    {message && <span id={messageId} className="field-error" role="alert">{message}</span>}
  </>;
}
