-- =============================================================================
-- Aprobada por el usuario y aplicada el 2026-11-19
-- MOD-07: Contenedores pasa a guardarse en Supabase
--
-- Hoy containerService guarda en el navegador (localStorage) y, si la tabla
-- está vacía, siembra 3 contenedores de ejemplo con fotos de internet. La tabla
-- control_contenedor existe y tiene permisos, pero:
--   * las ediciones fallan en silencio porque la app envía `rampa`, que no existe;
--   * los inserts fallidos se ignoran y quedan solo en el navegador;
--   * las fotos se guardan como texto base64 dentro del registro.
--
-- Esta migración prepara la tabla y un bucket para las fotos. La app dejará de
-- usar el navegador y los datos de ejemplo (cambio de código aparte).
-- La tabla está vacía: no hay datos que migrar.
-- =============================================================================

-- 1. Columna que la app ya usa
alter table public.control_contenedor
  add column if not exists rampa varchar(20);

comment on column public.control_contenedor.rampa is 'Rampa o puerta de descarga asignada';

-- 2. Reglas de datos
-- Un mismo contenedor no puede estar dos veces en el patio a la vez
create unique index if not exists control_contenedor_en_patio_key
  on public.control_contenedor (upper(numero_contenedor))
  where estado <> 'DESPACHADO';

-- Las horas deben tener sentido
alter table public.control_contenedor drop constraint if exists control_contenedor_horas_chk;
alter table public.control_contenedor add constraint control_contenedor_horas_chk check (
  (hora_salida_contenedor is null or hora_salida_contenedor >= hora_llegada_contenedor)
  and (hora_salida_cuadrilla is null or hora_llegada_cuadrilla is null or hora_salida_cuadrilla >= hora_llegada_cuadrilla)
);

-- Despachado implica hora de salida
alter table public.control_contenedor drop constraint if exists control_contenedor_despacho_chk;
alter table public.control_contenedor add constraint control_contenedor_despacho_chk check (
  estado <> 'DESPACHADO' or hora_salida_contenedor is not null
);

-- Las fotos son una lista (cada una: id, path en Storage, tipo, caption, timestamp)
alter table public.control_contenedor drop constraint if exists control_contenedor_fotos_chk;
alter table public.control_contenedor add constraint control_contenedor_fotos_chk check (jsonb_typeof(fotos) = 'array');

create index if not exists control_contenedor_llegada_idx on public.control_contenedor (hora_llegada_contenedor desc);

-- 3. updated_at lo pone la base
create or replace function public.tocar_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_control_contenedor_updated_at on public.control_contenedor;
create trigger trg_control_contenedor_updated_at
  before update on public.control_contenedor
  for each row
  execute function public.tocar_updated_at();

-- 4. Bucket privado para las fotos de garita y descarga (10 MB, imágenes)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'contenedores-fotos',
  'contenedores-fotos',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

-- Ver: quien ve contenedores
drop policy if exists "storage_contenedores_fotos_select" on storage.objects;
create policy "storage_contenedores_fotos_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'contenedores-fotos'
    and public.tiene_rol(array['ADMINISTRADOR', 'COMPRADOR', 'OPERARIO', 'AUDITOR'])
  );

-- Subir: quien registra contenedores (garita y descarga)
drop policy if exists "storage_contenedores_fotos_insert" on storage.objects;
create policy "storage_contenedores_fotos_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'contenedores-fotos'
    and public.tiene_rol(array['ADMINISTRADOR', 'COMPRADOR', 'OPERARIO'])
  );

-- Borrar: solo Administrador (son evidencia de llegada, precinto e incidencias)
drop policy if exists "storage_contenedores_fotos_delete" on storage.objects;
create policy "storage_contenedores_fotos_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'contenedores-fotos'
    and public.tiene_rol(array['ADMINISTRADOR'])
  );
