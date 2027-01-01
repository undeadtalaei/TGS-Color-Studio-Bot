/** The theme collection: 200 looks, 4 free for everyone, the rest earned by playing. */
import type { FxStyle, VibePalette } from "./fx.js";

export type Theme = { id: string; name: string; rarity: number; style: FxStyle; free?: boolean };
export const TOTAL_THEMES = 200;
export const RARITY_ICONS = ["⚪️", "🔵", "🟣", "🟡"];

const hex = (h: number, s: number, l: number): string => {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
};

const NOUNS = ["مه", "شفق", "موج", "آتش", "یخ", "گلبرگ", "شهاب", "مرجان", "سراب", "کهربا", "ابر", "جنگل", "رعد", "صدف", "غبار", "چشمه", "شعله", "مهتاب", "آبنبات", "کویر"];
const ADJECTIVES = ["یاقوتی", "فیروزه‌ای", "زمردی", "ارغوانی", "زعفرانی", "نیلی", "مرواریدی", "عقیقی", "لاجوردی", "مسی", "صورتی", "طلایی"];

const palette = (name: string, n: number, rarity: number): VibePalette => {
  const hue = (n * 137.5) % 360; // golden angle keeps neighbours far apart
  const saturation = [0.62, 0.74, 0.85, 0.95][rarity];
  const lightness = 0.5 + ((n % 5) - 2) * 0.04;
  return {
    name,
    body: hex(hue, saturation, lightness),
    outline: hex((hue + 340) % 360, saturation, 0.2),
    accent: hex((hue + [30, 150, 180, 210][n % 4]) % 360, 0.9, 0.62),
    light: hex((hue + 20) % 360, 0.9, 0.88),
  };
};

const FREE: Theme[] = [
  { id: "rainbow", name: "🌈 رنگین‌کمون", rarity: 1, style: {} },
  { id: "disco", name: "🪩 دیسکو", rarity: 1, style: { disco: true } },
  { id: "forest", name: "🌿 جنگل", rarity: 0, free: true, style: { palette: { name: "جنگل", body: "#5DBB4F", outline: "#1F5A32", accent: "#FFC94A", light: "#DDF7B5" } } },
  { id: "night", name: "🌌 کهکشان", rarity: 0, free: true, style: { palette: { name: "کهکشان", body: "#5B4BD6", outline: "#1B1446", accent: "#FF5FA2", light: "#9FE8FF" } } },
  { id: "sunset", name: "🌇 غروب", rarity: 0, free: true, style: { palette: { name: "غروب", body: "#FF7A3D", outline: "#8A2C4A", accent: "#FFD166", light: "#FFE8B0" } } },
  { id: "sea", name: "🌊 دریا", rarity: 0, free: true, style: { palette: { name: "دریا", body: "#21C1C9", outline: "#0B4F71", accent: "#FFD27F", light: "#C8F7F5" } } },
];

/** Rarer themes move: still, breathing, waving, then blinking legends. */
const GENERATED: Theme[] = [106, 52, 28, 8].flatMap((count, rarity, all) => {
  const before = all.slice(0, rarity).reduce((a, b) => a + b, 0);
  return Array.from({ length: count }, (_, i) => {
    const n = before + i;
    const name = `${NOUNS[n % NOUNS.length]} ${ADJECTIVES[(Math.floor(n / NOUNS.length) + (n % NOUNS.length)) % ADJECTIVES.length]}`;
    const motion: FxStyle = [{}, { pulse: true }, { swing: true }, { disco: true }][rarity];
    return { id: `t${n + 1}`, name, rarity, style: { ...motion, palette: palette(name, n, rarity) } };
  });
});

export const THEMES: Theme[] = [...FREE, ...GENERATED];
export const themeById = (id: string) => THEMES.find((t) => t.id === id);
export const ownedThemes = (owned: string[] = []) => THEMES.filter((t) => t.free || owned.includes(t.id)).sort((a, b) => b.rarity - a.rarity);

/** A random theme the player does not have yet, preferring the asked rarity. */
export function pickLocked(owned: string[], rarity: number | null, random = Math.random): Theme | null {
  const locked = THEMES.filter((t) => !t.free && !owned.includes(t.id));
  const wanted = rarity === null ? locked.filter((t) => t.rarity < 2) : locked.filter((t) => t.rarity === rarity);
  const pool = wanted.length ? wanted : locked;
  return pool.length ? pool[Math.floor(random() * pool.length)] : null;
}

export const levelOf = (points: number) => Math.floor(Math.sqrt(points / 20)) + 1;
export const pointsForLevel = (level: number) => 20 * (level - 1) ** 2;
