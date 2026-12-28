import { useState, useEffect, useRef, useCallback, type ChangeEvent } from 'react';
import {
  Camera,
  ScanLine,
  Upload,
  LockKeyhole,
  Printer,
  Plus,
  ArrowUpRight,
  ArrowRight,
  Package,
  Search,
  Download,
  RotateCw,
  Check,
  MapPin,
  X,
  Pencil,
  Trash2,
  ScanSearch,
  ShieldCheck,
  TriangleAlert,
  Warehouse,
} from 'lucide-react';
import { categories, picture, type Category } from './model';
import {
  blank,
  contains,
  fold,
  identity,
  toCsv,
  recall,
  type RecordRow,
  type Entry,
  type Candidate,
} from './stockroom';
import { loadPhoto, samplePhoto, recognize, visionImage } from './scanner';
import { PhotoPreview } from './PhotoPreview';
import './stockroom.css';

type Props = { workspace: () => string; publish: (r: RecordRow) => void };
type Feed = { rows: RecordRow[]; vision: boolean };
function message(e: unknown) {
  return e instanceof Error ? e.message : 'Please try again.';
}
async function call<T>(key: string, body?: object, signal?: AbortSignal): Promise<T> {
  const res = await fetch('/api/stockroom', {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    signal,
    cache: 'no-store',
    headers: { 'X-Workspace-Key': key, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data)
    throw Error(data?.error || 'Cannot reach the stockroom. Check the server and try again.');
  return data;
}
function count(n: number, noun: string) {
  return n + ' ' + noun + (n === 1 ? '' : 's');
}
function download(rows: RecordRow[]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'sparegrid-stockroom.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const manual = (): Candidate => ({ entry: blank(), lines: [], reason: 'Manual entry' });
export default function Stockroom({ workspace, publish }: Props) {
  const [rows, setRows] = useState<RecordRow[]>([]);
  const [hasVision, setHasVision] = useState(false);
  const [vision, setVision] = useState(false);
  const [search, setSearch] = useState('');
  const [area, setArea] = useState('');
  const [fileError, setFileError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [progress, setProgress] = useState(0);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [practice, setPractice] = useState(false);
  const [original, setOriginal] = useState<HTMLCanvasElement | null>(null);
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null);
  const [sample, setSample] = useState(false);
  const [drafts, setDrafts] = useState<Candidate[]>([]);
  const [pos, setPos] = useState(0);
  const [limit, setLimit] = useState(20);
  const camera = useRef<HTMLInputElement>(null),
    upload = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const seq = useRef(0);
  const draft = drafts[pos];
  const item = draft?.entry;
  const editing = draft?.target;
  const shown = rows.filter((r) => (r.source === 'Sample') === practice);
  const reviewing = busy || !!draft;
  const locations = Array.from(
    shown
      .reduce((map, r) => {
        const k = fold(r.location);
        if (k && !map.has(k)) map.set(k, r.location.trim());
        return map;
      }, new Map<string, string>())
      .values(),
  ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const filtered = shown.filter(
    (r) => (!area || fold(r.location) === fold(area)) && contains(r, search),
  );
  const duplicate =
    item && rows.find((r) => r.id !== editing?.id && identity(r) === identity(item));
  const refresh = useCallback(async () => {
    const ticket = ++seq.current;
    setLoading(true);
    try {
      const data = await call<Feed>(workspace());
      if (ticket !== seq.current) return;
      setRows(data.rows);
      setHasVision(data.vision);
      setLoadError('');
      if (!data.vision) setVision(false);
    } catch {
      if (ticket === seq.current)
        setLoadError('Could not load private stock. Check the connection and refresh.');
    } finally {
      if (ticket === seq.current) setLoading(false);
    }
  }, [workspace]);
  useEffect(() => {
    refresh();
    return () => {
      active.current?.abort();
      seq.current++;
    };
  }, [refresh]);
  useEffect(() => {
    if (!reviewing) return;
    function guard(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [reviewing]);
  function switchTo(n: number) {
    setPos(n);
    setError('');
    setConfirmed(false);
    setDeleting(false);
  }
  function reset() {
    active.current?.abort();
    setBusy(false);
    setPhoto(null);
    setOriginal(null);
    setDrafts([]);
    switchTo(0);
    setFileError('');
    setStatus('');
  }
  function edit(r?: RecordRow) {
    reset();
    setDrafts([
      r ? { entry: r, target: r, reason: 'Update verified record', lines: [] } : manual(),
    ]);
    window.scrollTo(0, 0);
  }
  async function scan(c: HTMLCanvasElement, isDemo = sample) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const signal = controller.signal;
    setPhoto(c);
    window.scrollTo(0, 0);
    setDrafts([]);
    switchTo(0);
    setFileError('');
    setStatus('');
    setBusy(true);
    const visual = vision && hasVision && !isDemo;
    setProgress(visual ? -1 : 0);
    let timer = 0;
    try {
      const task = visual
        ? call<{ items: Entry[] }>(
            workspace(),
            { action: 'inspect', image: visionImage(c) },
            signal,
          ).then((data) =>
            data.items.map((e): Candidate => ({
              entry: { ...e, source: 'Vision' },
              lines: [],
              reason: 'Visual estimate · Check the count',
            })),
          )
        : recognize(c, isDemo, signal, setProgress);
      const result = await Promise.race([
        task,
        new Promise<never>((_, reject) => {
          timer = window.setTimeout(
            () => reject(Error('The scan timed out. Try a smaller crop.')),
            visual ? 95000 : 60000,
          );
        }),
      ]);
      if (signal.aborted) return;
      if (!result.length || (!visual && !result[0].lines.length)) {
        setError('No readable parts found. Crop a label or enter the details manually.');
        setDrafts([isDemo ? { ...manual(), entry: blank('Sample') } : manual()]);
      } else setDrafts(result.map((d) => recall(d, rows)));
    } catch (e) {
      if (!signal.aborted) {
        setError(message(e) + ' Enter details manually or try another photo.');
        setDrafts([isDemo ? { ...manual(), entry: blank('Sample') } : manual()]);
      }
    } finally {
      clearTimeout(timer);
      if (active.current === controller) {
        controller.abort();
        setBusy(false);
      }
    }
  }
  async function start(file?: File) {
    reset();
    setSample(!file);
    try {
      const c = file ? await loadPhoto(file) : samplePhoto();
      setOriginal(c);
      await scan(c, !file);
    } catch (e) {
      setFileError(message(e));
    }
  }
  function picked(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void start(file);
  }
  function patch(diff: Partial<Entry>) {
    setConfirmed(false);
    setError('');
    setDrafts((all) =>
      all.map((d, i) => (i === pos ? { ...d, entry: { ...d.entry, ...diff } } : d)),
    );
  }
  function next() {
    const remaining = drafts.filter((_, i) => i !== pos);
    if (!remaining.length) {
      reset();
      return;
    }
    setDrafts(remaining);
    switchTo(Math.min(pos, remaining.length - 1));
  }
  async function save(remove = false) {
    if (saving || !item || (!remove && (!confirmed || duplicate))) return;
    setSaving(true);
    setError('');
    try {
      await call(workspace(), {
        action: remove ? 'remove' : editing ? 'edit' : 'add',
        id: editing?.id,
        revision: editing?.revision,
        entry: item,
        confirmed,
      });
      await refresh();
      next();
      setStatus(remove ? 'Record removed' : item.name + ' saved in ' + item.location);
      setPractice(item.source === 'Sample');
      setArea('');
      setSearch('');
      window.scrollTo(0, 0);
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="stockroom">
      <section className="sg-top">
        <div className="wrap">
          <div className="sg-tag">
            <LockKeyhole /> Private workspace
          </div>
          <div className="sg-heading">
            <h1>
              {reviewing
                ? busy
                  ? 'Scanning photo'
                  : editing
                    ? 'Edit record'
                    : photo
                      ? 'Review scan'
                      : 'Add a part'
                : 'Stockroom'}
            </h1>
            {reviewing ? (
              <button className="btn outline" disabled={saving} onClick={reset}>
                <X />
                {busy ? 'Cancel scan' : drafts.length > 1 ? 'Discard drafts' : 'Cancel'}
              </button>
            ) : (
              <button className="btn outline" onClick={() => edit()}>
                <Plus /> Add manually
              </button>
            )}
          </div>
          <p>
            {reviewing
              ? 'Check the part, its physical count and the exact storage location.'
              : 'Turn shelf photos into searchable inventory. Only this workspace can see your records.'}
          </p>
        </div>
      </section>
      <div className="wrap sg-work">
        {status && (
          <div role="status" className="sg-success">
            <Check />
            {status}
            <button aria-label="Dismiss" onClick={() => setStatus('')}>
              <X />
            </button>
          </div>
        )}
        {loadError && (
          <div className="offline" role="alert">
            {loadError} <button onClick={refresh}>Retry</button>
          </div>
        )}
        {!reviewing ? (
          <div className="sg-intake">
            <div
              className={'sg-drop' + (drag ? ' dragging' : '')}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                const f = e.dataTransfer.files[0];
                if (f) void start(f);
              }}
            >
              <div className="sg-scan-icon">
                <ScanLine />
              </div>
              <h2>{vision ? 'Identify visible parts' : 'Scan a shelf label'}</h2>
              <p>
                {vision
                  ? 'Use a clear photo of individual items on a plain background.'
                  : 'Drop a photo here or take a close-up of the printed part number and quantity.'}
              </p>
              <input
                ref={upload}
                hidden
                type="file"
                aria-label="Upload label image"
                accept="image/png,image/jpeg,image/webp"
                onChange={picked}
              />
              <input
                ref={camera}
                hidden
                type="file"
                aria-label="Camera photo"
                accept="image/*"
                capture="environment"
                onChange={picked}
              />
              <div className="sg-actions">
                <button className="btn primary" onClick={() => upload.current?.click()}>
                  <Upload />
                  Upload photo
                </button>
                <button className="btn outline" onClick={() => camera.current?.click()}>
                  <Camera />
                  Take photo
                </button>
              </div>
              <small>JPG, PNG or WebP · Up to 12 MB</small>
              {hasVision && (
                <label className="sg-opt">
                  <input
                    type="checkbox"
                    checked={vision}
                    onChange={(e) => setVision(e.target.checked)}
                  />
                  Use server vision for unlabelled parts
                </label>
              )}
              <div className="sg-secure">
                <ShieldCheck />
                {vision
                  ? 'Sends a resized photo to the server’s Ollama model.'
                  : 'Label photos stay in this browser.'}
              </div>
              {fileError && (
                <p className="sg-error" role="alert">
                  {fileError}
                </p>
              )}
            </div>
            <div className="sg-example">
              <div className="sg-example-art" aria-hidden="true">
                <img src="/parts/0.webp" alt="" />
                <div className="sg-sticker">
                  <span>RACK A &nbsp; / &nbsp; SHELF 2</span>
                  <strong>6205-2RS</strong>
                  <i />
                  <span>BEARING &nbsp; × &nbsp; 12</span>
                </div>
              </div>
              <div>
                <div className="sg-tag">Practice scan</div>
                <h3>No photo handy?</h3>
                <p>Try two printed labels and review the detected parts before saving.</p>
                <button className="btn dark" onClick={() => start()}>
                  Scan sample labels
                  <ArrowRight />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className={'sg-review' + (!photo ? ' sg-single' : '')}>
            {photo && original && (
              <PhotoPreview
                photo={photo}
                original={original}
                lines={draft?.lines || []}
                read={(c) => scan(c)}
                scanning={busy || saving}
                progress={progress}
              />
            )}
            {busy ? (
              <div className="sg-wait">
                <ScanSearch />
                <h2>{progress < 0 ? 'Checking visible parts' : 'Looking for part numbers'}</h2>
                <p>Nothing is saved until you verify it.</p>
              </div>
            ) : (
              item && (
                <form
                  className="sg-editor fields"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!deleting) void save();
                  }}
                >
                  {photo && (
                    <div className="sg-tabs">
                      {drafts.map((d, i) => (
                        <button
                          key={i}
                          type="button"
                          disabled={saving}
                          aria-pressed={i === pos}
                          onClick={() => switchTo(i)}
                        >
                          {d.entry.code || 'Part ' + (i + 1)}
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          setDrafts([
                            ...drafts,
                            sample ? { ...manual(), entry: blank('Sample') } : manual(),
                          ]);
                          switchTo(drafts.length);
                        }}
                      >
                        <Plus />
                        Add part
                      </button>
                    </div>
                  )}
                  <div className="sg-reason">
                    {draft.reason}
                    {item.source === 'Sample' ? ' · Sample data' : ''}
                  </div>
                  <label>
                    Part name
                    <input
                      name="part"
                      value={item.name}
                      maxLength={90}
                      minLength={2}
                      required
                      onChange={(e) => patch({ name: e.target.value })}
                      placeholder="e.g. Deep groove bearing"
                    />
                  </label>
                  <div className="pair">
                    <label>
                      Part number (optional)
                      <input
                        name="code"
                        maxLength={64}
                        value={item.code}
                        onChange={(e) => patch({ code: e.target.value })}
                        placeholder="6205-2RS"
                      />
                    </label>
                    <label>
                      Category
                      <select
                        name="category"
                        value={item.category}
                        onChange={(e) => patch({ category: e.target.value as Category })}
                      >
                        {categories.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="sg-count">
                    <label>
                      Units
                      <input
                        name="quantity"
                        type="number"
                        required
                        min={1}
                        max={99999}
                        value={item.quantity || ''}
                        onChange={(e) => patch({ quantity: Number(e.target.value) })}
                        placeholder="Count"
                      />
                    </label>
                    <label>
                      Storage location
                      <input
                        name="location"
                        list="sg-places"
                        required
                        value={item.location}
                        maxLength={100}
                        onChange={(e) => patch({ location: e.target.value })}
                        placeholder="Rack A / Shelf 2"
                      />
                    </label>
                    <datalist id="sg-places">
                      {locations.map((l) => (
                        <option key={l}>{l}</option>
                      ))}
                    </datalist>
                  </div>
                  <label>
                    Specifications or notes
                    <textarea
                      name="details"
                      rows={2}
                      maxLength={500}
                      value={item.details}
                      onChange={(e) => patch({ details: e.target.value })}
                      placeholder="Dimensions, voltage or machine name"
                    />
                  </label>
                  {duplicate && (
                    <div className="sg-warn">
                      <TriangleAlert />
                      <span>
                        Already in {duplicate.location} · {duplicate.quantity} units.{' '}
                        {!editing && item.source !== 'Sample' && duplicate.source !== 'Sample' && (
                          <button
                            type="button"
                            className="link"
                            onClick={() => {
                              setConfirmed(false);
                              setDrafts((all) =>
                                all.map((d, i) =>
                                  i === pos
                                    ? {
                                        ...d,
                                        target: duplicate,
                                        entry: { ...duplicate, quantity: item.quantity },
                                        reason:
                                          'Replace the previous count of ' +
                                          duplicate.quantity +
                                          ' units',
                                      }
                                    : d,
                                ),
                              );
                            }}
                          >
                            Update this count instead
                          </button>
                        )}
                      </span>
                    </div>
                  )}
                  {error && (
                    <div role="alert" className="sg-error">
                      {error}
                    </div>
                  )}
                  {!deleting ? (
                    <>
                      <label className="inline sg-verify">
                        <input
                          required
                          type="checkbox"
                          checked={confirmed}
                          onChange={(e) => setConfirmed(e.target.checked)}
                        />{' '}
                        {item.source === 'Sample'
                          ? 'Save this as a labelled sample record.'
                          : 'I checked the part, quantity and location.'}
                      </label>
                      <div className="sg-actions">
                        <button
                          type="submit"
                          className="btn primary"
                          disabled={saving || !!duplicate || !confirmed}
                        >
                          <Check />
                          {saving
                            ? 'Saving…'
                            : editing
                              ? 'Save changes'
                              : item.source === 'Sample'
                                ? 'Save sample'
                                : 'Verify & save'}
                        </button>
                        {photo && drafts.length > 1 && (
                          <button
                            type="button"
                            className="btn outline"
                            onClick={next}
                            disabled={saving}
                          >
                            Skip part
                          </button>
                        )}
                        {editing && !photo && (
                          <button
                            type="button"
                            className="sg-remove"
                            onClick={() => setDeleting(true)}
                            disabled={saving}
                          >
                            <Trash2 />
                            Remove
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="sg-warn">
                      <span>
                        Remove this private record permanently? Separate public listings stay
                        unchanged.
                      </span>
                      <button type="button" onClick={() => setDeleting(false)}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        className="sg-remove"
                        onClick={() => save(true)}
                      >
                        Remove record
                      </button>
                    </div>
                  )}
                </form>
              )
            )}
          </div>
        )}
        {!reviewing && (
          <section className="sg-shelf">
            <div className="sg-heading">
              <h2>My inventory</h2>
              <div className="sg-actions">
                <button
                  className="icon"
                  title="Refresh inventory"
                  aria-label="Refresh inventory"
                  onClick={refresh}
                >
                  <RotateCw size={18} />
                </button>
                {filtered.length > 0 && (
                  <button
                    className="icon"
                    aria-label="Print handover"
                    title="Print handover"
                    onClick={() => window.print()}
                  >
                    <Printer size={18} />
                  </button>
                )}
                <button
                  className="btn outline"
                  disabled={!filtered.length}
                  onClick={() => download(filtered)}
                >
                  <Download />
                  Export CSV
                </button>
              </div>
            </div>
            {(practice || rows.some((r) => r.source === 'Sample')) && (
              <div className="sg-tabs sg-scope">
                {[false, true].map((demo) => (
                  <button
                    key={String(demo)}
                    aria-pressed={practice === demo}
                    onClick={() => {
                      setArea('');
                      setSearch('');
                      setPractice(demo);
                      setLimit(20);
                    }}
                  >
                    {demo ? 'Practice records' : 'Verified stock'}
                  </button>
                ))}
              </div>
            )}
            <div className="sg-print">
              <h2>{practice ? 'Practice stock' : 'Stockroom handover'}</h2>
              <p>
                {new Date().toLocaleDateString('en-IN')} · {count(filtered.length, 'record')} ·
                Checked by __________________
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Location</th>
                    <th>Part / code</th>
                    <th>Units</th>
                    <th>Last checked</th>
                    <th>Recount</th>
                  </tr>
                </thead>
                <tbody>
                  {[...filtered]
                    .sort((a, b) =>
                      a.location.localeCompare(b.location, undefined, { numeric: true }),
                    )
                    .map((r) => (
                      <tr key={r.id}>
                        <td>{r.location}</td>
                        <td>
                          {r.name}
                          <br />
                          {r.code}
                        </td>
                        <td>{r.quantity}</td>
                        <td>{new Date(r.verified).toLocaleDateString('en-IN')}</td>
                        <td />
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <div className="sg-stats">
              <span>
                <Package />
                {count(shown.length, 'record')}
              </span>
              <span>
                {count(
                  shown.reduce((n, r) => n + r.quantity, 0),
                  'unit',
                )}
              </span>
              <span>
                <MapPin />
                {count(locations.length, 'location')}
              </span>
            </div>
            {shown.length > 0 && (
              <div className="sg-filters">
                <label>
                  <Search />
                  <input
                    type="search"
                    aria-label="Search inventory"
                    placeholder="Search name, number, notes or location"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setLimit(20);
                    }}
                  />
                </label>
                <select
                  aria-label="Storage location filter"
                  value={area}
                  onChange={(e) => {
                    setArea(e.target.value);
                    setLimit(20);
                  }}
                >
                  <option value="">All locations</option>
                  {locations.map((l) => (
                    <option key={l}>{l}</option>
                  ))}
                </select>
              </div>
            )}
            {!filtered.length ? (
              <div className="sg-zero">
                <Warehouse />
                <div>
                  <h3>
                    {loading
                      ? 'Loading inventory…'
                      : shown.length
                        ? 'No matching parts'
                        : 'No parts recorded yet'}
                  </h3>
                  <p>
                    {shown.length
                      ? 'Try a different location or part number.'
                      : 'Scan labels or add a part manually to start your private inventory.'}
                  </p>
                </div>
              </div>
            ) : (
              filtered.slice(0, limit).map((r) => (
                <article className="sg-record" key={r.id}>
                  <div className="sg-thumb">
                    {picture(r.category) ? <img alt="" src={picture(r.category)} /> : <Package />}
                  </div>
                  <div className="sg-summary">
                    <small>
                      {r.code || r.category} · {r.source}
                    </small>
                    <h3>{r.name}</h3>
                    <span>{r.details}</span>
                  </div>
                  <div className="sg-bin">
                    <strong>
                      <MapPin />
                      {r.location}
                    </strong>
                    <small>
                      {r.source === 'Sample' ? 'Demo' : 'Checked'} ·{' '}
                      {new Date(r.verified).toLocaleDateString('en-IN')}
                    </small>
                  </div>
                  <b>
                    {r.quantity} {r.quantity === 1 ? 'unit' : 'units'}
                  </b>
                  <div className="sg-actions">
                    <button className="btn outline" onClick={() => edit(r)}>
                      <Pencil />
                      Edit
                    </button>
                    {r.source !== 'Sample' && (
                      <button className="btn outline" onClick={() => publish(r)}>
                        List publicly
                        <ArrowUpRight />
                      </button>
                    )}
                  </div>
                </article>
              ))
            )}
            {filtered.length > limit && (
              <button className="btn outline more" onClick={() => setLimit(limit + 20)}>
                Show more
              </button>
            )}
            {shown.length > 0 && (
              <p className="sg-tip">
                Export and print include all filtered records. Practice records stay separate from
                verified stock.
              </p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
