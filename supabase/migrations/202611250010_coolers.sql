-- MOD-07 Coolers: avance del taller y envíos a agencias.
-- Los coolers NO son un maestro: el código de la placa (CLR-000123) se guarda como texto en cada registro,
-- sin relación entre registros. Un mismo código puede aparecer muchas veces (vuelve a reparación, se reenvía).
-- 1. Avance del taller: un registro por tanda de trabajo (fecha, qué se hizo y la lista de códigos).
--    Los coolers trabajados se devuelven a operaciones; el sistema no sigue dónde están.
-- 2. Envíos: agencia elegida de la lista de Maestros y empaque, lista de códigos en texto y 1 a 4 fotos.
-- Las tablas solo se escriben con registrar_avance_coolers y registrar_envio_coolers.

-- ---------------------------------------------------------------------------
-- 1. Avance del taller
-- ---------------------------------------------------------------------------
create table if not exists public.cooler_avance (
  id_avance     bigint generated always as identity primary key,
  fecha         date not null,
  -- PLACA_NUEVA: se remachó placa nueva. PLACA_EXISTENTE: ya tenía código, solo se anota.
  -- REPARACION: se reparó (por ejemplo, volvió roto o incompleto de operaciones).
  tipo          text not null check (tipo in ('PLACA_NUEVA', 'PLACA_EXISTENTE', 'REPARACION')),
  codigos       text[] not null check (cardinality(codigos) > 0),
  total_coolers integer generated always as (cardinality(codigos)) stored,
  observacion   text,
  id_usuario    bigint references public.usuario (id_usuario),
  created_at    timestamptz not null default now()
);

create index if not exists cooler_avance_fecha_idx on public.cooler_avance (fecha);
-- Buscar un código dentro de las listas
create index if not exists cooler_avance_codigos_idx on public.cooler_avance using gin (codigos);

-- ---------------------------------------------------------------------------
-- 2. Envíos a agencias
-- ---------------------------------------------------------------------------
create sequence if not exists public.cooler_envio_numero_seq;

create table if not exists public.cooler_envio (
  id_envio        bigint generated always as identity primary key,
  codigo          text not null unique,                 -- ENV-CLR-00001
  id_agencia      bigint not null references public.agencia (id_agencia),
  fecha_envio     date not null,
  codigos         text[] not null check (cardinality(codigos) > 0),
  total_coolers   integer generated always as (cardinality(codigos)) stored,
  -- Rutas en el bucket coolers-fotos
  fotos           jsonb not null check (jsonb_typeof(fotos) = 'array' and jsonb_array_length(fotos) between 1 and 4),
  observacion     text,
  id_usuario      bigint references public.usuario (id_usuario),
  idempotency_key text unique,
  created_at      timestamptz not null default now()
);

create index if not exists cooler_envio_agencia_idx on public.cooler_envio (id_agencia, fecha_envio);
create index if not exists cooler_envio_fecha_idx on public.cooler_envio (fecha_envio);
create index if not exists cooler_envio_codigos_idx on public.cooler_envio using gin (codigos);

-- ---------------------------------------------------------------------------
-- 3. Seguridad: lectura para todos los roles; escritura solo por funciones
-- ---------------------------------------------------------------------------
alter table public.cooler_avance enable row level security;
alter table public.cooler_envio enable row level security;

drop policy if exists cooler_avance_lectura on public.cooler_avance;
create policy cooler_avance_lectura on public.cooler_avance for select to authenticated
  using (public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO', 'AUDITOR', 'COMPRADOR']));

drop policy if exists cooler_envio_lectura on public.cooler_envio;
create policy cooler_envio_lectura on public.cooler_envio for select to authenticated
  using (public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO', 'AUDITOR', 'COMPRADOR']));

-- Bucket privado para las fotos de envío (10 MB, imágenes)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('coolers-fotos', 'coolers-fotos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "storage_coolers_fotos_select" on storage.objects;
create policy "storage_coolers_fotos_select" on storage.objects for select to authenticated
  using (bucket_id = 'coolers-fotos'
         and public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO', 'AUDITOR', 'COMPRADOR']));

drop policy if exists "storage_coolers_fotos_insert" on storage.objects;
create policy "storage_coolers_fotos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'coolers-fotos' and public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']));

-- Borrar: solo Administrador (son evidencia del envío)
drop policy if exists "storage_coolers_fotos_delete" on storage.objects;
create policy "storage_coolers_fotos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'coolers-fotos' and public.tiene_rol(array['ADMINISTRADOR']));

-- ---------------------------------------------------------------------------
-- 4. Limpieza de la lista de códigos: quita espacios, pasa a mayúsculas, descarta vacíos y repetidos
--    (mantiene el orden en que se ingresaron).
-- ---------------------------------------------------------------------------
create or replace function public.limpiar_codigos_cooler(p_codigos text[])
returns text[]
language sql
immutable
set search_path = public
as $$
  select coalesce(array_agg(c order by primera), '{}')
    from (
      select upper(regexp_replace(trim(x), '\s+', '', 'g')) as c, min(o) as primera
        from unnest(p_codigos) with ordinality as t(x, o)
       where nullif(trim(x), '') is not null
       group by 1
    ) s;
$$;

-- ---------------------------------------------------------------------------
-- 5. Registrar avance del taller
-- ---------------------------------------------------------------------------
create or replace function public.registrar_avance_coolers(
  p_tipo        text,
  p_codigos     text[],
  p_fecha       date default null,
  p_observacion text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fecha      date := coalesce(p_fecha, (now() at time zone 'America/Lima')::date);
  v_id_usuario bigint;
  v_codigos    text[] := public.limpiar_codigos_cooler(p_codigos);
  v_id         bigint;
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Solo Administrador u Operario pueden registrar avance de coolers.' using errcode = '42501';
  end if;
  select u.id_usuario into v_id_usuario
    from public.usuario u where u.auth_user_id = auth.uid() and u.activo = true limit 1;
  if v_id_usuario is null then
    raise exception 'Tu usuario no tiene un perfil activo.';
  end if;
  if p_tipo not in ('PLACA_NUEVA', 'PLACA_EXISTENTE', 'REPARACION') then
    raise exception 'Elige qué se hizo con los coolers.';
  end if;
  if cardinality(v_codigos) = 0 then
    raise exception 'Ingresa al menos un código.';
  end if;
  if v_fecha > (now() at time zone 'America/Lima')::date then
    raise exception 'La fecha no puede ser futura.';
  end if;

  insert into public.cooler_avance (fecha, tipo, codigos, observacion, id_usuario)
  values (v_fecha, p_tipo, v_codigos, nullif(trim(p_observacion), ''), v_id_usuario)
  returning id_avance into v_id;

  return jsonb_build_object('ok', true, 'id_avance', v_id, 'total', cardinality(v_codigos));
end;
$$;

revoke all on function public.registrar_avance_coolers(text, text[], date, text) from public, anon;
grant execute on function public.registrar_avance_coolers(text, text[], date, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Registrar envío a una agencia
-- p_fotos = ["envios/<uuid>/1.jpg", ...] (1 a 4, ya subidas al bucket coolers-fotos)
-- ---------------------------------------------------------------------------
create or replace function public.registrar_envio_coolers(
  p_id_agencia      bigint,
  p_codigos         text[],
  p_fotos           jsonb,
  p_fecha           date default null,
  p_observacion     text default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fecha      date := coalesce(p_fecha, (now() at time zone 'America/Lima')::date);
  v_id_usuario bigint;
  v_codigos    text[] := public.limpiar_codigos_cooler(p_codigos);
  v_agencia    text;
  v_existente  record;
  v_id         bigint;
  v_codigo     text;
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Solo Administrador u Operario pueden registrar envíos.' using errcode = '42501';
  end if;
  select u.id_usuario into v_id_usuario
    from public.usuario u where u.auth_user_id = auth.uid() and u.activo = true limit 1;
  if v_id_usuario is null then
    raise exception 'Tu usuario no tiene un perfil activo.';
  end if;

  -- Reintento del mismo envío (doble clic, red lenta): devuelve el ya registrado
  if nullif(trim(p_idempotency_key), '') is not null then
    select e.id_envio, e.codigo into v_existente
      from public.cooler_envio e where e.idempotency_key = trim(p_idempotency_key);
    if found then
      return jsonb_build_object('ok', true, 'repetido', true, 'id_envio', v_existente.id_envio, 'codigo', v_existente.codigo);
    end if;
  end if;

  select a.nombre into v_agencia from public.agencia a where a.id_agencia = p_id_agencia and a.activo = true;
  if v_agencia is null then
    raise exception 'Elige una agencia activa de la lista.';
  end if;
  if cardinality(v_codigos) = 0 then
    raise exception 'Ingresa al menos un código.';
  end if;
  if p_fotos is null or jsonb_typeof(p_fotos) <> 'array' or jsonb_array_length(p_fotos) not between 1 and 4 then
    raise exception 'El envío necesita de 1 a 4 fotos.';
  end if;
  if v_fecha > (now() at time zone 'America/Lima')::date then
    raise exception 'La fecha del envío no puede ser futura.';
  end if;

  v_codigo := 'ENV-CLR-' || lpad(nextval('public.cooler_envio_numero_seq')::text, 5, '0');
  insert into public.cooler_envio (codigo, id_agencia, fecha_envio, codigos, fotos, observacion, id_usuario, idempotency_key)
  values (v_codigo, p_id_agencia, v_fecha, v_codigos, p_fotos, nullif(trim(p_observacion), ''), v_id_usuario,
          nullif(trim(p_idempotency_key), ''))
  returning id_envio into v_id;

  return jsonb_build_object('ok', true, 'id_envio', v_id, 'codigo', v_codigo, 'agencia', v_agencia,
                            'total', cardinality(v_codigos));
end;
$$;

revoke all on function public.registrar_envio_coolers(bigint, text[], jsonb, date, text, text) from public, anon;
grant execute on function public.registrar_envio_coolers(bigint, text[], jsonb, date, text, text) to authenticated;
