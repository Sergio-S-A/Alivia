import { useEffect, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';

function tomorrowIso() {
  const date = new Date(Date.now() + 86_400_000);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function addMonthsIso(months: number) {
  const date = new Date();
  date.setMonth(date.getMonth() + months);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function isoToDisplay(iso: string) {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

function parseFlexibleDate(text: string): string | null {
  const cleaned = text.trim();
  if (!cleaned) return '';
  const isoMatch = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dmyMatch = cleaned.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  let year: number;
  let month: number;
  let day: number;
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else if (dmyMatch) {
    day = Number(dmyMatch[1]);
    month = Number(dmyMatch[2]);
    year = Number(dmyMatch[3]);
  } else {
    return null;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function maskDmy(raw: string) {
  if (/^\d{4}-/.test(raw)) return raw.slice(0, 10);
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export default function ExpiryDateInput({
  value,
  onChange,
  disabled = false,
  label = 'Vencimiento',
  id,
}: {
  value: string;
  onChange: (iso: string) => void;
  disabled?: boolean;
  label?: string;
  id?: string;
}) {
  const [text, setText] = useState(() => isoToDisplay(value));
  const [invalid, setInvalid] = useState('');
  const nativePicker = useRef<HTMLInputElement>(null);
  const minDate = tomorrowIso();

  useEffect(() => {
    setText(isoToDisplay(value));
    if (value && value >= minDate) setInvalid('');
  }, [value, minDate]);

  function handleTextChange(raw: string) {
    const formatted = maskDmy(raw);
    setText(formatted);
    if (!formatted.trim()) {
      setInvalid('');
      onChange('');
      return;
    }
    const parsed = parseFlexibleDate(formatted);
    if (parsed === null) {
      if (formatted.length >= 10) setInvalid('Usa DD/MM/AAAA');
      else setInvalid('');
      if (value) onChange('');
      return;
    }
    if (parsed < minDate) {
      setInvalid('Debe ser fecha futura');
      if (value) onChange('');
      return;
    }
    setInvalid('');
    onChange(parsed);
  }

  function pickPreset(months: number) {
    const next = addMonthsIso(months);
    setInvalid('');
    setText(isoToDisplay(next));
    onChange(next);
  }

  function openCalendar() {
    const input = nativePicker.current;
    if (!input) return;
    const withPicker = input as HTMLInputElement & { showPicker?: () => void };
    if (typeof withPicker.showPicker === 'function') {
      try {
        withPicker.showPicker();
        return;
      } catch {
        // Fallback to focus/click below.
      }
    }
    input.focus();
    input.click();
  }

  return (
    <div className="expiry-date-field">
      <div className="expiry-date-row">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="DD/MM/AAAA"
          aria-label={label}
          disabled={disabled}
          value={text}
          onChange={(event) => handleTextChange(event.target.value)}
          className={invalid ? 'is-invalid' : undefined}
        />
        <div className="expiry-calendar-trigger">
          <button
            type="button"
            className="expiry-calendar-btn"
            disabled={disabled}
            aria-label={`Abrir calendario para ${label}`}
            title="Elegir en calendario"
            onClick={openCalendar}
          >
            <Calendar size={17} aria-hidden="true" />
          </button>
          <input
            ref={nativePicker}
            type="date"
            tabIndex={-1}
            aria-hidden="true"
            min={minDate}
            disabled={disabled}
            value={value}
            onChange={(event) => {
              const next = event.target.value;
              setInvalid('');
              setText(isoToDisplay(next));
              onChange(next);
            }}
          />
        </div>
      </div>
      <div className="expiry-presets">
        <button type="button" disabled={disabled} onClick={() => pickPreset(3)}>
          +3 m
        </button>
        <button type="button" disabled={disabled} onClick={() => pickPreset(6)}>
          +6 m
        </button>
        <button type="button" disabled={disabled} onClick={() => pickPreset(12)}>
          +1 año
        </button>
      </div>
      {invalid && <small className="expiry-error">{invalid}</small>}
    </div>
  );
}
