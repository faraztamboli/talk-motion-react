/**
 * The Communication Pass as a picture (Deaf-first WP10): a PNG the person can keep in their
 * photos, set as a lock screen or print. It is drawn on this device from the card on the screen;
 * nothing is sent anywhere to make it.
 *
 * Always dark text on white, whatever theme the app is in: it is for other people to read, on
 * paper too. Sizes are in px of the picture (1080 wide), not of the page.
 */
export const IMAGE_WIDTH = 1080;
const MARGIN = 80;
const FONT = '"Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif';
const INK = "#111111";
const PAPER = "#ffffff";

const STYLES = {
  title: { size: 62, weight: 700, lead: 1.2, before: 0 },
  name: { size: 50, weight: 600, lead: 1.25, before: 28 },
  heading: { size: 36, weight: 700, lead: 1.25, before: 56 },
  item: { size: 42, weight: 400, lead: 1.3, before: 20 },
  line: { size: 42, weight: 400, lead: 1.3, before: 28 },
};
const BULLET = "\u2022";
const BULLET_INDENT = 48;

export const fontOf = ({ size, weight }) => `${weight} ${size}px ${FONT}`;

/**
 * `text` in lines no wider than `maxWidth`. Breaks at spaces; a single word that is wider than a
 * line (a long address, a script without spaces) is broken between characters, never cut off.
 */
export function wrapLine(text, maxWidth, measure) {
  const lines = [];
  let current = "";
  const push = () => {
    if (current) lines.push(current);
    current = "";
  };
  for (const word of String(text).split(" ").filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word;
    if (measure(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }
    push();
    if (measure(word) <= maxWidth) {
      current = word;
      continue;
    }
    for (const char of Array.from(word)) {
      if (current && measure(current + char) > maxWidth) push();
      current += char;
    }
  }
  push();
  return lines;
}

/**
 * Where every line of the card goes. `measure(text, style)` gives a width in px; the real one
 * asks a canvas, a test gives its own. Returns { width, height, rows: [{ text, x, y, style }] }
 * with y at the text's baseline.
 */
export function layoutCard(sections, measure, width = IMAGE_WIDTH) {
  const rows = [];
  let y = MARGIN;
  const add = (kind, text, indent = 0) => {
    const style = STYLES[kind];
    const room = width - 2 * MARGIN - indent;
    const lines = wrapLine(text, room, (candidate) => measure(candidate, style));
    if (!lines.length) return;
    y += rows.length ? style.before : 0;
    lines.forEach((line, index) => {
      y += style.size * style.lead;
      rows.push({ text: line, x: MARGIN + indent, y: Math.round(y - style.size * (style.lead - 1)), style, kind });
      if (index === 0 && indent) rows.push({ text: BULLET, x: MARGIN, y: Math.round(y - style.size * (style.lead - 1)), style, kind: "bullet" });
    });
  };
  add("title", sections.title);
  if (sections.name) add("name", sections.name);
  if (sections.methods?.length) {
    add("heading", sections.methodsTitle);
    sections.methods.forEach((text) => add("item", text, BULLET_INDENT));
  }
  if (sections.requests?.length) {
    add("heading", sections.requestsTitle);
    sections.requests.forEach((text) => add("item", text, BULLET_INDENT));
  }
  (sections.lines || []).forEach((text) => add("line", text));
  return { width, height: Math.round(y + MARGIN), rows };
}

/** Draws the card on a new canvas. Null where the browser has no canvas. */
export function drawCard(sections, doc = document) {
  const canvas = doc.createElement("canvas");
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return null;
  const measure = (text, style) => {
    ctx.font = fontOf(style);
    return ctx.measureText(text).width;
  };
  const layout = layoutCard(sections, measure);
  canvas.width = layout.width;
  canvas.height = layout.height;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, layout.width, layout.height);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 24, layout.width - 48, layout.height - 48);
  ctx.fillStyle = INK;
  ctx.textBaseline = "alphabetic";
  for (const row of layout.rows) {
    ctx.font = fontOf(row.style);
    ctx.fillText(row.text, row.x, row.y);
  }
  return canvas;
}

export const IMAGE_FILE_NAME = "communication-pass.png";

/** Saves the picture on this device. Resolves true when the download was started. */
export function downloadCardImage(sections, doc = document) {
  return new Promise((resolve) => {
    let canvas = null;
    try {
      canvas = drawCard(sections, doc);
    } catch {
      canvas = null;
    }
    if (!canvas || typeof canvas.toBlob !== "function") {
      resolve(false);
      return;
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve(false);
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = doc.createElement("a");
      link.href = url;
      link.download = IMAGE_FILE_NAME;
      doc.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      resolve(true);
    }, "image/png");
  });
}