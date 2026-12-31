import { describe, expect, it } from 'vitest';
import { formatLength, inches, parseLength } from './units';

describe('parseLength', () => {
  it.each([
    ['24', inches(24)],
    ['2-1/2"', inches(2.5)],
    ['2 1/2', inches(2.5)],
    ['3/4 in', inches(0.75)],
    [`3' 2-1/2"`, inches(38.5)],
    ["8'", inches(96)],
    ['≈12-1/32"', inches(12 + 1 / 32)],
    ['965mm', 965],
    ['96.5 cm', 965],
    ['1.2m', 1200],
  ])('reads %s', (text, mm) => {
    expect(parseLength(text, 'imperial')).toBeCloseTo(mm, 6);
  });

  it('uses the unit system only for bare numbers', () => {
    expect(parseLength('600', 'metric')).toBe(600);
    expect(parseLength('2"', 'metric')).toBeCloseTo(50.8, 6);
  });

  it.each(['', 'abc', '1/0', '-4', "3' x", '12 13'])('rejects %j', (text) => {
    expect(parseLength(text, 'imperial')).toBeNull();
  });
});

describe('formatLength', () => {
  it('shows reduced fractions and marks rounding', () => {
    expect(formatLength(inches(19.5), 'imperial')).toBe('19-1/2"');
    expect(formatLength(inches(0.75), 'imperial')).toBe('3/4"');
    expect(formatLength(inches(11.999), 'imperial')).toBe('≈12"');
    expect(formatLength(500, 'imperial')).toBe('≈19-11/16"');
    expect(formatLength(inches(3.5), 'metric')).toBe('88.9 mm');
    expect(formatLength(inches(23 / 32), 'metric')).toBe('≈18.3 mm');
  });
});
