-- MOD-02 Movimientos: despachos de construcción a agencias.
-- 1. Cada categoría pertenece a una línea: STORE (paletizado de racks: embalaje y paquetería) o CONSTRUCCION.
-- 2. Lista de agencias, cargada desde Excel (se identifica por nombre, sin duplicar).
-- 3. Un despacho de construcción lleva una agencia obligatoria y varias líneas de producto.
--    Se registra todo junto o nada: descuenta stock, cajas o paletas y deja una salida en el kardex por cada movimiento.

-- ---------------------------------------------------------------------------
-- 1. Línea de la categoría
-- ---------------------------------------------------------------------------
alter table public.categoria
  add column if not exists linea text not null default 'STORE';

alter table public.categoria drop constraint if exists categoria_linea_check;
alter table public.categoria
  add constraint categoria_linea_check check (linea in ('STORE', 'CONSTRUCCION'));

comment on column public.categoria.linea is
  'STORE: suministros paletizados en racks. CONSTRUCCION: se despacha a agencias con despacho de construcción.';

-- Las mismas categorías de la plantilla "Construcción y mantenimiento"
update public.categoria
   set linea = 'CONSTRUCCION'
 where nombre in ('Cerámicos y porcelanatos', 'Iluminación', 'Seguridad contra incendios', 'Material eléctrico');

-- ---------------------------------------------------------------------------
-- 2. Agencias
-- ---------------------------------------------------------------------------
create table if not exists public.agencia (
  id_agencia   bigint generated always as identity primary key,
  nombre       text not null check (length(trim(nombre)) > 0),
  -- Clave para no duplicar al volver a subir el Excel: sin mayúsculas ni espacios repetidos
  nombre_clave text generated always as (lower(regexp_replace(trim(nombre), '\s+', ' ', 'g'))) stored,
  direccion    text,
  activo       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint agencia_nombre_clave_key unique (nombre_clave)
);

alter table public.agencia enable row level security;

drop policy if exists agencia_lectura on public.agencia;
create policy agencia_lectura on public.agencia
  for select to authenticated
  using (public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO', 'AUDITOR', 'COMPRADOR']));

drop policy if exists agencia_edicion on public.agencia;
create policy agencia_edicion on public.agencia
  for all to authenticated
  using (public.tiene_rol(array['ADMINISTRADOR', 'COMPRADOR']))
  with check (public.tiene_rol(array['ADMINISTRADOR', 'COMPRADOR']));

-- Carga desde Excel (columnas: nombre de la agencia y dirección):
-- p_filas = [{ "nombre": "...", "direccion": "..." }, ...]
-- Si la agencia ya existe (mismo nombre), actualiza su dirección cuando el archivo la trae.
create or replace function public.importar_agencias(p_filas jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fila    jsonb;
  v_nombre  text;
  v_nuevas  integer := 0;
  v_actual  integer := 0;
  v_omit    integer := 0;
  v_insert  boolean;
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'COMPRADOR']) then
    raise exception 'Solo Administrador o Comprador pueden cargar agencias.' using errcode = '42501';
  end if;
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 then
    raise exception 'El archivo no trae agencias.';
  end if;

  for v_fila in select * from jsonb_array_elements(p_filas) loop
    v_nombre := regexp_replace(trim(coalesce(v_fila ->> 'nombre', '')), '\s+', ' ', 'g');
    if v_nombre = '' then
      v_omit := v_omit + 1;
      continue;
    end if;

    insert into public.agencia (nombre, direccion)
    values (v_nombre, nullif(regexp_replace(trim(coalesce(v_fila ->> 'direccion', '')), '\s+', ' ', 'g'), ''))
    on conflict (nombre_clave) do update set
      direccion  = coalesce(excluded.direccion, public.agencia.direccion),
      activo     = true,
      updated_at = now()
    returning (xmax = 0) into v_insert;

    if v_insert then v_nuevas := v_nuevas + 1; else v_actual := v_actual + 1; end if;
  end loop;

  return jsonb_build_object('ok', true, 'nuevas', v_nuevas, 'actualizadas', v_actual, 'omitidas', v_omit);
end;
$$;

revoke all on function public.importar_agencias(jsonb) from public, anon;
grant execute on function public.importar_agencias(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Despacho de construcción (cabecera y líneas)
-- ---------------------------------------------------------------------------
create sequence if not exists public.despacho_construccion_numero_seq;

create table if not exists public.despacho_construccion (
  id_despacho     bigint generated always as identity primary key,
  codigo          text not null unique,
  id_agencia      bigint not null references public.agencia (id_agencia),
  id_almacen      bigint not null references public.almacen (id_almacen),
  fecha_despacho  date not null,
  documento_ref   text,
  observacion     text,
  id_usuario      bigint references public.usuario (id_usuario),
  total_lineas    integer not null check (total_lineas > 0),
  total_unidades  numeric not null check (total_unidades > 0),
  idempotency_key text unique,
  created_at      timestamptz not null default now()
);

create table if not exists public.despacho_construccion_detalle (
  id_detalle  bigint generated always as identity primary key,
  id_despacho bigint not null references public.despacho_construccion (id_despacho) on delete restrict,
  id_producto bigint not null references public.producto (id_producto),
  cantidad    numeric not null check (cantidad > 0),
  constraint despacho_construccion_detalle_producto_key unique (id_despacho, id_producto)
);

create index if not exists despacho_construccion_agencia_idx on public.despacho_construccion (id_agencia, fecha_despacho);
create index if not exists despacho_construccion_almacen_idx on public.despacho_construccion (id_almacen, fecha_despacho);
create index if not exists despacho_construccion_detalle_producto_idx on public.despacho_construccion_detalle (id_producto);

-- Cada salida del kardex queda enlazada a su despacho (y por él, a la agencia)
alter table public.movimiento
  add column if not exists id_despacho_construccion bigint references public.despacho_construccion (id_despacho);
create index if not exists movimiento_despacho_construccion_idx
  on public.movimiento (id_despacho_construccion) where id_despacho_construccion is not null;

-- Solo lectura directa: se escriben únicamente con registrar_despacho_construccion
alter table public.despacho_construccion enable row level security;
alter table public.despacho_construccion_detalle enable row level security;

drop policy if exists despacho_construccion_lectura on public.despacho_construccion;
create policy despacho_construccion_lectura on public.despacho_construccion
  for select to authenticated
  using (public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO', 'AUDITOR', 'COMPRADOR']));

drop policy if exists despacho_construccion_detalle_lectura on public.despacho_construccion_detalle;
create policy despacho_construccion_detalle_lectura on public.despacho_construccion_detalle
  for select to authenticated
  using (public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO', 'AUDITOR', 'COMPRADOR']));

-- ---------------------------------------------------------------------------
-- 4. Registrar el despacho
-- p_lineas = [{ "id_producto": 21, "cantidad": 40 }, ...]  (cantidad en unidades)
-- Por caja: descuenta del conteo y rearma cajas cerradas + caja abierta.
-- Paletizado: descuenta primero del pucho y luego de las paletas completas más antiguas;
--   la paleta que queda a medias pasa a ser el pucho (sigue habiendo máximo uno).
-- Serializado: no se despacha aquí (va por unidad desde Movimientos).
-- ---------------------------------------------------------------------------
create or replace function public.registrar_despacho_construccion(
  p_id_almacen      bigint,
  p_id_agencia      bigint,
  p_lineas          jsonb,
  p_fecha           date default null,
  p_documento       text default null,
  p_observacion     text default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hoy         date := (now() at time zone 'America/Lima')::date;
  v_fecha       date := coalesce(p_fecha, (now() at time zone 'America/Lima')::date);
  v_id_usuario  bigint;
  v_agencia     text;
  v_almacen     text;
  v_existente   record;
  v_id_despacho bigint;
  v_codigo      text;
  v_linea       jsonb;
  v_id_producto bigint;
  v_cantidad    numeric;
  v_sku         text;
  v_nombre      text;
  v_linea_cat   text;
  v_modo        text;
  v_upc         integer;
  v_stock       numeric;
  v_disponible  numeric;
  v_restante    numeric;
  v_toma        numeric;
  v_queda       numeric;
  v_paleta      record;
  v_motivo      text;
  v_total_u     numeric := 0;
  v_total_l     integer := 0;
  v_resumen     jsonb := '[]'::jsonb;
begin
  -- A. Permisos y datos de cabecera
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Solo Administrador u Operario pueden registrar despachos.' using errcode = '42501';
  end if;

  select u.id_usuario into v_id_usuario
    from public.usuario u
   where u.auth_user_id = auth.uid() and u.activo = true
   limit 1;
  if v_id_usuario is null then
    raise exception 'Tu usuario no tiene un perfil activo.';
  end if;

  -- Reintento del mismo envío (doble clic, red lenta): devuelve el despacho ya registrado
  if nullif(trim(p_idempotency_key), '') is not null then
    select d.id_despacho, d.codigo into v_existente
      from public.despacho_construccion d
     where d.idempotency_key = trim(p_idempotency_key);
    if found then
      return jsonb_build_object('ok', true, 'repetido', true, 'id_despacho', v_existente.id_despacho, 'codigo', v_existente.codigo);
    end if;
  end if;

  select a.nombre into v_almacen from public.almacen a where a.id_almacen = p_id_almacen and a.activo = true;
  if v_almacen is null then
    raise exception 'El almacén de origen no existe o está inactivo.';
  end if;

  select ag.nombre into v_agencia from public.agencia ag where ag.id_agencia = p_id_agencia and ag.activo = true;
  if v_agencia is null then
    raise exception 'Elige una agencia activa de la lista.';
  end if;

  if v_fecha > v_hoy then
    raise exception 'La fecha del despacho no puede ser futura.';
  end if;

  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'Agrega al menos un producto al despacho.';
  end if;

  if (select count(*) from jsonb_array_elements(p_lineas) l)
     <> (select count(distinct (l ->> 'id_producto')) from jsonb_array_elements(p_lineas) l) then
    raise exception 'Un producto aparece dos veces en el despacho: junta sus cantidades en una línea.';
  end if;

  -- B. Cabecera
  v_codigo := format('DC-%s-%s', to_char(v_fecha, 'YYYY'), lpad(nextval('public.despacho_construccion_numero_seq')::text, 5, '0'));

  insert into public.despacho_construccion (
    codigo, id_agencia, id_almacen, fecha_despacho, documento_ref, observacion,
    id_usuario, total_lineas, total_unidades, idempotency_key
  ) values (
    v_codigo, p_id_agencia, p_id_almacen, v_fecha, nullif(trim(p_documento), ''), nullif(trim(p_observacion), ''),
    v_id_usuario, jsonb_array_length(p_lineas), 1, nullif(trim(p_idempotency_key), '')
  ) returning id_despacho into v_id_despacho;

  v_motivo := format('Despacho de construcción %s a la agencia %s', v_codigo, v_agencia)
              || coalesce('. Doc: ' || nullif(trim(p_documento), ''), '');

  -- C. Líneas
  for v_linea in select * from jsonb_array_elements(p_lineas) loop
    v_id_producto := nullif(v_linea ->> 'id_producto', '')::bigint;
    v_cantidad    := nullif(v_linea ->> 'cantidad', '')::numeric;

    if v_id_producto is null or v_cantidad is null or v_cantidad <= 0 then
      raise exception 'Cada línea necesita un producto y una cantidad mayor a cero.';
    end if;
    if v_cantidad <> trunc(v_cantidad) then
      raise exception 'Las cantidades van en unidades enteras.';
    end if;

    select p.sku, p.nombre, c.linea, c.modo_manejo, r.unidades_por_caja
      into v_sku, v_nombre, v_linea_cat, v_modo, v_upc
      from public.producto p
      join public.categoria c on c.id_categoria = p.id_categoria
      left join public.regla_empaque r on r.id_producto = p.id_producto
     where p.id_producto = v_id_producto and p.activo = true;

    if v_sku is null then
      raise exception 'El producto % no existe o está inactivo.', v_id_producto;
    end if;
    if v_linea_cat <> 'CONSTRUCCION' then
      raise exception '% (%) no es material de construcción: se despacha desde Movimientos.', v_nombre, v_sku;
    end if;
    if v_modo not in ('PICKING_CAJA', 'PALETIZADO') then
      raise exception '% (%) se controla por número de serie: despáchalo por unidad desde Movimientos.', v_nombre, v_sku;
    end if;
    v_upc := coalesce(v_upc, 1);

    select i.stock_real into v_stock
      from public.inventario i
     where i.id_producto = v_id_producto and i.id_almacen = p_id_almacen
       for update;
    v_stock := coalesce(v_stock, 0);

    if v_modo = 'PICKING_CAJA' then
      if v_cantidad > v_stock then
        raise exception 'No hay suficiente %: pides % y hay % en %.', v_nombre, trim_scale(v_cantidad), trim_scale(v_stock), v_almacen;
      end if;

      v_queda := v_stock - v_cantidad;
      update public.inventario
         set stock_real            = v_queda,
             cajas_cerradas        = floor(v_queda / v_upc)::integer,
             unidades_caja_abierta = v_queda - floor(v_queda / v_upc) * v_upc,
             consumo_abs           = coalesce(consumo_abs, 0) + v_cantidad,
             estado_semaforo       = case when v_queda <= 0 then 'ROJO' when v_queda <= stock_minimo then 'AMARILLO' else 'VERDE' end
       where id_producto = v_id_producto and id_almacen = p_id_almacen;

      insert into public.movimiento (id_usuario, id_producto, tipo, cantidad_afectada, motivo, id_despacho_construccion)
      values (v_id_usuario, v_id_producto, 'SALIDA', v_cantidad, v_motivo, v_id_despacho);

    else
      -- Paletizado: lo disponible es lo que hay en paletas activas del almacén
      select coalesce(sum(e.cantidad_actual), 0) into v_disponible
        from public.etiqueta_rfid e
       where e.id_producto = v_id_producto and e.id_almacen_actual = p_id_almacen and e.estado = 'ACTIVA';

      if v_cantidad > v_disponible then
        raise exception 'No hay suficiente %: pides % y hay % en paletas de %.', v_nombre, trim_scale(v_cantidad), trim_scale(v_disponible), v_almacen;
      end if;

      v_restante := v_cantidad;
      for v_paleta in
        select e.id_etiqueta, e.uid_tag, e.cantidad_actual
          from public.etiqueta_rfid e
         where e.id_producto = v_id_producto and e.id_almacen_actual = p_id_almacen and e.estado = 'ACTIVA'
         order by (e.tipo_paleta = 'PUCHO') desc, e.fecha_enrolamiento, e.id_etiqueta
           for update
      loop
        exit when v_restante <= 0;
        v_toma  := least(v_restante, v_paleta.cantidad_actual);
        v_queda := v_paleta.cantidad_actual - v_toma;

        if v_queda <= 0 then
          update public.etiqueta_rfid
             set estado = 'VACIA', cantidad_paquetes = 0, cantidad_actual = 0, unidades_sueltas = 0
           where id_etiqueta = v_paleta.id_etiqueta;
        else
          update public.etiqueta_rfid
             set tipo_paleta       = 'PUCHO',
                 cantidad_actual   = v_queda,
                 cantidad_paquetes = floor(v_queda / v_upc)::integer,
                 unidades_sueltas  = v_queda - floor(v_queda / v_upc) * v_upc
           where id_etiqueta = v_paleta.id_etiqueta;
        end if;

        insert into public.movimiento (id_usuario, id_etiqueta, id_producto, tipo, cantidad_afectada, motivo, id_despacho_construccion)
        values (v_id_usuario, v_paleta.id_etiqueta, v_id_producto, 'SALIDA', v_toma,
                v_motivo || format('. Paleta %s', v_paleta.uid_tag), v_id_despacho);

        v_restante := v_restante - v_toma;
      end loop;

      v_queda := greatest(0, v_stock - v_cantidad);
      update public.inventario
         set stock_real      = v_queda,
             consumo_abs     = coalesce(consumo_abs, 0) + v_cantidad,
             estado_semaforo = case when v_queda <= 0 then 'ROJO' when v_queda <= stock_minimo then 'AMARILLO' else 'VERDE' end
       where id_producto = v_id_producto and id_almacen = p_id_almacen;
    end if;

    insert into public.despacho_construccion_detalle (id_despacho, id_producto, cantidad)
    values (v_id_despacho, v_id_producto, v_cantidad);

    v_total_u := v_total_u + v_cantidad;
    v_total_l := v_total_l + 1;
    v_resumen := v_resumen || jsonb_build_object('sku', v_sku, 'producto', v_nombre, 'cantidad', v_cantidad, 'queda', v_queda);
  end loop;

  update public.despacho_construccion
     set total_unidades = v_total_u, total_lineas = v_total_l
   where id_despacho = v_id_despacho;

  return jsonb_build_object(
    'ok', true,
    'id_despacho', v_id_despacho,
    'codigo', v_codigo,
    'agencia', v_agencia,
    'total_lineas', v_total_l,
    'total_unidades', v_total_u,
    'lineas', v_resumen
  );
end;
$$;

revoke all on function public.registrar_despacho_construccion(bigint, bigint, jsonb, date, text, text, text) from public, anon;
grant execute on function public.registrar_despacho_construccion(bigint, bigint, jsonb, date, text, text, text) to authenticated;
