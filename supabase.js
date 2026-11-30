import { createClient } from '@supabase/supabase-js';

// Только ПУБЛИЧНЫЙ ключ (publishable / anon). Безопасность обеспечивает RLS в БД.
const url = import.meta.env.VITE_SUPABASE_URL;
const key =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;

export const configured = Boolean(url && key);

// Сессию (JWT) хранит и обновляет сам supabase-js; пароли мы нигде не сохраняем.
export const supabase = configured ? createClient(url, key) : null;

// Только в режиме разработки: клиент в консоли для проверки «прямых запросов» (тесты 06, 08).
if (import.meta.env.DEV && supabase) window.__sb = supabase;
