import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';

async function api(path, body) {
  const options = body === undefined
    ? {}
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({ ok: false, message: 'The server did not answer. Is it running?' }));
  if (response.status === 401) window.dispatchEvent(new Event('tayar:logged-out'));
  return data;
}

function useData(path) {
  const [data, setData] = useState(null);
  const reload = useCallback(() => {
    if (!path) return;
    api(path).then(setData);
  }, [path]);
  useEffect(reload, [reload]);
  return [data, reload];
}

const money = (v) => (v === null || v === undefined ? '—' : `EGP ${Number(v).toFixed(2)}`);
const day = (v) => (v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
const clock = (v) => (v ? new Date(v).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—');
const dayTime = (v) => (v ? `${new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${clock(v)}` : '—');
const hour = (v) => (v ? String(v).slice(11, 16) : '—');
const today = () => new Date().toISOString().slice(0, 10);
const pct = (part, total) => (total ? Math.round((part / total) * 100) : 0);
const minutes = (v) => {
  if (v === null || v === undefined || v === '') return '—';
  const m = Math.round(Number(v));
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  return `${Math.floor(m / 1440)} d${Math.floor((m % 1440) / 60) ? ` ${Math.floor((m % 1440) / 60)} h` : ''}`;
};

const AuthContext = createContext(null);
const ToastContext = createContext(null);
const useAuth = () => useContext(AuthContext);
const useToast = () => useContext(ToastContext);

function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const show = useCallback((result) => {
    const toast = { id: Math.random(), ok: result.ok !== false, message: result.message || 'Done.' };
    setToasts((list) => [...list, toast]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== toast.id)), 4500);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.ok ? 'toast-ok' : 'toast-bad'}`}>
            <span className="toast-icon">{t.ok ? '✓' : '!'}</span>
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function useAction() {
  const toast = useToast();
  return async (path, body, onSuccess) => {
    const result = await api(path, body ?? {});
    toast(result);
    if (result.ok && onSuccess) onSuccess(result);
    return result;
  };
}

function Button({ kind = 'primary', small, children, ...props }) {
  return <button className={`btn btn-${kind}${small ? ' btn-small' : ''}`} {...props}>{children}</button>;
}

function Field({ label, hint, error, children }) {
  return (
    <label className={`field ${error ? 'field-error' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-msg"><b>!</b>{error}</span> : hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

function PasswordInput(props) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="password">
      <input {...props} type={visible ? 'text' : 'password'} />
      <button type="button" className="eye" onClick={() => setVisible(!visible)} title={visible ? 'Hide password' : 'Show password'} aria-label={visible ? 'Hide password' : 'Show password'}>
        {visible ? (
          <svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 5.1A9.8 9.8 0 0 1 12 5c5 0 9 4.5 10 7-.4 1-1.3 2.4-2.6 3.7M6.5 6.6C4.3 8 2.7 10.2 2 12c1 2.5 5 7 10 7 1.8 0 3.4-.5 4.8-1.3M9.9 9.9a3 3 0 0 0 4.2 4.2" /></svg>
        ) : (
          <svg viewBox="0 0 24 24"><path d="M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
        )}
      </button>
    </div>
  );
}

function useAccountChecks(form) {
  const [taken, setTaken] = useState({ usernameTaken: false, emailTaken: false });
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!form.username && !form.email) return;
      api(`/api/check-account?username=${encodeURIComponent(form.username)}&email=${encodeURIComponent(form.email)}`).then(setTaken);
    }, 350);
    return () => clearTimeout(timer);
  }, [form.username, form.email]);
  const errors = {
    username: form.username && taken.usernameTaken ? 'This username is taken.' : '',
    email: form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email) ? 'This is not a valid email.'
      : form.email && taken.emailTaken ? 'An account with this email already exists.' : '',
    phone: form.phone && !/^\d{11}$/.test(form.phone) ? 'A phone number is 11 digits.' : '',
  };
  return { errors, hasErrors: Object.values(errors).some(Boolean) };
}

function useForm(initial) {
  const [form, setForm] = useState(initial);
  const set = (name) => (e) => setForm((f) => ({ ...f, [name]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  return [form, set, setForm];
}

function Card({ title, action, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <header className="card-head">
          <h3>{title}</h3>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

function Stat({ label, value, tone }) {
  return (
    <div className={`stat ${tone ? `stat-${tone}` : ''}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value ?? '—'}</span>
    </div>
  );
}

function Badge({ status }) {
  const tones = {
    Active: 'ok', Delivered: 'ok', Approved: 'ok', Available: 'ok', Open: 'ok',
    Pending: 'warn', Placed: 'warn', Assigned: 'info', 'Picked Up': 'info', 'In Progress': 'info',
    Suspended: 'bad', Rejected: 'bad', Cancelled: 'bad', Blacklisted: 'bad', Closed: 'muted', Offline: 'muted',
  };
  return <span className={`badge badge-${tones[status] || 'muted'}`}>{status}</span>;
}

function Stars({ value }) {
  const n = Math.round(Number(value) || 0);
  return <span className="stars" title={value ? `${value} / 5` : 'No ratings yet'}>{'★'.repeat(n)}<span className="stars-off">{'★'.repeat(5 - n)}</span></span>;
}

function Empty({ icon = '○', children }) {
  return <div className="empty"><span className="empty-icon">{icon}</span><p>{children}</p></div>;
}

function Loading() {
  return <div className="loading"><span /><span /><span /></div>;
}

function Table({ rows, columns, empty = 'Nothing here yet.' }) {
  if (!rows) return <Loading />;
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{columns.map((c) => <th key={c.label} className={c.right ? 'right' : ''}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {columns.map((c) => <td key={c.label} className={c.right ? 'right' : ''}>{c.render ? c.render(row) : row[c.key] ?? '—'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Bars({ items, format = (v) => v }) {
  if (!items || items.length === 0) return <Empty>No data for this period.</Empty>;
  const max = Math.max(...items.map((i) => Number(i.value) || 0), 1);
  return (
    <div className="bars">
      {items.map((item) => (
        <div className="bar-row" key={item.label}>
          <span className="bar-label">{item.label}</span>
          <div className="bar-track"><div className="bar-fill" style={{ width: `${pct(Number(item.value) || 0, max)}%` }} /></div>
          <span className="bar-value">{format(item.value)}</span>
        </div>
      ))}
    </div>
  );
}

function RatingBreakdown({ summary, countKey }) {
  if (!summary || !summary[countKey]) return <Empty icon="☆">No ratings yet.</Empty>;
  const levels = [['5', 'five_star'], ['4', 'four_star'], ['3', 'three_star'], ['2', 'two_star'], ['1', 'one_star']];
  return (
    <div className="rating-box">
      <div className="rating-big">
        <strong>{summary.avg_rating}</strong>
        <Stars value={summary.avg_rating} />
        <span>{summary[countKey]} ratings</span>
      </div>
      <Bars items={levels.map(([label, key]) => ({ label: `${label} ★`, value: summary[key] }))} />
    </div>
  );
}

function Modal({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <header className="modal-head"><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="Close">✕</button></header>
        {children}
      </div>
    </div>
  );
}

function Confirm({ title, text, confirmLabel, danger, askReason, onConfirm, onClose }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title={title} onClose={onClose}>
      <p className="muted">{text}</p>
      {askReason && (
        <Field label="Reason">
          <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Explain why, the business or customer will see this." autoFocus />
        </Field>
      )}
      <div className="modal-actions">
        <Button kind="ghost" onClick={onClose}>Go back</Button>
        <Button kind={danger ? 'danger' : 'primary'} onClick={async () => { const r = await onConfirm(reason); if (r?.ok !== false) onClose(); }}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}

function DateRange({ range, setRange }) {
  return (
    <div className="date-range">
      <input type="date" value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} />
      <span>→</span>
      <input type="date" value={range.to} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} />
    </div>
  );
}
const useRange = () => useState({ from: '2026-09-01', to: today() });

function PageHead({ title, subtitle, children }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{subtitle && <p className="muted">{subtitle}</p>}</div>
      {children && <div className="page-head-side">{children}</div>}
    </div>
  );
}

function ZoneSelect({ value, onChange, placeholder = 'Choose a zone' }) {
  const [zones] = useData('/api/zones');
  return (
    <select value={value ?? ''} onChange={onChange}>
      <option value="">{placeholder}</option>
      {zones?.map((z) => <option key={z.zone_id} value={z.zone_id}>{z.zone_name}</option>)}
    </select>
  );
}

function useAutoRefresh(reload, ms) {
  useEffect(() => {
    const timer = setInterval(reload, ms);
    return () => clearInterval(timer);
  }, [reload, ms]);
}

function ding() {
  try {
    const audio = new (window.AudioContext || window.webkitAudioContext)();
    [880, 1320].forEach((freq, i) => {
      const note = audio.createOscillator();
      const volume = audio.createGain();
      note.frequency.value = freq;
      volume.gain.setValueAtTime(0.0001, audio.currentTime + i * 0.15);
      volume.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + i * 0.15 + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + i * 0.15 + 0.35);
      note.connect(volume).connect(audio.destination);
      note.start(audio.currentTime + i * 0.15);
      note.stop(audio.currentTime + i * 0.15 + 0.4);
    });
  } catch {}
}

function flashTitle(text) {
  const original = 'Tayar · delivered fast';
  let on = true;
  const timer = setInterval(() => { document.title = on ? text : original; on = !on; }, 800);
  setTimeout(() => { clearInterval(timer); document.title = original; }, 8000);
}

function useNewItemAlert(list, idKey, message) {
  const toast = useToast();
  const [seen, setSeen] = useState(null);
  useEffect(() => {
    if (!list) return;
    const ids = list.map((item) => item[idKey]);
    if (seen) {
      const fresh = list.filter((item) => !seen.includes(item[idKey]));
      if (fresh.length > 0) {
        toast({ ok: true, message: message(fresh) });
        ding();
        flashTitle('🔔 New order!');
      }
    }
    setSeen(ids);
  }, [list]);
}

const menus = {
  admin: [['/admin', 'Overview'], ['/admin/businesses', 'Businesses'], ['/admin/people', 'People'], ['/admin/vouchers', 'Vouchers'], ['/admin/zones', 'Zones'], ['/admin/reports', 'Reports']],
  partner: [['/partner', 'My business'], ['/partner/orders', 'Incoming orders'], ['/partner/products', 'Products'], ['/partner/performance', 'Performance']],
  rider: [['/rider', 'Deliveries'], ['/rider/performance', 'Performance']],
  customer: [['/shop', 'Explore'], ['/shop/orders', 'Orders'], ['/shop/account', 'Account']],
};
const homes = { admin: '/admin', partner: '/partner', rider: '/rider', customer: '/shop' };

function Logo() {
  return (
    <span className="logo">
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="9" fill="var(--accent)" />
        <path d="M7 12h11M5 16h9M8 20h7" stroke="var(--accent-ink)" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="22" cy="16" r="4.5" fill="none" stroke="var(--accent-ink)" strokeWidth="2.4" />
      </svg>
      tayar
    </span>
  );
}

function ThemeButton() {
  const [dark, setDark] = useState(() => localStorage.getItem('tayar-theme') === 'dark');
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    try { localStorage.setItem('tayar-theme', dark ? 'dark' : 'light'); } catch {}
  }, [dark]);
  return <button className="icon-btn" onClick={() => setDark(!dark)} title="Switch light / dark">{dark ? '☀' : '☾'}</button>;
}

const iconPaths = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6',
  cart: 'M3 4h2l2.4 11h10.2L20 7H6.3M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM17 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  store: 'M4 10v10h16V10M3 10l2-6h14l2 6zM3 10c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3M10 20v-5h4v5',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.7-3.5 3.3-5.5 6.5-5.5s5.8 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.8c2 .6 3.2 2.5 3.5 5.2',
  ticket: 'M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4zM14 7v10',
  pin: 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  box: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
  scooter: 'M5 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7 16h8l3-6h-4M13 6h3l2 4M5 14l2-4h5',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
};
const tabIcons = {
  Overview: 'grid', Businesses: 'store', People: 'users', Vouchers: 'ticket', Zones: 'pin', Reports: 'chart',
  'My business': 'store', 'Incoming orders': 'bell', Products: 'box', Performance: 'chart',
  Deliveries: 'scooter', Explore: 'home', Search: 'search', Orders: 'receipt', Account: 'user',
};
const shortLabels = { 'Incoming orders': 'Orders', 'My business': 'Business', Performance: 'Stats', Explore: 'Home' };

function Icon({ name }) {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={iconPaths[name]} /></svg>;
}

function Shell({ children }) {
  const { me, logout } = useAuth();
  const tabs = me.role === 'customer'
    ? [['/shop', 'Explore'], ['/shop/search', 'Search'], ['/shop/cart', 'Cart'], ['/shop/orders', 'Orders'], ['/shop/account', 'Account']]
    : menus[me.role];
  return (
    <div className="shell">
      <header className="topbar">
        <Link to={homes[me.role]}><Logo /></Link>
        <nav className="menu">
          {menus[me.role].map(([to, label]) => <NavLink key={to} to={to} end>{label}</NavLink>)}
        </nav>
        <div className="topbar-side">
          <span className="role-chip">{me.role}</span>
          <ThemeButton />
          <Button kind="ghost" small onClick={logout}>Log out</Button>
          {me.role === 'customer' && <span className="desktop-only"><CartButton /></span>}
        </div>
      </header>
      <main className="page">{children}</main>

      <nav className="tabbar">
        {tabs.map(([to, label]) => (
          label === 'Cart'
            ? <CartTab key={to} />
            : <NavLink key={to} to={to} end className="tab"><Icon name={tabIcons[label]} /><span>{shortLabels[label] || label}</span></NavLink>
        ))}
      </nav>
    </div>
  );
}

const cartChanged = () => window.dispatchEvent(new Event('tayar:cart-changed'));

function useCartCount() {
  const [count, setCount] = useState(0);
  const [bump, setBump] = useState(false);
  useEffect(() => {
    let previous = null;
    const load = async () => {
      const cart = await api('/api/customer/cart');
      const total = (cart.items || []).reduce((sum, item) => sum + item.quantity, 0);
      if (previous !== null && total > previous) {
        setBump(false);
        requestAnimationFrame(() => setBump(true));
      }
      previous = total;
      setCount(total);
    };
    load();
    window.addEventListener('tayar:cart-changed', load);
    return () => window.removeEventListener('tayar:cart-changed', load);
  }, []);
  return { count, bump, stopBump: () => setBump(false) };
}

function CartButton() {
  const { count, bump, stopBump } = useCartCount();
  return (
    <NavLink to="/shop/cart" className={`cart-btn ${bump ? 'bump' : ''}`} onAnimationEnd={stopBump} title="Your cart">
      <img src="/food/shopping_cart.png" alt="Cart" />
      {count > 0 && <span className="cart-count">{count}</span>}
    </NavLink>
  );
}

function CartTab() {
  const { count, bump, stopBump } = useCartCount();
  return (
    <NavLink to="/shop/cart" className={`tab tab-cart ${bump ? 'bump' : ''}`} onAnimationEnd={stopBump}>
      <span className="tab-cart-circle">
        <Icon name="cart" />
        {count > 0 && <span className="cart-count">{count}</span>}
      </span>
      <span>Cart</span>
    </NavLink>
  );
}

function Only({ role, children }) {
  const { me } = useAuth();
  if (!me.loggedIn) return <Navigate to="/" replace />;
  if (me.role !== role) return <Navigate to={homes[me.role]} replace />;
  return <Shell>{children}</Shell>;
}

const roles = [['customer', 'Customer', '🛍'], ['partner', 'Partner', '🏪'], ['rider', 'Rider', '🛵'], ['admin', 'Admin', '🛡']];

function AuthScreen({ children }) {
  return (
    <div className="auth">
      <aside className="auth-art">
        <div className="auth-top"><Logo /><ThemeButton /></div>
        <div>
          <h2>Your neighbourhood,<br />delivered fast.</h2>
          <p>Restaurants and pharmacies near you, one cart, riders that know your zone.</p>
        </div>
        <div className="speed-lines"><span /><span /><span /></div>
      </aside>
      <div className="auth-panel">{children}</div>
    </div>
  );
}

function RolePicker({ role, setRole, list = roles }) {
  return (
    <div className="role-picker">
      {list.map(([key, label, icon]) => (
        <button key={key} type="button" className={role === key ? 'active' : ''} onClick={() => setRole(key)}>
          <span>{icon}</span>{label}
        </button>
      ))}
    </div>
  );
}

function Login() {
  const { me, refresh } = useAuth();
  const navigate = useNavigate();
  const [form, set] = useForm({ username: '', password: '' });
  const [error, setError] = useState('');
  if (me.loggedIn) return <Navigate to={homes[me.role]} replace />;

  const submit = async (e) => {
    e.preventDefault();
    const result = await api('/api/login', form);
    if (!result.ok) return setError(result.message);
    await refresh();
    navigate(homes[result.role]);
  };

  return (
    <AuthScreen>
      <h1>Welcome back</h1>
      <p className="muted">Log in to continue.</p>
      <form onSubmit={submit} className="stack">
        <Field label="Username"><input value={form.username} onChange={set('username')} autoComplete="username" required autoFocus /></Field>
        <Field label="Password"><PasswordInput value={form.password} onChange={set('password')} autoComplete="current-password" required /></Field>
        {error && <div className="alert alert-bad">{error}</div>}
        <Button type="submit">Log in</Button>
      </form>
      <p className="muted center">New here? <Link to="/register">Create an account</Link></p>
    </AuthScreen>
  );
}

function Register() {
  const navigate = useNavigate();
  const toast = useToast();
  const [role, setRole] = useState('customer');
  const [form, set] = useForm({ first_name: '', middle_name: '', last_name: '', username: '', password: '', email: '', phone: '', dob: '', vehicle_type: '', plate_no: '', license_no: '', zone_id: '', address: '' });
  const [error, setError] = useState('');
  const { errors, hasErrors } = useAccountChecks(form);

  const submit = async (e) => {
    e.preventDefault();
    if (hasErrors) return setError('Fix the fields marked in red first.');
    if (role !== 'partner' && !form.zone_id) return setError('Choose your zone.');
    const result = await api('/api/register', { ...form, role });
    if (!result.ok) return setError(result.message);
    toast(result);
    navigate('/');
  };

  return (
    <AuthScreen>
      <h1>Create your account</h1>
      <form onSubmit={submit} className="stack">
        <RolePicker role={role} setRole={setRole} list={roles.slice(0, 3)} />
        <div className="grid-3">
          <Field label="First name"><input value={form.first_name} onChange={set('first_name')} required /></Field>
          <Field label="Middle name"><input value={form.middle_name} onChange={set('middle_name')} /></Field>
          <Field label="Last name"><input value={form.last_name} onChange={set('last_name')} required /></Field>
        </div>
        <div className="grid-2">
          <Field label="Username" error={errors.username}><input value={form.username} onChange={set('username')} required /></Field>
          <Field label="Password"><PasswordInput value={form.password} onChange={set('password')} autoComplete="new-password" required /></Field>
          <Field label="Email" error={errors.email}><input type="email" value={form.email} onChange={set('email')} required /></Field>
          <Field label="Phone" hint="11 digits, optional" error={errors.phone}><input value={form.phone} onChange={set('phone')} maxLength={11} inputMode="numeric" /></Field>
          <Field label="Date of birth"><input type="date" value={form.dob} onChange={set('dob')} /></Field>
        </div>
        {role === 'customer' && (
          <div className="grid-2 rider-extra">
            <Field label="Your address" hint="Where we deliver. You can add more later."><input value={form.address} onChange={set('address')} placeholder="12 Street 9, Apartment 4" maxLength={150} required /></Field>
            <Field label="Zone"><ZoneSelect value={form.zone_id} onChange={set('zone_id')} /></Field>
          </div>
        )}
        {role === 'rider' && (
          <div className="grid-2 rider-extra">
            <Field label="Vehicle"><select value={form.vehicle_type} onChange={set('vehicle_type')} required><option value="">Choose</option><option>Motorcycle</option><option>Bicycle</option><option>Car</option></select></Field>
            <Field label="Plate number"><input value={form.plate_no} onChange={set('plate_no')} required /></Field>
            <Field label="License number"><input value={form.license_no} onChange={set('license_no')} required /></Field>
            <Field label="Zone you deliver in"><ZoneSelect value={form.zone_id} onChange={set('zone_id')} /></Field>
          </div>
        )}
        {error && <div className="alert alert-bad">{error}</div>}
        <Button type="submit">Create account</Button>
      </form>
      <p className="muted center">Already have an account? <Link to="/">Log in</Link></p>
    </AuthScreen>
  );
}

function useAdmin() {
  const [profile] = useData('/api/admin/profile');
  return { profile, isSuper: profile?.role === 'Super Admin' };
}

function AdminOverview() {
  const { profile } = useAdmin();
  const [dash] = useData('/api/admin/dashboard');
  const [pending, reloadPending] = useData('/api/admin/pending-businesses');
  const act = useAction();
  const h = dash?.health;
  return (
    <>
      <PageHead title={`Hello, ${profile?.admin_name?.split(' ')[0] ?? 'admin'}`} subtitle={profile ? `${profile.role}${profile.zone_name ? ` · ${profile.zone_name}` : ' · all zones'}` : ''} />
      <div className="stats">
        <Stat label="Active businesses" value={h?.active_businesses} />
        <Stat label="Riders available" value={h?.available_riders} tone="ok" />
        <Stat label="Orders today" value={h?.orders_today} />
        <Stat label="Avg delivery today" value={h?.avg_delivery_time_today ? minutes(h.avg_delivery_time_today) : '—'} />
        <Stat label="Low ratings today" value={h?.low_ratings_today} tone={h?.low_ratings_today > 0 ? 'bad' : undefined} />
      </div>
      <div className="grid-2 top">
        <Card title="Waiting for approval" action={<span className="count">{pending?.length ?? 0}</span>}>
          {pending && pending.length === 0 ? <Empty icon="✓">No businesses are waiting. All caught up!</Empty> : (
            <div className="list">
              {pending?.map((b) => (
                <div className="list-row" key={b.business_id}>
                  <div><strong>{b.business_name}</strong><span className="muted small">{b.business_type} · {b.zone_name} · by {b.partner_name}</span></div>
                  <div className="row-actions">
                    <Button small kind="ghost" onClick={() => act(`/api/admin/businesses/${b.business_id}/reject`, {}, reloadPending)}>Reject</Button>
                    <Button small onClick={() => act(`/api/admin/businesses/${b.business_id}/approve`, {}, reloadPending)}>Approve</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Order totals check" action={dash && <Badge status={dash.mismatches.length ? 'Pending' : 'Active'} />}>
          {dash && dash.mismatches.length === 0 ? <Empty icon="✓">Every order total matches its parts and its payment.</Empty> : (
            <Table rows={dash?.mismatches} columns={[
              { label: 'Order', render: (r) => `#${r.order_id}` },
              { label: 'Expected', right: true, render: (r) => money(r.expected_total) },
              { label: 'Order total', right: true, render: (r) => money(r.order_total) },
              { label: 'Paid', right: true, render: (r) => money(r.payment_amount) },
            ]} />
          )}
        </Card>
      </div>
    </>
  );
}

function AdminBusinesses() {
  const { isSuper } = useAdmin();
  const [all, reloadAll] = useData('/api/admin/businesses');
  const [suspended, reloadSuspended] = useData('/api/admin/suspended-businesses');
  const [status, setStatus] = useState('All');
  const [type, setType] = useState('All');
  const [confirm, setConfirm] = useState(null);
  const act = useAction();
  const reload = () => { reloadAll(); reloadSuspended(); };
  const reasonOf = (id) => suspended?.find((s) => s.business_id === id)?.suspension_reason;

  const shown = all?.filter((b) => (status === 'All' || b.status === status) && (type === 'All' || b.business_type === type));
  return (
    <>
      <PageHead title="Businesses" subtitle="Every restaurant and pharmacy on Tayar.">
        <div className="tabs">{['All', 'Active', 'Pending', 'Suspended', 'Rejected'].map((s) => <button key={s} className={status === s ? 'active' : ''} onClick={() => setStatus(s)}>{s}</button>)}</div>
        <select value={type} onChange={(e) => setType(e.target.value)}><option>All</option><option>Restaurant</option><option>Pharmacy</option></select>
      </PageHead>
      <Card>
        <Table rows={shown} empty="No businesses match these filters." columns={[
          { label: 'Business', render: (b) => <><strong>{b.business_name}</strong><div className="muted small">{b.partner_name}</div></> },
          { label: 'Type', key: 'business_type' },
          { label: 'Zone', key: 'zone_name' },
          { label: 'Hours', render: (b) => `${hour(b.opening_hour)} – ${hour(b.closing_hour)}` },
          { label: 'Status', render: (b) => <><Badge status={b.status} />{reasonOf(b.business_id) && <div className="muted small">{reasonOf(b.business_id)}</div>}</> },
          { label: '', right: true, render: (b) => (
            <div className="row-actions">
              {b.status === 'Pending' && <>
                <Button small kind="ghost" onClick={() => act(`/api/admin/businesses/${b.business_id}/reject`, {}, reload)}>Reject</Button>
                <Button small onClick={() => act(`/api/admin/businesses/${b.business_id}/approve`, {}, reload)}>Approve</Button>
              </>}
              {b.status === 'Active' && <Button small kind="danger-ghost" onClick={() => setConfirm(b)}>Suspend</Button>}
              {b.status === 'Suspended' && isSuper && <Button small kind="ghost" onClick={() => act(`/api/admin/businesses/${b.business_id}/reinstate`, {}, reload)}>Reinstate</Button>}
            </div>
          ) },
        ]} />
      </Card>
      {confirm && (
        <Confirm title={`Suspend ${confirm.business_name}?`} danger askReason confirmLabel="Suspend business"
          text="Its open orders will be cancelled and refunded, and customers will no longer see it."
          onConfirm={(reason) => act(`/api/admin/businesses/${confirm.business_id}/suspend`, { reason }, reload)}
          onClose={() => setConfirm(null)} />
      )}
    </>
  );
}

function AdminPeople() {
  const { isSuper } = useAdmin();
  const [admins, reloadAdmins] = useData('/api/admin/admins');
  const [customers, reloadCustomers] = useData('/api/admin/customers');
  const [blacklist, reloadBlacklist] = useData('/api/admin/blacklist');
  const [tab, setTab] = useState('Customers');
  const [creating, setCreating] = useState(false);
  const [moving, setMoving] = useState(null);
  const [blacklisting, setBlacklisting] = useState(null);
  const act = useAction();
  const reloadCustomersAll = () => { reloadCustomers(); reloadBlacklist(); };
  const blacklistOf = (id) => blacklist?.find((b) => b.customer_id === id);

  return (
    <>
      <PageHead title="People" subtitle="Customers and the admin team.">
        <div className="tabs">{['Customers', 'Admins'].map((t) => <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
        {tab === 'Admins' && isSuper && <Button onClick={() => setCreating(true)}>+ New admin</Button>}
      </PageHead>

      {tab === 'Customers' && (
        <Card>
          <Table rows={customers} columns={[
            { label: 'Customer', render: (c) => <><strong>{c.customer_name}</strong><div className="muted small">@{c.username} · {c.email}</div></> },
            { label: 'Zone', render: (c) => c.active_zone ?? '—' },
            { label: 'Status', render: (c) => <><Badge status={c.account_status} />{blacklistOf(c.customer_id) && <div className="muted small">{blacklistOf(c.customer_id).reason} · by {blacklistOf(c.customer_id).blacklisted_by}</div>}</> },
            { label: '', right: true, render: (c) => c.account_status === 'Blacklisted'
              ? <Button small kind="ghost" onClick={() => act(`/api/admin/customers/${c.customer_id}/lift`, {}, reloadCustomersAll)}>Lift blacklist</Button>
              : <Button small kind="danger-ghost" onClick={() => setBlacklisting(c)}>Blacklist</Button> },
          ]} />
        </Card>
      )}

      {tab === 'Admins' && (
        <Card>
          <Table rows={admins} columns={[
            { label: 'Admin', render: (a) => <><strong>{a.admin_name}</strong><div className="muted small">@{a.username}</div></> },
            { label: 'Role', render: (a) => <Badge status={a.role} /> },
            { label: 'Zone', render: (a) => a.zone_name ?? 'All zones' },
            { label: '', right: true, render: (a) => isSuper && a.role === 'Zone Admin' && <Button small kind="ghost" onClick={() => setMoving(a)}>Change zone</Button> },
          ]} />
        </Card>
      )}

      {blacklisting && (
        <Confirm title={`Blacklist ${blacklisting.customer_name}?`} danger askReason confirmLabel="Blacklist customer"
          text="Their open orders will be cancelled and their unused vouchers removed. They will not be able to log in."
          onConfirm={(reason) => act(`/api/admin/customers/${blacklisting.customer_id}/blacklist`, { reason }, reloadCustomersAll)}
          onClose={() => setBlacklisting(null)} />
      )}
      {moving && <MoveAdmin admin={moving} onClose={() => setMoving(null)} onDone={reloadAdmins} />}
      {creating && <CreateAdmin onClose={() => setCreating(false)} onDone={reloadAdmins} />}
    </>
  );
}

function MoveAdmin({ admin, onClose, onDone }) {
  const [zone, setZone] = useState('');
  const act = useAction();
  return (
    <Modal title={`Change zone for ${admin.admin_name}`} onClose={onClose}>
      <Field label="New zone"><ZoneSelect value={zone} onChange={(e) => setZone(e.target.value)} /></Field>
      <div className="modal-actions">
        <Button kind="ghost" onClick={onClose}>Cancel</Button>
        <Button onClick={() => act(`/api/admin/admins/${admin.admin_id}/zone`, { zone_id: zone }, () => { onDone(); onClose(); })}>Save</Button>
      </div>
    </Modal>
  );
}

function CreateAdmin({ onClose, onDone }) {
  const [form, set] = useForm({ first_name: '', middle_name: '', last_name: '', username: '', password: '', email: '', phone: '', dob: '', role: 'Zone Admin', zone_id: '' });
  const act = useAction();
  const toast = useToast();
  const { errors, hasErrors } = useAccountChecks(form);
  const submit = (e) => {
    e.preventDefault();
    if (hasErrors) return toast({ ok: false, message: 'Fix the fields marked in red first.' });
    act('/api/admin/admins', { ...form, zone_id: form.role === 'Zone Admin' ? form.zone_id : null }, () => { onDone(); onClose(); });
  };
  return (
    <Modal title="New admin" onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <div className="grid-3">
          <Field label="First name"><input value={form.first_name} onChange={set('first_name')} required /></Field>
          <Field label="Middle name"><input value={form.middle_name} onChange={set('middle_name')} /></Field>
          <Field label="Last name"><input value={form.last_name} onChange={set('last_name')} required /></Field>
        </div>
        <div className="grid-2">
          <Field label="Username" error={errors.username}><input value={form.username} onChange={set('username')} required /></Field>
          <Field label="Password"><PasswordInput value={form.password} onChange={set('password')} autoComplete="new-password" required /></Field>
          <Field label="Email" error={errors.email}><input type="email" value={form.email} onChange={set('email')} required /></Field>
          <Field label="Phone" error={errors.phone}><input value={form.phone} onChange={set('phone')} maxLength={11} inputMode="numeric" /></Field>
          <Field label="Role"><select value={form.role} onChange={set('role')}><option>Zone Admin</option><option>Super Admin</option></select></Field>
          {form.role === 'Zone Admin' && <Field label="Zone"><ZoneSelect value={form.zone_id} onChange={set('zone_id')} /></Field>}
        </div>
        <div className="modal-actions"><Button kind="ghost" type="button" onClick={onClose}>Cancel</Button><Button type="submit">Create admin</Button></div>
      </form>
    </Modal>
  );
}

function AdminVouchers() {
  const [vouchers, reload] = useData('/api/admin/vouchers');
  const [customers] = useData('/api/admin/customers');
  const [form, set, setForm] = useForm({ customer_id: '', promo_code: '', is_percentage: true, amount: '', expiry_date: '' });
  const act = useAction();
  const nameOf = (id) => customers?.find((c) => c.customer_id === id)?.customer_name ?? `Customer #${id}`;
  const submit = (e) => {
    e.preventDefault();
    act('/api/admin/vouchers', form, () => { reload(); setForm({ ...form, promo_code: '', amount: '' }); });
  };
  return (
    <>
      <PageHead title="Vouchers" subtitle="Discounts given to customers." />
      <div className="grid-side">
        <Card title="Active vouchers">
          <Table rows={vouchers} empty="No active vouchers." columns={[
            { label: 'Code', render: (v) => <code className="code">{v.promo_code}</code> },
            { label: 'Customer', render: (v) => nameOf(v.customer_id) },
            { label: 'Discount', render: (v) => (v.is_percentage ? `${Number(v.amount)}%` : money(v.amount)) },
            { label: 'Expires', render: (v) => day(v.expiry_date) },
          ]} />
        </Card>
        <Card title="Issue a voucher">
          <form onSubmit={submit} className="stack">
            <Field label="Customer">
              <select value={form.customer_id} onChange={set('customer_id')} required>
                <option value="">Choose a customer</option>
                {customers?.filter((c) => c.account_status !== 'Blacklisted').map((c) => <option key={c.customer_id} value={c.customer_id}>{c.customer_name} ({c.active_zone ?? 'no zone'})</option>)}
              </select>
            </Field>
            <Field label="Promo code"><input value={form.promo_code} onChange={(e) => setForm({ ...form, promo_code: e.target.value.toUpperCase() })} placeholder="WELCOME10" required /></Field>
            <div className="segmented">
              <button type="button" className={form.is_percentage ? 'active' : ''} onClick={() => setForm({ ...form, is_percentage: true })}>Percent %</button>
              <button type="button" className={!form.is_percentage ? 'active' : ''} onClick={() => setForm({ ...form, is_percentage: false })}>Fixed EGP</button>
            </div>
            <div className="grid-2">
              <Field label={form.is_percentage ? 'Percent' : 'Amount (EGP)'}><input type="number" step="0.01" min="0" value={form.amount} onChange={set('amount')} required /></Field>
              <Field label="Expires on"><input type="date" min={today()} value={form.expiry_date} onChange={set('expiry_date')} required /></Field>
            </div>
            <Button type="submit">Issue voucher</Button>
          </form>
        </Card>
      </div>
    </>
  );
}

function AdminZones() {
  const { isSuper } = useAdmin();
  const [zones, reloadZones] = useData('/api/zones');
  const [range, setRange] = useRange();
  const [comparison, reloadComparison] = useData(`/api/admin/zone-comparison?from=${range.from}&to=${range.to}`);
  const [form, set, setForm] = useForm({ zone_name: '', delivery_fee: '' });
  const [editing, setEditing] = useState(null);
  const act = useAction();
  const reload = () => { reloadZones(); reloadComparison(); };

  const rows = zones?.map((z) => ({
    ...z,
    businesses: comparison?.businesses.find((b) => b.zone_id === z.zone_id)?.business_count ?? 0,
    avgTime: comparison?.delivery.find((d) => d.zone_id === z.zone_id)?.avg_tracking_time,
    deliveries: comparison?.delivery.find((d) => d.zone_id === z.zone_id)?.delivery_count ?? 0,
    report: comparison?.reports.find((r) => r.zone_id === z.zone_id),
  }));

  return (
    <>
      <PageHead title="Zones" subtitle="Delivery areas, their fees and how they compare.">
        <DateRange range={range} setRange={setRange} />
      </PageHead>
      <Card title="Zone comparison">
        <Table rows={rows} columns={[
          { label: 'Zone', render: (z) => <strong>{z.zone_name}</strong> },
          { label: 'Delivery fee', right: true, render: (z) => <>{money(z.delivery_fee)} {isSuper && <button className="link" onClick={() => setEditing({ ...z, new_fee: z.delivery_fee })}>edit</button>}</> },
          { label: 'Active businesses', right: true, render: (z) => z.businesses },
          { label: 'Orders', right: true, render: (z) => z.report?.number_of_orders ?? 0 },
          { label: 'Avg order', right: true, render: (z) => money(z.report?.avg_order_total) },
          { label: 'Commission', right: true, render: (z) => money(z.report?.platform_commission) },
          { label: 'Avg delivery', right: true, render: (z) => minutes(z.avgTime) },
        ]} />
      </Card>
      <div className="grid-2 top">
        <Card title="Orders per zone"><Bars items={rows?.map((z) => ({ label: z.zone_name, value: z.report?.number_of_orders ?? 0 }))} /></Card>
        <Card title="Average delivery time"><Bars items={rows?.filter((z) => z.avgTime).map((z) => ({ label: z.zone_name, value: z.avgTime }))} format={minutes} /></Card>
      </div>
      {isSuper && (
        <Card title="Add a zone" className="top">
          <form className="inline-form" onSubmit={(e) => { e.preventDefault(); act('/api/admin/zones', form, () => { reload(); setForm({ zone_name: '', delivery_fee: '' }); }); }}>
            <Field label="Zone name"><input value={form.zone_name} onChange={set('zone_name')} required /></Field>
            <Field label="Delivery fee (EGP)"><input type="number" step="0.01" min="0" value={form.delivery_fee} onChange={set('delivery_fee')} required /></Field>
            <Button type="submit">Create zone</Button>
          </form>
        </Card>
      )}
      {editing && (
        <Modal title={`Delivery fee for ${editing.zone_name}`} onClose={() => setEditing(null)}>
          <p className="muted">Orders already placed keep their old fee.</p>
          <Field label="New fee (EGP)"><input type="number" step="0.01" min="0" value={editing.new_fee} onChange={(e) => setEditing({ ...editing, new_fee: e.target.value })} autoFocus /></Field>
          <div className="modal-actions">
            <Button kind="ghost" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={() => act(`/api/admin/zones/${editing.zone_id}/fee`, { new_fee: editing.new_fee }, () => { reload(); setEditing(null); })}>Save fee</Button>
          </div>
        </Modal>
      )}
    </>
  );
}

function AdminReports() {
  const [tab, setTab] = useState('Revenue');
  const [date, setDate] = useState('2026-09-01');
  const [range, setRange] = useRange();
  const [revenue] = useData(tab === 'Revenue' ? `/api/admin/revenue?date=${date}` : null);
  const [riders] = useData(tab === 'Riders' ? `/api/admin/riders?from=${range.from}&to=${range.to}` : null);
  const [market] = useData(tab === 'Market' ? '/api/admin/market' : null);
  const sum = (key) => revenue?.reduce((s, r) => s + Number(r[key] || 0), 0);

  return (
    <>
      <PageHead title="Reports" subtitle="Money, riders and what customers love.">
        <div className="tabs">{['Revenue', 'Riders', 'Market'].map((t) => <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
        {tab === 'Revenue' && <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
        {tab === 'Riders' && <DateRange range={range} setRange={setRange} />}
      </PageHead>

      {tab === 'Revenue' && (
        <>
          <div className="stats">
            <Stat label="Gross sales" value={money(sum('gross_sales'))} />
            <Stat label="Delivery fees" value={money(sum('delivery_fees'))} />
            <Stat label="Platform commission" value={money(sum('platform_commission'))} tone="ok" />
            <Stat label="Order parts" value={sum('number_of_suborders')} />
          </div>
          <Card title={`Revenue on ${day(date)}`} className="top">
            <Table rows={revenue} empty="No orders on this day. Try 1 or 2 September 2026." columns={[
              { label: 'Zone', key: 'zone_name' },
              { label: 'Type', key: 'business_type' },
              { label: 'Order parts', right: true, key: 'number_of_suborders' },
              { label: 'Gross sales', right: true, render: (r) => money(r.gross_sales) },
              { label: 'Delivery fees', right: true, render: (r) => money(r.delivery_fees) },
              { label: 'Commission', right: true, render: (r) => money(r.platform_commission) },
            ]} />
          </Card>
        </>
      )}

      {tab === 'Riders' && (
        <div className="grid-2">
          <Card title="Top riders this period">
            {riders?.top.length === 0 ? <Empty>No completed deliveries in this period.</Empty> : (
              <ol className="podium">
                {riders?.top.map((r) => <li key={r.rider_id}><span className="rank">{r.rider_rank}</span><strong>{r.rider_name}</strong><span className="muted">{r.completed_delivery_count} deliveries</span></li>)}
              </ol>
            )}
          </Card>
          <Card title="All riders">
            <Table rows={riders?.all} columns={[
              { label: 'Rider', render: (r) => <strong>{r.rider_name}</strong> },
              { label: 'Zone', key: 'zone_name' },
              { label: 'Delivered', right: true, key: 'completed_deliveries' },
              { label: 'Rating', render: (r) => <Stars value={r.avg_rating} /> },
            ]} />
          </Card>
        </div>
      )}

      {tab === 'Market' && (
        <div className="grid-2">
          <Card title="Top selling products">
            <Bars items={market?.products.map((p) => ({ label: `${p.product_name} · ${p.business_name}`, value: p.units_sold }))} format={(v) => `${v} sold`} />
          </Card>
          <Card title="Business ratings">
            <Table rows={market?.ratings.slice().sort((a, b) => (b.avg_rating ?? 0) - (a.avg_rating ?? 0))} columns={[
              { label: 'Business', key: 'business_name' },
              { label: 'Rating', render: (r) => <><Stars value={r.avg_rating} /> <span className="muted small">{r.avg_rating ?? ''}</span></> },
              { label: 'Ratings', right: true, key: 'ratings_count' },
            ]} />
          </Card>
        </div>
      )}
    </>
  );
}

function SupportButton({ subject }) {
  return <a className="btn btn-ghost btn-small" href={`mailto:support@tayar.example?subject=${encodeURIComponent(subject)}`}>✉ Contact support</a>;
}

function PartnerBusiness() {
  const [data, reload] = useData('/api/partner/business');
  const [products] = useData('/api/partner/products');
  const [editing, setEditing] = useState(false);
  if (!data) return <Loading />;
  const b = data.business;

  if (!b || b.status === 'Rejected') {
    return (
      <>
        <PageHead title="Register your business" subtitle="Tell us about your restaurant or pharmacy. An admin will review it." />
        {b?.status === 'Rejected' && (
          <div className="alert alert-bad spread">
            <span>Your last request ({b.business_name}) was rejected. You can register again below.</span>
            <SupportButton subject={`Question about the rejection of ${b.business_name}`} />
          </div>
        )}
        <RegisterBusiness onDone={reload} />
      </>
    );
  }

  const banners = {
    Pending: ['warn', 'Your business is waiting for an admin to approve it. You can already add products.'],
    Suspended: ['bad', `Your business is suspended: ${b.suspension_reason || 'no reason given'}. Customers cannot see it.`],
    Active: ['ok', 'Your business is live. Customers in your zone can order from you.'],
  };
  const [tone, text] = banners[b.status] || ['muted', ''];
  const allOff = b.status === 'Active' && products?.length > 0 && products.every((p) => !p.is_available);
  return (
    <>
      <PageHead title={b.business_name} subtitle={`${b.zone_name} · delivers in about ${b.expected_delivery_time} min`}>
        <Button kind="ghost" onClick={() => setEditing(true)}>Edit details</Button>
      </PageHead>
      <div className={`alert alert-${tone} spread`}>
        <span><Badge status={b.status} /> {text}</span>
        {b.status === 'Suspended' && <SupportButton subject={`Suspension of ${b.business_name}`} />}
      </div>
      {allOff && (
        <div className="alert alert-warn spread top">
          <span>All your products are switched off, so customers see an empty menu. Products are switched off during a suspension; turn them back on.</span>
          <Link to="/partner/products" className="btn btn-primary btn-small">Go to products</Link>
        </div>
      )}
      <div className="stats top">
        <Stat label="Opens" value={hour(b.opening_hour)} />
        <Stat label="Closes" value={hour(b.closing_hour)} />
        <Stat label="Delivery time" value={`${b.expected_delivery_time} min`} />
        <Stat label="Phones" value={data.phones.length} />
      </div>
      <Card title="Contact" className="top">
        <div className="kv">
          <span>Website</span><span>{b.link_website ? <a href={b.link_website} target="_blank" rel="noreferrer">{b.link_website}</a> : '—'}</span>
          <span>Phones</span><span>{data.phones.join(' · ') || '—'}</span>
          <span>About</span><span>{b.description || '—'}</span>
        </div>
      </Card>
      {editing && <UpdateBusiness business={b} phones={data.phones} onClose={() => setEditing(false)} onDone={reload} />}
    </>
  );
}

function RegisterBusiness({ onDone }) {
  const [form, set] = useForm({ name: '', description: '', link_website: '', zone_id: '', opening_hour: '09:00', closing_hour: '23:00', expected_delivery_time: '30', phone: '', business_type: 'Restaurant', cuisine_type: '', food_category: '', pharmacy_type: '' });
  const act = useAction();
  const submit = (e) => { e.preventDefault(); act('/api/partner/business', form, onDone); };
  return (
    <Card>
      <form onSubmit={submit} className="stack">
        <div className="segmented">
          {['Restaurant', 'Pharmacy'].map((t) => <button key={t} type="button" className={form.business_type === t ? 'active' : ''} onClick={() => set('business_type')({ target: { value: t } })}>{t === 'Restaurant' ? '🍽 Restaurant' : '💊 Pharmacy'}</button>)}
        </div>
        <div className="grid-2">
          <Field label="Business name"><input value={form.name} onChange={set('name')} required /></Field>
          <Field label="Zone"><ZoneSelect value={form.zone_id} onChange={set('zone_id')} /></Field>
          <Field label="Opens at"><input type="time" value={form.opening_hour} onChange={set('opening_hour')} required /></Field>
          <Field label="Closes at"><input type="time" value={form.closing_hour} onChange={set('closing_hour')} required /></Field>
          <Field label="Expected delivery time (minutes)"><input type="number" min="1" value={form.expected_delivery_time} onChange={set('expected_delivery_time')} required /></Field>
          <Field label="Phone" hint="11 digits"><input value={form.phone} onChange={set('phone')} maxLength={11} required /></Field>
          {form.business_type === 'Restaurant' ? <>
            <Field label="Cuisine"><input value={form.cuisine_type} onChange={set('cuisine_type')} placeholder="Egyptian, Italian…" required /></Field>
            <Field label="Food category"><input value={form.food_category} onChange={set('food_category')} placeholder="Fast food, Grill…" required /></Field>
          </> : <Field label="Pharmacy type"><input value={form.pharmacy_type} onChange={set('pharmacy_type')} placeholder="Community, 24-hour…" required /></Field>}
          <Field label="Website"><input value={form.link_website} onChange={set('link_website')} placeholder="https://" /></Field>
        </div>
        <Field label="Description"><textarea rows={3} value={form.description} onChange={set('description')} /></Field>
        <Button type="submit">Send for approval</Button>
      </form>
    </Card>
  );
}

function UpdateBusiness({ business, phones, onClose, onDone }) {
  const [form, set] = useForm({ opening_hour: hour(business.opening_hour), closing_hour: hour(business.closing_hour), phone: '', link_website: business.link_website || '' });
  const act = useAction();
  return (
    <Modal title="Edit business details" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); act('/api/partner/business/update', form, () => { onDone(); onClose(); }); }}>
        <div className="grid-2">
          <Field label="Opens at"><input type="time" value={form.opening_hour} onChange={set('opening_hour')} /></Field>
          <Field label="Closes at"><input type="time" value={form.closing_hour} onChange={set('closing_hour')} /></Field>
        </div>
        <div className="field">
          <span className="field-label">Phone numbers</span>
          <div className="chips">{phones.map((p) => <span key={p} className="chip">📞 {p}</span>)}</div>
        </div>
        <Field label="Add a phone number" hint="Optional, 11 digits. It is added next to the ones above.">
          <input value={form.phone} onChange={set('phone')} maxLength={11} inputMode="numeric" placeholder="01xxxxxxxxx" />
        </Field>
        <Field label="Website" hint="Your business has one website: this replaces the current one."><input value={form.link_website} onChange={set('link_website')} /></Field>
        <div className="field">
          <span className="field-label">About</span>
          <p className="fixed-text">{business.description || '—'}</p>
          <span className="field-hint">The description is set when the business is registered and cannot be changed here.</span>
        </div>
        <div className="modal-actions"><Button kind="ghost" type="button" onClick={onClose}>Cancel</Button><Button type="submit">Save</Button></div>
      </form>
    </Modal>
  );
}

function PartnerProducts() {
  const [products, reload] = useData('/api/partner/products');
  const [editing, setEditing] = useState(null);
  const [discounting, setDiscounting] = useState(null);
  const act = useAction();
  return (
    <>
      <PageHead title="Products" subtitle="Your menu or shelf. Deactivated products are hidden from customers.">
        <Button onClick={() => setEditing({})}>+ Add product</Button>
      </PageHead>
      <Card>
        <Table rows={products} empty="No products yet. Add your first one!" columns={[
          { label: 'Product', render: (p) => <><strong>{p.product_name}</strong><div className="muted small">{p.description}</div></> },
          { label: 'Category', render: (p) => <span className="chip">{p.category}</span> },
          { label: 'Price', right: true, render: (p) => (Number(p.discount_amount) > 0
            ? <><s className="muted">{money(p.price)}</s><div className="accent-text">{money(p.final_price)}</div></>
            : money(p.price)) },
          { label: 'Available', render: (p) => (
            <label className="switch">
              <input type="checkbox" checked={!!p.is_available} onChange={(e) => act(`/api/partner/products/${p.product_id}/status`, { is_available: e.target.checked }, reload)} />
              <span />
            </label>
          ) },
          { label: '', right: true, render: (p) => (
            <div className="row-actions">
              <Button small kind="ghost" onClick={() => setDiscounting({ ...p, discount_amount: Number(p.discount_amount) })}>Discount</Button>
              <Button small kind="ghost" onClick={() => setEditing(p)}>Edit</Button>
            </div>
          ) },
        ]} />
      </Card>
      {editing && <ProductForm product={editing} onClose={() => setEditing(null)} onDone={reload} />}
      {discounting && (
        <Modal title={`Discount on ${discounting.product_name}`} onClose={() => setDiscounting(null)}>
          <p className="muted">Price {money(discounting.price)}. A discount can be up to half the price ({money(discounting.price / 2)}). Set 0 to remove it.</p>
          <Field label="Discount (EGP)"><input type="number" step="0.01" min="0" value={discounting.discount_amount} onChange={(e) => setDiscounting({ ...discounting, discount_amount: e.target.value })} autoFocus /></Field>
          <p>Customers pay <strong className="accent-text">{money(discounting.price - (Number(discounting.discount_amount) || 0))}</strong></p>
          <div className="modal-actions">
            <Button kind="ghost" onClick={() => setDiscounting(null)}>Cancel</Button>
            <Button onClick={() => act(`/api/partner/products/${discounting.product_id}/discount`, { discount_amount: discounting.discount_amount }, () => { reload(); setDiscounting(null); })}>Save discount</Button>
          </div>
        </Modal>
      )}
    </>
  );
}

function ProductForm({ product, onClose, onDone }) {
  const [form, set] = useForm({ product_id: product.product_id, name: product.product_name || '', description: product.description || '', category: product.category || '', price: product.price ?? '', is_available: product.is_available ?? true });
  const act = useAction();
  return (
    <Modal title={product.product_id ? 'Edit product' : 'New product'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); act('/api/partner/products', { ...form, is_available: !!form.is_available }, () => { onDone(); onClose(); }); }}>
        <Field label="Name"><input value={form.name} onChange={set('name')} required autoFocus /></Field>
        <div className="grid-2">
          <Field label="Category"><input value={form.category} onChange={set('category')} placeholder="Burgers, Painkillers…" required /></Field>
          <Field label="Price (EGP)"><input type="number" step="0.01" min="0" value={form.price} onChange={set('price')} required /></Field>
        </div>
        <Field label="Description"><textarea rows={2} value={form.description} onChange={set('description')} /></Field>
        <label className="check"><input type="checkbox" checked={!!form.is_available} onChange={set('is_available')} /> Available to customers</label>
        <div className="modal-actions"><Button kind="ghost" type="button" onClick={onClose}>Cancel</Button><Button type="submit">Save product</Button></div>
      </form>
    </Modal>
  );
}

function PartnerOrders() {
  const [orders, reload] = useData('/api/partner/orders');
  const [tab, setTab] = useState('Now');
  useAutoRefresh(reload, 15000);
  useNewItemAlert(orders, 'suborder_id', (fresh) => `New order #${fresh[0].order_id}! ${fresh[0].items.length} item(s) to prepare.`);
  if (!orders) return <Loading />;
  const live = orders.filter((o) => o.status === 'Placed' || o.status === 'Assigned' || o.status === 'Picked Up');
  const past = orders.filter((o) => o.status === 'Delivered' || o.status === 'Cancelled');
  const shown = tab === 'Now' ? live : past;
  const notes = {
    Placed: 'Looking for a rider.',
    Assigned: 'Prepare it: the rider is on the way to you.',
    'Picked Up': 'The rider has it and is heading to the customer.',
  };
  return (
    <>
      <PageHead title="Incoming orders" subtitle="Orders from your business, live. Riders update the status.">
        <div className="tabs">
          <button className={tab === 'Now' ? 'active' : ''} onClick={() => setTab('Now')}>Now <span className="count">{live.length}</span></button>
          <button className={tab === 'Past' ? 'active' : ''} onClick={() => setTab('Past')}>Past</button>
        </div>
      </PageHead>
      {shown.length === 0 ? <Card><Empty icon="🧾">{tab === 'Now' ? 'No orders right now. New ones appear here automatically.' : 'No finished orders yet.'}</Empty></Card> : (
        <div className="cards">
          {shown.map((o) => (
            <Card key={o.suborder_id} className={`ticket ${o.status === 'Assigned' ? 'ticket-hot' : ''}`}>
              <div className="delivery-head"><strong>Order #{o.order_id}</strong><Badge status={o.status} /></div>
              <span className="muted small">{dayTime(o.order_date)} · for {o.customer_first_name}</span>
              <ul className="ticket-items">
                {o.items.map((i) => <li key={i.product_name}><b>{i.quantity}×</b> {i.product_name}{i.notes && <em> “{i.notes}”</em>}</li>)}
              </ul>
              <div className="ticket-foot">
                <span>🛵 {o.rider_name ?? 'No rider yet'}</span>
                <strong>{money(o.total_price)}</strong>
              </div>
              {notes[o.status] && <span className="small muted">{notes[o.status]}{o.status === 'Picked Up' && o.picked_up_at ? ` Picked up at ${clock(o.picked_up_at)}.` : ''}</span>}
              {o.status === 'Delivered' && <span className="small muted">Delivered at {clock(o.delivered_at)}</span>}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function PartnerPerformance() {
  const [range, setRange] = useRange();
  const [data] = useData(`/api/partner/performance?from=${range.from}&to=${range.to}`);
  const total = data?.sales.reduce((s, r) => s + Number(r.revenue_per_product), 0) ?? 0;
  const units = data?.sales.reduce((s, r) => s + Number(r.units_sold), 0) ?? 0;
  return (
    <>
      <PageHead title="Performance" subtitle="How your products sell and what customers say."><DateRange range={range} setRange={setRange} /></PageHead>
      <div className="stats">
        <Stat label="Revenue" value={money(total)} tone="ok" />
        <Stat label="Units sold" value={units} />
        <Stat label="Average rating" value={data?.feedback?.avg_rating ?? '—'} />
        <Stat label="Feedbacks" value={data?.feedback?.number_of_feedbacks ?? 0} />
      </div>
      <div className="grid-2 top">
        <Card title="Revenue per product">
          <Bars items={data?.sales.map((s) => ({ label: s.product_name, value: s.revenue_per_product }))} format={money} />
        </Card>
        <Card title="Customer ratings"><RatingBreakdown summary={data?.feedback} countKey="number_of_feedbacks" /></Card>
      </div>
    </>
  );
}

function RiderHome() {
  const [profile, reloadProfile] = useData('/api/rider/profile');
  const [deliveries, reloadDeliveries] = useData('/api/rider/deliveries');
  useAutoRefresh(reloadDeliveries, 15000);
  useNewItemAlert(deliveries, 'delivery_id', (fresh) => `New delivery! Pick up from ${fresh[0].business_name}.`);
  const act = useAction();
  const [confirm, setConfirm] = useState(null);
  const reload = () => { reloadProfile(); reloadDeliveries(); };
  if (!profile) return <Loading />;
  const online = !!profile.is_available;
  return (
    <>
      <PageHead title={`Hi, ${profile.rider_name.split(' ')[0]}`} subtitle={`${profile.vehicle_type} · ${profile.plate_no} · ${profile.zone_name}`}>
        <button className={`availability ${online ? 'on' : ''}`} onClick={() => act('/api/rider/availability', { is_available: !online }, reload)}>
          <span className="dot" />{online ? 'Available' : 'Offline'}
        </button>
      </PageHead>
      <h2 className="section-title">Active deliveries <span className="count">{deliveries?.length ?? 0}</span></h2>
      {!deliveries ? <Loading /> : deliveries.length === 0 ? (
        <Card><Empty icon="🛵">{online ? 'No deliveries right now. New ones will show up here.' : 'You are offline. Switch to Available to receive deliveries.'}</Empty></Card>
      ) : (
        <div className="cards">
          {deliveries.map((d) => (
            <Card key={d.delivery_id} className="delivery">
              <div className="delivery-head"><Badge status={d.status} /><span className="muted small">Order #{d.order_id} · assigned {clock(d.assigned_at)}</span></div>
              <DeliveryMap compact seed={d.suborder_id} status={d.status} businessName={d.business_name} zoneName={d.zone_name} />
              <div className="route">
                <div><span className="route-dot pickup" /><div><span className="muted small">Pick up from</span><strong>{d.business_name}</strong></div></div>
                <div><span className="route-dot dropoff" /><div><span className="muted small">Deliver to {d.customer_name}</span><strong>{d.address_description}</strong><span className="muted small">{d.zone_name}</span></div></div>
              </div>
              {d.status === 'Assigned'
                ? <Button onClick={() => setConfirm({ d, step: 'picked-up' })}>Picked up</Button>
                : <Button kind="ok" onClick={() => setConfirm({ d, step: 'delivered' })}>Delivered</Button>}
            </Card>
          ))}
        </div>
      )}
      {confirm && (
        <Confirm
          title={confirm.step === 'picked-up' ? 'Did you pick up the order?' : 'Did you deliver the order?'}
          text={confirm.step === 'picked-up'
            ? `Confirm you collected order #${confirm.d.order_id} from ${confirm.d.business_name}. The customer will see that it is on the way.`
            : `Confirm you handed order #${confirm.d.order_id} to ${confirm.d.customer_name} at ${confirm.d.address_description}.`}
          confirmLabel={confirm.step === 'picked-up' ? 'Yes, picked up' : 'Yes, delivered'}
          onConfirm={() => act(`/api/rider/deliveries/${confirm.d.delivery_id}/${confirm.step}`, {}, reload)}
          onClose={() => setConfirm(null)} />
      )}
    </>
  );
}

function RiderPerformance() {
  const [range, setRange] = useRange();
  const [data] = useData(`/api/rider/performance?from=${range.from}&to=${range.to}`);
  return (
    <>
      <PageHead title="Performance" subtitle="Your earnings are 80% of the delivery fees."><DateRange range={range} setRange={setRange} /></PageHead>
      <div className="stats">
        <Stat label="Earnings" value={money(data?.earnings?.total_earnings)} tone="ok" />
        <Stat label="Deliveries" value={data?.earnings?.completed_deliveries ?? 0} />
        <Stat label="Delivery fees" value={money(data?.earnings?.total_delivery_fees)} />
        <Stat label="Rating" value={data?.ratings?.avg_rating ?? '—'} />
      </div>
      <div className="grid-side top">
        <Card title="Delivery history">
          <Table rows={data?.history} empty="No finished deliveries in this period." columns={[
            { label: 'Order', render: (d) => `#${d.order_id}` },
            { label: 'Business', key: 'business_name' },
            { label: 'Status', render: (d) => <Badge status={d.status} /> },
            { label: 'Assigned', render: (d) => dayTime(d.assigned_at) },
            { label: 'Time', right: true, render: (d) => minutes(d.tracking_time) },
          ]} />
        </Card>
        <Card title="Your ratings"><RatingBreakdown summary={data?.ratings} countKey="ratings_count" /></Card>
      </div>
    </>
  );
}

function CustomerBar({ profile }) {
  if (!profile) return null;
  return (
    <div className="customer-bar">
      <Link to="/shop/account" className="pill">📍 {profile.active_address ? `${profile.active_address} · ${profile.active_zone}` : 'Add a delivery address'}</Link>
      <span className="pill">👛 {money(profile.wallet_balance)}</span>
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function HomeCards({ profile }) {
  return (
    <section className="home-cards">
      <div className="greet-card">
        <svg className="greet-route" viewBox="0 0 600 220" preserveAspectRatio="none" aria-hidden="true">
          <path d="M -10 170 C 120 190, 160 80, 280 110 S 470 60, 620 20" />
        </svg>
        <div className="greet-food" aria-hidden="true">
          <img src="/food/pizza.png" alt="" /><img src="/food/sushi.png" alt="" /><img src="/food/hamburger.png" alt="" />
        </div>
        <span className="greet-hello">{greeting()},</span>
        <h1>{profile?.customer_name ?? ' '}</h1>
        <p>Hungry? Your favourite places, delivered to your door.</p>
        <div className="greet-address">
          <span className="greet-pin">
            <svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" /></svg>
          </span>
          <div>
            <span className="greet-small">Delivering to</span>
            <strong>{profile?.active_address ?? 'Add a delivery address'}</strong>
            {profile?.active_zone && <span className="greet-small">{profile.active_zone}</span>}
          </div>
          <Link to="/shop/account" className="greet-change">{profile?.active_address ? 'Change' : 'Add'}</Link>
        </div>
      </div>

      <Link to="/shop/account" className="wallet-card">
        <div className="wallet-top">
          <span className="wallet-label">Wallet</span>
          <span className="wallet-icon">
            <svg viewBox="0 0 24 24"><path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a1 1 0 0 1-1-1zM4 7l11-3v3M16 13.5h2" /></svg>
          </span>
        </div>
        <div>
          <span className="wallet-small">Balance</span>
          <div className="wallet-amount"><small>EGP</small> {profile ? Number(profile.wallet_balance).toFixed(2) : '—'}</div>
          <span className="wallet-small">Pay with it at checkout. Refunds from cancelled orders come back here.</span>
        </div>
      </Link>
    </section>
  );
}

async function addToCart(productId, quantity, notes, toast, onDone) {
  const cart = await api('/api/customer/cart');
  if (!cart.cart_id) {
    const created = await api('/api/customer/cart', {});
    if (!created.ok) return toast(created);
  }
  const result = await api('/api/customer/cart/items', { product_id: productId, quantity, notes });
  toast(result);
  if (result.ok) cartChanged();
  if (result.ok && onDone) onDone();
}

// Food pictures: Microsoft Fluent Emoji, MIT licence
const artRules = [
  [/pizza/i, 'pizza', '#ffe1c9'], [/sushi|japan|bento/i, 'sushi', '#ffdede'], [/koshary|egyptian|main dish/i, 'shallow_pan_of_food', '#ffe9c2'],
  [/grill|kebab|kofta|meat/i, 'meat_on_bone', '#ffd9cc'], [/sweet|dessert|konafa|cake|basbousa|pudding/i, 'shortcake', '#ffe0ec'],
  [/sandwich|hawawshi/i, 'sandwich', '#fff0c7'], [/soup/i, 'pot_of_food', '#ffe7d1'], [/burger/i, 'hamburger', '#ffe6c4'],
  [/ice cream/i, 'shaved_ice', '#e2f0ff'], [/pharm|medic|pain|vitamin|pill|drug/i, 'pill', '#dff1ff'],
  [/hygiene|sanit|soap|mask|care/i, 'soap', '#e3f6ef'], [/coffee|tea|drink/i, 'hot_beverage', '#efe4da'],
];
function artFor(text = '') {
  const rule = artRules.find(([pattern]) => pattern.test(text));
  return rule ? { file: rule[1], color: rule[2] } : { file: 'fork_and_knife_with_plate', color: '#ece8ff' };
}

// Food photos: Unsplash (free to use)
const photoRules = [
  [/margherita/i, '1772494047915-79042d21eb09'],
  [/pepperoni/i, '1513104890138-7c749659a591'],
  [/pizza/i, '1574071318508-1cdbab80d002'],
  [/salmon|roll/i, '1579584425555-c3ce17fd4351'],
  [/sushi|japan|bento/i, '1563612116625-3012372fccce'],
  [/miso|soup/i, '1763470260582-894ae15f43bb'],
  [/ice cream/i, '1534706936160-d5ee67737249'],
  [/tiramisu/i, '1782458786741-eb404fea310a'],
  [/pudding/i, '1777613112969-d7511ddfbe15'],
  [/konafa|basbousa|nile sweets/i, '1791337442521-ef4e171442dc'],
  [/sweet|dessert|cake|oriental/i, '1786174045066-72297be6e9f4'],
  [/hawawshi/i, '1683731507344-740ea99b6b0f'],
  [/sandwich/i, '1681072530653-db8fe2538631'],
  [/mixed grill/i, '1750190624608-57ceddba8d69'],
  [/grill|kebab|kofta|meat/i, '1555939594-58d7cb561ad1'],
  [/feteer|pastry/i, '1521791697570-e1f13d0b81d0'],
  [/koshary large|koshary small|main dish/i, '1775181180462-18b20da9340e'],
  [/koshary|koshari|egyptian/i, '1779592639268-acee1edc1133'],
  [/vitamin/i, '1707129785947-ddc627a8bab9'],
  [/hygiene|sanit|soap|mask/i, '1586992953119-9d5d3ebf1da0'],
  [/panadol|aspirin|pain/i, '1631549916768-4119b2e5f926'],
  [/pharm|medic|pill|drug/i, '1607619056574-7b8d3ee536b2'],
];
function photoFor(text = '') {
  const rule = photoRules.find(([pattern]) => pattern.test(text));
  return rule ? rule[1] : null;
}
const photoUrl = (id, w, h) => `https://images.unsplash.com/photo-${id}?w=${w}&h=${h}&fit=crop&auto=format&q=70`;

function Photo({ text, w = 600, h = 400, className, fallback = null, children }) {
  const id = photoFor(text);
  const [failed, setFailed] = useState(false);
  if (!id || failed) return fallback;
  return (
    <div className={`photo ${className || ''}`}>
      <img src={photoUrl(id, w, h)} alt="" loading="lazy" onError={() => setFailed(true)} />
      {children}
    </div>
  );
}

function FoodArt({ text, letter, size = 'md' }) {
  const { file, color } = artFor(text);
  const photo = photoFor(text);
  const [stage, setStage] = useState(photo ? 'photo' : 'art');
  const px = { sm: 96, md: 160, lg: 240 }[size] || 160;
  return (
    <span className={`food-art food-art-${size} ${stage === 'photo' ? 'has-photo' : ''}`} style={{ '--art-bg': color }}>
      {stage === 'photo' && <img className="food-photo" src={photoUrl(photo, px, px)} alt="" onError={() => setStage('art')} />}
      {stage === 'art' && <img src={`/food/${file}.png`} alt="" onError={() => setStage('letter')} />}
      {stage === 'letter' && <b>{letter}</b>}
    </span>
  );
}

function Heart({ on, onToggle, big }) {
  const [liked, setLiked] = useState(on);
  const [anim, setAnim] = useState('');
  useEffect(() => setLiked(on), [on]);
  const click = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setAnim(liked ? 'unlike' : 'like');
    setLiked(!liked);
    onToggle();
  };
  return (
    <button className={`heart-btn ${liked ? 'on' : ''} ${anim} ${big ? 'big' : ''}`} onClick={click}
      onAnimationEnd={(e) => e.target === e.currentTarget.querySelector('svg') && setAnim('')}
      aria-label={liked ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={liked}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 20.6s-7.6-4.6-9.5-9.1C1.1 8.1 3.2 4.6 6.7 4.6c2.2 0 3.7 1.2 5.3 3.1 1.6-1.9 3.1-3.1 5.3-3.1 3.5 0 5.6 3.5 4.2 6.9-1.9 4.5-9.5 9.1-9.5 9.1z" />
      </svg>
      <span className="heart-burst" aria-hidden="true" />
    </button>
  );
}

function BusinessCard({ b, isFav, onFav }) {
  const text = `${b.business_name} ${b.description || ''} ${b.business_type || ''}`;
  const art = <img src={`/food/${artFor(text).file}.png`} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />;
  return (
    <Link to={`/shop/business/${b.business_id}`} className={`biz-card ${b.is_open_now === false ? 'closed' : ''}`}>
      <div className="biz-cover" style={{ '--art-bg': artFor(text).color }}>
        <Photo text={text} w={720} h={360} className="biz-photo" fallback={art} />
        {b.is_open_now !== undefined && <span className="biz-badge"><Badge status={b.is_open_now ? 'Open' : 'Closed'} /></span>}
        {b.expected_delivery_time && <span className="biz-time">🛵 {b.expected_delivery_time} min</span>}
        {onFav && <span className="biz-heart"><Heart on={isFav} onToggle={onFav} /></span>}
      </div>
      <div className="biz-body">
        <div className="biz-title"><strong>{b.business_name}</strong>{b.avg_rating && <span className="biz-rating">★ {Number(b.avg_rating).toFixed(1)}</span>}</div>
        <span className="muted small">{b.description || b.zone_name}</span>
      </div>
    </Link>
  );
}

function Explore({ searchMode = false }) {
  const [profile] = useData('/api/customer/profile');
  const [home] = useData('/api/customer/home');
  const [categories] = useData('/api/customer/categories');
  const [favs, reloadFavs] = useData('/api/customer/favorites');
  const [deals] = useData('/api/customer/deals');
  const [keyword, setKeyword] = useState('');
  const [category, setCategory] = useState(null);
  const [results, setResults] = useState(null);
  const toast = useToast();

  useEffect(() => {
    const word = keyword.trim();
    if (!word) { if (!category) setResults(null); return; }
    const timer = setTimeout(async () => {
      setCategory(null);
      setResults({ title: `Results for “${word}”`, rows: await api(`/api/customer/search?keyword=${encodeURIComponent(word)}`) });
    }, 250);
    return () => clearTimeout(timer);
  }, [keyword]);

  const pickCategory = async (c) => {
    if (category === c) { setCategory(null); setResults(null); return; }
    setKeyword('');
    setCategory(c);
    setResults({ title: `${c} near you`, rows: await api(`/api/customer/nearby?category=${encodeURIComponent(c)}`) });
  };

  const word = keyword.trim().toLowerCase();
  const shownCategories = (categories || []).filter((c) => !word || c.toLowerCase().split(/\s+/).some((w) => w.startsWith(word)));
  const full = (row) => home?.find((b) => b.business_id === row.business_id) || row;
  const toggleFav = async (id, type = 'Product') => { toast(await api('/api/customer/favorites', { item_id: id, item_type: type })); reloadFavs(); };
  const card = (b) => (
    <BusinessCard key={b.business_id} b={b} isFav={!!favs?.favoriteBusinesses.includes(b.business_id)} onFav={() => toggleFav(b.business_id, 'Business')} />
  );
  const bestSaving = deals?.length ? Math.max(...deals.map((d) => Number(d.discount_amount))) : 0;

  return (
    <>
      {!searchMode && <HomeCards profile={profile} />}
      <section className={`hero ${searchMode ? 'hero-search' : 'hero-bar'}`}>
        {searchMode && <h1>Search</h1>}
        <div className="search">
          <span className="search-icon">⌕</span>
          <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="Search restaurants and pharmacies…" autoFocus={searchMode} />
          {keyword && <button className="icon-btn" onClick={() => setKeyword('')} aria-label="Clear search">✕</button>}
        </div>
        <div className={`chips ${searchMode && !results ? 'hidden' : ''}`}>
          {shownCategories.map((c) => (
            <button key={c} className={`chip chip-art ${category === c ? 'active' : ''}`} onClick={() => pickCategory(c)}>
              <img src={`/food/${artFor(c).file}.png`} alt="" />{c}
            </button>
          ))}
        </div>
      </section>

      {results ? (
        <section className="top">
          <h2 className="section-title">{results.title}</h2>
          {results.rows.length === 0 ? <Card><Empty icon="🔍">Nothing found{word ? ` for “${keyword}”` : ''}. Try another word or a category.</Empty></Card> : (
            <div className="biz-grid">{results.rows.map((row) => card(full(row)))}</div>
          )}
        </section>
      ) : searchMode ? (
        <section className="top">
          <h2 className="section-title">Browse by category</h2>
          <div className="category-grid">
            {shownCategories.map((c) => (
              <button key={c} className={`category-tile ${photoFor(c) ? 'with-photo' : ''}`} style={{ '--art-bg': artFor(c).color }} onClick={() => pickCategory(c)}>
                <Photo text={c} w={420} h={280} className="tile-photo" fallback={<img src={`/food/${artFor(c).file}.png`} alt="" />} />
                <span>{c}</span>
              </button>
            ))}
          </div>
        </section>
      ) : (
        <>
          {deals?.length > 0 && (
            <section className="top">
              <h2 className="section-title">🔥 Deals in {profile?.active_zone} <span className="count">save up to {money(bestSaving)}</span></h2>
              <div className="deal-row">
                {deals.map((d) => (
                  <div className="deal" key={d.product_id}>
                    <span className="deal-tag">−{Math.round((Number(d.discount_amount) / Number(d.price)) * 100)}%</span>
                    <Photo text={`${d.product_name} ${d.category}`} w={440} h={280} className="deal-photo"
                      fallback={<FoodArt text={`${d.product_name} ${d.category}`} letter={d.product_name[0]} size="md" />} />
                    <strong>{d.product_name}</strong>
                    <Link to={`/shop/business/${d.business_id}`} className="muted small">{d.business_name}</Link>
                    <div className="deal-price"><s className="muted small">{money(d.price)}</s> <strong className="accent-text">{money(d.final_price)}</strong></div>
                    <span className="deal-save">You save {money(d.discount_amount)}</span>
                    <Button small onClick={() => addToCart(d.product_id, 1, null, toast)}>Add</Button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="top">
            <h2 className="section-title">Near you{profile?.active_zone ? ` in ${profile.active_zone}` : ''}</h2>
            {!home ? <Loading /> : home.length === 0 ? (
              <Card><Empty icon="📍">{profile?.active_address ? 'No businesses in your zone yet.' : <>Add a delivery address in <Link to="/shop/account">Account</Link> to see places near you.</>}</Empty></Card>
            ) : (
              <div className="biz-grid">{home.map(card)}</div>
            )}
          </section>

          <div className="grid-2 top">
            <Card title="Recommended for you">
              {favs?.recommended.length === 0 ? <Empty icon="✨">Order something and we will suggest more you might like.</Empty> : (
                <div className="list">
                  {favs?.recommended.map((p) => (
                    <div className="list-row" key={p.product_id}>
                      <div className="with-art"><FoodArt text={`${p.category} ${p.product_name}`} letter={p.product_name[0]} size="sm" /><div><strong>{p.product_name}</strong><span className="muted small">{p.business_name} · {p.category}</span></div></div>
                      <div className="row-actions"><span>{money(p.final_price)}</span><Button small onClick={() => addToCart(p.product_id, 1, null, toast)}>Add</Button></div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card title="Your favorites">
              {favs?.favorites.length === 0 ? <Empty icon="♡">Tap the heart on a product to save it here.</Empty> : (
                <div className="list">
                  {favs?.favorites.map((p) => (
                    <div className="list-row" key={p.product_id}>
                      <div className="with-art"><FoodArt text={p.product_name} letter={p.product_name[0]} size="sm" /><div><strong>{p.product_name}</strong><span className="muted small">{p.business_name}</span></div></div>
                      <div className="row-actions">
                        {p.is_orderable ? <Button small onClick={() => addToCart(p.product_id, 1, null, toast)}>Add</Button> : <Badge status="Unavailable" />}
                        <Heart on onToggle={() => toggleFav(p.product_id)} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </>
  );
}

function BusinessPage() {
  const { id } = useParams();
  const [data] = useData(`/api/customer/businesses/${id}`);
  const [favs, reloadFavs] = useData('/api/customer/favorites');
  const [adding, setAdding] = useState(null);
  const [menuSearch, setMenuSearch] = useState('');
  const toast = useToast();
  if (!data) return <Loading />;
  const b = data.details;
  if (!b) return <Empty>This business does not exist.</Empty>;
  const isFav = (pid) => !!favs?.favorites.some((f) => f.product_id === pid);
  const toggle = async (item_id, item_type) => { toast(await api('/api/customer/favorites', { item_id, item_type })); reloadFavs(); };

  const groups = {};
  const term = menuSearch.trim().toLowerCase();
  const matches = (p) => !term || `${p.product_name} ${p.description || ''} ${p.category}`.toLowerCase().includes(term);
  data.products.filter(matches).forEach((p) => { (groups[p.category] ||= []).push(p); });

  return (
    <>
      <Photo text={`${b.business_name} ${b.description || ''}`} w={1600} h={500} className="hero-banner" />
      <section className="business-hero">
        <FoodArt text={`${b.business_name} ${b.description || ''}`} letter={b.business_name[0]} size="lg" />
        <div>
          <h1>{b.business_name}</h1>
          <p className="muted">{b.description}</p>
          <div className="meta">
            <Badge status={b.is_open_now ? 'Open' : 'Closed'} />
            <span>{hour(b.opening_hour)} – {hour(b.closing_hour)}</span>
            <span>🛵 ~{b.expected_delivery_time} min</span>
            <span><Stars value={b.avg_rating} /> {b.avg_rating ?? 'New'} ({b.number_of_ratings})</span>
            <span>{b.zone_name}</span>
          </div>
        </div>
        <div className="fav-business">
          <Heart big on={!!favs?.favoriteBusinesses.includes(b.business_id)} onToggle={() => toggle(b.business_id, 'Business')} />
          <span className="small muted">{favs?.favoriteBusinesses.includes(b.business_id) ? 'Saved' : 'Save'}</span>
        </div>
      </section>
      {!b.is_open_now && <div className="alert alert-warn top">This business is closed right now. You can fill your cart, but checkout works only while it is open.</div>}
      {data.products.length >= 3 && (
        <div className="search menu-search top">
          <span className="search-icon">⌕</span>
          <input value={menuSearch} onChange={(e) => setMenuSearch(e.target.value)} placeholder={`Search the ${b.business_name} menu…`} />
          {menuSearch && <button className="icon-btn" onClick={() => setMenuSearch('')} aria-label="Clear">✕</button>}
        </div>
      )}
      {term && Object.keys(groups).length === 0 && <Card className="top"><Empty icon="🔍">Nothing on this menu matches “{menuSearch}”.</Empty></Card>}
      {!term && Object.keys(groups).length === 0 && (
        <Card className="top"><Empty icon="🍽">{b.business_name} has nothing on the menu right now. The business may be updating its products; check back soon.</Empty></Card>
      )}
      {Object.entries(groups).map(([category, products]) => (
        <div key={category} className="top">
          <h2 className="section-title">{category}</h2>
          <div className="product-grid">
            {products.map((p) => (
              <div className="product" key={p.product_id}>
                <Photo text={`${p.product_name} ${category}`} w={560} h={320} className="product-photo"
                  fallback={(
                    <div className="product-top">
                      <FoodArt text={`${p.product_name} ${category}`} letter={p.product_name[0]} size="sm" />
                      <Heart on={isFav(p.product_id)} onToggle={() => toggle(p.product_id, 'Product')} />
                    </div>
                  )}>
                  <span className="product-heart"><Heart on={isFav(p.product_id)} onToggle={() => toggle(p.product_id, 'Product')} /></span>
                </Photo>
                <strong>{p.product_name}</strong>
                <p className="muted small">{p.description}</p>
                <div className="product-bottom">
                  <span>{Number(p.discount_amount) > 0 && <s className="muted small">{money(p.price)}</s>} <strong className="accent-text">{money(p.final_price)}</strong></span>
                  <Button small onClick={() => setAdding({ ...p, quantity: 1, notes: '' })}>Add</Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
      {adding && (
        <Modal title={adding.product_name} onClose={() => setAdding(null)}>
          <div className="qty">
            <button onClick={() => setAdding({ ...adding, quantity: Math.max(1, adding.quantity - 1) })}>−</button>
            <span>{adding.quantity}</span>
            <button onClick={() => setAdding({ ...adding, quantity: Math.min(10, adding.quantity + 1) })}>+</button>
          </div>
          <Field label="Notes for the business" hint="Optional"><input value={adding.notes} onChange={(e) => setAdding({ ...adding, notes: e.target.value })} placeholder="No onions, please" /></Field>
          <div className="modal-actions">
            <Button kind="ghost" onClick={() => setAdding(null)}>Cancel</Button>
            <Button onClick={() => addToCart(adding.product_id, adding.quantity, adding.notes, toast, () => setAdding(null))}>Add {money(adding.final_price * adding.quantity)}</Button>
          </div>
        </Modal>
      )}
    </>
  );
}

function Cart() {
  const [cart, reloadCart] = useData('/api/customer/cart');
  const [vouchers] = useData('/api/customer/vouchers');
  const [cards] = useData('/api/customer/cards');
  const [voucher, setVoucher] = useState('');
  const [preview, reloadPreview] = useData(`/api/customer/checkout/preview?voucher_id=${voucher}`);
  const [method, setMethod] = useState('Cash');
  const [card, setCard] = useState('');
  const [receipt, setReceipt] = useState(null);
  const act = useAction();
  const toast = useToast();
  const reload = () => { reloadCart(); reloadPreview(); cartChanged(); };

  const more = (item) => act('/api/customer/cart/items', { product_id: item.product_id, quantity: 1, notes: null }, reload);
  const less = (item) => act(`/api/customer/cart/items/${item.product_id}/decrease`, {}, reload);

  const checkout = async () => {
    const snapshot = preview;
    const result = await api('/api/customer/checkout', { voucher_id: voucher || null, payment_method: method, card_id: method === 'Card' ? card : null });
    toast(result);
    if (result.ok) { setReceipt({ ...snapshot, method }); reload(); }
  };

  if (receipt) return <Receipt receipt={receipt} />;
  if (!cart || !preview) return <Loading />;

  if (cart.items.length === 0) {
    return (
      <>
        <PageHead title="Your cart" />
        <Card><Empty icon="🛒">Your cart is empty. <Link to="/shop">Find something you like</Link>.</Empty></Card>
      </>
    );
  }

  return (
    <>
      <PageHead title="Your cart" subtitle="Each business delivers separately, with its own delivery fee." />
      <div className="grid-side">
        <div className="stack">
          {preview.businesses?.map((g) => (
            <Card key={g.business_id} title={g.business_name} action={<span className="muted small">delivery {money(g.delivery_fee)}</span>}>
              <div className="list">
                {g.items.map((item) => (
                  <div className="list-row" key={item.product_id}>
                    <div className="with-art">
                      <FoodArt text={item.product_name} letter={item.product_name[0]} size="sm" />
                      <div>
                        <strong>{item.product_name}</strong>
                        <span className="muted small">{money(item.unit_price)} each{item.notes ? ` · “${item.notes}”` : ''}{!item.is_available ? ' · no longer available' : ''}</span>
                      </div>
                    </div>
                    <div className="row-actions">
                      <div className="stepper">
                        <button onClick={() => less(item)} aria-label="One less">−</button>
                        <span>{item.quantity}</span>
                        <button onClick={() => more(item)} disabled={item.quantity >= 10} aria-label="One more">+</button>
                      </div>
                      <span className="line-total">{money(item.line_total)}</span>
                      <button className="icon-btn" title="Remove" onClick={() => act(`/api/customer/cart/items/${item.product_id}/remove`, {}, reload)}>✕</button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>

        <Card title="Checkout" className="sticky">
          <div className="stack">
            <Field label="Voucher">
              <select value={voucher} onChange={(e) => setVoucher(e.target.value)}>
                <option value="">No voucher</option>
                {vouchers?.map((v) => <option key={v.voucher_id} value={v.voucher_id}>{v.promo_code} · {v.is_percentage ? `${Number(v.amount)}%` : money(v.amount)} off</option>)}
              </select>
            </Field>
            <div className="segmented">
              {['Cash', 'Card', 'Wallet'].map((m) => <button key={m} type="button" className={method === m ? 'active' : ''} onClick={() => setMethod(m)}>{m}</button>)}
            </div>
            {method === 'Card' && (
              <Field label="Card">
                <select value={card} onChange={(e) => setCard(e.target.value)}>
                  <option value="">Choose a card</option>
                  {cards?.map((c) => <option key={c.card_id} value={c.card_id}>•••• {c.last_four_digits} · {c.card_holder_name}</option>)}
                </select>
              </Field>
            )}
            {method === 'Wallet' && <p className={`small ${preview.wallet_balance < preview.total ? 'bad-text' : 'muted'}`}>Wallet balance: {money(preview.wallet_balance)}</p>}
            <Breakdown p={preview} />
            <Button onClick={checkout}>Place order · {money(preview.total)}</Button>
          </div>
        </Card>
      </div>
    </>
  );
}

function Breakdown({ p }) {
  return (
    <div className="breakdown">
      <div><span>Products</span><span>{money(p.subtotal)}</span></div>
      <div><span>Delivery ({p.businesses?.length} {p.businesses?.length === 1 ? 'business' : 'businesses'})</span><span>{money(p.delivery_fees)}</span></div>
      {p.discount > 0 && <div className="accent-text"><span>Voucher</span><span>− {money(p.discount)}</span></div>}
      <div className="total"><span>Total</span><span>{money(p.total)}</span></div>
    </div>
  );
}

function Receipt({ receipt }) {
  return (
    <div className="receipt-wrap">
      <Card className="receipt">
        <div className="receipt-check">✓</div>
        <h1>Order placed!</h1>
        <p className="muted">Riders are heading to {receipt.businesses.length === 1 ? receipt.businesses[0].business_name : `${receipt.businesses.length} businesses`}.</p>
        <div className="receipt-lines">
          {receipt.businesses.map((g) => g.items.map((i) => <div key={i.product_id}><span>{i.quantity} × {i.product_name}</span><span>{money(i.line_total)}</span></div>))}
        </div>
        <Breakdown p={receipt} />
        <p className="muted small">Paid with {receipt.method}</p>
        <Link to="/shop/orders" className="btn btn-primary">Track my order</Link>
      </Card>
    </div>
  );
}

function Orders() {
  const [orders] = useData('/api/customer/orders');
  return (
    <>
      <PageHead title="Your orders" />
      <Card>
        <Table rows={orders} empty="No orders yet." columns={[
          { label: 'Order', render: (o) => <Link to={`/shop/orders/${o.order_id}`}><strong>#{o.order_id}</strong></Link> },
          { label: 'Date', render: (o) => dayTime(o.order_date) },
          { label: 'Zone', key: 'zone_name' },
          { label: 'Businesses', right: true, key: 'number_of_suborders' },
          { label: 'Status', render: (o) => <Badge status={o.status} /> },
          { label: 'Total', right: true, render: (o) => <>{money(o.total_amount)}{Number(o.refunded_amount) > 0 && <div className="muted small">refunded {money(o.refunded_amount)}</div>}</> },
          { label: '', right: true, render: (o) => <Link to={`/shop/orders/${o.order_id}`} className="link">Details →</Link> },
        ]} />
      </Card>
    </>
  );
}

const steps = ['Placed', 'Assigned', 'Picked Up', 'Delivered'];

function useTick(ms = 30000) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return tick;
}

function rideProgress(pickedUpAt, eta) {
  if (!pickedUpAt || !eta) return 0.5;
  const start = new Date(pickedUpAt).getTime();
  const end = new Date(eta).getTime();
  const done = end > start ? (Date.now() - start) / (end - start) : 0.5;
  return Math.min(0.92, Math.max(0.05, done));
}

function seededRandom(seed) {
  let a = seed * 9301 + 49297;
  return () => {
    a = (a * 1103515245 + 12345) % 2147483648;
    return a / 2147483648;
  };
}

function curvePoint([p0, p1, p2, p3], t) {
  const u = 1 - t;
  const at = (k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k];
  const slope = (k) => 3 * u * u * (p1[k] - p0[k]) + 6 * u * t * (p2[k] - p1[k]) + 3 * t * t * (p3[k] - p2[k]);
  return { x: at(0), y: at(1), dx: slope(0) };
}

function DeliveryMap({ seed, status, pickedUpAt, eta, businessName, zoneName, compact }) {
  useTick(15000);
  const phone = typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches;
  const W = 640, H = phone ? (compact ? 300 : 400) : (compact ? 220 : 280);
  const map = useMemo(() => {
    const rand = seededRandom(seed);
    const blocks = [];
    for (let x = 8; x < W; x += 58 + Math.round(rand() * 22)) {
      for (let y = 8; y < H; y += 46 + Math.round(rand() * 18)) {
        const w = 40 + rand() * 20, h = 30 + rand() * 14;
        blocks.push({ x, y, w, h, park: rand() < 0.12 });
      }
    }
    const riverY = H * (0.25 + rand() * 0.5);
    const river = `M -20 ${riverY} C ${W * 0.3} ${riverY - 70}, ${W * 0.6} ${riverY + 80}, ${W + 20} ${riverY - 10}`;
    const shop = [70 + rand() * 70, 50 + rand() * (H - 100)];
    const home = [W - 70 - rand() * 70, 50 + rand() * (H - 100)];
    const curve = [shop, [shop[0] + 170, shop[1] + (rand() - 0.5) * 220], [home[0] - 170, home[1] + (rand() - 0.5) * 220], home];
    const d = `M ${curve[0][0]} ${curve[0][1]} C ${curve[1][0]} ${curve[1][1]}, ${curve[2][0]} ${curve[2][1]}, ${curve[3][0]} ${curve[3][1]}`;
    return { blocks, river, riverY, curve, d, shop, home };
  }, [seed, H]);

  let t = null, label;
  if (status === 'Placed') label = 'Finding a rider…';
  else if (status === 'Assigned') { t = 0; label = `Rider is heading to ${businessName}`; }
  else if (status === 'Picked Up') {
    t = rideProgress(pickedUpAt, eta);
    const minutes = eta ? Math.round((new Date(eta).getTime() - Date.now()) / 60000) : null;
    label = compact || minutes === null ? 'On the way to the customer' : minutes > 1 ? `Arriving in about ${minutes} min` : 'Arriving any minute';
  } else if (status === 'Delivered') { t = 1; label = 'Delivered ✓'; }
  const rider = t !== null ? curvePoint(map.curve, t) : null;

  return (
    <div className={`map ${compact ? 'map-compact' : ''}`} style={{ aspectRatio: `${W} / ${H}` }}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" role="img" aria-label={`Map: ${label}`}>
        <rect width={W} height={H} className="map-ground" />
        {map.blocks.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx="6" className={b.park ? 'map-park' : 'map-block'} />)}
        <path d={map.river} className="map-river" />
        <text x="16" y={map.riverY - 18} className="map-river-name">Nile</text>
        <path d={map.d} className="map-road" />
        <path d={map.d} className="map-route-left" />
        {t !== null && <path d={map.d} pathLength="1" className="map-route-done" style={{ strokeDasharray: `${t} 1` }} />}
        {status === 'Placed' && <circle cx={map.shop[0]} cy={map.shop[1]} r="20" className="map-radar" />}
      </svg>
      <img className="map-pin" style={{ left: `${(map.shop[0] / W) * 100}%`, top: `${(map.shop[1] / H) * 100}%` }} src="/food/convenience_store.png" alt={businessName} />
      <img className="map-pin" style={{ left: `${(map.home[0] / W) * 100}%`, top: `${(map.home[1] / H) * 100}%` }} src="/food/house.png" alt="Home" />
      {rider && (
        <img className={`map-rider ${status === 'Assigned' ? 'waiting' : ''}`} src="/food/motor_scooter.png" alt="Rider"
          style={{ left: `${(rider.x / W) * 100}%`, top: `${(rider.y / H) * 100}%`, '--flip': rider.dx > 0 ? -1 : 1 }} />
      )}
      <span className="map-chip"><span className="dot" />{label}</span>
      {zoneName && <span className="map-zone">{zoneName}</span>}
    </div>
  );
}

function Tracker({ status, pickedUpAt, eta }) {
  useTick();
  if (status === 'Cancelled') return <div className="tracker cancelled"><Badge status="Cancelled" /></div>;
  const at = steps.indexOf(status);

  const ride = status === 'Picked Up' ? rideProgress(pickedUpAt, eta) : null;

  return (
    <div className="tracker">
      {steps.map((s, i) => (
        <div key={s} className={`step ${i <= at ? 'done' : ''} ${i === at && s !== 'Delivered' ? 'now' : ''} ${ride !== null && i === 3 ? 'riding' : ''}`}>
          {ride !== null && i === 3 && (
            <span className="ride-fill" style={{ width: `${ride * 100}%` }}>
              <img className="scooter" src="/food/motor_scooter.png" alt="Rider on the way" />
            </span>
          )}
          <span className="step-dot" />
          <span className="step-label">{s}</span>
        </div>
      ))}
    </div>
  );
}

function OrderDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, reload] = useData(`/api/customer/orders/${id}`);
  useAutoRefresh(reload, 15000);
  const [addresses] = useData('/api/customer/addresses');
  const [cancelling, setCancelling] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [rating, setRating] = useState(null);
  const act = useAction();
  if (!data) return <Loading />;
  if (!data.order) return <Empty>{data.message}</Empty>;
  const o = data.order;
  const canCancel = data.parts.every((p) => p.status === 'Placed' || p.status === 'Assigned') && o.status !== 'Cancelled';

  return (
    <>
      <PageHead title={`Order #${o.order_id}`} subtitle={`${dayTime(o.order_date)} · ${o.zone_name} · ${o.payment_method}`}>
        <Badge status={o.status} />
        {canCancel && <Button kind="danger-ghost" onClick={() => setCancelling(true)}>Cancel order</Button>}
        <Button kind="ghost" onClick={() => setReordering(true)}>Order again</Button>
      </PageHead>
      <div className="stack">
        {data.parts.map((p) => (
          <Card key={p.suborder_id} title={p.business_name} action={<strong>{money(Number(p.total_price) + Number(p.delivery_fee))}</strong>}>
            {['Placed', 'Assigned', 'Picked Up'].includes(p.status) && (
              <DeliveryMap seed={p.suborder_id} status={p.status} pickedUpAt={p.picked_up_at} eta={p.estimated_arrival} businessName={p.business_name} zoneName={o.zone_name} />
            )}
            <Tracker status={p.status} pickedUpAt={p.picked_up_at} eta={p.estimated_arrival} />
            <div className="part-info">
              <span>🛵 {p.rider_name ?? 'Finding a rider…'}</span>
              {p.estimated_arrival && <span className="eta">Arrives around <strong>{clock(p.estimated_arrival)}</strong></span>}
              {p.delivered_at && <span>Delivered at {clock(p.delivered_at)}</span>}
              <span className="muted">products {money(p.total_price)} + delivery {money(p.delivery_fee)}</span>
            </div>
            {p.status === 'Delivered' && (
              <div className="row-actions left">
                {p.has_feedback ? <span className="muted small">✓ Feedback sent</span> : <Button small kind="ghost" onClick={() => setRating({ part: p, kind: 'feedback' })}>Rate the business</Button>}
                {p.rider_rating ? <span className="muted small">✓ Rider rated <Stars value={p.rider_rating} /></span> : <Button small kind="ghost" onClick={() => setRating({ part: p, kind: 'rider' })}>Rate the rider</Button>}
              </div>
            )}
          </Card>
        ))}
        <Card>
          <div className="breakdown">
            <div><span>Discount</span><span>− {money(o.discount_amount)}</span></div>
            {Number(o.refunded_amount) > 0 && <div><span>Refunded to wallet</span><span>{money(o.refunded_amount)}</span></div>}
            <div className="total"><span>Total</span><span>{money(o.total_amount)}</span></div>
          </div>
        </Card>
      </div>

      {cancelling && (
        <Confirm title="Cancel this order?" danger confirmLabel="Yes, cancel it" onClose={() => setCancelling(false)}
          text={o.payment_method === 'Cash' ? 'Nothing was charged, so there is nothing to refund.' : `${money(data.refund_if_cancelled)} will go back to your wallet.`}
          onConfirm={() => act(`/api/customer/orders/${o.order_id}/cancel`, {}, reload)} />
      )}
      {reordering && (
        <Modal title="Order again" onClose={() => setReordering(false)}>
          <p className="muted">We will make a new cart with the same products. Choose where to deliver (same zone as before).</p>
          <div className="list">
            {addresses?.map((a) => (
              <div className="list-row" key={a.address_id}>
                <div><strong>{a.description}</strong><span className="muted small">{a.zone_name}</span></div>
                <Button small onClick={() => act(`/api/customer/orders/${o.order_id}/reorder`, { address_id: a.address_id }, () => { cartChanged(); navigate('/shop/cart'); })}>Deliver here</Button>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {rating && <RateForm {...rating} onClose={() => setRating(null)} onDone={reload} />}
    </>
  );
}

function RateForm({ part, kind, onClose, onDone }) {
  const [stars, setStars] = useState(0);
  const [form, set] = useForm({ headline: '', description: '' });
  const act = useAction();
  const submit = (e) => {
    e.preventDefault();
    const path = kind === 'feedback' ? `/api/customer/suborders/${part.suborder_id}/feedback` : `/api/customer/suborders/${part.suborder_id}/rate-rider`;
    act(path, { ...form, rating: stars }, () => { onDone(); onClose(); });
  };
  return (
    <Modal title={kind === 'feedback' ? `How was ${part.business_name}?` : `How was ${part.rider_name}?`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="star-picker">{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} className={n <= stars ? 'on' : ''} onClick={() => setStars(n)}>★</button>)}</div>
        {kind === 'feedback' && <>
          <Field label="Headline"><input value={form.headline} onChange={set('headline')} maxLength={100} placeholder="Hot and on time" required /></Field>
          <Field label="Tell us more" hint="Optional"><textarea rows={3} value={form.description} onChange={set('description')} maxLength={500} /></Field>
        </>}
        <div className="modal-actions"><Button kind="ghost" type="button" onClick={onClose}>Cancel</Button><Button type="submit">Send</Button></div>
      </form>
    </Modal>
  );
}

function Account() {
  const [profile, reloadProfile] = useData('/api/customer/profile');
  const [addresses, reloadAddresses] = useData('/api/customer/addresses');
  const [cards, reloadCards] = useData('/api/customer/cards');
  const [vouchers] = useData('/api/customer/vouchers');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [card, setCard, resetCard] = useForm({ card_no: '', card_holder_name: '', expiration_date: '' });
  const act = useAction();
  const reload = () => { reloadProfile(); reloadAddresses(); };

  return (
    <>
      <PageHead title={profile?.customer_name ?? 'Account'} subtitle={profile && <>Wallet <strong>{money(profile.wallet_balance)}</strong> · <Badge status={profile.account_status} /></>} />
      <div className="grid-2">
        <Card title="Delivery addresses" action={<Button small onClick={() => setEditing({})}>+ Add</Button>}>
          {addresses?.length === 0 ? <Empty icon="📍">Add an address to start ordering.</Empty> : (
            <div className="list">
              {addresses?.map((a) => (
                <div className={`list-row ${a.is_active ? 'active-row' : ''}`} key={a.address_id}>
                  <div><strong>{a.description}</strong><span className="muted small">{a.zone_name}{a.is_active ? ' · active' : ''}</span></div>
                  <div className="row-actions">
                    {!a.is_active && <Button small kind="ghost" onClick={() => act(`/api/customer/addresses/${a.address_id}/activate`, {}, reload)}>Use this</Button>}
                    <button className="icon-btn" title="Edit" onClick={() => setEditing(a)}>✎</button>
                    {!a.is_active && <button className="icon-btn" title="Delete" onClick={() => setDeleting(a)}>🗑</button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Payment cards">
          <div className="card-list">
            {cards?.map((c) => (
              <div className="bank-card" key={c.card_id}>
                <span className="muted small">{c.card_holder_name}</span>
                <strong>•••• •••• •••• {c.last_four_digits}</strong>
                <span className="small">expires {day(c.expiration_date)}</span>
              </div>
            ))}
          </div>
          <form className="stack top" onSubmit={(e) => { e.preventDefault(); act('/api/customer/cards', card, () => { reloadCards(); resetCard({ card_no: '', card_holder_name: '', expiration_date: '' }); }); }}>
            <Field label="Card number"><input value={card.card_no} onChange={setCard('card_no')} maxLength={16} inputMode="numeric" placeholder="16 digits" required /></Field>
            <div className="grid-2">
              <Field label="Name on card"><input value={card.card_holder_name} onChange={setCard('card_holder_name')} required /></Field>
              <Field label="Expiry date"><input type="date" min={today()} value={card.expiration_date} onChange={setCard('expiration_date')} required /></Field>
            </div>
            <Button type="submit" kind="ghost">Save card</Button>
          </form>
        </Card>
      </div>

      <Card title="My vouchers" className="top">
        {vouchers?.length === 0 ? <Empty icon="🎟">No vouchers right now.</Empty> : (
          <div className="voucher-list">
            {vouchers?.map((v) => (
              <div className="voucher" key={v.voucher_id}>
                <strong>{v.is_percentage ? `${Number(v.amount)}%` : money(v.amount)} off</strong>
                <code className="code">{v.promo_code}</code>
                <span className="muted small">until {day(v.expiry_date)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {editing && <AddressForm address={editing} onClose={() => setEditing(null)} onDone={reload} />}
      {deleting && (
        <Confirm title="Delete this address?" danger confirmLabel="Delete" text={deleting.description} onClose={() => setDeleting(null)}
          onConfirm={() => act(`/api/customer/addresses/${deleting.address_id}/delete`, {}, reload)} />
      )}
    </>
  );
}

function AddressForm({ address, onClose, onDone }) {
  const [form, set] = useForm({ description: address.description || '', zone_id: address.zone_id || '' });
  const act = useAction();
  const path = address.address_id ? `/api/customer/addresses/${address.address_id}/update` : '/api/customer/addresses';
  return (
    <Modal title={address.address_id ? 'Edit address' : 'New address'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); act(path, form, () => { onDone(); onClose(); }); }}>
        <Field label="Address"><input value={form.description} onChange={set('description')} placeholder="12 Street 9, Apartment 4" maxLength={150} required autoFocus /></Field>
        <Field label="Zone"><ZoneSelect value={form.zone_id} onChange={set('zone_id')} /></Field>
        {!address.address_id && <p className="muted small">A new address becomes your active address.</p>}
        <div className="modal-actions"><Button kind="ghost" type="button" onClick={onClose}>Cancel</Button><Button type="submit">Save address</Button></div>
      </form>
    </Modal>
  );
}

export default function App() {
  const [me, setMe] = useState(null);
  const refresh = useCallback(() => api('/api/me').then(setMe), []);
  const logout = useCallback(async () => { await api('/api/logout', {}); setMe({ loggedIn: false }); }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const onLoggedOut = () => setMe({ loggedIn: false });
    window.addEventListener('tayar:logged-out', onLoggedOut);
    return () => window.removeEventListener('tayar:logged-out', onLoggedOut);
  }, []);
  const auth = useMemo(() => ({ me, refresh, logout }), [me, refresh, logout]);

  if (!me) return <div className="splash"><Logo /></div>;
  return (
    <AuthContext.Provider value={auth}>
      <ToastProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Login />} />
            <Route path="/register" element={<Register />} />

            <Route path="/admin" element={<Only role="admin"><AdminOverview /></Only>} />
            <Route path="/admin/businesses" element={<Only role="admin"><AdminBusinesses /></Only>} />
            <Route path="/admin/people" element={<Only role="admin"><AdminPeople /></Only>} />
            <Route path="/admin/vouchers" element={<Only role="admin"><AdminVouchers /></Only>} />
            <Route path="/admin/zones" element={<Only role="admin"><AdminZones /></Only>} />
            <Route path="/admin/reports" element={<Only role="admin"><AdminReports /></Only>} />

            <Route path="/partner" element={<Only role="partner"><PartnerBusiness /></Only>} />
            <Route path="/partner/orders" element={<Only role="partner"><PartnerOrders /></Only>} />
            <Route path="/partner/products" element={<Only role="partner"><PartnerProducts /></Only>} />
            <Route path="/partner/performance" element={<Only role="partner"><PartnerPerformance /></Only>} />

            <Route path="/rider" element={<Only role="rider"><RiderHome /></Only>} />
            <Route path="/rider/performance" element={<Only role="rider"><RiderPerformance /></Only>} />

            <Route path="/shop" element={<Only role="customer"><Explore /></Only>} />
            <Route path="/shop/search" element={<Only role="customer"><Explore searchMode /></Only>} />
            <Route path="/shop/business/:id" element={<Only role="customer"><BusinessPage /></Only>} />
            <Route path="/shop/cart" element={<Only role="customer"><Cart /></Only>} />
            <Route path="/shop/orders" element={<Only role="customer"><Orders /></Only>} />
            <Route path="/shop/orders/:id" element={<Only role="customer"><OrderDetails /></Only>} />
            <Route path="/shop/account" element={<Only role="customer"><Account /></Only>} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </AuthContext.Provider>
  );
}
