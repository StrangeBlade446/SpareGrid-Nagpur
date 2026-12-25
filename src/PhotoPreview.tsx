import { useState, useMemo, type PointerEvent } from 'react';
import { Crop, RotateCw, Undo2, ScanLine, Check } from 'lucide-react';
import { crop, rotate } from './scanner';
import type { Line } from './stockroom';

export function PhotoPreview({
  photo,
  original,
  read,
  lines,
  scanning,
  progress,
}: {
  photo: HTMLCanvasElement;
  original: HTMLCanvasElement;
  read: (c: HTMLCanvasElement) => void;
  lines: Line[];
  scanning: boolean;
  progress: number;
}) {
  const [cropping, setCropping] = useState(false);
  const [drag, setDrag] = useState<number[] | null>(null);
  const [rect, setRect] = useState<number[] | null>(null);
  const src = useMemo(() => photo.toDataURL('image/jpeg', 0.9), [photo]);
  function point(e: PointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
  }
  function box([x, y, w, h]: number[]) {
    return { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' };
  }
  function reset() {
    setCropping(false);
    setRect(null);
    setDrag(null);
  }
  return (
    <div className="sg-preview">
      <div className="sg-preview-bar">
        <strong>{cropping ? 'Drag over a label' : 'Source photo'}</strong>
        {!scanning &&
          (cropping ? (
            <div>
              <button onClick={reset}>Cancel</button>
              <button
                disabled={!rect || rect[2] * photo.width < 35 || rect[3] * photo.height < 25}
                onClick={() => {
                  if (rect) read(crop(photo, rect));
                  reset();
                }}
              >
                <Check />
                Scan crop
              </button>
            </div>
          ) : (
            <div>
              {photo !== original && (
                <button
                  aria-label="Restore original"
                  title="Restore original"
                  onClick={() => read(original)}
                >
                  <Undo2 />
                </button>
              )}
              <button
                aria-label="Rotate and rescan"
                title="Rotate and rescan"
                onClick={() => read(rotate(photo))}
              >
                <RotateCw />
              </button>
              <button onClick={() => setCropping(true)}>
                <Crop />
                Crop
              </button>
            </div>
          ))}
      </div>
      <div className="sg-stage">
        <div
          className={'sg-frame' + (cropping ? ' cropping' : '')}
          onPointerDown={(e) => {
            if (!cropping) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setRect(null);
            setDrag(point(e));
          }}
          onPointerMove={(e) => {
            if (!drag) return;
            const [x, y] = point(e);
            setRect([
              Math.min(x, drag[0]),
              Math.min(y, drag[1]),
              Math.abs(x - drag[0]),
              Math.abs(y - drag[1]),
            ]);
          }}
          onPointerUp={() => setDrag(null)}
          onPointerCancel={() => setDrag(null)}
        >
          <img src={src} alt="Source for inventory review" draggable={false} />
          {cropping && rect ? (
            <i className="sg-crop" style={box(rect)} />
          ) : (
            !cropping && lines.map((l, i) => l.box && <i key={i} style={box(l.box)} />)
          )}
          {scanning && <span className="sg-laser" />}
        </div>
      </div>
      {scanning ? (
        <div className="sg-scanning" role="status">
          <ScanLine />{' '}
          {progress < 0 ? 'Inspecting parts…' : 'Reading printed labels… ' + progress + '%'}
        </div>
      ) : (
        <p className="sg-tip">
          {cropping
            ? 'Select one label to isolate it from the shelf.'
            : 'Rotating or cropping rescans the photo and replaces unsaved drafts.'}
        </p>
      )}
      {lines.length > 0 && (
        <details>
          <summary>Detected text · {lines.length} lines</summary>
          {lines.map((l, i) => (
            <div key={i} className="sg-line">
              <span>{l.text}</span>
              <b>{l.confidence}%</b>
            </div>
          ))}
          <p className="sg-tip">OCR scores describe text recognition only. Check every field.</p>
        </details>
      )}
    </div>
  );
}
