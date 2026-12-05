/** A stored picture address, or null. Old rows hold the text "null" or "None". */
export function pictureUrl(value) {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v || /^(null|none|undefined)/i.test(v)) return null;
  return v;
}
