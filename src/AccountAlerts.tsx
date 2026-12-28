import { useState, type FormEvent } from 'react';
import { Bell, CheckCheck, ShieldCheck, UserCheck, LogOut, ArrowRightLeft } from 'lucide-react';
import { areas, since, type AccountProfile, type AlertItem, type Area } from './model';

function message(e: unknown) {
  return e instanceof Error ? e.message : 'Please try again.';
}

export function AccountPanel({
  account,
  guestCount,
  workspace,
  defaultArea,
  onAuthChange,
  onToast,
}: {
  account: AccountProfile | null;
  guestCount: number;
  workspace: () => string;
  defaultArea: Area;
  onAuthChange: () => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function callAuth(body: object) {
    const res = await fetch('/api/auth', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Workspace-Key': workspace() },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw Error(data?.error || 'Account request failed.');
    return data;
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError('');
    try {
      await callAuth(
        account
          ? { action: 'update', company: v.company, area: v.area, phone: v.phone, gstin: v.gstin }
          : mode === 'register'
            ? {
                action: 'register',
                email: v.email,
                password: v.password,
                company: v.company,
                area: v.area,
                phone: v.phone,
                gstin: v.gstin,
              }
            : { action: 'login', email: v.email, password: v.password },
      );
      await onAuthChange();
      onToast(
        account
          ? 'Plant profile updated'
          : mode === 'register'
            ? 'Account created'
            : 'Signed in',
      );
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  async function claim() {
    setBusy(true);
    setError('');
    try {
      const result = await callAuth({ action: 'claim-guest' });
      await onAuthChange();
      onToast(
        result.moved
          ? `Moved ${result.moved} browser record(s) into your account`
          : 'No guest records to move',
      );
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    setError('');
    try {
      await callAuth({ action: 'logout' });
      await onAuthChange();
      onToast('Signed out');
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sg-account-grid">
      <div className="sg-panel-card">
        {!account ? (
          <>
            <div className="tabs" role="tablist" aria-label="Account mode">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                className={mode === 'register' ? 'active' : ''}
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
              >
                Create plant account
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={mode === 'login' ? 'active' : ''}
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
              >
                Sign in
              </button>
            </div>
            <form className="fields" onSubmit={submit}>
              <label>
                Work email
                <input
                  name="email"
                  type="email"
                  required
                  maxLength={120}
                  autoComplete="email"
                  placeholder="stores@yourplant.in"
                />
              </label>
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  maxLength={128}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'}
                />
              </label>
              {mode === 'register' && (
                <>
                  <div className="pair">
                    <label>
                      Company / plant name
                      <input name="company" required minLength={2} maxLength={90} />
                    </label>
                    <label>
                      Industrial area
                      <select name="area" defaultValue={defaultArea}>
                        {areas.map((a) => (
                          <option key={a}>{a}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="pair">
                    <label>
                      Phone (optional)
                      <input name="phone" maxLength={30} placeholder="+91 98XXXXXXXX" />
                    </label>
                    <label>
                      GSTIN (optional)
                      <input
                        name="gstin"
                        maxLength={15}
                        placeholder="27ABCDE1234F1Z5"
                      />
                    </label>
                  </div>
                </>
              )}
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <button className="btn primary" disabled={busy}>
                {busy
                  ? 'Please wait…'
                  : mode === 'register'
                    ? 'Create account'
                    : 'Sign in'}
              </button>
            </form>
          </>
        ) : (
          <>
            <div className="sg-account-badge">
              <UserCheck size={22} />
              <div>
                <strong>{account.company}</strong>
                <span>{account.email}</span>
              </div>
              {account.verified && (
                <span className="sg-verified-pill">
                  <ShieldCheck size={14} /> GSTIN on file
                </span>
              )}
            </div>
            <form className="fields" onSubmit={submit} key={account.id + account.gstin + account.company}>
              <div className="pair">
                <label>
                  Company / plant name
                  <input name="company" defaultValue={account.company} required minLength={2} maxLength={90} />
                </label>
                <label>
                  Industrial area
                  <select name="area" defaultValue={account.area}>
                    {areas.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="pair">
                <label>
                  Phone (optional)
                  <input name="phone" defaultValue={account.phone} maxLength={30} />
                </label>
                <label>
                  GSTIN (optional)
                  <input name="gstin" defaultValue={account.gstin} maxLength={15} />
                </label>
              </div>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <div className="actions">
                <button className="btn primary" disabled={busy}>
                  Save profile
                </button>
                <button type="button" className="btn outline" disabled={busy} onClick={logout}>
                  <LogOut size={16} /> Sign out
                </button>
              </div>
            </form>
          </>
        )}
      </div>

      <div className="sg-panel-card sg-account-info">
        <h3>Why use a plant account?</h3>
        <ul>
          <li>Access your listings, requests, quotes, and private Stockroom from any phone or desktop.</li>
          <li>Survive cleared browser data and retiring storekeeper handovers cleanly.</li>
          <li>Display a GSTIN badge on listings so local buyers can verify your business details faster.</li>
        </ul>
        <p className="hint">
          Passwords are salted and hashed with scrypt. Session cookies are HttpOnly and SameSite=Lax.
          Without a GSTIN, accounts stay self-reported.
        </p>
        {account && guestCount > 0 && (
          <div className="notice sg-claim-box">
            <ArrowRightLeft size={18} />
            <div>
              <strong>{guestCount} guest record(s) found in this browser</strong>
              <p>Move them into {account.company} so they sync across devices.</p>
              <button className="btn dark" disabled={busy} onClick={claim}>
                Claim browser records
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function AlertsPanel({
  alerts,
  onMarkRead,
  onOpenPost,
  time,
}: {
  alerts: AlertItem[];
  onMarkRead: (id?: string) => Promise<void>;
  onOpenPost: (postId: string) => void;
  time: number;
}) {
  const unread = alerts.filter((a) => !a.readAt).length;
  return (
    <div className="sg-alerts-wrap">
      <div className="row sg-alerts-bar">
        <span>
          {unread} unread · Alerts update when requests match your stock, offers arrive, or pickups are confirmed.
        </span>
        {unread > 0 && (
          <button className="btn outline" onClick={() => onMarkRead()}>
            <CheckCheck size={16} /> Mark all read
          </button>
        )}
      </div>
      {!alerts.length ? (
        <div className="empty">
          <Bell size={34} />
          <h3>No alerts yet</h3>
          <p>
            Urgent requests matching your Stockroom or listings, incoming quotes, and accepted offers
            appear here. Configure <code>SPAREGRID_ALERT_WEBHOOK</code> on the server to forward
            alerts to WhatsApp, SMS, or email gateways.
          </p>
        </div>
      ) : (
        <div className="sg-alert-list">
          {alerts.map((a) => (
            <article className={'sg-alert-item' + (a.readAt ? ' read' : '')} key={a.id}>
              <div>
                <div className="sg-alert-meta">
                  <span className={'sg-alert-tag ' + a.kind}>{a.kind.replace('-', ' ')}</span>
                  <small>{since(a.created, time)}</small>
                </div>
                <h3>{a.title}</h3>
                <p>{a.body}</p>
              </div>
              <div className="actions">
                {a.postId && (
                  <button
                    className="btn outline"
                    onClick={() => {
                      if (!a.readAt) void onMarkRead(a.id);
                      onOpenPost(a.postId);
                    }}
                  >
                    View post
                  </button>
                )}
                {!a.readAt && (
                  <button className="link" onClick={() => onMarkRead(a.id)}>
                    Mark read
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
