/**
 * Shrinks a phone photo to a JPEG the API accepts (900 KB; the ingress allows 1 MB).
 * 1600 px on the long side keeps small print readable; quality steps down until it fits.
 */
export const MAX_PHOTO_BYTES = 880 * 1024;
export const MAX_SIDE = 1600;

export function fitSize(width, height, maxSide = MAX_SIDE) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

async function loadImage(file) {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      // fall through to <img>
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlob(canvas, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

export default async function shrinkImage(file) {
  const image = await loadImage(file);
  let { width, height } = fitSize(image.width, image.height);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; // transparent PNGs become white paper, not black
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);
    for (const quality of [0.85, 0.75, 0.65]) {
      // eslint-disable-next-line no-await-in-loop
      const blob = await toBlob(canvas, quality);
      if (blob && blob.size <= MAX_PHOTO_BYTES) {
        return new File([blob], "document.jpg", { type: "image/jpeg" });
      }
    }
    width = Math.round(width * 0.8);
    height = Math.round(height * 0.8);
  }
  throw new Error("The photo is too large. Try a photo of one page at a time.");
}
