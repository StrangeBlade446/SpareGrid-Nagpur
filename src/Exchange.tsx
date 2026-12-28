import {
  useState,
  lazy,
  Suspense,
  useRef,
  useEffect,
  useCallback,
  type FormEvent,
  type ReactNode,
} from 'react';
import { MotionConfig, motion } from 'motion/react';
import {
  Plus,
  Search,
  MapPin,
  ChevronDown,
  Bookmark,
  SlidersHorizontal,
  X,
  Check,
  Menu,
  Clock3,
  Package,
  Warehouse,
  ArrowDownWideNarrow,
  RotateCw,
  Radio,
  CircleHelp,
  Box,
  ListFilter,
  Layers3,
  Bell,
  User,
  ShieldCheck,
  LayoutGrid,
  Table2,
  Map as MapIcon,
} from 'lucide-react';
import {
  areas,
  categories,
  conditions,
  samples,
  match,
  fuzzyMatch,
  suggestions,
  supplyMatches,
  activityTabs,
  inActivity,
  type ActivityTab,
  type AccountProfile,
  type AlertItem,
  distance,
  picture,
  since,
  rangeLabel,
  type Area,
  type Post,
  type Category,
} from './model';
import { Publish, Detail, type ActResult } from './Forms';
import { NagpurMap } from './NagpurMap';
import { AccountPanel, AlertsPanel } from './AccountAlerts';
import type { RecordRow } from './stockroom';
import './enhancements.css';

const Stockroom = lazy(() => import('./StockroomPanel'));

type Page = 'stockroom' | 'find' | 'requests' | 'activity' | 'saved' | 'alerts' | 'account' | 'notfound';
type ViewMode = 'grid' | 'table' | 'map';
type Panel = 'location' | 'stock' | 'request' | 'filters' | 'help' | 'menu' | 'offer' | Post | null;

const pages: Record<Page, string> = {
  find: 'Find parts',
  requests: 'Request board',
  activity: 'My activity',
  stockroom: 'Stockroom',
  saved: 'Saved parts',
  alerts: 'Alerts',
  account: 'Plant account',
  notfound: 'Page not found',
};
const activityRoutes: Record<ActivityTab, string> = {
  'All activity': '/activity',
  'My listings': '/activity/listings',
  'My requests': '/activity/requests',
  'Sent replies': '/activity/replies',
};
const activityEmpty = {
  'All activity': [
    'No activity yet',
    'List spare stock, post a requirement or reply to a local team.',
  ],
  'My listings': ['No listings yet', 'List one spare part or import stock from a spreadsheet.'],
  'My requests': [
    'No requests yet',
    'Post the part, quantity and deadline you need suppliers to meet.',
  ],
  'Sent replies': [
    'No replies sent yet',
    'Offer a part on a live request or request pickup from a supplier.',
  ],
};
const boardViews = ['All requests', 'Open to me', 'Matches my stock'] as const;
const defaults = { km: 'Any distance', condition: 'All conditions', live: false, quantity: 1 };
const sorts = ['Nearest first', 'Newest first', 'Most stock'];
const examples = ['6205-2RS', 'Proximity sensor', 'V-belt', 'Ball valve'];

function local<T>(key: string, fallback: T) {
  try {
    return JSON.parse(localStorage.getItem('sg.' + key) || 'null') ?? fallback;
  } catch {
    return fallback;
  }
}
function persist(key: string, value: unknown) {
  try {
    localStorage.setItem('sg.' + key, JSON.stringify(value));
  } catch {
    /* Private browser storage may be blocked. */
  }
}
let ephemeral = '';
function workspace() {
  if (!ephemeral) {
    ephemeral = local('workspace', '') || crypto.randomUUID();
    persist('workspace', ephemeral);
  }
  return ephemeral;
}

let cachedEtag = '';
let cachedFeed: Post[] | null = null;
async function fetchFeed(): Promise<Post[]> {
  const headers: Record<string, string> = { 'X-Workspace-Key': workspace() };
  if (cachedEtag) headers['If-None-Match'] = cachedEtag;
  const res = await fetch('/api/exchange', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
  });
  if (res.status === 304 && cachedFeed) return cachedFeed;
  const value = (await res.json().catch(() => null)) as Post[] | { error?: string } | null;
  if (!res.ok || !value) {
    throw Error(
      (value && 'error' in value ? value.error : undefined) ||
        'Network unavailable. Please try again.',
    );
  }
  cachedEtag = res.headers.get('ETag') || '';
  cachedFeed = Array.isArray(value) ? value : [];
  return cachedFeed;
}

async function postExchange(body: object): Promise<ActResult> {
  const res = await fetch('/api/exchange', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'X-Workspace-Key': workspace(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const value = (await res.json().catch(() => null)) as (ActResult & { error?: string }) | null;
  if (!res.ok || !value) {
    throw Error(value?.error || 'Network unavailable. Please try again.');
  }
  cachedEtag = '';
  const createdId = res.headers.get('X-Post-Id') || undefined;
  return createdId ? { ...value, id: createdId } : value;
}

async function uploadMedia(postId: string, photo: { mime: string; data: string }) {
  const res = await fetch('/api/media/' + postId, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Workspace-Key': workspace(), 'Content-Type': 'application/json' },
    body: JSON.stringify(photo),
  });
  if (!res.ok) throw Error('Photo upload failed.');
  cachedEtag = '';
}

function parseRoute(pathname: string, hash: string): {
  page: Page;
  tab: ActivityTab;
  deepId: string;
  redirect?: string;
} {
  if (hash && hash.startsWith('#')) {
    const legacy = hash.slice(1);
    const sec = activityTabs.find((t) => activityRoutes[t].slice(1) === legacy);
    if (sec) return { page: 'activity', tab: sec, deepId: '', redirect: activityRoutes[sec] };
    if (['find', 'requests', 'stockroom', 'activity', 'saved', 'alerts', 'account'].includes(legacy)) {
      return { page: legacy as Page, tab: 'All activity', deepId: '', redirect: '/' + legacy };
    }
  }
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/find') return { page: 'find', tab: 'All activity', deepId: '' };
  if (clean === '/requests') return { page: 'requests', tab: 'All activity', deepId: '' };
  if (clean.startsWith('/requests/')) return { page: 'requests', tab: 'All activity', deepId: clean.slice(10) };
  if (clean.startsWith('/parts/')) return { page: 'find', tab: 'All activity', deepId: clean.slice(7) };
  if (clean === '/stockroom') return { page: 'stockroom', tab: 'All activity', deepId: '' };
  if (clean === '/saved') return { page: 'saved', tab: 'All activity', deepId: '' };
  if (clean === '/alerts') return { page: 'alerts', tab: 'All activity', deepId: '' };
  if (clean === '/account') return { page: 'account', tab: 'All activity', deepId: '' };
  const sec = activityTabs.find((t) => activityRoutes[t] === clean);
  if (sec) return { page: 'activity', tab: sec, deepId: '' };
  return { page: 'notfound', tab: 'All activity', deepId: '' };
}

function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = '';
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <motion.div
        className="sheet"
        initial={{ opacity: 0.92, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.21, 0.78, 0.3, 1] }}
      >
        <div className="dialog-title">
          <h2>{title}</h2>
          <button className="icon" onClick={close} aria-label="Close">
            <X />
          </button>
        </div>
        {children}
      </motion.div>
    </dialog>
  );
}

function Brand() {
  return (
    <span className="brand">
      <img src="/favicon.svg" width="38" height="38" alt="" />
      SpareGrid
    </span>
  );
}

function OfferPicker({
  choices,
  choose,
  list,
}: {
  choices: Post[];
  choose: (p: Post) => void;
  list: () => void;
}) {
  const [term, setTerm] = useState('');
  const [limit, setLimit] = useState(8);
  const results = choices.filter((p) => match(p, term));
  return (
    <div className="fields">
      <p>Choose a requirement to answer. Only live requests from other teams can receive offers.</p>
      <label>
        Find a request
        <input
          type="search"
          placeholder="Part, number or company"
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            setLimit(8);
          }}
        />
      </label>
      <div className="suggestions">
        {!results.some((p) => !p.demo) && <p>No matching live requests to answer right now.</p>}
        {results.slice(0, limit).map((p) => (
          <button key={p.id} onClick={() => choose(p)}>
            <strong>
              {p.name}
              {p.code && ' · ' + p.code}
            </strong>
            <span>
              {p.company} · {p.area}
            </span>
            <span>
              {p.quantity} {p.quantity === 1 ? 'unit' : 'units'} · {p.urgency} ·{' '}
              {p.demo ? 'Preview' : 'Offer this part'}
            </span>
          </button>
        ))}
        {results.length > limit && (
          <button className="link" onClick={() => setLimit(limit + 8)}>
            Show more
          </button>
        )}
      </div>
      <button className="btn outline" onClick={list}>
        List stock instead
      </button>
    </div>
  );
}

export default function Exchange() {
  const [page, setPage] = useState<Page>('find');
  const [panel, setPanel] = useState<Panel>(null);
  const [deepId, setDeepId] = useState('');
  const [fromStock, setFromStock] = useState<RecordRow | null>(null);
  const [template, setTemplate] = useState<Post | null>(null);
  const [area, setArea] = useState<Area>(areas[0]);
  const [saved, setSaved] = useState<string[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [guestCount, setGuestCount] = useState(0);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<Category | 'All categories'>('All categories');
  const [sort, setSort] = useState(sorts[0]);
  const [view, setView] = useState<ViewMode>('grid');
  const [filters, setFilters] = useState(defaults);
  const [draft, setDraft] = useState(defaults);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [offline, setOffline] = useState(false);
  const [time, setTime] = useState(Date.now());
  const [tab, setTab] = useState<ActivityTab>('All activity');
  const [boardView, setBoardView] = useState<(typeof boardViews)[number]>('All requests');
  const [directOffer, setDirectOffer] = useState(false);
  const [limit, setLimit] = useState(12);
  const results = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  const refreshAux = useCallback(async () => {
    try {
      const [authRes, alertRes] = await Promise.all([
        fetch('/api/auth', {
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'X-Workspace-Key': workspace() },
        }),
        fetch('/api/alerts', {
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'X-Workspace-Key': workspace() },
        }),
      ]);
      if (authRes.ok) {
        const d = await authRes.json();
        setAccount(d.account || null);
        setGuestCount(Number(d.guestCount || 0));
      }
      if (alertRes.ok) {
        const d = await alertRes.json();
        setAlerts(Array.isArray(d.items) ? d.items : []);
        setUnreadAlerts(Number(d.unread || 0));
      }
    } catch {
      /* Aux endpoints degrade quietly when offline. */
    }
  }, []);

  const refresh = useCallback(async () => {
    const id = ++seq.current;
    try {
      const data = await fetchFeed();
      if (id === seq.current) {
        setPosts(data);
        setOffline(false);
      }
    } catch {
      if (id === seq.current) setOffline(true);
    }
    setTime(Date.now());
    void refreshAux();
  }, [refreshAux]);

  const syncRoute = useCallback((replace = false) => {
    const parsed = parseRoute(location.pathname, location.hash);
    if (parsed.redirect && replace) history.replaceState(null, '', parsed.redirect);
    setPage(parsed.page);
    setTab(parsed.tab);
    setDeepId(parsed.deepId);
    if (!parsed.deepId) setPanel(null);
    setQuery('');
    setSearch('');
    setLimit(12);
    setFilters(defaults);
    setCategory('All categories');
    setBoardView('All requests');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  useEffect(() => {
    const where = local('area', areas[0]);
    if (areas.includes(where)) setArea(where);
    setSaved(local('saved', []));
    syncRoute(true);
    void refresh();
    const tick = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 20000);
    const onPop = () => syncRoute(false);
    const onFocus = () => void refresh();
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', onPop);
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(tick);
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('hashchange', onPop);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh, syncRoute]);

  useEffect(() => {
    if (!deepId) return;
    const target = [...posts, ...samples].find((p) => p.id === deepId);
    if (target) {
      setDirectOffer(false);
      setPanel(target);
    }
  }, [deepId, posts]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(id);
  }, [toast]);

  function reset() {
    setQuery('');
    setSearch('');
    setCategory('All categories');
    setLimit(12);
    setFilters(defaults);
    setSort(sorts[0]);
    setBoardView('All requests');
  }
  function pushPath(path: string) {
    if (location.pathname !== path || location.hash) {
      history.pushState(null, '', path);
    }
  }
  function listPart(part: Post | null = null) {
    setFromStock(null);
    setTemplate(part);
    setPanel('stock');
  }
  function requestPart(part: Post | null = null) {
    setFromStock(null);
    setTemplate(part);
    setPanel('request');
  }
  function closePanel() {
    setPanel(null);
    if (deepId) {
      setDeepId('');
      pushPath(page === 'requests' ? '/requests' : '/find');
    }
  }
  function showPost(post: Post, offer = false) {
    setDirectOffer(offer);
    setPanel(post);
    if (!post.demo) {
      setDeepId(post.id);
      pushPath((post.kind === 'stock' ? '/parts/' : '/requests/') + post.id);
    }
  }
  function go(dest: Page, section: ActivityTab = 'All activity') {
    setPanel(null);
    setDeepId('');
    reset();
    if (page === dest) window.scrollTo(0, 0);
    setPage(dest);
    setTab(section);
    const nextPath = dest === 'activity' ? activityRoutes[section] : dest === 'find' ? '/find' : '/' + dest;
    pushPath(nextPath);
  }
  async function act(body: object, message: string, section: ActivityTab = tab): Promise<ActResult> {
    if (busy) return;
    setBusy(true);
    try {
      const result = await postExchange(body);
      await refresh();
      setPanel(null);
      setDeepId('');
      setToast(message);
      if ((body as { action?: string }).action === 'publish') {
        go('activity', section);
      } else if (page !== 'activity') {
        go('activity', section);
      }
      return result;
    } finally {
      setBusy(false);
    }
  }
  async function markAlertRead(id?: string) {
    const res = await fetch('/api/alerts', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Workspace-Key': workspace() },
      body: JSON.stringify({ action: 'read', id }),
    });
    if (res.ok) await refreshAux();
  }
  function openAlertPost(postId: string) {
    const hit = [...posts, ...samples].find((p) => p.id === postId);
    if (hit) showPost(hit);
    else go('activity', 'All activity');
  }
  function bookmark(id: string) {
    const next = saved.includes(id) ? saved.filter((v) => v !== id) : [...saved, id];
    setSaved(next);
    persist('saved', next);
    if (!panel) setToast(next.includes(id) ? 'Part saved' : 'Removed from saved parts');
  }
  function find(value: string) {
    setLimit(12);
    setQuery(value.trim());
    setSearch(value.trim());
    requestAnimationFrame(() => results.current?.scrollIntoView({ block: 'start' }));
  }

  const findPage = page === 'find';
  const board = page === 'requests';
  const activity = page === 'activity';
  const data = [...posts, ...samples];
  const liveOpenCount = posts.filter((p) => !p.closed && !p.accepted && p.kind === (board ? 'request' : 'stock')).length;
  const selected =
    panel && typeof panel === 'object' ? (data.find((p) => p.id === panel.id) ?? panel) : null;
  const filtersOn = Object.keys(defaults).filter(
    (k) => filters[k as keyof typeof defaults] !== defaults[k as keyof typeof defaults],
  ).length;
  const nearby = (p: Post) => distance(area, p);
  const ownStock = posts.filter((p) => p.mine && p.kind === 'stock');
  const stockMatches = (p: Post) => supplyMatches(p, ownStock);
  function canSupply(p: Post) {
    return p.kind === 'request' && !p.mine && !p.closed && !p.accepted && !p.replies.length;
  }
  const offerChoices =
    panel === 'offer'
      ? data
          .filter(canSupply)
          .sort((a, b) => Number(!!a.demo) - Number(!!b.demo) || nearby(a) - nearby(b))
      : [];

  const filterBase = (p: Post, useFuzzy: boolean) => {
    if (activity) return inActivity(p, tab);
    if (page === 'saved') return saved.includes(p.id);
    if (p.closed || p.accepted || p.kind !== (board ? 'request' : 'stock')) return false;
    if (board && boardView === 'Open to me' && (p.demo || !canSupply(p))) return false;
    if (board && boardView === 'Matches my stock' && !stockMatches(p).length) return false;
    const hit = useFuzzy ? fuzzyMatch(p, search) : match(p, search);
    if (!hit || (category !== 'All categories' && p.category !== category)) return false;
    if (filters.live && p.demo) return false;
    if (filters.km !== defaults.km && nearby(p) > parseInt(filters.km)) return false;
    return (
      p.quantity >= filters.quantity &&
      (board || filters.condition === defaults.condition || filters.condition === p.condition)
    );
  };

  const sortList = (items: Post[]) =>
    items.sort((a, b) =>
      activity
        ? b.created - a.created
        : Number(Boolean(a.demo)) - Number(Boolean(b.demo)) ||
          (sort === sorts[1]
            ? b.created - a.created
            : sort === sorts[2]
              ? b.quantity - a.quantity
              : nearby(a) - nearby(b)),
    );

  const exactList = sortList(data.filter((p) => filterBase(p, false)));
  const usingFuzzy =
    !activity && page !== 'saved' && search.length >= 4 && exactList.length === 0;
  const list = usingFuzzy ? sortList(data.filter((p) => filterBase(p, true))) : exactList;

  function searchBox() {
    return (
      <form
        className="search"
        role="search"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          find(query);
        }}
      >
        <Search size={23} />
        <input
          ref={input}
          aria-label={board ? 'Search requests' : 'Search parts'}
          placeholder={
            board ? 'Search requests by part or company' : 'Search by part name, number or specs'
          }
          value={query}
          maxLength={100}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            className="clear"
            onClick={() => {
              setSearch('');
              setQuery('');
              input.current?.focus();
            }}
          >
            <X size={17} />
          </button>
        )}
        <button type="submit" className="btn primary">
          Search
        </button>
      </form>
    );
  }

  function nav() {
    return (['find', 'requests', 'stockroom', 'activity'] as Page[]).map((k) => {
      const href = k === 'find' ? '/find' : '/' + k;
      return (
        <a
          key={k}
          href={href}
          className={page === k ? 'active' : ''}
          aria-current={page === k ? 'page' : undefined}
          onClick={(e) => {
            e.preventDefault();
            go(k);
          }}
        >
          {pages[k]}
          {page === k && (
            <motion.span
              className="nav-indicator"
              layoutId="nav-underline"
              transition={{ type: 'spring', stiffness: 460, damping: 38 }}
            />
          )}
        </a>
      );
    });
  }

  function saveButton(post: Post) {
    const on = saved.includes(post.id);
    return (
      <button
        className={'bookmark icon' + (on ? ' chosen' : '')}
        aria-label={(on ? 'Unsave ' : 'Save ') + post.name}
        aria-pressed={on}
        onClick={() => bookmark(post.id)}
      >
        <Bookmark size={18} fill={on ? 'currentColor' : 'none'} />
      </button>
    );
  }

  function card(p: Post) {
    const request = p.kind === 'request';
    const status = p.closed
      ? 'Closed'
      : p.accepted
        ? p.mine || p.contact
          ? 'Matched'
          : 'Filled'
        : p.demo
          ? request
            ? 'Preview · ' + p.urgency
            : 'Preview'
          : request
            ? p.urgency
            : 'In stock';
    const image = p.photo ? '/api/media/' + p.id : picture(p.category);
    const candidates = activity ? suggestions(p, posts).length : 0;
    const canOffer = canSupply(p);
    const hasStock = canOffer && stockMatches(p).length > 0;
    return (
      <article className={'part' + (request ? ' request' : '')} key={p.id}>
        <button
          className="open"
          onClick={() => showPost(p)}
          aria-label={'View ' + p.name + ' ' + p.code}
        />
        <div className="photo">
          <div
            className={
              'badge' +
              (p.demo ? ' preview' : request ? ' urgent' : '') +
              (p.closed ? ' quiet' : '')
            }
          >
            {request && !p.demo ? <Clock3 size={13} /> : <i />}
            {status}
          </div>
          {image ? (
            <img src={image} alt={p.photo ? p.name : ''} loading="lazy" />
          ) : (
            <Package size={64} strokeWidth={1} />
          )}
          {p.photo && <span className="badge real-photo-tag">Photo</span>}
          {saveButton(p)}
        </div>
        <div className="card-body">
          <div className="meta">
            <span>{p.code || p.category}</span>
            <span>
              {p.quantity} {p.quantity === 1 ? 'unit' : 'units'}
            </span>
          </div>
          <h3>{p.name}</h3>
          <p>
            <Warehouse />
            {p.company}
            {p.gstin && (
              <span className="sg-verified-inline" title="GSTIN on file">
                <ShieldCheck size={13} />
              </span>
            )}
          </p>
          <p>
            <MapPin />
            {p.area}
            <span className="dotsep">·</span>
            {rangeLabel(nearby(p))}
          </p>
          {candidates > 0 && (
            <div className="match-note">
              {candidates} possible stock {candidates === 1 ? 'match' : 'matches'}
            </div>
          )}
          {hasStock && <div className="match-note">Matches your stock</div>}
          <div className="card-foot">
            <span>
              {p.demo ? 'Illustrative sample' : since(p.created, time)}
            </span>
            <span>
              {activity
                ? p.mine
                  ? (request ? 'Request' : 'Listing') +
                    ' · ' +
                    p.replies.length +
                    (p.replies.length === 1 ? ' reply' : ' replies')
                  : request
                    ? 'Offer sent'
                    : p.reservations?.length
                      ? 'Reserved'
                      : 'Pickup requested'
                : request
                  ? p.mine
                    ? 'Your request'
                    : p.replies.length
                      ? 'Offer sent'
                      : 'Requested'
                  : p.condition}
            </span>
          </div>
        </div>
        {(request || activity) && (
          <button
            className={'btn card-action ' + (canOffer && !p.demo ? 'primary' : 'outline')}
            onClick={() => showPost(p, canOffer)}
          >
            {!request
              ? p.mine
                ? 'Manage listing'
                : 'View pickup'
              : canOffer
                ? p.demo
                  ? 'Try an offer'
                  : 'Offer this part'
                : p.mine
                  ? 'Manage request'
                  : p.replies.length
                    ? 'View offer'
                    : 'View details'}
          </button>
        )}
      </article>
    );
  }

  function renderTable() {
    return (
      <div className="sg-table-wrap">
        <table className="sg-table">
          <thead>
            <tr>
              <th>Part / SKU</th>
              <th>{board ? 'Needed' : 'Qty'}</th>
              <th>{board ? 'Urgency' : 'Condition'}</th>
              <th>Company</th>
              <th>Area · Est. distance</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, limit).map((p) => {
              const img = p.photo ? '/api/media/' + p.id : picture(p.category);
              return (
                <tr key={p.id}>
                  <td>
                    <div className="sg-table-title">
                      {img ? <img src={img} alt="" loading="lazy" /> : <Package size={24} />}
                      <div>
                        <strong>{p.name}</strong>
                        <small>
                          {p.code || p.category}
                          {p.details ? ' · ' + p.details.slice(0, 56) : ''}
                        </small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <strong>{p.quantity}</strong>
                  </td>
                  <td>{board ? p.urgency : p.condition}</td>
                  <td>
                    {p.company}{' '}
                    {p.gstin && (
                      <span className="sg-verified-inline">
                        <ShieldCheck size={13} />
                      </span>
                    )}
                  </td>
                  <td>
                    {p.area} · {rangeLabel(nearby(p))}
                  </td>
                  <td>{p.demo ? 'Preview' : board ? 'Open' : 'Live'}</td>
                  <td>
                    <button className="btn outline" onClick={() => showPost(p, canSupply(p))}>
                      {board && canSupply(p) ? (p.demo ? 'Preview' : 'Offer') : 'View'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header>
        <div className="wrap header-row">
          <button className="mobile-nav icon" aria-label="Menu" onClick={() => setPanel('menu')}>
            <Menu />
          </button>
          <a
            href="/find"
            aria-label="SpareGrid home"
            onClick={(e) => {
              e.preventDefault();
              go('find');
            }}
          >
            <Brand />
          </a>
          <nav aria-label="Main">{nav()}</nav>
          <div className="tools">
            <button className="location" onClick={() => setPanel('location')}>
              <MapPin size={18} />
              {area === areas[0] ? 'Nagpur, MH' : area}
              <ChevronDown size={15} />
            </button>
            <button
              className={'icon saved' + (page === 'saved' ? ' chosen' : '')}
              aria-label="Saved parts"
              onClick={() => go('saved')}
            >
              <Bookmark size={21} />
              {!!saved.length && <i />}
            </button>
            <button
              className={'icon' + (page === 'alerts' ? ' chosen' : '')}
              aria-label={unreadAlerts ? `Alerts (${unreadAlerts} unread)` : 'Alerts'}
              onClick={() => go('alerts')}
            >
              <Bell size={20} />
              {unreadAlerts > 0 && <span className="sg-dot-count">{unreadAlerts > 9 ? '9+' : unreadAlerts}</span>}
            </button>
            <button
              className={'sg-header-account' + (account ? ' signed' : '')}
              onClick={() => go('account')}
            >
              <User size={16} />
              <span>{account ? account.company.slice(0, 14) : 'Sign in'}</span>
            </button>
            <button className="btn dark" onClick={() => listPart()}>
              <Plus size={18} />
              List a part
            </button>
          </div>
        </div>
      </header>

      <main id="main">
        {page === 'stockroom' ? (
          <Suspense fallback={<section className="wrap inventory">Loading stockroom…</section>}>
            <Stockroom
              workspace={workspace}
              publish={(row) => {
                setFromStock(row);
                setTemplate(null);
                setPanel('stock');
              }}
            />
          </Suspense>
        ) : page === 'notfound' ? (
          <section className="wrap sg-404">
            <strong>404</strong>
            <h1>Page not found</h1>
            <p>This SpareGrid URL doesn’t exist. Head back to nearby parts or the request board.</p>
            <div className="actions">
              <button className="btn primary" onClick={() => go('find')}>
                Find parts
              </button>
              <button className="btn outline" onClick={() => go('requests')}>
                Request board
              </button>
            </div>
          </section>
        ) : page === 'account' ? (
          <>
            <section className="page-title">
              <div className="wrap">
                <div className="eyebrow">
                  <span className="slashes">
                    <i />
                    <i />
                    <i />
                  </span>
                  Cross-device workspace
                </div>
                <h1>Plant account</h1>
                <p>Keep listings, requests, quotes, and Stockroom synced across devices and shifts.</p>
              </div>
            </section>
            <section className="wrap inventory">
              <AccountPanel
                account={account}
                guestCount={guestCount}
                workspace={workspace}
                defaultArea={area}
                onAuthChange={refresh}
                onToast={setToast}
              />
            </section>
          </>
        ) : page === 'alerts' ? (
          <>
            <section className="page-title">
              <div className="wrap">
                <div className="eyebrow">
                  <span className="slashes">
                    <i />
                    <i />
                    <i />
                  </span>
                  Dispatch & replies
                </div>
                <div className="row">
                  <h1>Alerts</h1>
                  <button
                    className="btn outline"
                    onClick={() => {
                      void refresh();
                      setToast('Checking for new alerts');
                    }}
                  >
                    <RotateCw size={16} />
                    Refresh
                  </button>
                </div>
                <p>Urgent matching requests, supplier quotes, and confirmed pickups.</p>
              </div>
            </section>
            <section className="wrap inventory">
              <AlertsPanel
                alerts={alerts}
                onMarkRead={markAlertRead}
                onOpenPost={openAlertPost}
                time={time}
              />
            </section>
          </>
        ) : (
          <>
            {findPage ? (
              <section className="hero">
                <div className="gridpaper" />
                <div className="wrap hero-in">
                  <div className="intro">
                    <div className="eyebrow">
                      <span className="slashes">
                        <i />
                        <i />
                        <i />
                      </span>
                      Nagpur Industrial Network
                    </div>
                    <h1>
                      Industrial spares.
                      <br />
                      <em>Sourced locally.</em>
                    </h1>
                    <p>
                      Search surplus inventory or post urgent breakdown requests across Hingna MIDC,
                      Butibori, MIHAN, Wadi, Kalamna, and Nagpur Central.
                    </p>
                    {searchBox()}
                    <div className="popular">
                      <span>Popular</span>
                      {examples.map((q) => (
                        <button
                          key={q}
                          onClick={() => {
                            reset();
                            find(q);
                          }}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="diagram">
                    <div className="drawing">
                      <img
                        className="assembly"
                        fetchPriority="high"
                        src="/bearing.webp"
                        alt="Exploded view of a steel ball bearing with an orange seal"
                      />
                      <button
                        className="callout one"
                        onClick={() => {
                          reset();
                          find('6205-2RS');
                        }}
                        aria-label="Search for bearing 6205-2RS"
                      >
                        <span>6205-2RS</span>
                        <b />
                        <i />
                      </button>
                      <button
                        className="callout two"
                        onClick={() => {
                          reset();
                          find('Bearings');
                        }}
                        aria-label="Browse ball bearings"
                      >
                        <span>Ball bearing</span>
                        <b />
                        <i />
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            ) : (
              <section className="page-title">
                <div className="wrap">
                  <div className="eyebrow">
                    <span className="slashes">
                      <i />
                      <i />
                      <i />
                    </span>
                    Nagpur Industrial Network
                  </div>
                  <div className="row">
                    <h1>{pages[page]}</h1>
                    {board ? (
                      <div className="actions board-actions">
                        <button className="btn primary" onClick={() => setPanel('offer')}>
                          <Package />
                          Offer a part
                        </button>
                        <button className="btn outline" onClick={() => requestPart()}>
                          <Plus />
                          Post request
                        </button>
                      </div>
                    ) : activity ? (
                      <button
                        className="btn outline"
                        onClick={() => {
                          void refresh();
                          setToast('Checking for new replies');
                        }}
                      >
                        <RotateCw />
                        Refresh
                      </button>
                    ) : null}
                  </div>
                  <p>
                    {board
                      ? 'Choose a request to offer your stock or propose a spec-checked alternative.'
                      : activity
                        ? account
                          ? `Synced with ${account.company} across devices.`
                          : 'Manage posts, replies and pickups. Sign in under Plant account to sync across devices.'
                        : 'Your shortlist of parts and requests, saved on this device.'}
                  </p>
                  {board && (
                    <>
                      {searchBox()}
                      <div className="tabs" role="group" aria-label="Request filters">
                        {boardViews.map((v) => (
                          <button
                            key={v}
                            className={boardView === v ? 'active' : ''}
                            aria-pressed={boardView === v}
                            onClick={() => {
                              setBoardView(v);
                              setLimit(12);
                            }}
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  {activity && (
                    <div className="tabs">
                      {activityTabs.map((t) => (
                        <button
                          className={t === tab ? 'active' : ''}
                          key={t}
                          aria-pressed={t === tab}
                          onClick={() => go('activity', t)}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}

            <section className="wrap inventory" ref={results}>
              {offline && (
                <div className="offline">
                  Cannot reach the exchange. Only cached and sample listings are shown.{' '}
                  <button onClick={() => void refresh()}>Retry</button>
                </div>
              )}

              {(findPage || board) && liveOpenCount === 0 && !filters.live && (
                <div className="sg-demo-banner">
                  <span>
                    <strong>0 live {board ? 'requests' : 'listings'} right now.</strong> Showing{' '}
                    {samples.filter((s) => s.kind === (board ? 'request' : 'stock')).length}{' '}
                    illustrative preview items marked <em>Preview</em>.
                  </span>
                  <button
                    className="link"
                    onClick={() => (board ? requestPart() : listPart())}
                  >
                    {board ? 'Post first live request' : 'List first real part'}
                  </button>
                </div>
              )}

              {usingFuzzy && (
                <div className="sg-fuzzy-banner" role="status">
                  No exact match for “{search}”. Showing close spelling matches.
                </div>
              )}

              <div className="toolbar">
                <div className="section-title">
                  <h2 aria-live="polite">
                    {search
                      ? 'Results for “' + search + '”'
                      : findPage
                        ? 'Nearby inventory'
                        : board
                          ? boardView === 'All requests'
                            ? 'Open requests'
                            : boardView
                          : activity
                            ? tab
                            : 'Your shortlist'}
                  </h2>
                  <span className="number">{list.length}</span>
                </div>
                {activity && list.length > 0 && (
                  <div className="actions">
                    {tab === 'My listings' && (
                      <button className="btn outline" onClick={() => listPart()}>
                        List a part
                      </button>
                    )}
                    {tab === 'My requests' && (
                      <button className="btn outline" onClick={() => requestPart()}>
                        Post a request
                      </button>
                    )}
                    {tab === 'Sent replies' && (
                      <button className="btn outline" onClick={() => go('requests')}>
                        Request board
                      </button>
                    )}
                  </div>
                )}
                {(findPage || board) && (
                  <div className="controls">
                    <div className="view-switch" role="group" aria-label="Display mode">
                      <button
                        type="button"
                        className={view === 'grid' ? 'active' : ''}
                        aria-pressed={view === 'grid'}
                        aria-label="Card grid"
                        onClick={() => setView('grid')}
                      >
                        <LayoutGrid size={16} />
                        <span>Grid</span>
                      </button>
                      <button
                        type="button"
                        className={view === 'table' ? 'active' : ''}
                        aria-pressed={view === 'table'}
                        aria-label="Table view"
                        onClick={() => setView('table')}
                      >
                        <Table2 size={16} />
                        <span>Table</span>
                      </button>
                      <button
                        type="button"
                        className={view === 'map' ? 'active' : ''}
                        aria-pressed={view === 'map'}
                        aria-label="Nagpur cluster map"
                        onClick={() => setView('map')}
                      >
                        <MapIcon size={16} />
                        <span>Map</span>
                      </button>
                    </div>
                    <label className="select">
                      <Layers3 size={17} />
                      <span>{category}</span>
                      <ChevronDown size={15} />
                      <select
                        aria-label="Category"
                        value={category}
                        onChange={(e) => {
                          setCategory(e.target.value as typeof category);
                          setLimit(12);
                        }}
                      >
                        {['All categories', ...categories].map((n) => (
                          <option key={n}>{n}</option>
                        ))}
                      </select>
                    </label>
                    <label className="select sort">
                      <ArrowDownWideNarrow size={18} />
                      <span>{sort}</span>
                      <ChevronDown size={15} />
                      <select
                        aria-label="Sort parts"
                        value={sort}
                        onChange={(e) => setSort(e.target.value)}
                      >
                        {sorts.map((n) => (
                          <option key={n}>{n}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      className={'btn outline filter' + (filtersOn ? ' applied' : '')}
                      onClick={() => {
                        setDraft(filters);
                        setPanel('filters');
                      }}
                      aria-label="Filters"
                    >
                      <SlidersHorizontal size={17} />
                      <span>Filters</span>
                      {filtersOn || ''}
                    </button>
                  </div>
                )}
              </div>
              {board && boardView !== 'All requests' && (
                <p className="board-hint">
                  {boardView === 'Matches my stock'
                    ? 'Open requests you can cover with a single listing. Check the specification before offering.'
                    : 'Live requests from other teams you haven’t answered yet.'}
                </p>
              )}
              {(search || filtersOn > 0 || category !== 'All categories') && (
                <button className="reset" onClick={reset}>
                  <X size={16} />
                  Clear search & filters
                </button>
              )}
              {(findPage || board) && view === 'map' ? (
                <NagpurMap
                  origin={area}
                  items={list}
                  board={board}
                  onSelectPost={(p) => showPost(p)}
                  onFilterArea={(a) => {
                    setArea(a);
                    persist('area', a);
                    setToast('Origin set to ' + a);
                  }}
                />
              ) : list.length ? (
                (findPage || board) && view === 'table' ? (
                  renderTable()
                ) : (
                  <div className="cards">{list.slice(0, limit).map(card)}</div>
                )
              ) : (
                <div className="empty">
                  <Box size={36} />
                  {activity ? (
                    <>
                      <h3>{activityEmpty[tab][0]}</h3>
                      <p>{activityEmpty[tab][1]}</p>
                      <div className="actions">
                        {(tab === 'All activity' || tab === 'My listings') && (
                          <button className="btn dark" onClick={() => listPart()}>
                            List a part
                          </button>
                        )}
                        {(tab === 'All activity' || tab === 'My requests') && (
                          <button className="btn outline" onClick={() => requestPart()}>
                            Post a request
                          </button>
                        )}
                        {(tab === 'All activity' || tab === 'Sent replies') && (
                          <button className="btn outline" onClick={() => go('requests')}>
                            Request board
                          </button>
                        )}
                        {tab === 'Sent replies' && (
                          <button className="btn dark" onClick={() => go('find')}>
                            Find parts
                          </button>
                        )}
                      </div>
                    </>
                  ) : page === 'saved' ? (
                    <>
                      <h3>Your shortlist is empty</h3>
                      <p>Bookmark a part or request to keep it here on this device.</p>
                      <div className="actions">
                        <button className="btn dark" onClick={() => go('find')}>
                          Find parts
                        </button>
                        <button className="btn outline" onClick={() => go('requests')}>
                          Request board
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <h3>{board ? 'No matching requests' : 'No matches nearby'}</h3>
                      <p>
                        {board
                          ? 'Try all requests or list stock so local teams can find you.'
                          : 'Try a shorter part number, change filters or ask the network.'}
                      </p>
                      <div className="actions">
                        <button className="btn outline" onClick={reset}>
                          Clear filters
                        </button>
                        {board ? (
                          <button className="btn dark" onClick={() => listPart()}>
                            List a part
                          </button>
                        ) : (
                          <button className="btn dark" onClick={() => requestPart()}>
                            Post a request
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
              {view !== 'map' && list.length > limit && (
                <button className="btn outline more" onClick={() => setLimit(limit + 12)}>
                  Show more <ChevronDown size={17} />
                </button>
              )}
              {findPage && (
                <>
                  <div className="sg-workflow">
                    <div>
                      <b>01 · LOCATE OR POST</b>
                      <h3>Search nearby or flag a breakdown</h3>
                      <p>
                        Find surplus units across Nagpur MIDC areas, import CSV stock, or digitize
                        printed bin labels inside Stockroom.
                      </p>
                    </div>
                    <div>
                      <b>02 · COMPARE & CHECK FIT</b>
                      <h3>Quotes with safety diffs</h3>
                      <p>
                        Suppliers reply privately with ₹ totals and ready times. Alternative SKU
                        families flag seal, voltage, and current mismatches before acceptance.
                      </p>
                    </div>
                    <div>
                      <b>03 · RESERVE & PICK UP</b>
                      <h3>Partial lots & shift handover</h3>
                      <p>
                        Reserve only the units needed while remaining stock stays live, share direct
                        links over WhatsApp, and print Stockroom recount sheets.
                      </p>
                    </div>
                  </div>
                  {!!list.length && (
                    <div className="request-call">
                      <Radio size={34} />
                      <div>
                        <h3>Can’t find the right part?</h3>
                        <p>Post your requirements for local suppliers to answer.</p>
                      </div>
                      <button className="btn dark" onClick={() => requestPart()}>
                        <Plus />
                        Post a request
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          </>
        )}
      </main>

      <footer>
        <div className="wrap row">
          <Brand />
          <span>Preview items are illustrative. Distances are area estimates.</span>
          <button onClick={() => setPanel('help')}>
            <CircleHelp size={17} />
            How it works
          </button>
        </div>
      </footer>

      {panel && (
        <Modal
          key={selected?.id || String(panel)}
          title={
            selected
              ? selected.kind === 'stock'
                ? 'Part details'
                : 'Request details'
              : panel === 'offer'
                ? 'Offer a part'
                : panel === 'menu'
                  ? 'Menu'
                  : panel === 'filters'
                    ? 'Filter results'
                    : panel === 'location'
                      ? 'Search location'
                      : panel === 'help'
                        ? 'How SpareGrid works'
                        : panel === 'stock'
                          ? 'List a part'
                          : 'Post a request'
          }
          close={closePanel}
        >
          {selected ? (
            <Detail
              p={selected}
              feed={posts}
              matches={suggestions(selected, posts)}
              open={showPost}
              stockMatches={stockMatches(selected)}
              directOffer={directOffer}
              listStock={() => listPart(selected)}
              area={area}
              account={account}
              act={act}
              busy={busy}
              toast={setToast}
              save={saveButton(selected)}
              request={() => requestPart(selected)}
            />
          ) : panel === 'offer' ? (
            <OfferPicker
              choices={offerChoices}
              choose={(p) => showPost(p, true)}
              list={() => listPart()}
            />
          ) : panel === 'stock' || panel === 'request' ? (
            <Publish
              kind={panel}
              area={area}
              account={account}
              uploadPhoto={async (postId, photo) => {
                await uploadMedia(postId, photo);
                await refresh();
              }}
              scan={() => go('stockroom')}
              fromStock={panel === 'stock' ? fromStock : null}
              initial={fromStock?.name || template?.name || (panel === 'request' ? query : '')}
              template={template}
              act={act}
              busy={busy}
            />
          ) : panel === 'location' ? (
            <>
              <p>Choose your area in Nagpur to sort by approximate distance.</p>
              <div className="options">
                {areas.map((a) => (
                  <button
                    key={a}
                    className={area === a ? 'chosen' : ''}
                    onClick={() => {
                      setArea(a);
                      persist('area', a);
                      setPanel(null);
                      setToast('Sorting from ' + a);
                      setSort(sorts[0]);
                    }}
                  >
                    <MapPin />
                    {a}
                    {area === a && <Check />}
                  </button>
                ))}
              </div>
            </>
          ) : panel === 'menu' ? (
            <div className="options">
              {nav()}
              <button onClick={() => go('saved')}>Saved parts</button>
              <button onClick={() => go('alerts')}>
                <Bell />
                Alerts{unreadAlerts > 0 ? ` (${unreadAlerts})` : ''}
              </button>
              <button onClick={() => go('account')}>
                <User />
                {account ? account.company : 'Sign in / Account'}
              </button>
              <button onClick={() => setPanel('location')}>
                <MapPin />
                {area}
              </button>
              <button onClick={() => requestPart()}>
                <Plus />
                Post a request
              </button>
            </div>
          ) : panel === 'filters' ? (
            <div className="fields">
              <label>
                Distance from {area}
                <select
                  value={draft.km}
                  onChange={(e) => setDraft({ ...draft, km: e.target.value })}
                >
                  {[defaults.km, '5 km', '10 km', '15 km', '25 km'].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              {!board && (
                <label>
                  Condition
                  <select
                    value={draft.condition}
                    onChange={(e) => setDraft({ ...draft, condition: e.target.value })}
                  >
                    {[defaults.condition, ...conditions].map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Minimum units
                <input
                  type="number"
                  min="1"
                  max="99999"
                  value={draft.quantity || ''}
                  onChange={(e) => setDraft({ ...draft, quantity: +e.target.value })}
                />
              </label>
              <label className="inline">
                <input
                  type="checkbox"
                  checked={draft.live}
                  onChange={(e) => setDraft({ ...draft, live: e.target.checked })}
                />
                Hide preview sample listings
              </label>
              <div className="actions">
                <button className="btn outline" onClick={() => setDraft(defaults)}>
                  Reset
                </button>
                <button
                  className="btn dark"
                  disabled={
                    draft.quantity < 1 ||
                    draft.quantity > 99999 ||
                    !Number.isInteger(draft.quantity)
                  }
                  onClick={() => {
                    setFilters(draft);
                    setPanel(null);
                    setLimit(12);
                  }}
                >
                  Apply filters
                </button>
              </div>
            </div>
          ) : (
            <div className="help">
              <h3>
                <ListFilter />
                Find the right specification
              </h3>
              <p>
                Search by name, SKU, or dimensions (with typo tolerance). Switch between Grid,
                Table, and Nagpur Cluster Map. Uploaded photos are labeled <strong>Photo</strong>;
                fallback icons are category illustrations.
              </p>
              <h3>
                <Radio />
                Post, edit, quote, and reserve partially
              </h3>
              <p>
                List surplus parts, upload a real photo, import CSV rows, or link directly from
                Stockroom. Suppliers can edit or withdraw unaccepted offers. On stock listings,
                owners can reserve partial quantities while remaining units stay open.
              </p>
              <h3>
                <Package />
                Accounts, alerts, and honest pilot boundaries
              </h3>
              <p>
                Create a Plant account to sync listings and Stockroom across devices and optionally
                display a GSTIN. Urgent requests trigger in-app alerts (and optional server webhook
                dispatch via <code>SPAREGRID_ALERT_WEBHOOK</code>). Guest sessions rely on browser
                storage until claimed into an account.
              </p>
            </div>
          )}
        </Modal>
      )}

      {toast && (
        <motion.div
          role="status"
          className="toast"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
        >
          <Check size={17} />
          {toast}
        </motion.div>
      )}
    </MotionConfig>
  );
}
