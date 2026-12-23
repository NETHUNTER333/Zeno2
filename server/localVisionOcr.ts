import sharp from 'sharp';
import { createWorker, type Worker } from 'tesseract.js';

export interface ImageVisualSummary {
  width: number;
  height: number;
  format: string;
  channels: number;
  hasAlpha: boolean;
  isDark: boolean;
  meanBrightness: number;
  dominantColor: string;
  rgb: [number, number, number];
  aspectDescription: 'portrait' | 'landscape' | 'square';
}

function classifyRgbColorName(r: number, g: number, b: number): string {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;

  if (sat < 0.14) {
    if (lum < 35) return 'deep black / charcoal';
    if (lum < 95) return 'dark slate gray';
    if (lum < 175) return 'neutral gray';
    if (lum < 230) return 'light gray / silver';
    return 'bright white';
  }

  let hue = 0;
  const d = max - min;
  if (d > 0) {
    if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) hue = ((b - r) / d + 2) * 60;
    else hue = ((r - g) / d + 4) * 60;
  }

  const tonePrefix = lum < 75 ? 'dark ' : lum > 205 ? 'light ' : '';
  if (hue < 18 || hue >= 342) return `${tonePrefix}red`;
  if (hue < 44) return `${tonePrefix}orange`;
  if (hue < 68) return `${tonePrefix}yellow`;
  if (hue < 155) return `${tonePrefix}green`;
  if (hue < 195) return `${tonePrefix}teal / cyan`;
  if (hue < 258) return `${tonePrefix}blue`;
  if (hue < 296) return `${tonePrefix}purple / violet`;
  return `${tonePrefix}magenta / pink`;
}

export function decodeBase64ImageUrl(base64DataUrl: string): { mimeType: string; buffer: Buffer } | null {
  if (!base64DataUrl || !base64DataUrl.startsWith('data:')) return null;
  const match = base64DataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  try {
    const mimeType = match[1] || 'image/png';
    const buffer = Buffer.from(match[2], 'base64');
    if (!buffer.length) return null;
    return { mimeType, buffer };
  } catch {
    return null;
  }
}

export async function inspectImageWithSharp(base64DataUrl: string): Promise<ImageVisualSummary | null> {
  const decoded = decodeBase64ImageUrl(base64DataUrl);
  if (!decoded) return null;

  try {
    const image = sharp(decoded.buffer).rotate();
    const [meta, stats] = await Promise.all([image.metadata(), image.stats()]);
    const width = meta.width || 0;
    const height = meta.height || 0;
    const ch = stats.channels || [];
    const r = Math.round(ch[0]?.mean ?? 128);
    const g = Math.round(ch[1]?.mean ?? ch[0]?.mean ?? 128);
    const b = Math.round(ch[2]?.mean ?? ch[0]?.mean ?? 128);
    const meanBrightness = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const aspectDescription: ImageVisualSummary['aspectDescription'] =
      width > height * 1.12 ? 'landscape' : height > width * 1.12 ? 'portrait' : 'square';

    return {
      width,
      height,
      format: (meta.format || decoded.mimeType.split('/')[1] || 'image').toUpperCase(),
      channels: meta.channels || ch.length || 3,
      hasAlpha: Boolean(meta.hasAlpha),
      isDark: meanBrightness < 110,
      meanBrightness,
      dominantColor: classifyRgbColorName(r, g, b),
      rgb: [r, g, b],
      aspectDescription,
    };
  } catch {
    return null;
  }
}

let tesseractWorkerPromise: Promise<Worker> | null = null;
let ocrQueueTail: Promise<unknown> = Promise.resolve();

async function getOcrWorker(): Promise<Worker> {
  if (!tesseractWorkerPromise) {
    tesseractWorkerPromise = createWorker('eng', 1, {
      logger: () => {},
    }).catch((err) => {
      tesseractWorkerPromise = null;
      throw err;
    });
  }
  return tesseractWorkerPromise;
}

function cleanOcrOutput(rawText: string): string {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .filter((line) => {
      if (!line) return false;
      const alnumCount = (line.match(/[A-Za-z0-9]/g) || []).length;
      if (alnumCount >= 2) return true;
      return line.length >= 2 && /[0-9A-Za-z]/.test(line);
    });
  return lines.join('\n').trim();
}

export async function extractLocalOcrText(
  base64DataUrl: string
): Promise<{ text: string; confidence: number }> {
  const decoded = decodeBase64ImageUrl(base64DataUrl);
  if (!decoded || decoded.mimeType.includes('pdf') || decoded.mimeType.includes('svg')) {
    return { text: '', confidence: 0 };
  }

  const runTask = async (): Promise<{ text: string; confidence: number }> => {
    try {
      const baseImg = sharp(decoded.buffer).rotate();
      const meta = await baseImg.metadata();
      const origWidth = meta.width || 800;
      const targetWidth =
        origWidth > 0 && origWidth < 1400
          ? Math.min(2200, Math.max(1400, origWidth * 2))
          : Math.min(2400, origWidth || 1600);

      const processedPng = await sharp(decoded.buffer)
        .rotate()
        .resize({ width: targetWidth, withoutEnlargement: false, kernel: 'lanczos3' })
        .grayscale()
        .normalize()
        .sharpen()
        .png()
        .toBuffer();

      const worker = await getOcrWorker();
      const result = await worker.recognize(processedPng);
      const cleaned = cleanOcrOutput(result?.data?.text || '');
      const confidence = Number(result?.data?.confidence || 0);
      if (!cleaned || (confidence < 18 && cleaned.length < 6)) {
        return { text: '', confidence };
      }
      return { text: cleaned, confidence };
    } catch {
      return { text: '', confidence: 0 };
    }
  };

  const taskPromise = ocrQueueTail.then(runTask, runTask);
  ocrQueueTail = taskPromise.catch(() => {});
  return taskPromise;
}

export function buildDeterministicImageReport(params: {
  fileName: string;
  userPrompt?: string;
  visualSummary: ImageVisualSummary | null;
  ocrText: string;
}): string {
  const { fileName, userPrompt, visualSummary, ocrText } = params;
  const cleanOcr = String(ocrText || '').trim();
  const dimsText =
    visualSummary && visualSummary.width > 0 && visualSummary.height > 0
      ? `${visualSummary.width}×${visualSummary.height}px (${visualSummary.aspectDescription} ${visualSummary.format})`
      : 'uploaded image';

  if (cleanOcr) {
    const ocrLines = cleanOcr
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 28);
    return (
      `Here is the text read from **${fileName}** (${dimsText}):\n\n` +
      `> ${ocrLines.join('\n> ')}\n\n` +
      (userPrompt && !/analyze this image/i.test(userPrompt)
        ? `Regarding **"${userPrompt.trim()}"**: the visible text extracted from the image is shown above.`
        : `Let me know if you'd like me to explain or summarize any specific section from this image.`)
    );
  }

  if (visualSummary) {
    return (
      `I inspected **${fileName}** (${dimsText}):\n\n` +
      `- **Visual Tone & Color**: ${visualSummary.isDark ? 'Dark' : 'Light'}-toned image dominated by **${visualSummary.dominantColor}** tones (average RGB \`rgb(${visualSummary.rgb.join(', ')})\`).\n` +
      `- **Readable Text (OCR)**: No legible printed or UI text was detected in this image.\n\n` +
      `If you want me to read specific small text or analyze a detailed scene from a photo, try cropping closer to the area of interest or uploading a sharper screenshot.`
    );
  }

  return `I received **${fileName}** and inspected it, though no legible text was detected and the remote vision gateway was unavailable. Please try re-uploading a PNG or JPEG screenshot.`;
}
