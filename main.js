import './style.css';
import { configured } from './supabase.js';
import * as api from './api.js';

// ---------- Утилиты ----------
const $ = (s, r = document) => r.querySelector(s);
// Экранирование: данные из БД никогда не вставляются в HTML «как есть» (защита от XSS).
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// timestamptz приходит в UTC — показываем в локальном времени пользователя.
const fmt = (iso) => new Date(iso).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
const toLocalInput = (iso) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const options = (obj) => Object.entries(obj).map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');

function toast(msg, kind = 'ok') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast show ${kind}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.className = 'toast'), 4000);
}

// ---------- Состояние ----------
const state = {
  user: null,
  events: [],
  counts: {},
  joined: new Set(),
  tab: 'catalog', // 'catalog' | 'mine'
  phase: 'loading', // 'loading' | 'ok' | 'error'
  error: '',
  openId: null,
  authMode: 'login',
  editing: null,
  filters: { q: '', cat: '', sort: 'asc', upcoming: true },
};
let reqId = 0;

// ---------- Загрузка данных ----------
async function refresh() {
  if (!configured) return render();
  const my = ++reqId;
  state.phase = 'loading';
  render();
  try {
    const mine = state.tab === 'mine' && state.user;
    const [events, counts, joined] = await Promise.all([
      api.loadEvents({ mine, userId: state.user?.id }),
      api.loadCounts(),
      state.user ? api.loadMyJoined(state.user.id) : Promise.resolve(new Set()),
    ]);
    if (my !== reqId) return; // пришёл устаревший ответ
    Object.assign(state, { events, counts, joined, phase: 'ok', error: '' });
  } catch (e) {
    if (my !== reqId) return;
    state.phase = 'error';
    state.error = api.friendlyError(e);
  }
  render();
}

// ---------- Отрисовка ----------
function render() {
  renderAuthBar();
  renderTabs();
  renderList();
  renderDetails();
}

function renderAuthBar() {
  $('#auth-bar').innerHTML = state.user
    ? `<span class="who">${esc(state.user.email)}</span><button class="btn" data-act="logout">Выйти</button>`
    : `<span class="who">Вы гость</span><button class="btn" data-act="login">Войти</button><button class="btn primary" data-act="register">Регистрация</button>`;
}

function renderTabs() {
  const tab = (id, label) =>
    `<button class="tab ${state.tab === id ? 'active' : ''}" data-tab="${id}">${label}</button>`;
  $('#tabs').innerHTML =
    tab('catalog', 'Каталог') +
    (state.user ? tab('mine', 'Мои события') + `<button class="btn primary push" data-act="create">Создать событие</button>` : '');
}

function visible() {
  const { q, cat, sort, upcoming } = state.filters;
  const needle = q.trim().toLowerCase();
  const now = Date.now();
  return state.events
    .filter((e) => !needle || e.title.toLowerCase().includes(needle))
    .filter((e) => !cat || e.category === cat)
    .filter((e) => !upcoming || new Date(e.starts_at).getTime() >= now)
    .sort((a, b) => (new Date(a.starts_at) - new Date(b.starts_at)) * (sort === 'asc' ? 1 : -1));
}

function card(e) {
  const cover = api.COVERS[e.cover_style] ? e.cover_style : 'blue';
  const badge = e.status && e.status !== 'published' ? `<span class="badge ${esc(e.status)}">${esc(api.STATUSES[e.status])}</span>` : '';
  return `<article class="card cover-${cover}" data-id="${esc(e.id)}" tabindex="0" role="button">
    <div class="card-head"><span class="chip">${esc(e.category)}</span>${badge}</div>
    <h3>${esc(e.title)}</h3>
    <p class="meta">${esc(fmt(e.starts_at))}</p>
    <p class="meta">${esc(e.location)}</p>
    <p class="meta">Участников: ${state.counts[e.id] ?? 0}${state.joined.has(e.id) ? ' · <b>Вы записаны</b>' : ''}</p>
  </article>`;
}

function renderList() {
  const status = $('#status');
  const grid = $('#grid');
  if (!configured) {
    status.innerHTML = '<div class="error">Не заданы VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY. Создайте файл .env.local по образцу .env.example.</div>';
    grid.innerHTML = '';
    return;
  }
  if (state.phase === 'loading') {
    status.innerHTML = '<div class="loading"><span class="spinner"></span> Загрузка событий…</div>';
    grid.innerHTML = '';
  } else if (state.phase === 'error') {
    status.innerHTML = `<div class="error">${esc(state.error)} <button class="btn" data-act="retry">Повторить</button></div>`;
    grid.innerHTML = '';
  } else {
    const list = visible();
    status.innerHTML = list.length
      ? `<div class="count">Найдено: ${list.length}</div>`
      : `<div class="empty">${state.tab === 'mine' ? 'У вас пока нет событий. Нажмите «Создать событие».' : 'Событий не найдено. Измените фильтры или поиск.'}</div>`;
    grid.innerHTML = list.map(card).join('');
  }
}

function joinBlock(e) {
  if (!state.user)
    return `<p class="hint">Чтобы записаться, <button class="link" data-act="login">войдите</button> или <button class="link" data-act="register">зарегистрируйтесь</button>.</p>`;
  if (state.joined.has(e.id))
    return `<span class="ok">Вы записаны</span> <button class="btn" data-act="leave">Отменить запись</button>`;
  if (e.status === 'cancelled') return `<button class="btn" disabled>Событие отменено</button>`;
  if (e.status !== 'published') return `<button class="btn" disabled>Запись недоступна (черновик)</button>`;
  if (new Date(e.starts_at) <= new Date()) return `<button class="btn" disabled>Событие уже прошло</button>`;
  return `<button class="btn primary" data-act="join">Записаться</button>`;
}

function renderDetails() {
  const dlg = $('#dlg-details');
  const e = state.events.find((x) => x.id === state.openId);
  if (!e) {
    if (dlg.open) dlg.close();
    return;
  }
  const own = state.user && e.creator_id === state.user.id;
  const badge = e.status !== 'published' ? ` <span class="badge ${esc(e.status)}">${esc(api.STATUSES[e.status])}</span>` : '';
  $('#details-body').innerHTML = `
    <div class="d-cover cover-${api.COVERS[e.cover_style] ? e.cover_style : 'blue'}"><span class="chip">${esc(e.category)}</span></div>
    <h2>${esc(e.title)}${badge}</h2>
    <p>${esc(e.description)}</p>
    <p class="meta">Когда: ${esc(fmt(e.starts_at))}</p>
    <p class="meta">Где: ${esc(e.location)}</p>
    <p class="meta">Записалось: <b>${state.counts[e.id] ?? 0}</b></p>
    <div class="row left">${joinBlock(e)}</div>
    ${own ? `<div class="row left owner"><button class="btn" data-act="edit">Редактировать</button><button class="btn danger" data-act="delete">Удалить</button></div>` : ''}`;
  if (!dlg.open) dlg.showModal();
}

// ---------- Действия ----------
async function run(fn, okMsg) {
  try {
    await fn();
    if (okMsg) toast(okMsg);
    return true;
  } catch (err) {
    toast(api.friendlyError(err), 'err');
    return false;
  }
}

const current = () => state.events.find((x) => x.id === state.openId);

const actions = {
  login: () => openAuth('login'),
  register: () => openAuth('register'),
  'switch-auth': () => openAuth(state.authMode === 'login' ? 'register' : 'login'),
  close: (t) => t.closest('dialog').close(),
  'close-details': () => $('#dlg-details').close(),
  retry: () => refresh(),
  create: () => openForm(null),
  edit: () => openForm(current()),
  logout: async () => {
    await run(api.signOut, 'Вы вышли из аккаунта');
  },
  async delete() {
    const e = current();
    if (!e || !confirm(`Удалить событие «${e.title}»? Это действие нельзя отменить.`)) return;
    if (await run(() => api.deleteEvent(e.id), 'Событие удалено')) state.openId = null;
    refresh();
  },
  async join() {
    const e = current();
    await run(() => api.joinEvent(e.id, state.user.id), 'Вы записаны');
    refresh(); // счётчик берётся из БД, а не из локальной переменной
  },
  async leave() {
    const e = current();
    await run(() => api.leaveEvent(e.id, state.user.id), 'Запись отменена');
    refresh();
  },
};

document.addEventListener('click', (ev) => {
  const tabBtn = ev.target.closest('[data-tab]');
  if (tabBtn) {
    state.tab = tabBtn.dataset.tab;
    return refresh();
  }
  const act = ev.target.closest('[data-act]');
  if (act) return actions[act.dataset.act]?.(act);
  const c = ev.target.closest('.card[data-id]');
  if (c) {
    state.openId = c.dataset.id;
    renderDetails();
  }
});
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && ev.target.matches?.('.card[data-id]')) ev.target.click();
});
$('#dlg-details').addEventListener('close', () => (state.openId = null));

// ---------- Фильтры ----------
$('#f-cat').insertAdjacentHTML('beforeend', api.CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join(''));
$('#f-q').addEventListener('input', (e) => ((state.filters.q = e.target.value), renderList()));
$('#f-cat').addEventListener('change', (e) => ((state.filters.cat = e.target.value), renderList()));
$('#f-sort').addEventListener('change', (e) => ((state.filters.sort = e.target.value), renderList()));
$('#f-upcoming').addEventListener('change', (e) => ((state.filters.upcoming = e.target.checked), renderList()));

// ---------- Авторизация ----------
function openAuth(mode) {
  state.authMode = mode;
  const reg = mode === 'register';
  $('#auth-title').textContent = reg ? 'Регистрация' : 'Вход';
  $('#auth-submit').textContent = reg ? 'Зарегистрироваться' : 'Войти';
  $('#auth-switch').textContent = reg ? 'Уже есть аккаунт? Войти' : 'Нет аккаунта? Зарегистрироваться';
  $('#auth-pass').autocomplete = reg ? 'new-password' : 'current-password';
  $('#auth-error').textContent = '';
  if (!$('#dlg-auth').open) $('#dlg-auth').showModal();
}

$('#auth-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const email = $('#auth-email').value.trim();
  const password = $('#auth-pass').value;
  const box = $('#auth-error');
  box.textContent = '';
  if (!email) return (box.textContent = 'Укажите email.');
  if (!password) return (box.textContent = 'Укажите пароль.');
  if (state.authMode === 'register' && password.length < 6) return (box.textContent = 'Пароль — минимум 6 символов.');
  const btn = $('#auth-submit');
  btn.disabled = true;
  try {
    if (state.authMode === 'register') {
      const data = await api.signUp(email, password);
      if (!data.session) {
        box.textContent = 'Аккаунт создан. Подтвердите email по письму и затем войдите.';
        return;
      }
    } else {
      await api.signIn(email, password);
    }
    $('#dlg-auth').close();
    ev.target.reset();
    toast('Вы вошли в аккаунт');
  } catch (e) {
    box.textContent = api.friendlyError(e);
  } finally {
    btn.disabled = false;
  }
});

// ---------- Форма события ----------
const F = {
  form: $('#event-form'),
  fill(e) {
    const f = this.form.elements;
    f['title'].value = e?.title ?? '';
    f['description'].value = e?.description ?? '';
    f['category'].value = e?.category ?? api.CATEGORIES[0];
    f['cover_style'].value = e?.cover_style ?? 'blue';
    f['starts_at'].value = e ? toLocalInput(e.starts_at) : '';
    f['location'].value = e?.location ?? '';
    f['status'].value = e?.status ?? 'published';
  },
};
F.form.elements['category'].innerHTML = api.CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join('');
F.form.elements['cover_style'].innerHTML = options(api.COVERS);
F.form.elements['status'].innerHTML = options(api.STATUSES);

function openForm(e) {
  state.editing = e;
  $('#form-title').textContent = e ? 'Редактирование события' : 'Новое событие';
  $('#form-errors').innerHTML = '';
  F.fill(e);
  $('#dlg-form').showModal();
}

function validate(d) {
  const errs = [];
  const title = d.title.trim();
  const descr = d.description.trim();
  if (!title) errs.push('Название — обязательное поле.');
  else if (title.length < 5 || title.length > 80) errs.push('Название: от 5 до 80 символов.');
  if (!descr) errs.push('Описание — обязательное поле.');
  else if (descr.length < 15 || descr.length > 600) errs.push('Описание: от 15 до 600 символов.');
  if (!api.CATEGORIES.includes(d.category)) errs.push('Выберите категорию из списка.');
  if (d.location.trim().length < 2) errs.push('Укажите место проведения.');
  if (!d.starts_at) errs.push('Укажите дату и время.');
  else {
    const ts = new Date(d.starts_at).getTime();
    const old = state.editing;
    // Те же правила, что в триггере БД: дату проверяем при создании, смене даты и публикации.
    const check = !old || ts !== new Date(old.starts_at).getTime() || (d.status === 'published' && old.status !== 'published');
    if (check && ts <= Date.now()) errs.push('Нельзя указать дату в прошлом.');
  }
  return errs;
}

F.form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const d = Object.fromEntries(new FormData(F.form));
  const errs = validate(d);
  $('#form-errors').innerHTML = errs.map((m) => `<li>${esc(m)}</li>`).join('');
  if (errs.length) return;

  const payload = {
    title: d.title.trim(),
    description: d.description.trim(),
    category: d.category,
    starts_at: new Date(d.starts_at).toISOString(), // локальное время -> UTC для timestamptz
    location: d.location.trim(),
    cover_style: d.cover_style,
    status: d.status,
  };
  const btn = $('#form-submit');
  btn.disabled = true;
  const editing = state.editing;
  const ok = await run(
    () => (editing ? api.updateEvent(editing.id, payload) : api.createEvent({ ...payload, creator_id: state.user.id })),
    editing ? 'Изменения сохранены' : 'Событие создано'
  );
  btn.disabled = false;
  if (!ok) {
    $('#form-errors').innerHTML = '<li>Не удалось сохранить. Подробности — в уведомлении.</li>';
    return;
  }
  $('#dlg-form').close();
  if (!editing && payload.status !== 'published') state.tab = 'mine'; // черновик виден только в «Мои события»
  refresh(); // каталог обновляется без перезагрузки страницы
});

// ---------- Старт ----------
async function init() {
  render();
  if (!configured) return;
  try {
    const session = await api.getSession(); // сессию восстановил supabase-js
    state.user = session?.user ?? null;
  } catch {
    state.user = null;
  }
  api.onAuthChange((user) => {
    if (user?.id === state.user?.id) return;
    state.user = user;
    state.openId = null;
    if (!user) state.tab = 'catalog';
    setTimeout(refresh, 0); // не вызываем запросы прямо внутри колбэка Auth
  });
  refresh();
}
init();
