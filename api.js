import { supabase } from './supabase.js';

export const CATEGORIES = ['Учёба', 'Спорт', 'Музыка', 'Технологии', 'Кино', 'Отдых'];
export const COVERS = {
  blue: 'Синяя', green: 'Зелёная', orange: 'Оранжевая',
  purple: 'Фиолетовая', pink: 'Розовая', dark: 'Тёмная',
};
export const STATUSES = { draft: 'Черновик', published: 'Опубликовано', cancelled: 'Отменено' };

/** Переводит технические ошибки в понятные сообщения. */
export function friendlyError(err) {
  const msg = String(err?.message || err || '');
  if (!navigator.onLine || /failed to fetch|networkerror|load failed|network request failed/i.test(msg))
    return 'Нет соединения с сетью. Проверьте интернет и повторите.';
  if (/invalid login credentials/i.test(msg)) return 'Неверный email или пароль.';
  if (/already registered/i.test(msg)) return 'Пользователь с таким email уже зарегистрирован.';
  if (/password should be at least/i.test(msg)) return 'Пароль слишком короткий (минимум 6 символов).';
  if (/email not confirmed/i.test(msg)) return 'Подтвердите email по письму, затем войдите.';
  if (/rate limit/i.test(msg)) return 'Слишком много попыток. Подождите немного.';
  if (err?.code === '23505') return 'Вы уже записаны на это событие.';
  if (err?.code === '42501' || /row-level security/i.test(msg)) return 'Недостаточно прав для этой операции.';
  if (err?.code === '23514') return 'Данные не прошли проверку в базе (длина или допустимые значения).';
  return msg || 'Неизвестная ошибка.';
}

async function unwrap(promise) {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
}

// ---------- Auth ----------
export const getSession = async () => (await supabase.auth.getSession()).data.session;
export const signUp = (email, password) => unwrap(supabase.auth.signUp({ email, password }));
export const signIn = (email, password) => unwrap(supabase.auth.signInWithPassword({ email, password }));
export const signOut = () => unwrap(supabase.auth.signOut());
export const onAuthChange = (cb) => supabase.auth.onAuthStateChange((_e, session) => cb(session?.user ?? null));

// ---------- Чтение ----------
/** mine=true — «Мои события» (все статусы автора); иначе каталог — только published. */
export function loadEvents({ mine, userId }) {
  let q = supabase.from('events').select('*').order('starts_at', { ascending: true });
  q = mine ? q.eq('creator_id', userId) : q.eq('status', 'published');
  return unwrap(q);
}

/** Реальные счётчики из БД: { event_id: count }. Персональных данных не возвращает. */
export async function loadCounts() {
  const rows = await unwrap(supabase.rpc('get_member_counts'));
  return Object.fromEntries(rows.map((r) => [r.event_id, Number(r.members_count)]));
}

/** RLS отдаёт пользователю только его собственные записи. */
export async function loadMyJoined(userId) {
  const rows = await unwrap(supabase.from('event_members').select('event_id').eq('user_id', userId));
  return new Set(rows.map((r) => r.event_id));
}

// ---------- Запись изменений ----------
export const createEvent = (payload) => unwrap(supabase.from('events').insert(payload).select().single());

// При блокировке RLS update/delete НЕ возвращают ошибку, а затрагивают 0 строк —
// поэтому просим вернуть строки (.select()) и проверяем, что они есть.
export async function updateEvent(id, patch) {
  const rows = await unwrap(supabase.from('events').update(patch).eq('id', id).select());
  if (!rows.length) throw new Error('Нет прав на изменение или событие не найдено.');
  return rows[0];
}

export async function deleteEvent(id) {
  const rows = await unwrap(supabase.from('events').delete().eq('id', id).select());
  if (!rows.length) throw new Error('Нет прав на удаление или событие не найдено.');
}

export const joinEvent = (eventId, userId) =>
  unwrap(supabase.from('event_members').insert({ event_id: eventId, user_id: userId }));

export async function leaveEvent(eventId, userId) {
  const rows = await unwrap(
    supabase.from('event_members').delete().eq('event_id', eventId).eq('user_id', userId).select()
  );
  if (!rows.length) throw new Error('Запись не найдена.');
}
