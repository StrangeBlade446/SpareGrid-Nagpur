import { parseLines, type Line } from './stockroom';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  return { c, ctx };
}

export async function loadPhoto(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 ** 2)
    throw Error('Choose a JPG, PNG or WebP photo up to 12 MB.');
  const img = await createImageBitmap(file).catch(() => {
    throw Error('Cannot open this image. Try a JPEG photo.');
  });
  try {
    const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
    const { c, ctx } = canvas(img.width * scale, img.height * scale);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    img.close();
  }
}
export function rotate(img: HTMLCanvasElement) {
  const { c, ctx } = canvas(img.height, img.width);
  ctx.translate(c.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, 0, 0);
  return c;
}
export function crop(img: HTMLCanvasElement, rect: number[]) {
  const [x, y, w, h] = rect;
  const { c, ctx } = canvas(img.width * w, img.height * h);
  ctx.drawImage(
    img,
    img.width * x,
    img.height * y,
    img.width * w,
    img.height * h,
    0,
    0,
    c.width,
    c.height,
  );
  return c;
}

// Test fixture generated at the pixel level. The same OCR worker reads samples and uploads.
export function samplePhoto() {
  const { c, ctx } = canvas(1320, 700);
  ctx.fillStyle = '#e8e9ea';
  ctx.fillRect(0, 0, c.width, c.height);
  for (const [i, lines] of [
    [
      'Deep Groove Bearing',
      'Part No: 6205-2RS',
      'QTY: 12     Rack A    Shelf 2',
      '25 x 52 x 15 mm',
    ],
    ['Brass Ball Valve', 'Part No: BV-25', 'QTY: 4       Rack B    Shelf 3', 'Full bore   1 inch'],
  ].entries()) {
    const y = 24 + 338 * i;
    ctx.fillStyle = '#fff';
    ctx.fillRect(24, y, 1272, 312);
    ctx.fillStyle = '#f9510b';
    ctx.fillRect(24, y, 14, 312);
    ctx.fillStyle = '#121619';
    lines.forEach((line, j) => {
      ctx.font = (j === 1 ? 'bold ' : '') + '48px Arial, sans-serif';
      ctx.fillText(line, 85, y + 67 + j * 65);
    });
  }
  return c;
}

export function visionImage(img: HTMLCanvasElement) {
  const ratio = Math.min(1, 1280 / Math.max(img.width, img.height));
  const { c, ctx } = canvas(img.width * ratio, img.height * ratio);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}
export async function recognize(
  img: HTMLCanvasElement,
  sample: boolean,
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  signal.throwIfAborted();
  const url = location.origin + '/ocr';
  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: url + '/worker.min.js',
    corePath: url,
    langPath: url,
    workerBlobURL: false,
    logger: (m) => {
      if (!signal.aborted)
        progress(
          m.status === 'recognizing text'
            ? Math.round(25 + m.progress * 74)
            : m.status === 'initializing api'
              ? 20
              : 10,
        );
    },
    errorHandler: () => {},
  });
  const stop = () => {
    void worker.terminate();
  };
  signal.addEventListener('abort', stop, { once: true });
  try {
    signal.throwIfAborted();
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, user_defined_dpi: '240' });
    const scale = Math.min(2, Math.max(1, 1250 / Math.max(img.width, img.height)));
    const { c, ctx } = canvas(img.width * scale, img.height * scale);
    ctx.filter = 'grayscale(100%) contrast(120%)';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const { data } = await worker.recognize(c, {}, { text: true, blocks: true });
    const lines: Line[] = [];
    for (const block of data.blocks || [])
      for (const p of block.paragraphs)
        for (const line of p.lines) {
          const { x0, y0, x1, y1 } = line.bbox;
          lines.push({
            text: line.text.trim(),
            confidence: Math.round(line.confidence),
            box: [x0 / c.width, y0 / c.height, (x1 - x0) / c.width, (y1 - y0) / c.height],
          });
        }
    lines.sort((a, b) => a.box![1] - b.box![1]);
    if (!lines.length)
      for (const text of data.text.split('\n'))
        lines.push({ text, confidence: Math.round(data.confidence) });
    return parseLines(lines, sample ? 'Sample' : 'Label');
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
  }
}
