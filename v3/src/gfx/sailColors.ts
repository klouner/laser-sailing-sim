// Цвета паруса на выбор. Белый — парус класса; остальные для того, чтобы узнавать друг друга на общей воде.
// Номер в списке уходит на сервер общей акватории, поэтому порядок менять нельзя: только дописывать в конец.
// secret — цвета нет в меню: он появляется только на устройстве, где открыли ссылку ?sail=<id>.
export interface SailColor { id: string; name: string; hex: string; locked?: boolean; secret?: boolean }
export const SAIL_COLORS: SailColor[] = [
  { id: 'white', name: 'Белый', hex: '#eeeeea' },
  { id: 'burgundy', name: 'Бургунди', hex: '#7b1e30', secret: true },
  { id: 'navy', name: 'Синий', hex: '#21407f' },
  { id: 'teal', name: 'Бирюзовый', hex: '#178a91' },
  { id: 'green', name: 'Зелёный', hex: '#2f8a4c' },
  { id: 'yellow', name: 'Жёлтый', hex: '#f0c626' },
  { id: 'orange', name: 'Оранжевый', hex: '#e2560f' },
  { id: 'graphite', name: 'Графитовый', hex: '#2c2f35' },
  { id: 'gold', name: 'Золотой', hex: '#c9a23a', locked: true },     // награда за все найденные места акватории
];
export const sailIndex = (v: unknown): number => {
  const n = typeof v === 'string' && !/^\d+$/.test(v) ? SAIL_COLORS.findIndex((c) => c.id === v.toLowerCase()) : Number(v);
  return Number.isInteger(n) && n >= 0 && n < SAIL_COLORS.length ? n : 0;
};
export const sailHex = (i: number): string => (SAIL_COLORS[i] || SAIL_COLORS[0]).hex;
/** составляющие цвета 0..1 и яркость, как её видит глаз */
export function sailRgb(hex: string): { r: number; g: number; b: number; lum: number } {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return { r, g, b, lum: 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) };
}
