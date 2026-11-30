# TEST_REPORT — Campus Pulse

Аккаунты: **A** = a@example.com, **B** = b@example.com. Дата проверки: ____.
Для «прямых запросов» запустите `npm run dev`, войдите нужным аккаунтом на localhost и выполняйте команды в консоли браузера (клиент доступен как `__sb` только в dev-режиме).

| № | Сценарий | Как проверить | Результат | Доказательство |
|---|---|---|---|---|
| 01 | Гость видит только published, не может записаться | Открыть сайт без входа; в деталях — «Чтобы записаться, войдите». Таблица в SQL Editor: draft-событие не в списке | PASS/FAIL | скриншот |
| 02 | A регистрируется, входит, создаёт опубликованное событие | Форма «Создать событие», статус «Опубликовано» | PASS/FAIL | скриншот |
| 03 | B видит событие A и записывается | Вход B → открыть событие → «Записаться» | PASS/FAIL | скриншот |
| 04 | Повторная запись не создаёт вторую строку | Консоль (B): `await __sb.from('event_members').insert({event_id:'<ID>'})` → ошибка `23505`. SQL: `select count(*) from event_members where event_id='<ID>' and user_id='<B>'` = 1 | PASS/FAIL | текст ошибки + результат SQL |
| 05 | B отменяет запись; счётчик уменьшается | «Отменить запись»; число участников −1 | PASS/FAIL | скриншоты до/после |
| 06 | B не может изменить/удалить событие A | Консоль (B): `await __sb.from('events').update({title:'Взлом события'}).eq('id','<ID_A>').select()` → `[]`; `await __sb.from('events').delete().eq('id','<ID_A>').select()` → `[]`; `await __sb.from('event_members').delete().eq('user_id','<A>').select()` → `[]` | PASS/FAIL | вывод консоли |
| 07 | Черновик: гость не видит, A видит в «Мои события» | A создаёт черновик; в окне без входа его нет; у A — в «Мои события» | PASS/FAIL | скриншоты |
| 08 | После отмены события запись запрещена даже напрямую | A ставит статус «Отменено». Консоль (B): `await __sb.from('event_members').insert({event_id:'<ID>'})` → ошибка триггера БД | PASS/FAIL | текст ошибки |
| 09 | Пустое название / дата в прошлом → ошибка | В форме — сообщения. Напрямую: `await __sb.from('events').insert({title:'',description:'x'.repeat(20),category:'Спорт',starts_at:'2020-01-01T10:00:00Z',location:'Зал'})` → ошибка БД | PASS/FAIL | скриншот + ошибка |
| 10 | Отключение сети → понятная ошибка → «Повторить» | DevTools → Network → Offline → обновить; затем Online → «Повторить» | PASS/FAIL | скриншоты |
| 11 | После миграции старые события и записи сохранились | До: `select count(*) from events; select count(*) from event_members;` После `002`: те же числа, `select status, count(*) from events group by 1;` → все `published` | PASS/FAIL | числа до/после |
| 12 | Actions собирает проект; Pages открывается на другом устройстве | Зелёная галочка в Actions; открыть ссылку с телефона | PASS/FAIL | скриншот Actions + фото телефона |

## Дополнительные проверки (необязательно)
- Проверка, что RLS включён: `select tablename, rowsecurity from pg_tables where schemaname='public';`
- Проверка политик: `select tablename, policyname, cmd from pg_policies where schemaname='public';`
