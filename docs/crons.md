# Crons: quién llama a qué

| Ruta | Quién la dispara | Horario (UTC) | Horario CDMX | Credencial |
| --- | --- | --- | --- | --- |
| `/api/cron/event-reminder` | pg_cron `event-reminder-10min` | `*/5 * * * *` | cada 5 min | secreto `cron_secret_event_reminder` del Vault |
| `/api/cron/vacaciones-aniversario` | pg_cron `vacaciones-aniversario-daily` | `0 13 * * *` | 7:00 | el mismo secreto del Vault |
| `/api/cron/daily-digest` | Vercel Cron (`vercel.json`) | `0 13 * * *` | entre 7:00 y 7:59 | `CRON_SECRET`, la manda Vercel |
| `/api/cron/daily-digest` | botón del dashboard | manual | — | sesión de admin |
| `/api/push/tasks-reminder` | Vercel Cron (`vercel.json`) | `0 9 * * *` | entre 3:00 y 3:59 | `CRON_SECRET`, la manda Vercel |

En plan Hobby, Vercel corre los crons en cualquier minuto dentro de la hora.

## Autorización

- `lib/cron-auth.ts` exige `Authorization: Bearer <CRON_SECRET>`. Si la variable
  no existe o está vacía, responde 401: no hay valor de respaldo en el código.
- `daily-digest` además acepta la sesión de un admin.
- `CRON_SECRET` (Vercel, Production) y `cron_secret_event_reminder` (Supabase
  Vault) deben tener **el mismo valor**.
- `CRON_SECRET` solo existe en Production: en los previews las rutas responden
  401 a cualquier cron, a propósito.

## Verificar después de un deploy

```sql
-- Los ticks posteriores al deploy deben ser 200. Un 401 = los valores no coinciden.
select created, status_code from net._http_response order by created desc limit 5;

-- Al día siguiente, después de las 8:00 CDMX, debe existir el envío de hoy.
select ref_id, sent_at from notification_log
where type = 'daily_digest' order by sent_at desc limit 2;
```

`tasks-reminder` no deja registro en la base; se revisa en Vercel → Cron Jobs → Logs.

Si algo responde 401: en Vercel, *Instant Rollback* al deploy anterior y revisar
los valores. `event-reminder` avisa hasta 14 min antes, así que recupera solo uno
o dos ticks perdidos. Si el resumen diario no salió, un admin lo manda con el
botón del dashboard (no se duplica: queda registrado en `notification_log`).

## Rotar CRON_SECRET sin perder recordatorios

La variable de Vercel no se puede leer de vuelta, así que el valor nuevo se
guarda en los dos lados en la misma sesión. Hacerlo en un rato sin juntas ni
llamados en los siguientes 15 minutos, y fuera de 3:00–4:00 y 7:00–8:00 CDMX.

1. Generar el valor nuevo: `openssl rand -hex 32`.
2. Vercel → Environment Variables → Production → editar `CRON_SECRET`. Todavía
   no cambia nada: los deploys existentes conservan el valor anterior.
3. Redeploy de producción y esperar a que quede *Ready*.
4. En cuanto quede *Ready*, actualizar el Vault:

   ```sql
   select vault.update_secret(
     (select id from vault.secrets where name = 'cron_secret_event_reminder'),
     '<valor nuevo>'
   );
   ```

5. Esperar el siguiente tick (máximo 5 min) y revisar que sea 200.

Los trabajos de pg_cron no se tocan: leen el Vault en cada corrida.
