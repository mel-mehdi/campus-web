'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CAMPUSES = { 1: 'Rabat', 2: 'Ben Guerir', 3: 'Casablanca' };
const state = { user: null, assetBase: '', loaded: new Set(), prestations: [] };

// ---------- api ----------
async function api(path, { method = 'GET', body } = {}) {
  const opts = { method, headers: { 'x-requested-with': 'campus-web' } };
  if (body) { opts.headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/login') { showLogin(); throw new Error('Session expired — please sign in again.'); }
  if (res.status === 429) throw new Error('Too many requests — wait a bit and retry.');
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}

function toast(msg, isErr = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (isErr ? ' err' : ''); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 4000);
}
const empty = (msg) => `<p class="muted">${esc(msg)}</p>`;
const loading = (el) => (el.innerHTML = empty('Loading…'));
const fail = (el, e) => (el.innerHTML = `<p class="error">${esc(e.message)}</p>`);
const asset = (p) => (!p ? '' : /^https?:/.test(p) ? p : `${state.assetBase}/${String(p).replace(/^\/+/, '')}`);
const img = (p) => (p ? `<img src="${esc(asset(p))}" alt="" loading="lazy" onerror="this.remove()">` : '');
const strip = (html) => { const d = document.createElement('div'); d.innerHTML = html || ''; return d.textContent; };
const todayISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

// ---------- views ----------
function showLogin() {
  state.user = null; state.loaded.clear();
  $('#app-view').hidden = true; $('#login-view').hidden = false;
}
function showApp() {
  $('#login-view').hidden = true; $('#app-view').hidden = false;
  switchTab('home');
}
function switchTab(name) {
  $$('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $$('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== name));
  if (!state.loaded.has(name) || name === 'home' || name === 'bookings') { state.loaded.add(name); loaders[name]?.(); }
}

const loaders = {
  async home() {
    $('#hello').textContent = `Hello, ${state.user?.name?.split(' ')[0] || 'there'}`;
    const stats = $('#stats');
    try {
      const p = await api('/api/points');
      stats.innerHTML = [
        ['Points', p.points ?? '—'],
        ['Rank', p.rank ?? '—'],
        ['Raffle', p.tombola ? 'Eligible' : `${p.tombola_points ?? '?'} pts needed`],
        ['Campus', CAMPUSES[state.user?.campus_id] || '—'],
      ].map(([k, v]) => `<div class="card stat"><div class="v">${esc(v)}</div><div class="k">${esc(k)}</div></div>`).join('');
    } catch (e) { fail(stats, e); }
    renderBookings($('#home-today'), 'today', false);
  },

  bookings() {
    renderBookings($('#bookings'), $('#period .active').dataset.period, true);
    renderHistory();
  },

  async news() {
    const ev = $('#events'), ar = $('#articles');
    loading(ev); loading(ar);
    api('/api/events').then((list) => {
      ev.innerHTML = list.length ? list.map((e) => `<article class="card">${img(e.image)}<h4>${esc(e.title)}</h4>
        ${e.date_start || e.date ? `<div class="tiny muted">${esc(e.date_start || e.date)}${e.location ? ' · ' + esc(e.location) : ''}</div>` : ''}
        <p class="clamp">${esc(strip(e.summery || e.description))}</p></article>`).join('') : empty('No events.');
    }).catch((e) => fail(ev, e));
    api('/api/articles').then((list) => {
      ar.innerHTML = list.length ? list.map((a) => `<article class="card">${img(a.image)}<h4>${esc(a.title)}</h4>
        <p class="clamp">${esc(strip(a.description))}</p></article>`).join('') : empty('No news.');
    }).catch((e) => fail(ar, e));
  },

  async campus() {
    const c = $('#campuses'), s = $('#schools'), h = $('#holidays');
    loading(c); loading(s); loading(h);
    api('/api/campuses').then((list) => {
      c.innerHTML = list.map((x) => `<article class="card" style="border-top:4px solid ${/^#[0-9a-f]{3,8}$/i.test(x.color) ? x.color : 'var(--line)'}">
        ${img(x.image)}<h4>${esc(x.name)}</h4><p class="clamp muted">${esc(strip(x.description))}</p></article>`).join('') || empty('None.');
    }).catch((e) => fail(c, e));
    api('/api/schools').then((list) => {
      s.innerHTML = list.map((x) => `<article class="card">${img(x.logo)}<h4>${esc(x.name)}</h4>
        <p class="clamp muted">${esc(strip(x.description))}</p></article>`).join('') || empty('None.');
    }).catch((e) => fail(s, e));
    api('/api/holidays').then((list) => {
      const sorted = [...list].sort((a, b) => String(a.date).localeCompare(String(b.date)));
      h.innerHTML = sorted.map((x) => `<div class="card row"><span>${esc(x.description)}</span>
        <span class="row" style="gap:.5rem"><span class="muted">${esc(x.date || '')}</span>
        ${x.isOff === '1' ? '<span class="badge off">Day off</span>' : '<span class="badge">Open</span>'}</span></div>`).join('') || empty('None.');
    }).catch((e) => fail(h, e));
  },

  async profile() {
    const f = $('#profile-form');
    try {
      const { user } = await api('/api/me');
      state.user = user;
      f.name.value = user.name || '';
      f.campus_id.value = String(user.campus_id || '');
      $('#profile-readonly').innerHTML = [['Email', user.email], ['Type', user.type], ['Student ID', user.matricule], ['Balance', user.solde]]
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    } catch (e) { $('#profile-msg').textContent = e.message; }
  },
};

// ---------- bookings ----------
const STATUS = { 0: 'Booked', 3: 'Cancelled' };
const qrCache = new Map();

async function loadBookingQrs(el) {
  for (const box of $$('[data-qr]', el)) {
    const code = box.dataset.qr;
    if (!code) continue;
    try {
      let dataUrl = qrCache.get(code);
      if (!dataUrl) {
        const r = await api('/api/qr', { method: 'POST', body: { code } });
        dataUrl = `data:image/png;base64,${r.png}`;
        qrCache.set(code, dataUrl);
      }
      box.innerHTML = `<img src="${dataUrl}" alt="Reservation QR code" width="220" height="220">`;
    } catch (e) {
      box.innerHTML = `<span class="error tiny">${esc(e.message)}</span>`;
    }
  }
}

async function renderBookings(el, period, allowCancel) {
  loading(el);
  try {
    const list = await api(`/api/bookings?period=${period}`);
    if (!list.length) return (el.innerHTML = empty(period === 'today' ? 'Nothing booked today.' : `No ${period} bookings.`));
    el.innerHTML = list.map((b) => {
      const [d, t1] = String(b.date_start || '').split(' ');
      const t2 = String(b.date_end || '').split(' ')[1] || '';
      const name = state.prestations.find((p) => p.id === b.hall_id)?.name;
      const canCancel = allowCancel && b.Cancancel == 1 && b.status == 0 && period !== 'past';
      const showQr = b.status == 0 && typeof b.code_qr === 'string' && b.code_qr.trim();
      return `<div class="card booking-card"><div class="row"><div><strong>${esc(d)} · ${esc(t1)}–${esc(t2)}</strong>
        <div class="tiny muted">${name ? esc(name) + ' · ' : ''}${esc(STATUS[b.status] ?? 'Status ' + b.status)}${b.checkout == 1 ? ' · Checked out' : ''}</div></div>
        ${canCancel ? `<button class="danger" data-cancel="${esc(b._id)}">Cancel</button>` : ''}</div>
        ${showQr ? `<div class="booking-qr"><div class="tiny muted">Reservation QR</div><div data-qr="${esc(b.code_qr)}"><span class="muted tiny">Generating…</span></div></div>` : ''}</div>`;
    }).join('');
    loadBookingQrs(el);
  } catch (e) { fail(el, e); }
}

const HISTORY_OMIT = new Set(['user_id', 'code_qr']);

async function renderHistory() {
  const el = $('#history');
  loading(el);
  try {
    const list = await api(`/api/history?type=${$('#history-type .active').dataset.type}`);
    // Item shape is undocumented: headline the likely human-readable fields, keep the rest one click away.
    el.innerHTML = list.length ? list.map((h, i) => {
      const fields = Object.entries(h).filter(([k, v]) => !HISTORY_OMIT.has(k) && v !== null && v !== undefined && v !== '');
      return `<div class="card"><div class="row"><span>${esc(h.title || h.name || h.description || h.type || h.action || `Entry ${i + 1}`)}</span>
        <span class="muted tiny">${esc(h.date || h.created_at || h.date_start || '')}</span></div>
        ${fields.length ? `<details><summary class="tiny">Details</summary><dl class="kv">${fields.map(([k, v]) =>
          `<dt>${esc(k)}</dt><dd>${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</dd>`).join('')}</dl></details>` : ''}</div>`;
    }).join('') : empty('No history yet.');
  } catch (e) { fail(el, e); }
}

// ---------- booking flow ----------
// Step 1 service → step 2 activity → step 3 day + time. Cards show the API image when there is one,
// otherwise a coloured tile with the initial (the <img> removes itself on error and reveals it).
const book = { services: [], service: null, prestation: null, date: '', slot: null };
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const RECENT_KEY = 'campus-recent';

const picOf = (x) => x?.image || x?.logo || x?.icon || x?.photo || x?.picture || '';
const hueOf = (s) => [...String(s || '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 17);
const cover = (x, cls = 'cover') => `<div class="${cls}" style="--h:${hueOf(x?.name)}">
  <span class="initial">${esc(String(x?.name || '?').trim().charAt(0).toUpperCase())}</span>${img(picOf(x))}</div>`;
const openDays = (p) => (p?.availabledays || []).map((d) => Number(d) % 7);
const isOpen = (p, iso) => { const d = openDays(p); return !d.length || d.includes(new Date(iso + 'T12:00:00').getDay()); };
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const hm = (t) => String(t || '').slice(0, 5);
const nowHM = () => new Date().toTimeString().slice(0, 5);
const prettyDate = (iso) => { const d = new Date(iso + 'T12:00:00'); return `${DAY[d.getDay()]} ${d.getDate()} ${MONTH[d.getMonth()]}`; };
const facts = (p) => [
  p.duration && `⏱ ${p.duration} min`,
  p.capacity && `👥 ${p.capacity} places`,
  p.max_week && `${p.max_week}/week max`,
  p.cancel_time && `cancel ≥ ${p.cancel_time} min before`,
].filter(Boolean);

function goStep(step) {
  if (step === 'activity' && !book.service) step = 'service';
  if (step === 'time' && !book.prestation) step = book.service ? 'activity' : 'service';
  const order = ['service', 'activity', 'time'];
  $$('#stepper li').forEach((li) => {
    const i = order.indexOf(li.dataset.step), cur = order.indexOf(step);
    li.classList.toggle('done', i < cur); li.classList.toggle('current', i === cur);
    li.querySelector('button').disabled = i > cur;
  });
  $$('[data-step-panel]').forEach((p) => (p.hidden = p.dataset.stepPanel !== step));
  if (step === 'service') renderRecent();
}
$('#stepper').addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) goStep(b.dataset.go); });

loaders.book = async function () {
  const el = $('#services');
  goStep('service');
  el.innerHTML = '<div class="skeleton"></div>'.repeat(4);
  try {
    book.services = await api('/api/services');
    el.innerHTML = book.services.length ? book.services.map((s) => `<button class="tile" data-service="${esc(s.id)}">
      ${cover(s)}<span class="tile-body"><strong>${esc(s.name)}</strong>
      ${s.description ? `<span class="tiny muted clamp2">${esc(strip(s.description))}</span>` : ''}</span></button>`).join('')
      : empty('No services available.');
  } catch (e) { fail(el, e); }
};

$('#services').addEventListener('click', (e) => {
  const b = e.target.closest('[data-service]');
  if (b) selectService(book.services.find((s) => String(s.id) === b.dataset.service));
});

async function selectService(service, thenPrestationId) {
  if (!service) return;
  book.service = service; book.prestation = null;
  $('#service-hero').innerHTML = `${cover(service, 'hero-cover')}<div><div class="tiny muted">Service</div><h3>${esc(service.name)}</h3></div>`;
  $('#policies-box').hidden = true;
  const el = $('#prestations');
  el.innerHTML = '<div class="skeleton"></div>'.repeat(3);
  goStep('activity');
  try {
    state.prestations = await api(`/api/prestations?service_id=${service.id}`);
    el.innerHTML = state.prestations.length ? state.prestations.map((p) => {
      const days = openDays(p);
      return `<button class="tile" data-prestation="${esc(p.id)}">${cover(p)}<span class="tile-body">
        <strong>${esc(p.name)}</strong>
        <span class="chips">${facts(p).slice(0, 2).map((f) => `<span class="chip">${esc(f)}</span>`).join('')}</span>
        ${days.length ? `<span class="weekdays">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<i class="${days.includes(d) ? 'on' : ''}">${DAY[d][0]}</i>`).join('')}</span>` : ''}
      </span></button>`;
    }).join('') : empty('No activities for this service.');
    if (thenPrestationId) selectPrestation(state.prestations.find((p) => String(p.id) === String(thenPrestationId)));
    else if (state.prestations.length === 1) selectPrestation(state.prestations[0]); // nothing to choose: skip ahead
  } catch (err) { fail(el, err); }

  api(`/api/policies?service_id=${service.id}`).then((docs) => {
    if (!docs.length) return;
    $('#policies').innerHTML = docs.map((d) => `<div class="card"><strong>${esc(d.name)}</strong>
      <div class="muted">${esc(strip(d.description))}</div>
      ${d.file ? `<a href="${esc(asset(d.file))}" target="_blank" rel="noopener">Open document</a>` : ''}</div>`).join('');
    $('#policies-box').hidden = false;
  }).catch(() => {});
}

$('#prestations').addEventListener('click', (e) => {
  const b = e.target.closest('[data-prestation]');
  if (b) selectPrestation(state.prestations.find((p) => String(p.id) === b.dataset.prestation));
});

function selectPrestation(p) {
  if (!p) return;
  book.prestation = p;
  $('#activity-hero').innerHTML = `${cover(p, 'hero-cover')}<div><div class="tiny muted">${esc(book.service.name)}</div>
    <h3>${esc(p.name)}</h3><div class="chips">${facts(p).map((f) => `<span class="chip">${esc(f)}</span>`).join('')}</div></div>`;
  const today = todayISO(), di = $('#sel-date');
  di.min = today;
  if (p.date_limit) di.max = String(p.date_limit).slice(0, 10); else di.removeAttribute('max');
  // Smart default: keep the chosen day if still valid, else jump to the first open day.
  const days = dateRange(p);
  const keep = book.date && book.date >= today && (!di.max || book.date <= di.max) && isOpen(p, book.date);
  book.date = keep ? book.date : (days.find((d) => isOpen(p, d)) || today);
  goStep('time');
  renderDates(); loadSlots();
}

function dateRange(p) {
  const today = todayISO(), max = p?.date_limit ? String(p.date_limit).slice(0, 10) : '';
  const out = [];
  for (let i = 0; i < 14; i++) { const d = addDays(today, i); if (max && d > max) break; out.push(d); }
  return out;
}

function renderDates() {
  const p = book.prestation, list = dateRange(p);
  if (!list.includes(book.date)) list.push(book.date);
  $('#dates').innerHTML = list.map((iso, i) => {
    const d = new Date(iso + 'T12:00:00'), open = isOpen(p, iso);
    const top = i === 0 && iso === todayISO() ? 'Today' : i === 1 && iso === addDays(todayISO(), 1) ? 'Tmrw' : DAY[d.getDay()];
    return `<button role="option" data-date="${iso}" class="${iso === book.date ? 'active' : ''}" ${open ? '' : 'disabled title="Closed"'}
      aria-selected="${iso === book.date}"><span class="tiny">${top}</span><strong>${d.getDate()}</strong><span class="tiny">${open ? MONTH[d.getMonth()] : 'closed'}</span></button>`;
  }).join('');
  $('#sel-date').value = book.date;
  $('#dates .active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

$('#dates').addEventListener('click', (e) => {
  const b = e.target.closest('[data-date]');
  if (!b || b.disabled) return;
  book.date = b.dataset.date; renderDates(); loadSlots();
});
$('#sel-date').addEventListener('change', (e) => {
  if (!e.target.value) return;
  book.date = e.target.value; renderDates(); loadSlots();
});

async function loadSlots() {
  const p = book.prestation, date = book.date, el = $('#slots');
  if (!p || !date) return;
  if (!isOpen(p, date)) {
    const next = dateRange(p).find((d) => d > date && isOpen(p, d));
    return (el.innerHTML = `<div class="empty-state">Closed on ${esc(prettyDate(date))}.
      ${next ? `<button class="primary" data-jump="${next}">Go to ${esc(prettyDate(next))}</button>` : ''}</div>`);
  }
  el.innerHTML = '<div class="skeleton slim"></div>'.repeat(6);
  try {
    const slots = await api(`/api/slots?prestation_id=${p.id}&date=${date}`);
    if (book.date !== date || book.prestation !== p) return; // user moved on while this was loading
    const now = date === todayISO() ? nowHM() : '';
    const groups = [['Morning', '🌅', (h) => h < 12], ['Afternoon', '☀️', (h) => h >= 12 && h < 17], ['Evening', '🌙', (h) => h >= 17]];
    const sorted = [...slots].sort((a, b) => hm(a.time_start).localeCompare(hm(b.time_start)));
    const free = sorted.filter((s) => !now || hm(s.time_start) > now);
    if (!free.length) {
      const next = dateRange(p).find((d) => d > date && isOpen(p, d));
      return (el.innerHTML = `<div class="empty-state">${slots.length ? 'All slots for this day have passed.' : 'No slots available this day.'}
        ${next ? `<button class="primary" data-jump="${next}">Try ${esc(prettyDate(next))}</button>` : ''}</div>`);
    }
    el.innerHTML = `<p class="tiny muted">${free.length} slot${free.length > 1 ? 's' : ''} on ${esc(prettyDate(date))} · earliest ${esc(hm(free[0].time_start))}</p>` +
      groups.map(([label, icon, test]) => {
        const g = sorted.filter((s) => test(Number(hm(s.time_start).slice(0, 2))));
        if (!g.length) return '';
        return `<div class="slot-group"><div class="slot-label">${icon} ${label}</div><div class="slot-grid">${g.map((s) => {
          const past = now && hm(s.time_start) <= now;
          return `<button data-slot="${esc(s.id)}" data-start="${esc(hm(s.time_start))}" data-end="${esc(hm(s.time_end))}"
            ${past ? 'disabled title="Already started"' : ''}>${esc(hm(s.time_start))}<span>${esc(hm(s.time_end))}</span></button>`;
        }).join('')}</div></div>`;
      }).join('');
  } catch (e) { fail(el, e); }
}

$('#slots').addEventListener('click', (e) => {
  const jump = e.target.closest('[data-jump]');
  if (jump) { book.date = jump.dataset.jump; renderDates(); loadSlots(); return; }
  const btn = e.target.closest('[data-slot]');
  if (!btn || btn.disabled) return;
  book.slot = btn;
  const p = book.prestation;
  $('#confirm-body').innerHTML = `${cover(p, 'sheet-cover')}
    <div class="tiny muted">${esc(book.service.name)}</div><h3>${esc(p.name)}</h3>
    <div class="summary">
      <div><span class="tiny muted">Day</span><strong>${esc(prettyDate(book.date))}</strong></div>
      <div><span class="tiny muted">Time</span><strong>${esc(btn.dataset.start)} – ${esc(btn.dataset.end)}</strong></div>
    </div>
    ${p.cancel_time ? `<p class="tiny muted">You can cancel up to ${esc(p.cancel_time)} min before the start.</p>` : ''}`;
  $('#confirm-dialog').returnValue = '';
  $('#confirm-dialog').showModal();
});

$('#confirm-dialog').addEventListener('close', async () => {
  const dlg = $('#confirm-dialog'), btn = book.slot;
  if (dlg.returnValue !== 'ok' || !btn) return;
  btn.disabled = true;
  try {
    const r = await api('/api/book', { method: 'POST', body: { prestation_id: book.prestation.id, timeslote_id: btn.dataset.slot, date: book.date } });
    // The API returns 200 even on failure: check `success`.
    if (!r.success) { toast(r.message || 'Booking failed.', true); btn.disabled = false; return; }
    btn.classList.add('booked'); btn.innerHTML = `✓ ${esc(btn.dataset.start)}<span>Booked</span>`;
    toast(r.message || `Booked ${prettyDate(book.date)} at ${btn.dataset.start}`);
    rememberRecent();
    state.loaded.delete('home');
  } catch (err) { toast(err.message, true); btn.disabled = false; }
});

// "Book again": the last 4 activities booked on this browser (localStorage, per viewer only).
function readRecent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } }
function rememberRecent() {
  const s = book.service, p = book.prestation;
  const entry = { sid: s.id, pid: p.id, name: p.name, service: s.name, image: picOf(p) || picOf(s) };
  const list = [entry, ...readRecent().filter((x) => String(x.pid) !== String(p.id))].slice(0, 4);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch {}
}
function renderRecent() {
  const list = readRecent().filter((r) => book.services.some((s) => String(s.id) === String(r.sid)));
  $('#recent-box').hidden = !list.length;
  $('#recent').innerHTML = list.map((r) => `<button class="recent-item" data-recent="${esc(r.pid)}" data-sid="${esc(r.sid)}">
    ${cover({ name: r.name, image: r.image }, 'mini-cover')}<span><strong>${esc(r.name)}</strong><span class="tiny muted">${esc(r.service)}</span></span></button>`).join('');
}
$('#recent').addEventListener('click', (e) => {
  const b = e.target.closest('[data-recent]');
  if (b) selectService(book.services.find((s) => String(s.id) === b.dataset.sid), b.dataset.recent);
});

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-cancel]');
  if (!btn || !confirm('Cancel this booking?')) return;
  btn.disabled = true;
  try {
    const r = await api('/api/cancel', { method: 'POST', body: { appointment_id: btn.dataset.cancel } });
    if (r.success === false) throw new Error(r.message || 'Could not cancel.');
    toast('Booking cancelled.');
    loaders.bookings();
  } catch (err) { toast(err.message, true); btn.disabled = false; }
});

// ---------- services ----------
// Browse every service: what it is, what can be booked there (with its rules) and its documents.
const svc = { list: [], current: null, prestations: [] };
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function showServiceList() {
  $('#svc-detail-view').hidden = true; $('#svc-list-view').hidden = false;
}

loaders.services = async function () {
  const el = $('#svc-list');
  showServiceList();
  el.innerHTML = '<div class="skeleton"></div>'.repeat(4);
  try {
    svc.list = await api('/api/services');
    $('#svc-count').textContent = `${svc.list.length} service${svc.list.length === 1 ? '' : 's'}`;
    el.innerHTML = svc.list.length ? svc.list.map((s) => `<button class="tile" data-svc="${esc(s.id)}">
      ${cover(s)}<span class="tile-body"><strong>${esc(s.name)}</strong>
      ${s.description ? `<span class="tiny muted clamp2">${esc(strip(s.description))}</span>` : ''}</span></button>`).join('')
      : empty('No services found.');
  } catch (e) { fail(el, e); }
};

async function openService(service) {
  if (!service) return;
  svc.current = service; svc.prestations = [];
  $('#svc-list-view').hidden = true; $('#svc-detail-view').hidden = false;
  $('#svc-hero').innerHTML = `${cover(service, 'hero-cover')}<div><div class="tiny muted">Service</div><h3>${esc(service.name)}</h3></div>`;
  $('#svc-about').innerHTML = service.description ? `<div class="card"><p class="muted" style="white-space:pre-line;margin:0">${esc(strip(service.description))}</p></div>` : '';
  const pe = $('#svc-prestations'), de = $('#svc-docs');
  loading(pe); loading(de);

  api(`/api/prestations?service_id=${service.id}`).then((list) => {
    if (svc.current !== service) return;
    svc.prestations = list;
    pe.innerHTML = list.length ? list.map((p) => {
      const days = openDays(p);
      const rules = [...facts(p), p.max_book && `${p.max_book}/day max`, p.date_limit && `open until ${String(p.date_limit).slice(0, 10)}`].filter(Boolean);
      return `<div class="card"><div class="row"><div style="display:grid;gap:.4rem"><strong>${esc(p.name)}</strong>
        <span class="chips">${rules.map((f) => `<span class="chip">${esc(f)}</span>`).join('')}</span>
        ${days.length ? `<span class="weekdays">${DAY_ORDER.map((d) => `<i class="${days.includes(d) ? 'on' : ''}">${DAY[d][0]}</i>`).join('')}</span>`
          : '<span class="tiny muted">Open every day</span>'}</div>
        <button class="primary" data-book-p="${esc(p.id)}">Book</button></div></div>`;
    }).join('') : empty('Nothing to book here.');
  }).catch((e) => fail(pe, e));

  api(`/api/policies?service_id=${service.id}`).then((docs) => {
    if (svc.current !== service) return;
    de.innerHTML = docs.length ? docs.map((d) => `<div class="card row"><div><strong>${esc(d.name)}</strong>
      ${d.description ? `<div class="tiny muted">${esc(strip(d.description))}</div>` : ''}</div>
      ${d.file ? `<a href="${esc(asset(d.file))}" target="_blank" rel="noopener">Open document</a>` : '<span class="badge">No file</span>'}</div>`).join('')
      : empty('No rules or documents for this service.');
  }).catch((e) => fail(de, e));
}

$('#svc-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-svc]');
  if (b) openService(svc.list.find((s) => String(s.id) === b.dataset.svc));
});
$('#svc-back').addEventListener('click', showServiceList);
$('#svc-prestations').addEventListener('click', (e) => {
  const b = e.target.closest('[data-book-p]');
  if (!b || !svc.current) return;
  switchTab('book');
  selectService(svc.current, b.dataset.bookP); // jumps straight to the date & time step
});

// ---------- admin ----------
// Lays out everything /api/me returns about the signed-in account. Own data only;
// the proxy still strips device tokens and other users, so nothing third-party appears here.
const CAMPUS_FIELDS = new Set(['campus_id']);
const prettyKey = (k) => k.replace(/_/g, ' ').replace(/\bid\b/i, 'ID').replace(/^./, (c) => c.toUpperCase());
function adminValue(k, v) {
  if (v && typeof v === 'object') return JSON.stringify(v);
  if (CAMPUS_FIELDS.has(k)) return `${v} · ${CAMPUSES[v] || 'Unknown'}`;
  return String(v);
}

loaders.admin = async function () {
  const role = $('#admin-role'), dl = $('#admin-profile'), tp = $('#admin-topics');
  role.innerHTML = ''; dl.innerHTML = empty('Loading…'); tp.innerHTML = '';
  try {
    const { user, topics } = await api('/api/me');
    state.user = user;
    const f = $('#admin-form');
    f.name.value = user.name || '';
    f.campus_id.value = String(user.campus_id || '');
    f.phone.value = user.phone || '';
    f.gender.value = ['m', 'f'].includes(user.gender) ? user.gender : '';
    role.innerHTML = [
      ['Type', user.type ?? '—'],
      ['Role ID', user.role_id ?? '—'],
      ['Campus', CAMPUSES[user.campus_id] || '—'],
      ['Balance', user.solde ?? '—'],
    ].map(([k, v]) => `<div class="card stat"><div class="v">${esc(v)}</div><div class="k">${esc(k)}</div></div>`).join('');
    const entries = Object.entries(user).filter(([, v]) => v !== null && v !== undefined && v !== '');
    dl.innerHTML = entries.length
      ? entries.map(([k, v]) => `<dt>${esc(prettyKey(k))}</dt><dd>${esc(adminValue(k, v))}</dd>`).join('')
      : empty('No fields returned.');
    tp.innerHTML = topics && topics.length
      ? topics.map((t) => `<span class="chip">${esc(t)}</span>`).join('')
      : empty('No topics.');
  } catch (e) { fail(dl, e); }
};

$('#admin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, msg = $('#admin-msg');
  // Send only changed fields, so we never push an empty phone/gender the user didn't touch.
  const body = {};
  if (f.name.value.trim() !== (state.user?.name || '')) body.name = f.name.value.trim();
  if (f.campus_id.value !== String(state.user?.campus_id || '')) body.campus_id = f.campus_id.value;
  if (f.phone.value.trim() !== (state.user?.phone || '')) body.phone = f.phone.value.trim();
  const curGender = ['m', 'f'].includes(state.user?.gender) ? state.user.gender : '';
  if (f.gender.value !== curGender && f.gender.value !== '') body.gender = f.gender.value;
  if (!Object.keys(body).length) { msg.textContent = 'No changes to save.'; return; }
  msg.textContent = 'Saving…';
  try {
    const r = await api('/api/profile', { method: 'POST', body });
    // The update log narrates per-field changes; show it rather than the coarse success flag.
    msg.textContent = (r.log && r.log.length ? r.log.join(', ') : r.message) || 'Saved.';
    state.loaded.delete('profile'); state.loaded.delete('home');
    loaders.admin(); // re-read to show what actually took (phone/gender are unconfirmed)
  } catch (ex) { msg.textContent = ex.message; }
});

// ---------- API explorer ----------
// One button per endpoint of UM6P-Campus-API.md, each mapped to this app's proxy route.
const P = {
  service: { name: 'service_id', label: 'service_id', placeholder: '1370' },
  prestation: { name: 'prestation_id', label: 'prestation_id', placeholder: '8' },
  date: { name: 'date', label: 'date', type: 'date' },
};
const ENDPOINTS = [
  { n: 1, method: 'POST', path: '/api/login', purpose: 'Log in, get token', action: 'login' },
  { n: 2, method: 'POST', path: '/api/mypoints', purpose: 'Points and rank', route: '/api/points' },
  { n: 3, method: 'GET', path: '/api/article/list', purpose: 'News articles', route: '/api/articles' },
  { n: 4, method: 'POST', path: '/api/event/list', purpose: 'Campus events', route: '/api/events' },
  { n: 5, method: 'GET', path: '/api/school/list', purpose: 'Schools', route: '/api/schools' },
  { n: 6, method: 'POST', path: '/api/service/list', purpose: 'Campus services', route: '/api/services' },
  { n: 7, method: 'POST', path: '/api/prestation/list', purpose: 'Offerings of a service', route: '/api/prestations', params: [P.service] },
  { n: 8, method: 'POST', path: '/api/service/process', purpose: 'Service policies / PDFs', route: '/api/policies', params: [P.service] },
  { n: 9, method: 'POST', path: '/api/service/users', purpose: 'Service staff',
    blocked: 'Not available: this endpoint exposes staff phone numbers and device tokens (Security finding 1).' },
  { n: 10, method: 'POST', path: '/api/holiday/list', purpose: 'Holidays', route: '/api/holidays' },
  { n: 11, method: 'POST', path: '/api/prestation/timeslotes/{prestation_id}', purpose: 'Available slots', route: '/api/slots', params: [P.prestation, P.date] },
  { n: 12, method: 'POST', path: '/api/appointment', purpose: 'Make a booking', route: '/api/book', post: true,
    confirm: 'Create this booking?', params: [P.prestation, { name: 'timeslote_id', label: 'timeslote_id', placeholder: '187422' }, P.date] },
  { n: 13, method: 'POST', path: '/api/appointment/list', purpose: 'List reservations', route: '/api/bookings',
    params: [{ name: 'period', label: 'period_filter', options: ['today', 'upcoming', 'past'] }] },
  { n: 14, method: 'POST', path: '/api/appointment/changestatus', purpose: 'Cancel a booking', route: '/api/cancel', post: true,
    confirm: 'Cancel this booking?', params: [{ name: 'appointment_id', label: 'appointment_id (_id)', placeholder: '24-character id' }] },
  { n: 15, method: 'POST', path: '/api/history/list', purpose: 'Activity history', route: '/api/history',
    params: [{ name: 'type', label: 'type', options: ['checkin', 'stand'] }] },
  { n: 16, method: 'POST', path: '/api/get_user', purpose: 'Current user profile', route: '/api/me' },
  { n: 17, method: 'POST', path: '/api/profile/update', purpose: 'Update profile fields', route: '/api/profile', post: true,
    confirm: 'Update your profile?', params: [{ name: 'name', label: 'name (optional)' },
      { name: 'campus_id', label: 'campus_id (optional)', options: ['', '1', '2', '3'] }] },
  { n: 18, method: 'GET', path: '/api/campus/list', purpose: 'Campuses', route: '/api/campuses' },
  { n: 19, method: 'GET', path: '/api/settings', purpose: 'App config (no auth)', route: '/api/settings' },
];

function paramField(p) {
  const input = p.options
    ? `<select name="${p.name}">${p.options.map((o) => `<option value="${esc(o)}">${esc(o || '—')}</option>`).join('')}</select>`
    : `<input name="${p.name}" type="${p.type || 'text'}" placeholder="${esc(p.placeholder || '')}"${p.type === 'date' ? ` value="${todayISO()}"` : ''}>`;
  return `<label>${esc(p.label)}${input}</label>`;
}

loaders.api = function () {
  $('#api-list').innerHTML = ENDPOINTS.map((ep) => `<form class="card api-card" data-ep="${ep.n}">
    <div class="api-head"><strong>${ep.n}.</strong><span class="method">${ep.method}</span><code>${esc(ep.path)}</code>
      <span class="muted tiny">${esc(ep.purpose)}</span></div>
    ${ep.params ? `<div class="api-params">${ep.params.map(paramField).join('')}</div>` : ''}
    ${ep.blocked ? `<p class="tiny muted">${esc(ep.blocked)}</p>` : ''}
    <div><button type="submit" class="${ep.post ? 'danger' : 'primary'}" ${ep.blocked ? 'disabled' : ''}>
      ${ep.action === 'login' ? 'Sign in again' : ep.post ? 'Send' : 'Run'}</button></div>
    <pre class="api-out" hidden></pre></form>`).join('');
};

$('#api-list').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, ep = ENDPOINTS.find((x) => String(x.n) === f.dataset.ep);
  if (!ep || ep.blocked) return;
  if (ep.action === 'login') { await api('/api/logout', { method: 'POST' }).catch(() => {}); showLogin(); return; }
  const values = Object.fromEntries((ep.params || []).map((p) => [p.name, f.elements[p.name].value.trim()]).filter(([, v]) => v !== ''));
  if (ep.confirm && !confirm(ep.confirm)) return;
  const out = $('.api-out', f), btn = $('button', f);
  out.hidden = false; out.textContent = 'Loading…'; btn.disabled = true;
  try {
    const data = ep.post
      ? await api(ep.route, { method: 'POST', body: values })
      : await api(ep.route + (Object.keys(values).length ? '?' + new URLSearchParams(values) : ''));
    out.textContent = JSON.stringify(data, null, 2);
    if (ep.post) state.loaded.clear(); // other tabs may now be stale
  } catch (err) { out.textContent = `Error: ${err.message}`; }
  finally { btn.disabled = false; }
});

// ---------- misc handlers ----------
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) switchTab(b.dataset.tab); });

for (const id of ['period', 'history-type']) {
  $('#' + id).addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $$(`#${id} button`).forEach((x) => x.classList.toggle('active', x === b));
    id === 'period' ? renderBookings($('#bookings'), b.dataset.period, true) : renderHistory();
  });
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, err = $('#login-error'), btn = f.querySelector('button');
  err.textContent = ''; btn.disabled = true;
  try {
    const r = await api('/api/login', { method: 'POST', body: { email: f.email.value.trim(), password: f.password.value } });
    f.password.value = '';
    state.user = r.user; showApp();
  } catch (ex) { err.textContent = ex.message; }
  finally { btn.disabled = false; }
});

$('#logout').addEventListener('click', async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); showLogin(); });

$('#profile-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, msg = $('#profile-msg');
  msg.textContent = 'Saving…';
  try {
    const r = await api('/api/profile', { method: 'POST', body: { name: f.name.value, campus_id: f.campus_id.value } });
    msg.textContent = (r.log && r.log.length ? r.log.join(', ') : r.message) || 'Saved.';
    loaders.profile();
  } catch (ex) { msg.textContent = ex.message; }
});

// ---------- boot ----------
(async function boot() {
  try { state.assetBase = (await api('/api/config')).assetBase; } catch {}
  try {
    const s = await api('/api/settings');
    if (s.maintenance == 1) { const b = $('#banner'); b.textContent = 'The Campus app is in maintenance — some features may not work.'; b.hidden = false; }
  } catch {}
  try { state.user = (await api('/api/me')).user; showApp(); }
  catch { showLogin(); }
})();
