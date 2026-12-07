export const DEFAULT_ACCENT = '#01D5AC';
export const DARK_INK = '#1A202C';

export function parseHex(color: string): [number, number, number] | null {
  const match = /^#(?:([0-9a-f]{3})|([0-9a-f]{6}))$/i.exec(color.trim());
  if (!match) return null;
  const short = match[1];
  const hex = short ? short.split('').map((c) => c + c).join('') : match[2]!;
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ];
}

export function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(a: string, b: string): number {
  const x = relativeLuminance(parseHex(a) ?? [0, 0, 0]) + 0.05;
  const y = relativeLuminance(parseHex(b) ?? [0, 0, 0]) + 0.05;
  return Math.max(x, y) / Math.min(x, y);
}

export function textColorOn(background: string): string {
  return contrastRatio(DARK_INK, background) > contrastRatio('#ffffff', background) ? DARK_INK : '#ffffff';
}

export function readableOn(color: string, background: string): string {
  return contrastRatio(color, background) >= 4.5 ? color : textColorOn(background);
}

export function safeAccentColor(input: string | null | undefined): string {
  if (typeof input !== 'string') return DEFAULT_ACCENT;
  return parseHex(input) ? input.trim() : DEFAULT_ACCENT;
}
