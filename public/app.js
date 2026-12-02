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

  async book() {
    const sel = $('#sel-service');
    try {
      const services = await api('/api/services');
      sel.innerHTML = `<option value="">Choose a service…</option>` +
        services.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    } catch (e) { sel.innerHTML = `<option value="">${esc(e.message)}</option>`; }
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
      return `<div class="card row"><div><strong>${esc(d)} · ${esc(t1)}–${esc(t2)}</strong>
        <div class="tiny muted">${name ? esc(name) + ' · ' : ''}${esc(STATUS[b.status] ?? 'Status ' + b.status)}${b.checkout == 1 ? ' · Checked out' : ''}</div></div>
        ${canCancel ? `<button class="danger" data-cancel="${esc(b._id)}">Cancel</button>` : ''}</div>`;
    }).join('');
  } catch (e) { fail(el, e); }
}

async function renderHistory() {
  const el = $('#history');
  loading(el);
  try {
    const list = await api(`/api/history?type=${$('#history-type .active').dataset.type}`);
    // Item shape is undocumented: show the most likely human-readable fields.
    el.innerHTML = list.length ? list.map((h) => `<div class="card row"><span>${esc(h.title || h.name || h.description || h.type || 'Entry')}</span>
      <span class="muted tiny">${esc(h.date || h.created_at || h.date_start || '')}</span></div>`).join('') : empty('No history yet.');
  } catch (e) { fail(el, e); }
}

// ---------- booking flow ----------
$('#sel-service').addEventListener('change', async (e) => {
  const id = e.target.value, pSel = $('#sel-prestation');
  $('#slots').innerHTML = ''; $('#prestation-info').textContent = ''; $('#sel-date').disabled = true;
  $('#policies-box').hidden = true;
  if (!id) { pSel.disabled = true; return; }
  pSel.disabled = true; pSel.innerHTML = '<option>Loading…</option>';
  try {
    state.prestations = await api(`/api/prestations?service_id=${id}`);
    pSel.innerHTML = `<option value="">Choose an activity…</option>` +
      state.prestations.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
    pSel.disabled = !state.prestations.length;
    if (!state.prestations.length) pSel.innerHTML = '<option>No activities</option>';
  } catch (err) { pSel.innerHTML = `<option>${esc(err.message)}</option>`; }

  api(`/api/policies?service_id=${id}`).then((docs) => {
    if (!docs.length) return;
    $('#policies').innerHTML = docs.map((d) => `<div class="card"><strong>${esc(d.name)}</strong>
      <div class="muted">${esc(strip(d.description))}</div>
      ${d.file ? `<a href="${esc(asset(d.file))}" target="_blank" rel="noopener">Open document</a>` : ''}</div>`).join('');
    $('#policies-box').hidden = false;
  }).catch(() => {});
});

$('#sel-prestation').addEventListener('change', (e) => {
  const p = state.prestations.find((x) => String(x.id) === e.target.value);
  const dateIn = $('#sel-date');
  $('#slots').innerHTML = '';
  if (!p) { dateIn.disabled = true; $('#prestation-info').textContent = ''; return; }
  const days = (p.availabledays || []).map(Number);
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  $('#prestation-info').textContent = [
    p.duration && `${p.duration} min`,
    p.capacity && `capacity ${p.capacity}`,
    p.max_week && `max ${p.max_week}/week`,
    p.cancel_time && `cancel ≥ ${p.cancel_time} min before`,
    days.length && `open ${days.map((d) => dayNames[d % 7]).join(', ')}`,
  ].filter(Boolean).join(' · ');
  dateIn.min = todayISO();
  if (p.date_limit) dateIn.max = p.date_limit; else dateIn.removeAttribute('max');
  dateIn.disabled = false;
  if (!dateIn.value || dateIn.value < dateIn.min) dateIn.value = dateIn.min;
  loadSlots();
});
$('#sel-date').addEventListener('change', loadSlots);

async function loadSlots() {
  const pid = $('#sel-prestation').value, date = $('#sel-date').value, el = $('#slots');
  if (!pid || !date) return;
  const p = state.prestations.find((x) => String(x.id) === pid);
  const dow = new Date(date + 'T12:00:00').getDay();
  const days = (p?.availabledays || []).map((d) => Number(d) % 7);
  if (days.length && !days.includes(dow)) return (el.innerHTML = empty('Closed that day — pick another date.'));
  loading(el);
  try {
    const slots = await api(`/api/slots?prestation_id=${pid}&date=${date}`);
    el.innerHTML = slots.length ? slots.map((s) => `<button data-slot="${esc(s.id)}">${esc(s.time_start)}–${esc(s.time_end)}</button>`).join('')
      : empty('No slots available.');
  } catch (e) { fail(el, e); }
}

$('#slots').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-slot]');
  if (!btn) return;
  const date = $('#sel-date').value;
  if (!confirm(`Book ${btn.textContent} on ${date}?`)) return;
  btn.disabled = true;
  try {
    const r = await api('/api/book', { method: 'POST', body: { prestation_id: $('#sel-prestation').value, timeslote_id: btn.dataset.slot, date } });
    // The API returns 200 even on failure: check `success`.
    if (r.success) { toast(r.message || 'Booked!'); state.loaded.delete('home'); }
    else { toast(r.message || 'Booking failed.', true); btn.disabled = false; }
  } catch (err) { toast(err.message, true); btn.disabled = false; }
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
