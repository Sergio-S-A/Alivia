export const situationPresets = [
  'Lluvias / inundación',
  'Sismo',
  'Incendio',
  'Sin agua o luz',
  'Vía bloqueada',
  'Familias albergadas',
] as const;

export const OTHER_SITUATION_OPTION = 'Otros';

export interface ParsedSituation {
  selectedPresets: string[];
  otherText: string;
  hasOther: boolean;
}

const presetSet = new Set<string>(situationPresets);

/**
 * Splits a stored situation string ("Preset A · Preset B · detalle libre")
 * into recognized preset chips and optional custom text for "Otros".
 */
export function parseSituationValue(value: string): ParsedSituation {
  const parts = value
    .split(' · ')
    .map((part) => part.trim())
    .filter(Boolean);
  const selectedPresets: string[] = [];
  const customParts: string[] = [];
  for (const part of parts) {
    if (presetSet.has(part)) {
      if (!selectedPresets.includes(part)) selectedPresets.push(part);
    } else {
      customParts.push(part);
    }
  }
  const otherText = customParts.join(' · ');
  return {
    selectedPresets,
    otherText,
    hasOther: otherText.length > 0,
  };
}

/**
 * Composes selected presets and optional "Otros" text into a single
 * clean situation string without letting free text mutate preset labels.
 */
export function composeSituationValue(
  selectedPresets: readonly string[],
  otherSelected: boolean,
  otherText: string,
): string {
  const orderedPresets = situationPresets.filter((preset) => selectedPresets.includes(preset));
  const cleanedOther = otherSelected ? otherText.trim() : '';
  return cleanedOther ? [...orderedPresets, cleanedOther].join(' · ') : orderedPresets.join(' · ');
}
