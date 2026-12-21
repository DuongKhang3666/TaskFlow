import { useId } from 'react';
import { CheckIcon } from './icons';

/**
 * Tone swatches as a native radio group (arrow keys, one tab stop). The chosen swatch carries a
 * check mark, so the selection never depends on color alone.
 */
export function ColorPicker<T extends string>({
  label,
  colors,
  value,
  onChange,
  labelFor,
}: {
  /** Already translated group name; shown above the swatches. */
  label: string;
  colors: readonly T[];
  /** `null` when nothing is chosen. */
  value: T | null;
  onChange: (color: T) => void;
  /** Translated name of a color. */
  labelFor: (color: T) => string;
}) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-sm font-semibold text-ink">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {colors.map((color) => (
          <label
            key={color}
            data-tone={color}
            title={labelFor(color)}
            className="relative inline-flex size-9 cursor-pointer items-center justify-center rounded-[10px] bg-tone transition-transform hover:scale-105 has-checked:bg-tone-deep has-checked:outline-2 has-checked:outline-offset-2 has-checked:outline-tone-deep has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand"
          >
            <input
              type="radio"
              name={name}
              value={color}
              checked={color === value}
              onChange={() => onChange(color)}
              aria-label={labelFor(color)}
              className="absolute inset-0 cursor-pointer appearance-none rounded-[10px] outline-none"
            />
            {color === value ? (
              <CheckIcon
                width={18}
                height={18}
                className="pointer-events-none relative text-white"
              />
            ) : null}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
