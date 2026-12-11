-- Comisiones por proyecto (solo el admin las captura, desde Control de egresos).
--
-- Cada comisión cuelga de la cotización aprobada de un código (RS3070,
-- RS3070-1…), igual que su línea en Ingresos (ingresos.quote_id). Es un gasto
-- más del proyecto: suma al gasto real y baja la utilidad. NO toca la venta,
-- ni la cotización, ni el ingreso: en Ingresos solo se muestra el desglose
-- (total antes de comisiones → comisiones → total después) para que finanzas
-- sepa cuánto sale y a quién cuando entra el dinero.
--
-- porcentaje: si viene, el monto es ese % del total antes de comisiones
--             (la venta de la cotización = subtotal del ingreso, sin IVA) y se
--             recalcula solo; `monto` guarda el último cálculo como respaldo.
-- monto:      si porcentaje es null, monto fijo.

create table if not exists public.comisiones (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects(id) on delete cascade,
  quote_id     uuid not null references public.quotes(id) on delete cascade,
  beneficiario text not null,
  concepto     text,
  porcentaje   numeric check (porcentaje is null or (porcentaje > 0 and porcentaje <= 100)),
  monto        numeric not null default 0 check (monto >= 0),
  created_by   uuid references auth.users(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists comisiones_quote_idx on public.comisiones(quote_id);
create index if not exists comisiones_project_idx on public.comisiones(project_id);

alter table public.comisiones enable row level security;

drop policy if exists "Ven comisiones" on public.comisiones;
create policy "Ven comisiones" on public.comisiones for select to authenticated
using (exists (select 1 from public.profiles where id = auth.uid()
               and role in ('admin', 'editor', 'editor_premium', 'finanzas')));

drop policy if exists "Admin gestiona comisiones" on public.comisiones;
create policy "Admin gestiona comisiones" on public.comisiones for all to authenticated
using (exists (select 1 from public.profiles where id = auth.uid() and role = 'admin'))
with check (exists (select 1 from public.profiles where id = auth.uid() and role = 'admin'));

-- Bitácora, como las demás tablas
drop trigger if exists zz_activity_log on public.comisiones;
create trigger zz_activity_log after insert or delete or update on public.comisiones
for each row execute function public.log_activity();
