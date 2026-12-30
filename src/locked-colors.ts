/**
 * Color rules that no AI answer or stored profile may override:
 * eye whites, glare, teeth, pupils and black lines keep their original color.
 */
const channels = (hex: string): number[] => {
  const h = hex.replace(/^#/, "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};

export function isWhiteTone(hex: string): boolean {
  const c = channels(hex);
  return Math.min(...c) >= 215 && Math.max(...c) - Math.min(...c) <= 35;
}

export function isBlackTone(hex: string): boolean {
  return Math.max(...channels(hex)) <= 48;
}

const FACE_LABEL = /چشم|مردمک|عنبیه|ابرو|دندان|دهان|زبان|گونه|eye|pupil|iris|teeth|tooth|mouth|tongue|cheek/i;

export function isFaceLabel(label?: string): boolean {
  return FACE_LABEL.test(label || "");
}

/** White or black may only change when the character's whole body is that tone (white cat, black crow). */
export function lockedToneChecker(parts: Array<{ hex: string; role: string; label?: string }>): (hex: string) => boolean {
  const bodies = parts.filter((p) => p.role === "body" && !isFaceLabel(p.label));
  const whiteBody = bodies.length > 0 && bodies.every((p) => isWhiteTone(p.hex));
  const blackBody = bodies.length > 0 && bodies.every((p) => isBlackTone(p.hex));
  return (hex) => (!whiteBody && isWhiteTone(hex)) || (!blackBody && isBlackTone(hex));
}
