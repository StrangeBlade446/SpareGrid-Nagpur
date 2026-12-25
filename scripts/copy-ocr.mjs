import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const ocrAssets = new Map([
  ['worker.min.js', 'tesseract.js/dist/worker.min.js'],
  ['eng.traineddata.gz', '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'],
  ['tesseract-core-lstm.wasm.js', 'tesseract.js-core/tesseract-core-lstm.wasm.js'],
  ['tesseract-core-simd-lstm.wasm.js', 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js'],
]);

const outDir = resolve('dist', 'ocr');
await mkdir(outDir, { recursive: true });

for (const [name, source] of ocrAssets) {
  const from = resolve('node_modules', source);
  const to = resolve(outDir, name);
  await mkdir(dirname(to), { recursive: true });
  await copyFile(from, to);
}

console.log(`Copied ${ocrAssets.size} OCR assets to ${outDir}`);
