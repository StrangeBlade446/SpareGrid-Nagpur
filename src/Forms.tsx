import { Alternatives, Repairs } from './RecoveryOptions';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { RecordRow } from './stockroom';
import {
  ScanLine,
  Check,
  MapPin,
  Package,
  Upload,
  Info,
  X,
  Camera,
  Share2,
  Pencil,
  RotateCcw,
  Trash2,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import {
  areas,
  categories,
  conditions,
  urgencies,
  parseStock,
  inferCategory,
  distance,
  picture,
  rangeLabel,
  orderReplies,
  readyAt,
  type ActivityTab,
  type AccountProfile,
  type Reply,
  type ReplyOrder,
  type Post,
  type Area,
  type Item,
  type Category,
} from './model';
import { specDiffWarnings } from './options';

export type ActResult = { ok?: boolean; id?: string; ids?: string[] } | void;
type Actions = {
  act: (body: object, message: string, section?: ActivityTab) => Promise<ActResult>;
  busy: boolean;
  area: Area;
  account?: AccountProfile | null;
  uploadPhoto?: (postId: string, photo: { mime: string; data: string }) => Promise<void>;
  toast?: (msg: string) => void;
};

function Contact({ initial }: { initial?: string }) {
  return (
    <label>
      Work email or phone
      <input
        name="contact"
        defaultValue={initial}
        required
        maxLength={120}
        placeholder="For arranging pickup"
      />
    </label>
  );
}
function message(e: unknown) {
  return e instanceof Error ? e.message : 'Please try again.';
}
function values(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
}
function options(opts: readonly string[]) {
  return opts.map((o) => <option key={o}>{o}</option>);
}

async function resizeListingPhoto(file: File): Promise<{ mime: string; data: string; preview: string }> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 ** 2) {
    throw Error('Choose a JPG, PNG or WebP photo under 12 MB.');
  }
  const bmp = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * scale));
    c.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL('image/jpeg', 0.8);
    const data = dataUrl.split(',')[1];
    if (data.length > 880000) throw Error('Image is still too large after resize. Try a simpler crop.');
    return { mime: 'image/jpeg', data, preview: dataUrl };
  } finally {
    bmp.close();
  }
}

export function Publish({
  kind,
  area,
  initial,
  act,
  busy,
  template,
  scan,
  fromStock,
  account,
  uploadPhoto,
}: Actions & {
  scan: () => void;
  fromStock: RecordRow | null;
  template: Post | null;
  kind: Post['kind'];
  initial: string;
}) {
  const stock = kind === 'stock';
  const [multi, setMulti] = useState(false);
  const [csv, setCsv] = useState('');
  const [review, setReview] = useState<Item[]>([]);
  const [error, setError] = useState('');
  const [cat, setCat] = useState<Category | ''>(
    fromStock?.category ||
      template?.category ||
      (inferCategory(initial) === 'Other' ? '' : inferCategory(initial)),
  );
  const [name, setName] = useState(initial);
  const [manual, setManual] = useState(false);
  const [photo, setPhoto] = useState<{ mime: string; data: string; preview: string } | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    const v = values(e);
    const items = multi
      ? review
      : [
          {
            name: v.name,
            code: v.code,
            quantity: Number(v.quantity),
            details: v.details,
            category: v.category,
            condition: v.condition || 'Unspecified',
            urgency: v.urgency || 'Today',
          },
        ];
    setError('');
    try {
      const res = await act(
        {
          action: 'publish',
          kind,
          items,
          company: v.company,
          area: v.area,
          contact: v.contact,
          stockroomId: stock && !multi ? fromStock?.id : undefined,
        },
        stock
          ? items.length === 1
            ? 'Part listed'
            : items.length + ' parts listed'
          : 'Request posted',
        stock ? 'My listings' : 'My requests',
      );
      if (photo && !multi && res && 'id' in res && res.id && uploadPhoto) {
        await uploadPhoto(res.id, { mime: photo.mime, data: photo.data }).catch(() => {});
      }
    } catch (err) {
      setError(message(err));
    }
  }
  function change(i: number, patch: Partial<Item>) {
    setReview(review.map((obj, index) => (index === i ? { ...obj, ...patch } : obj)));
  }
  return (
    <>
      {stock && (
        <div className="tabs">
          {['Single part', 'Import stock'].map((title, i) => (
            <button
              type="button"
              className={multi === !!i ? 'active' : ''}
              key={title}
              onClick={() => {
                setMulti(!!i);
                setError('');
              }}
            >
              {title}
            </button>
          ))}
          <button type="button" onClick={scan}>
            <ScanLine size={17} /> Scan labels
          </button>
        </div>
      )}
      {fromStock && !multi && (
        <p className="notice">
          <Info size={18} /> Linked to Stockroom record in {fromStock.location}. Private bin notes
          stay hidden, and quantity updates sync between Stockroom and this open listing.
        </p>
      )}
      <form className="fields" onSubmit={submit}>
        {multi ? (
          review.length ? (
            <>
              <div className="row">
                <strong>Review {review.length} rows</strong>
                <button type="button" className="link" onClick={() => setReview([])}>
                  Edit source
                </button>
              </div>
              <div className="review">
                {review.map((row, i) => (
                  <div key={i}>
                    <label>
                      Part name
                      <input
                        required
                        minLength={2}
                        maxLength={90}
                        value={row.name}
                        onChange={(e) => change(i, { name: e.target.value })}
                      />
                    </label>
                    <label>
                      Units
                      <input
                        required
                        type="number"
                        min={1}
                        max={99999}
                        value={row.quantity || ''}
                        onChange={(e) => change(i, { quantity: +e.target.value })}
                      />
                    </label>
                    <button
                      type="button"
                      className="icon"
                      aria-label={'Remove row ' + (i + 1)}
                      onClick={() => setReview(review.filter((_, n) => i !== n))}
                    >
                      <X size={17} />
                    </button>
                    <label>
                      Category
                      <select
                        value={row.category}
                        onChange={(e) => change(i, { category: e.target.value as Category })}
                      >
                        {options(categories)}
                      </select>
                    </label>
                    <label>
                      Part number
                      <input
                        maxLength={64}
                        value={row.code}
                        onChange={(e) => change(i, { code: e.target.value })}
                      />
                    </label>
                    {row.details && <p>{row.details}</p>}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              <p>
                Paste one part per line, paste spreadsheet cells, or choose a CSV. Use up to 25 rows
                in the order below. Missing quantities default to 1. Condition stays unspecified.
              </p>
              <label className="file">
                <Upload size={18} />
                Choose CSV or text file
                <input
                  type="file"
                  accept=".csv,.tsv,.txt"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      if (f.size > 100000) throw Error('Choose a file under 100 KB.');
                      setCsv(await f.text());
                      setError('');
                    } catch (err) {
                      setError(message(err));
                    }
                  }}
                />
              </label>
              <label>
                Name, code, quantity, details
                <textarea
                  rows={5}
                  value={csv}
                  placeholder={'Ball bearing,6205-2RS,6,Sealed\nV-belt,AX-42,3\nM18 sensor'}
                  onChange={(e) => setCsv(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="btn dark"
                onClick={() => {
                  try {
                    setReview(parseStock(csv));
                    setError('');
                  } catch (err) {
                    setError(message(err));
                  }
                }}
              >
                Review parts
              </button>
            </>
          )
        ) : (
          <>
            <label>
              Part name
              <input
                name="name"
                minLength={2}
                maxLength={90}
                required
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  const inferred = inferCategory(e.target.value);
                  if (!manual) setCat(inferred === 'Other' ? '' : inferred);
                }}
                placeholder="e.g. Deep groove ball bearing"
              />
            </label>
            <div className="pair">
              <label>
                Part number (optional)
                <input
                  name="code"
                  defaultValue={fromStock?.code || template?.code}
                  maxLength={64}
                  placeholder="e.g. 6205-2RS"
                />
              </label>
              <label>
                Quantity
                <input
                  name="quantity"
                  type="number"
                  min={1}
                  max={99999}
                  defaultValue={fromStock?.quantity || 1}
                  required
                />
              </label>
            </div>
            <div className="pair">
              <label>
                Category
                <select
                  name="category"
                  required
                  value={cat}
                  onChange={(e) => {
                    setCat(e.target.value as Category);
                    setManual(true);
                  }}
                >
                  <option value="">Select category</option>
                  {options(categories)}
                </select>
              </label>
              {stock ? (
                <label>
                  Condition
                  <select name="condition" defaultValue="Unspecified">
                    {options(conditions)}
                  </select>
                </label>
              ) : (
                <label>
                  Needed by<select name="urgency">{options(urgencies)}</select>
                </label>
              )}
            </div>
            <label>
              Specifications (optional)
              <textarea
                name="details"
                defaultValue={stock ? undefined : template?.details}
                rows={2}
                maxLength={500}
                placeholder="Dimensions, voltage, brand or collection notes"
              />
            </label>
            {uploadPhoto &&
              (photo ? (
                <div className="sg-photo-preview-box">
                  <img src={photo.preview} alt="Selected part photo preview" />
                  <div>
                    <strong>Real photo attached</strong>
                    <p className="hint">Resized client-side and stored with this post.</p>
                  </div>
                  <button
                    type="button"
                    className="icon"
                    aria-label="Remove photo"
                    onClick={() => setPhoto(null)}
                  >
                    <X size={16} />
                  </button>
                </div>
              ) : (
                <label className="file">
                  <Camera size={18} />
                  Add actual part photo (optional)
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      try {
                        setError('');
                        setPhoto(await resizeListingPhoto(f));
                      } catch (err) {
                        setError(message(err));
                      }
                    }}
                  />
                </label>
              ))}
          </>
        )}
        {(!multi || review.length > 0) && (
          <>
            <div className="pair">
              <label>
                Company
                <input
                  name="company"
                  defaultValue={account?.company}
                  minLength={2}
                  required
                  maxLength={90}
                  placeholder="Business name"
                />
              </label>
              <label>
                Industrial area
                <select name="area" defaultValue={account?.area || area}>
                  {options(areas)}
                </select>
              </label>
            </div>
            <Contact initial={account?.phone || account?.email} />
            <p className="hint">
              Your contact is shared only with the reply you accept.{' '}
              {account
                ? 'Signed in as ' + account.company + ' (syncs across devices).'
                : 'Manage this post from this browser in My activity.'}
            </p>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {(!multi || review.length > 0) && (
          <button className="btn primary" disabled={busy}>
            {busy
              ? 'Publishing…'
              : !stock
                ? 'Post request'
                : multi
                  ? 'List ' + review.length + ' parts'
                  : 'List part'}
          </button>
        )}
      </form>
    </>
  );
}

function Quote({ reply, request }: { reply: Reply; request?: Post }) {
  if (!reply.offer) return null;
  const { totalInr } = reply.offer;
  const when = new Date(readyAt(reply)!).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
  const warnings =
    reply.offer.alternative && request
      ? specDiffWarnings(request, {
          name: request.name,
          code: reply.offer.alternative.part,
          details: reply.offer.alternative.difference,
        })
      : [];
  return (
    <>
      {reply.offer.alternative && (
        <div className="sg-alt">
          <strong>Alternative · {reply.offer.alternative.part}</strong>
          <p>{reply.offer.alternative.difference}</p>
          {warnings.length > 0 && (
            <div className="sg-diff-pills">
              {warnings.map((w) => (
                <span
                  key={w}
                  className={/safety|voltage|current/i.test(w) ? 'sg-pill-danger' : 'sg-pill-warn'}
                >
                  <TriangleAlert size={13} /> {w}
                </span>
              ))}
            </div>
          )}
          <small>Verify fit before accepting.</small>
        </div>
      )}
      <div className="quote">
        <strong>
          {totalInr === undefined
            ? 'Price on enquiry'
            : '₹' + totalInr.toLocaleString('en-IN') + ' total'}
        </strong>
        <span>Pickup from {when} IST</span>
      </div>
    </>
  );
}

function OfferForm({
  p,
  existingReply,
  stockMatches,
  submit,
  busy,
  error,
  onCancel,
}: {
  p: Post;
  existingReply?: Reply;
  stockMatches: Post[];
  submit: (body: object, msg: string) => Promise<void>;
  busy: boolean;
  error: string;
  onCancel?: () => void;
}) {
  const [alternate, setAlternate] = useState(Boolean(existingReply?.offer?.alternative));
  const [altPart, setAltPart] = useState(existingReply?.offer?.alternative?.part || '');
  const [altDiff, setAltDiff] = useState(existingReply?.offer?.alternative?.difference || '');
  const [source, setSource] = useState('');
  const [preview, setPreview] = useState<Reply | null>(null);
  const item = stockMatches.find((m) => m.id === source);
  const part = item || p;
  const draft =
    existingReply?.message ||
    'I can supply ' +
      p.quantity +
      ' × ' +
      part.name +
      (part.code ? ' (' + part.code + ')' : '') +
      (item ? ' from ' + item.area + ', condition: ' + item.condition : '') +
      '.';
  const liveWarnings =
    alternate && (altPart.trim() || altDiff.trim())
      ? specDiffWarnings(p, { name: p.name, code: altPart, details: altDiff })
      : [];

  function send(e: FormEvent<HTMLFormElement>) {
    const v = values(e);
    const offer = {
      alternative: alternate ? { part: v.partOption, difference: v.difference } : undefined,
      readyMinutes: Number(v.minutes),
      totalInr: v.price ? Number(v.price) : undefined,
    };
    if (p.demo) {
      setPreview({
        id: 'preview',
        name: 'Sample supplier',
        contact: '',
        message: v.message,
        offer,
        created: Date.now(),
      });
      return;
    }
    void submit(
      existingReply
        ? {
            action: 'edit-reply',
            post: p.id,
            reply: existingReply.id,
            name: v.name,
            contact: v.contact,
            message: v.message,
            offer,
          }
        : {
            action: 'reply',
            post: p.id,
            name: v.name,
            contact: v.contact,
            message: v.message,
            offer,
          },
      existingReply ? 'Offer updated' : 'Offer sent',
    );
  }

  return (
    <form className="fields" onSubmit={send} onChange={() => setPreview(null)}>
      <h3>{existingReply ? 'Edit your offer' : p.demo ? 'Practise an offer' : 'Offer this part'}</h3>
      <label>
        Offer type
        <select
          value={alternate ? 'alternative' : 'original'}
          onChange={(e) => {
            setAlternate(e.target.value === 'alternative');
            setSource('');
          }}
        >
          <option value="original">Requested part</option>
          <option value="alternative">Propose an alternative</option>
        </select>
      </label>
      {alternate && (
        <>
          <label>
            Alternative part number
            <input
              name="partOption"
              required
              minLength={2}
              maxLength={90}
              value={altPart}
              onChange={(e) => setAltPart(e.target.value)}
              placeholder="Model or catalogue code"
            />
          </label>
          <label>
            Differences and fit checks
            <textarea
              name="difference"
              required
              minLength={5}
              maxLength={300}
              rows={3}
              value={altDiff}
              onChange={(e) => setAltDiff(e.target.value)}
              placeholder="What differs? Include specifications and any checks needed."
            />
          </label>
          {liveWarnings.length > 0 && (
            <div className="sg-diff-pills" role="status">
              {liveWarnings.map((w) => (
                <span
                  key={w}
                  className={/safety|voltage|current/i.test(w) ? 'sg-pill-danger' : 'sg-pill-warn'}
                >
                  <TriangleAlert size={13} /> {w}
                </span>
              ))}
            </div>
          )}
          <p className="hint">
            Quote for all {p.quantity} units. The requester must verify suitability.
          </p>
        </>
      )}
      {!alternate && !existingReply && stockMatches.length > 0 && (
        <label>
          Draft from my stock
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Enter manually</option>
            {stockMatches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.code || m.name} · {m.quantity} in {m.area} · {m.company}
              </option>
            ))}
          </select>
        </label>
      )}
      {!p.demo && (
        <div className="pair" key={source}>
          <label>
            Your company
            <input
              name="name"
              defaultValue={existingReply?.name || item?.company}
              minLength={2}
              maxLength={90}
              required
            />
          </label>
          <Contact initial={existingReply?.contact || item?.contact} />
        </div>
      )}
      <div className="pair">
        <label>
          Ready in (minutes)
          <input
            name="minutes"
            type="number"
            min={0}
            max={10080}
            defaultValue={existingReply?.offer?.readyMinutes}
            required
            placeholder="e.g. 30"
          />
        </label>
        <label>
          Total ₹ (optional)
          <input
            name="price"
            type="number"
            min={0}
            max={999999999}
            defaultValue={existingReply?.offer?.totalInr ?? ''}
            placeholder="All requested units"
          />
        </label>
      </div>
      <label>
        Offer and pickup details
        <textarea
          key={'draft-' + source + alternate}
          name="message"
          defaultValue={alternate ? altDiff || '' : draft}
          minLength={2}
          maxLength={500}
          rows={3}
          required
        />
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <p className="hint">
        {p.demo
          ? 'Preview only. Nothing is sent or saved.'
          : 'Only ' +
            p.company +
            ' receives your message and contact. Check Sent replies for confirmation.'}
      </p>
      <div className="actions">
        <button className="btn primary" disabled={busy}>
          {existingReply ? 'Save offer' : p.demo ? 'Preview offer' : 'Send offer'}
        </button>
        {onCancel && (
          <button type="button" className="btn outline" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      {preview && (
        <div className="reply" role="status">
          <strong>Sample preview · Not sent</strong>
          <Quote reply={preview} request={p} />
          <p>{preview.message}</p>
        </div>
      )}
    </form>
  );
}

export function Detail({
  p,
  area,
  act,
  busy,
  save,
  request,
  matches,
  feed,
  stockMatches,
  directOffer,
  listStock,
  open,
  toast,
}: Actions & {
  p: Post;
  matches: Post[];
  feed: Post[];
  stockMatches: Post[];
  directOffer: boolean;
  listStock: () => void;
  open: (p: Post) => void;
  save: ReactNode;
  request: () => void;
}) {
  const [error, setError] = useState('');
  const [respond, setRespond] = useState(directOffer);
  const [editingPost, setEditingPost] = useState(false);
  const [editingReply, setEditingReply] = useState(false);
  const [order, setOrder] = useState<ReplyOrder>('Newest');
  const [confirm, setConfirm] = useState('');
  const [reserveQty, setReserveQty] = useState(p.quantity);
  const stock = p.kind === 'stock';
  const chosen = p.mine ? p.replies.find((r) => r.id === p.accepted) : undefined;
  const myReservation = !p.mine ? p.reservations?.[0] : undefined;
  const photoUrl = p.photo ? '/api/media/' + p.id : picture(p.category);
  const shareUrl =
    typeof window !== 'undefined' && !p.demo
      ? window.location.origin + (stock ? '/parts/' : '/requests/') + p.id
      : '';

  async function submit(body: object, msg: string) {
    setError('');
    try {
      await act(body, msg, !p.mine ? 'Sent replies' : stock ? 'My listings' : 'My requests');
      setEditingPost(false);
      setEditingReply(false);
      setConfirm('');
    } catch (e) {
      setError(message(e));
    }
  }

  function copyLink() {
    if (!shareUrl) return;
    void navigator.clipboard?.writeText(shareUrl).then(
      () => toast?.('Link copied to clipboard'),
      () => toast?.(shareUrl),
    );
  }

  return (
    <div className="details">
      <div className="part-head">
        {photoUrl ? (
          <img src={photoUrl} alt={p.photo ? p.name + ' uploaded photo' : ''} />
        ) : (
          <Package />
        )}
        <div>
          <span className="code">{p.code || p.category}</span>
          <h3>{p.name}</h3>
          <p>
            {p.company}{' '}
            {p.gstin && (
              <span className="sg-verified-inline">
                <ShieldCheck size={14} /> GSTIN
              </span>
            )}
          </p>
        </div>
        {save}
      </div>

      {!p.demo && shareUrl && (
        <div className="sg-share-bar">
          <button type="button" className="btn outline" onClick={copyLink}>
            <Share2 size={14} /> Copy link
          </button>
          <a
            className="btn outline"
            target="_blank"
            rel="noreferrer"
            href={
              'https://wa.me/?text=' +
              encodeURIComponent(
                `SpareGrid Nagpur (${stock ? 'Stock' : 'Urgent Request'}): ${p.name}${p.code ? ' ' + p.code : ''} × ${p.quantity} in ${p.area} — ${shareUrl}`,
              )
            }
          >
            Share on WhatsApp
          </a>
        </div>
      )}

      <p className="inline">
        <MapPin size={17} />
        {p.area} · {rangeLabel(distance(area, p))} from {area}
      </p>
      <dl>
        <div>
          <dt>{stock ? 'Stock' : 'Needed'}</dt>
          <dd>
            {p.quantity} {p.quantity === 1 ? 'unit' : 'units'}
            {p.originalQty && p.originalQty > p.quantity ? ` (of ${p.originalQty})` : ''}
          </dd>
        </div>
        <div>
          <dt>{stock ? 'Condition' : 'Urgency'}</dt>
          <dd>{stock ? p.condition : p.urgency}</dd>
        </div>
        <div>
          <dt>Category</dt>
          <dd>{p.category}</dd>
        </div>
      </dl>
      {p.details && <p>{p.details}</p>}

      {p.mine && !p.closed && !p.accepted && editingPost && (
        <form
          className="fields"
          onSubmit={(e) => {
            const v = values(e);
            void submit(
              {
                action: 'edit-post',
                post: p.id,
                name: v.name,
                code: v.code,
                category: v.category,
                details: v.details,
                quantity: Number(v.quantity),
                condition: v.condition || p.condition,
                urgency: v.urgency || p.urgency,
              },
              'Post updated',
            );
          }}
        >
          <h3>Edit {stock ? 'listing' : 'request'}</h3>
          <label>
            Part name
            <input name="name" defaultValue={p.name} required minLength={2} maxLength={90} />
          </label>
          <div className="pair">
            <label>
              Part number
              <input name="code" defaultValue={p.code} maxLength={64} />
            </label>
            <label>
              Quantity
              <input
                name="quantity"
                type="number"
                min={1}
                max={99999}
                defaultValue={p.quantity}
                required
              />
            </label>
          </div>
          <div className="pair">
            <label>
              Category
              <select name="category" defaultValue={p.category}>
                {options(categories)}
              </select>
            </label>
            {stock ? (
              <label>
                Condition
                <select name="condition" defaultValue={p.condition}>
                  {options(conditions)}
                </select>
              </label>
            ) : (
              <label>
                Urgency
                <select name="urgency" defaultValue={p.urgency}>
                  {options(urgencies)}
                </select>
              </label>
            )}
          </div>
          <label>
            Specifications
            <textarea name="details" defaultValue={p.details} rows={2} maxLength={500} />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="actions">
            <button className="btn primary" disabled={busy}>
              Save changes
            </button>
            <button type="button" className="btn outline" onClick={() => setEditingPost(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {!stock && p.mine && !p.accepted && !p.closed && (
        <Alternatives p={p} feed={feed} open={open} />
      )}
      {p.demo ? (
        <>
          <p className="notice">
            <Info size={18} />
            {stock
              ? 'Preview listing for demonstration. No supplier is connected to this listing.'
              : 'Preview request. Practise an offer here or list your real stock for local buyers.'}
          </p>
          {stock ? (
            <button className="btn dark" onClick={request}>
              Request this part
            </button>
          ) : (
            <>
              {respond ? (
                <OfferForm p={p} stockMatches={[]} submit={submit} busy={busy} error={error} />
              ) : (
                <button className="btn primary" onClick={() => setRespond(true)}>
                  Try an offer
                </button>
              )}
              <button className="btn outline" onClick={listStock}>
                List this part
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <p className="hint">
            {p.photo
              ? 'Uploaded photo. Confirm part number, fit and condition before arranging pickup.'
              : 'Illustrative category image. Confirm part number, fit and condition before arranging pickup.'}
          </p>
          {p.closed ? (
            <div className="notice">
              Closed · {new Date(p.closed).toLocaleDateString('en-IN')}
              {p.mine && !p.accepted && (
                <button
                  type="button"
                  className="link"
                  style={{ marginLeft: 'auto' }}
                  disabled={busy}
                  onClick={() => void submit({ action: 'reopen', post: p.id }, 'Post reopened')}
                >
                  <RotateCcw size={14} /> Reopen
                </button>
              )}
            </div>
          ) : p.accepted ? (
            <div className="notice">
              {chosen || p.contact ? (
                <div>
                  <strong>Matched · Arrange pickup</strong>
                  <br />
                  Contact {chosen?.name || p.company} at {chosen?.contact || p.contact}
                </div>
              ) : (
                'Another reply was selected.'
              )}
            </div>
          ) : myReservation ? (
            <div className="notice">
              <div>
                <strong>Partial reservation confirmed · {myReservation.quantity} units</strong>
                <br />
                Contact {p.company} at {p.contact}
              </div>
            </div>
          ) : null}

          {p.mine && p.reservations && p.reservations.length > 0 && (
            <div className="suggestions">
              <h3>Confirmed partial reservations</h3>
              {p.reservations.map((res) => (
                <div className="reply" key={res.id}>
                  <strong>
                    {res.name} · {res.quantity} units reserved
                  </strong>
                  {res.contact && <p>{res.contact}</p>}
                </div>
              ))}
            </div>
          )}

          {matches.length > 0 && (
            <div className="suggestions">
              <h3>Possible stock matches</h3>
              <p className="hint">
                Check specifications before arranging pickup. Close the original request once you
                source the part.
              </p>
              {matches.slice(0, 4).map((item) => (
                <button key={item.id} onClick={() => open(item)}>
                  <strong>
                    {item.code || item.name} · {item.quantity} units
                  </strong>
                  <span>
                    {item.company} · {rangeLabel(distance(p.area, item))}
                  </span>
                </button>
              ))}
            </div>
          )}
          {p.mine ? (
            <>
              {!p.closed && !p.accepted && !editingPost && (
                <button type="button" className="btn outline" onClick={() => setEditingPost(true)}>
                  <Pencil size={15} /> Edit {stock ? 'listing' : 'request'}
                </button>
              )}
              <h3>Replies ({p.replies.length})</h3>
              {!p.replies.length && (
                <p>
                  {p.closed
                    ? 'Closed without replies.'
                    : 'New replies will appear here automatically.'}
                </p>
              )}
              {!stock && p.replies.length > 1 && (
                <div className="fields">
                  <label>
                    Compare offers
                    <select value={order} onChange={(e) => setOrder(e.target.value as ReplyOrder)}>
                      {options(['Newest', 'Earliest pickup', 'Lowest total'])}
                    </select>
                  </label>
                  <p className="hint">
                    Missing values sort last. Check quantities and confirm pickup times with the
                    supplier.
                  </p>
                </div>
              )}
              {orderReplies(p.replies, order).map((r) => (
                <div className="reply" id={'offer-' + r.id} key={r.id}>
                  <strong>{r.name}</strong>
                  <Quote reply={r} request={p} />
                  <p>{r.message}</p>
                  <p>{r.contact}</p>
                  {!p.closed && !p.accepted && (
                    <button
                      className="link"
                      onClick={() => {
                        setReserveQty(p.quantity);
                        setConfirm(r.id);
                      }}
                    >
                      Accept reply
                    </button>
                  )}
                  {p.accepted === r.id && (
                    <span className="inline">
                      <Check size={16} />
                      Accepted
                    </span>
                  )}
                </div>
              ))}
              {!p.closed &&
                (confirm ? (
                  <div className="confirm">
                    {p.replies.find((r) => r.id === confirm)?.offer?.alternative && (
                      <p className="sg-alt">
                        Alternative part ·{' '}
                        {p.replies.find((r) => r.id === confirm)?.offer?.alternative?.part}. Confirm
                        only after checking fit and ratings.
                      </p>
                    )}
                    {confirm !== 'close' && stock && p.quantity > 1 && (
                      <div className="fields">
                        <label>
                          Units to reserve (remaining stay listed)
                          <input
                            type="number"
                            min={1}
                            max={p.quantity}
                            value={reserveQty}
                            onChange={(e) =>
                              setReserveQty(
                                Math.min(p.quantity, Math.max(1, Number(e.target.value) || 1)),
                              )
                            }
                          />
                        </label>
                      </div>
                    )}
                    <p>
                      {confirm === 'close'
                        ? 'Close this post and remove it from search? You can reopen it later if unclaimed.'
                        : stock && reserveQty < p.quantity
                          ? `Reserve ${reserveQty} unit(s) for ${p.replies.find((r) => r.id === confirm)?.name} and keep ${p.quantity - reserveQty} unit(s) open on the board?`
                          : 'Share your contact with ' +
                            p.replies.find((r) => r.id === confirm)?.name +
                            ' and reserve this post? The post will leave search.'}
                    </p>
                    {error && (
                      <p role="alert" className="error">
                        {error}
                      </p>
                    )}
                    <div className="actions">
                      <button className="btn outline" onClick={() => setConfirm('')}>
                        Cancel
                      </button>
                      <button
                        disabled={busy}
                        className="btn dark"
                        onClick={() =>
                          confirm === 'close'
                            ? void submit({ action: 'close', post: p.id }, 'Post closed')
                            : void submit(
                                {
                                  action: 'accept',
                                  post: p.id,
                                  reply: confirm,
                                  quantity: stock ? reserveQty : undefined,
                                },
                                stock && reserveQty < p.quantity
                                  ? `Reserved ${reserveQty} units`
                                  : 'Reply accepted',
                              )
                        }
                      >
                        Confirm
                      </button>
                    </div>
                  </div>
                ) : (
                  <button className="btn outline" onClick={() => setConfirm('close')}>
                    {p.accepted ? 'Complete handoff' : 'Close post'}
                  </button>
                ))}
            </>
          ) : p.replies.length ? (
            editingReply && !p.accepted && !p.closed && !stock ? (
              <OfferForm
                p={p}
                existingReply={p.replies[0]}
                stockMatches={[]}
                submit={submit}
                busy={busy}
                error={error}
                onCancel={() => setEditingReply(false)}
              />
            ) : (
              <div className="reply">
                <strong>{stock ? 'Your reply' : 'Your offer'}</strong>
                <Quote reply={p.replies[0]} request={p} />
                <p>{p.replies[0].message}</p>
                {!p.accepted && !p.closed && (
                  <>
                    <p>Waiting for the owner to confirm.</p>
                    {error && (
                      <p role="alert" className="error">
                        {error}
                      </p>
                    )}
                    <div className="actions">
                      {!stock && (
                        <button
                          type="button"
                          className="btn outline"
                          onClick={() => setEditingReply(true)}
                        >
                          <Pencil size={14} /> Edit offer
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn outline"
                        disabled={busy}
                        onClick={() =>
                          void submit(
                            { action: 'withdraw-reply', post: p.id, reply: p.replies[0].id },
                            'Reply withdrawn',
                          )
                        }
                      >
                        <Trash2 size={14} /> Withdraw
                      </button>
                    </div>
                  </>
                )}
              </div>
            )
          ) : (
            !p.closed &&
            !p.accepted &&
            (respond && !stock ? (
              <OfferForm
                p={p}
                stockMatches={stockMatches}
                submit={submit}
                busy={busy}
                error={error}
              />
            ) : respond ? (
              <form
                className="fields"
                onSubmit={(e) =>
                  void submit({ action: 'reply', post: p.id, ...values(e) }, 'Reply sent')
                }
              >
                <label>
                  Your company
                  <input name="name" minLength={2} maxLength={90} required />
                </label>
                <Contact />
                <label>
                  Message
                  <textarea
                    name="message"
                    rows={3}
                    minLength={2}
                    maxLength={500}
                    required
                    placeholder="Quantity needed and pickup time"
                  />
                </label>
                {error && (
                  <p role="alert" className="error">
                    {error}
                  </p>
                )}
                <p className="hint">
                  Your message and contact details will go to {p.company}. Check My activity in this
                  browser for confirmation.
                </p>
                <button className="btn primary" disabled={busy}>
                  Send reply
                </button>
              </form>
            ) : (
              <button className="btn primary" onClick={() => setRespond(true)}>
                {stock ? 'Request pickup' : 'Offer this part'}
              </button>
            ))
          )}
        </>
      )}
      {!stock && !p.accepted && !p.closed && (
        <Repairs
          p={p}
          matched={
            !!(
              matches.length ||
              p.replies.some((r) => r.offer && !r.offer.alternative) ||
              stockMatches.length
            )
          }
        />
      )}
    </div>
  );
}
