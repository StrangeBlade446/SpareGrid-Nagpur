import { ArrowUpRight, Wrench, GitCompareArrows, TriangleAlert } from 'lucide-react';
import { distance, rangeLabel, type Post } from './model';
import { alternatives, repairLeads, coverageNote, maps } from './options';
import './options.css';

export function Alternatives({
  p,
  feed,
  open,
}: {
  p: Post;
  feed: Post[];
  open: (s: Post) => void;
}) {
  const leads = alternatives(p, feed);
  const offers = p.replies.filter((r) => r.offer?.alternative);
  if (!offers.length && !leads.length) return null;
  return (
    <section className="sg-options">
      <h3>
        <GitCompareArrows size={19} />
        Alternative parts
      </h3>
      <p className="hint">
        Requested · {p.code || p.name} × {p.quantity}. Confirm compatibility with your maintenance
        engineer before accepting any substitute.
      </p>
      {offers.map((r) => (
        <div className="sg-option" key={r.id}>
          <small>Supplier proposal · {r.name}</small>
          <strong>{r.offer!.alternative!.part}</strong>
          <span>{r.offer!.alternative!.difference}</span>
          <a
            href={'#offer-' + r.id}
            onClick={(e) => {
              e.preventDefault();
              document.getElementById('offer-' + r.id)?.scrollIntoView({ block: 'center' });
            }}
          >
            View quote ↓
          </a>
        </div>
      ))}
      {leads.map(({ item: s, reason, partial, warnings }) => (
        <button className="sg-option" key={s.id} onClick={() => open(s)}>
          <small>{reason}</small>
          <strong>
            {s.code} · {s.name} ↗
          </strong>
          <span>{s.details || s.condition}</span>
          <span>
            {s.company} · {rangeLabel(distance(p.area, s))} · {s.quantity} available
            {partial ? ' · ' + (p.quantity - s.quantity) + ' short' : ''}
          </span>
          {warnings.length > 0 && (
            <div className="sg-diff-pills">
              {warnings.map((w) => (
                <span key={w} className={/safety|voltage|current/i.test(w) ? 'sg-pill-danger' : 'sg-pill-warn'}>
                  <TriangleAlert size={13} /> {w}
                </span>
              ))}
            </div>
          )}
        </button>
      ))}
      {leads.length > 0 && (
        <p className="hint">
          Matched by SKU family, code prefix, or normalized name. Differences in ratings, seals,
          voltage, or dimensions are flagged above for engineering review.
        </p>
      )}
    </section>
  );
}
export function Repairs({ p, matched }: { p: Post; matched: boolean }) {
  const shops = repairLeads(p);
  const gap = coverageNote(p.area, p.category);
  const query =
    p.category === 'Other' ? 'industrial machinery repair' : 'industrial ' + p.category + ' repair';
  return (
    <details className="sg-options sg-repairs" open={!matched}>
      <summary>
        <Wrench size={18} />
        Nearby repair options
      </summary>
      <p className="hint">
        {!matched && p.mine ? 'No full match or original-part quote yet. ' : ''}Workshop leads for{' '}
        {p.category.toLowerCase()} near {p.area}. Distances are area estimates. Call to confirm
        service, cost and availability.
      </p>
      {gap && <p className="sg-coverage-note">{gap}</p>}
      {shops.map((s) => (
        <div key={s.name} className="sg-option">
          <strong>{s.name}</strong>
          <span>{s.work}</span>
          <small>
            {s.area} · {rangeLabel(distance(p.area, s))}
          </small>
          <div>
            {s.phone && <a href={'tel:' + s.phone}>Call {s.phone}</a>}
            <a href={s.url} target="_blank" rel="noreferrer">
              Services ↗
            </a>
            <a href={maps(s.area, s.name)} target="_blank" rel="noreferrer">
              Map ↗
            </a>
          </div>
        </div>
      ))}
      <a className="sg-map" href={maps(p.area, query)} target="_blank" rel="noreferrer">
        Find workshops on Google Maps <ArrowUpRight size={17} />
      </a>
    </details>
  );
}
