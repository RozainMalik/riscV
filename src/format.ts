export type NumFormat = 'hex' | 'dec' | 'udec' | 'bin';

export const hex = (v: number, digits = 8) => '0x' + (v >>> 0).toString(16).padStart(digits, '0');

export function formatValue(v: number, f: NumFormat): string {
  switch (f) {
    case 'hex':
      return hex(v);
    case 'dec':
      return String(v | 0);
    case 'udec':
      return String(v >>> 0);
    case 'bin':
      return (v >>> 0).toString(2).padStart(32, '0').replace(/(.{8})(?!$)/g, '$1 ');
  }
}

export function parseAddress(input: string, symbols?: Map<string, number>): number | null {
  const s = input.trim();
  if (!s) return null;
  if (symbols?.has(s)) return symbols.get(s)!;
  const n = /^0x[0-9a-f]+$/i.test(s) ? parseInt(s, 16) : /^\d+$/.test(s) ? parseInt(s, 10) : NaN;
  return Number.isNaN(n) ? null : n >>> 0;
}
