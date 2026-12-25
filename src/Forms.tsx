import { Alternatives, Repairs } from './Options';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { RecordRow } from './stockroom';
import { ScanLine, Check, MapPin, Package, Upload, Info, X } from 'lucide-react';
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
  type Reply,
  type ReplyOrder,
  type Post,
  type Area,
  type Item,
  type Category,
} from './model';

type Actions = {
  act: (body: object, message: string, section?: ActivityTab) => Promise<void>;
  busy: boolean;
  area: Area;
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
function options(options: readonly string[]) {
  return options.map((o) => <option key={o}>{o}</option>);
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
      await act(
        { action: 'publish', kind, items, company: v.company, area: v.area, contact: v.contact },
        stock
          ? items.length === 1
            ? 'Part listed'
            : items.length + ' parts listed'
          : 'Request posted',
        stock ? 'My listings' : 'My requests',
      );
    } catch (e) {
      setError(message(e));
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
          This creates a separate public listing. Your private location and notes stay in Stockroom.
          Check the quantity before sharing.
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
                    } catch (e) {
                      setError(message(e));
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
                  } catch (e) {
                    setError(message(e));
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
          </>
        )}
        {(!multi || review.length > 0) && (
          <>
            <div className="pair">
              <label>
                Company
                <input
                  name="company"
                  minLength={2}
                  required
                  maxLength={90}
                  placeholder="Business name"
                />
              </label>
              <label>
                Industrial area
                <select name="area" defaultValue={area}>
                  {options(areas)}
                </select>
              </label>
            </div>
            <Contact />
            <p className="hint">
              Your contact is shared only with the reply you accept. Manage this post from this
              browser in My activity.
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

function Quote({ reply }: { reply: Reply }) {
  if (!reply.offer) return null;
  const { totalInr } = reply.offer;
  const when = new Date(readyAt(reply)!).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
  return (
    <>
      {reply.offer.alternative && (
        <div className="sg-alt">
          <strong>Alternative · {reply.offer.alternative.part}</strong>
          <p>{reply.offer.alternative.difference}</p>Verify fit before accepting.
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
  stockMatches,
  submit,
  busy,
}: {
  p: Post;
  stockMatches: Post[];
  submit: (body: object, msg: string) => Promise<void>;
  busy: boolean;
}) {
  const [alternate, setAlternate] = useState(false);
  const [source, setSource] = useState('');
  const [preview, setPreview] = useState<Reply | null>(null);
  const item = stockMatches.find((m) => m.id === source);
  const part = item || p;
  const draft =
    'I can supply ' +
    p.quantity +
    ' × ' +
    part.name +
    (part.code ? ' (' + part.code + ')' : '') +
    (item ? ' from ' + item.area + ', condition: ' + item.condition : '') +
    '.';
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
    submit(
      { action: 'reply', post: p.id, name: v.name, contact: v.contact, message: v.message, offer },
      'Offer sent',
    );
  }
  return (
    <form className="fields" onSubmit={send} onChange={() => setPreview(null)}>
      <h3>{p.demo ? 'Practise an offer' : 'Offer this part'}</h3>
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
              placeholder="What differs? Include specifications and any checks needed."
            />
          </label>
          <p className="hint">
            Quote for all {p.quantity} units. The requester must check suitability.
          </p>
        </>
      )}
      {!alternate && stockMatches.length > 0 && (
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
      {item && (
        <p className="hint">
          Check the fit and contact below. An offer does not reserve or reduce this listing.
        </p>
      )}
      {!p.demo && (
        <div className="pair" key={source}>
          <label>
            Your company
            <input name="name" defaultValue={item?.company} minLength={2} maxLength={90} required />
          </label>
          <Contact initial={item?.contact} />
        </div>
      )}
      <div className="pair">
        <label>
          Ready in (minutes)
          <input name="minutes" type="number" min={0} max={10080} required placeholder="e.g. 30" />
        </label>
        <label>
          Total ₹ (optional)
          <input
            name="price"
            type="number"
            min={0}
            max={999999999}
            placeholder="All requested units"
          />
        </label>
      </div>
      <label>
        Offer and pickup details
        <textarea
          key={'draft-' + source + alternate}
          name="message"
          defaultValue={alternate ? '' : draft}
          minLength={2}
          maxLength={500}
          rows={3}
          required
        />
      </label>
      <p className="hint">
        {p.demo
          ? 'Preview only. Nothing is sent or saved.'
          : 'Only ' +
            p.company +
            ' receives your message and contact. Check Sent replies for confirmation.'}
      </p>
      <button className="btn primary" disabled={busy}>
        {p.demo ? 'Preview offer' : 'Send offer'}
      </button>
      {preview && (
        <div className="reply" role="status">
          <strong>Sample preview · Not sent</strong>
          <Quote reply={preview} />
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
  const [order, setOrder] = useState<ReplyOrder>('Newest');
  const [confirm, setConfirm] = useState('');
  const stock = p.kind === 'stock';
  const chosen = p.mine ? p.replies.find((r) => r.id === p.accepted) : undefined;
  const photo = picture(p.category);
  async function submit(body: object, msg: string) {
    setError('');
    try {
      await act(body, msg, !p.mine ? 'Sent replies' : stock ? 'My listings' : 'My requests');
    } catch (e) {
      setError(message(e));
    }
  }
  return (
    <div className="details">
      <div className="part-head">
        {photo ? <img src={photo} alt="" /> : <Package />}
        <div>
          <span className="code">{p.code || p.category}</span>
          <h3>{p.name}</h3>
          <p>{p.company}</p>
        </div>
        {save}
      </div>
      <p className="inline">
        <MapPin size={17} />
        {p.area} · {rangeLabel(distance(area, p))} from {area}
      </p>
      <dl>
        <div>
          <dt>{stock ? 'Stock' : 'Needed'}</dt>
          <dd>
            {p.quantity} {p.quantity === 1 ? 'unit' : 'units'}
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
      {!stock && p.mine && !p.accepted && !p.closed && (
        <Alternatives p={p} feed={feed} open={open} />
      )}
      {p.demo ? (
        <>
          <p className="notice">
            <Info size={18} />
            {stock
              ? 'Sample stock for demonstration. No supplier is connected to this listing.'
              : 'Sample request. Practise an offer here or list your real stock for local buyers.'}
          </p>
          {stock ? (
            <button className="btn dark" onClick={request}>
              Request this part
            </button>
          ) : (
            <>
              {respond ? (
                <OfferForm p={p} stockMatches={[]} submit={submit} busy={busy} />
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
            Illustrative photo. Confirm part number, fit and condition before arranging pickup.
          </p>
          {p.closed ? (
            <div className="notice">Closed · {new Date(p.closed).toLocaleDateString('en-IN')}</div>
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
          ) : null}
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
                  <Quote reply={r} />
                  <p>{r.message}</p>
                  <p>{r.contact}</p>
                  {!p.closed && !p.accepted && (
                    <button className="link" onClick={() => setConfirm(r.id)}>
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
                    <p>
                      {confirm === 'close'
                        ? 'Close this post and remove it from search? This cannot be undone.'
                        : 'Share your contact with ' +
                          p.replies.find((r) => r.id === confirm)?.name +
                          ' and reserve this post? The post will leave search.'}
                    </p>
                    <div className="actions">
                      <button className="btn outline" onClick={() => setConfirm('')}>
                        Cancel
                      </button>
                      <button
                        disabled={busy}
                        className="btn dark"
                        onClick={() =>
                          confirm === 'close'
                            ? submit({ action: 'close', post: p.id }, 'Post closed')
                            : submit(
                                { action: 'accept', post: p.id, reply: confirm },
                                'Reply accepted',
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
            <div className="reply">
              <strong>{stock ? 'Your reply' : 'Your offer'}</strong>
              <Quote reply={p.replies[0]} />
              <p>{p.replies[0].message}</p>
              {!p.accepted && !p.closed && <p>Waiting for the owner to confirm.</p>}
            </div>
          ) : (
            !p.closed &&
            !p.accepted &&
            (respond && !stock ? (
              <OfferForm p={p} stockMatches={stockMatches} submit={submit} busy={busy} />
            ) : respond ? (
              <form
                className="fields"
                onSubmit={(e) =>
                  submit({ action: 'reply', post: p.id, ...values(e) }, 'Reply sent')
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
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}
