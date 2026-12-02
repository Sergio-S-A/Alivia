import {
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
} from 'react';
import { MAX_SAFE_QUANTITY, sanitizeNonNegativeInteger } from './numeric-input';

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'inputMode' | 'value' | 'onChange' | 'min' | 'max'
> & {
  value: string | number;
  onValueChange: (value: string) => void;
  min?: number;
  max?: number;
  excludeZero?: boolean;
  validationMessage?: string;
};

export default function IntegerInput({
  value,
  onValueChange,
  min = 0,
  max = MAX_SAFE_QUANTITY,
  excludeZero = false,
  validationMessage,
  onKeyDown,
  onBeforeInput,
  ...props
}: Props) {
  const safeMin = Math.max(0, min);
  const safeMax = Math.max(0, max);
  const [text, setText] = useState(String(value));
  const [notice, setNotice] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const messageId = useId();

  const limitMessage =
    validationMessage ??
    (safeMax < MAX_SAFE_QUANTITY
      ? safeMax === 0
        ? 'No hay cantidad disponible para ingresar aquí.'
        : `Máximo permitido: ${safeMax}.`
      : safeMin > 1
        ? `Indica una cantidad de ${safeMin} o más.`
        : safeMin === 1 || excludeZero
          ? 'Indica una cantidad mayor que cero.'
          : 'Solo se permiten números enteros.');

  const numericValue = text === '' ? NaN : Number(text);
  const invalid =
    text !== '' &&
    (!/^\d+$/.test(text) ||
      !Number.isSafeInteger(numericValue) ||
      numericValue < safeMin ||
      numericValue > safeMax ||
      (excludeZero && numericValue === 0));
  const message = notice || (invalid ? limitMessage : '');

  useEffect(() => {
    setText((current) => {
      if (
        typeof value === 'number' &&
        current === '' &&
        value === 0 &&
        typeof document !== 'undefined' &&
        document.activeElement === input.current
      ) {
        return '';
      }
      if (typeof value === 'number' && current !== '' && Number(current) === value) return current;
      return String(value);
    });
    setNotice('');
  }, [value]);

  useEffect(() => {
    input.current?.setCustomValidity(invalid ? limitMessage : '');
  }, [invalid, limitMessage]);

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // Block any printable non-digit key silently (letters, '-', '+', '.', ',', spaces, symbols)
    if (event.key.length === 1 && !/^\d$/.test(event.key)) {
      event.preventDefault();
    }
  }

  return (
    <>
      <input
        {...props}
        ref={input}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        value={text}
        aria-invalid={Boolean(message) || props['aria-invalid'] || undefined}
        aria-describedby={
          [props['aria-describedby'], message ? messageId : ''].filter(Boolean).join(' ') ||
          undefined
        }
        onBlur={(event) => {
          props.onBlur?.(event);
          if (typeof value === 'number' && text === '') {
            setText(String(value));
          }
        }}
        onKeyDown={handleKeyDown}
        onBeforeInput={(event) => {
          onBeforeInput?.(event);
          if (event.defaultPrevented) return;
          const data = (event as unknown as { data?: string | null }).data;
          if (typeof data === 'string' && data.length > 0 && !/\d/.test(data)) {
            event.preventDefault();
          }
        }}
        onChange={(event) => {
          const raw = event.target.value;
          const result = sanitizeNonNegativeInteger(raw, {
            min: safeMin,
            max: safeMax,
            excludeZero,
          });
          if (!result.accepted) {
            if (result.reason === 'max') setNotice(limitMessage);
            else if (result.reason === 'min-zero' && validationMessage)
              setNotice(validationMessage);
            return;
          }
          // If user pasted/typed non-digits mixed with current value and nothing actually changed, stay silent.
          setText(result.value);
          setNotice('');
          onValueChange(result.value);
        }}
      />
      {message && (
        <span id={messageId} className="field-error" role="alert">
          {message}
        </span>
      )}
    </>
  );
}
