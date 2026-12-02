import './quick-chips.css';

/** Touch-friendly 1-tap preset chips to avoid typing under emergency stress. */
export function QuickChips({
  label,
  options,
  value,
  onSelect,
  multi = false,
  disabled = false,
}: {
  label: string;
  options: readonly string[];
  value: string;
  onSelect: (next: string) => void;
  multi?: boolean;
  disabled?: boolean;
}) {
  const parts = multi
    ? value
        .split(' · ')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  function toggle(option: string) {
    if (!multi) {
      onSelect(value === option ? '' : option);
      return;
    }
    const next = parts.includes(option)
      ? parts.filter((item) => item !== option)
      : [...parts, option];
    onSelect(next.join(' · '));
  }
  return (
    <div className="quick-chips" role="group" aria-label={label}>
      {options.map((option) => {
        const active = multi ? parts.includes(option) : value.trim() === option;
        return (
          <button
            key={option}
            type="button"
            className={`quick-chip${active ? ' active' : ''}`}
            aria-pressed={active}
            disabled={disabled}
            onClick={() => toggle(option)}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}
