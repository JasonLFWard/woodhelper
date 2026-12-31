export type UnitSystem = 'imperial' | 'metric';

export const MM_PER_INCH = 25.4;
export const inches = (value: number) => value * MM_PER_INCH;

/** Tolerance for comparing lengths, in mm. */
export const EPSILON = 0.01;

const NUMBER = String.raw`(?:\d+(?:\.\d*)?|\.\d+)`;
const INCH_VALUE = String.raw`(?:(\d+)(?:\s+|\s*-\s*))?(\d+)\s*\/\s*(\d+)|(${NUMBER})`;

const METRIC = new RegExp(String.raw`^(${NUMBER})\s*(mm|cm|m)$`);
const FEET = new RegExp(String.raw`^(${NUMBER})\s*(?:'|ft)\s*-?\s*(.*)$`);
const INCHES = new RegExp(String.raw`^(?:${INCH_VALUE})\s*(?:"|in)?$`);
const BARE_NUMBER = new RegExp(`^${NUMBER}$`);

function parseInches(text: string): number | null {
  const match = INCHES.exec(text);
  if (!match) return null;
  const [, whole, numerator, denominator, decimal] = match;
  if (decimal !== undefined) return Number(decimal);
  if (Number(denominator) === 0) return null;
  return Number(whole ?? 0) + Number(numerator) / Number(denominator);
}

/**
 * Parses a length into millimetres. A number without a unit is read as inches
 * or millimetres depending on the unit system. Returns null if not understood.
 */
export function parseLength(input: string, units: UnitSystem): number | null {
  const text = input
    .trim()
    .toLowerCase()
    .replace(/^≈\s*/, '')
    .replace(/[’′]/g, "'")
    .replace(/[”″]/g, '"');

  const metric = METRIC.exec(text);
  if (metric) return Number(metric[1]) * { mm: 1, cm: 10, m: 1000 }[metric[2] as 'mm' | 'cm' | 'm'];

  if (units === 'metric' && BARE_NUMBER.test(text)) return Number(text);

  const feet = FEET.exec(text);
  if (feet) {
    const rest = feet[2] === '' ? 0 : parseInches(feet[2]);
    return rest === null ? null : inches(Number(feet[1]) * 12 + rest);
  }

  const value = parseInches(text);
  return value === null ? null : inches(value);
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** Formats millimetres, prefixing ≈ when the shown value is rounded. */
export function formatLength(mm: number, units: UnitSystem): string {
  if (units === 'metric') {
    const rounded = Math.round(mm * 10) / 10;
    return `${Math.abs(rounded - mm) > EPSILON ? '≈' : ''}${rounded} mm`;
  }
  const thirtySeconds = Math.round((mm / MM_PER_INCH) * 32);
  const approx = Math.abs(inches(thirtySeconds / 32) - mm) > EPSILON ? '≈' : '';
  const whole = Math.floor(thirtySeconds / 32);
  const numerator = thirtySeconds % 32;
  if (numerator === 0) return `${approx}${whole}"`;
  const divisor = gcd(numerator, 32);
  const fraction = `${numerator / divisor}/${32 / divisor}`;
  return `${approx}${whole ? `${whole}-` : ''}${fraction}"`;
}
