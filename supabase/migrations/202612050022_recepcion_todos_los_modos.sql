-- MOD-04 / MOD-02: recepción de todos los modos de manejo y trazabilidad de cada paleta con su orden.
--
-- 1. Trazabilidad
--    etiqueta_rfid.id_orden_origen       orden con la que se creó el tag (paleta o pucho).
--    unidad_serializada.id_orden_origen  orden con la que llegó el equipo.
--    etiqueta_aporte_orden               qué órdenes aportaron cajas a cada tag (al unir puchos un tag
--                                        puede tener cajas de varias órdenes).
-- 2. Recepción de productos que no van en paleta con tag
--    recepcion_item                      lo recibido de productos por caja, serializados y sueltos en campo.
--    registrar_item_recepcion(...)       entra al stock con registrar_ingreso_inventario y queda en la sesión.
-- 3. preparar_sesion_recepcion acepta todos los modos (p_solo_paletizado); sumar_cajas_paletizado
--    recibe la orden (p_id_orden) para anotar el aporte; liquidar_recepcion_orden cuenta también los ítems.

-- ---------------------------------------------------------------------------------------------
-- 1. Trazabilidad paleta / equipo con su orden
-- ---------------------------------------------------------------------------------------------
alter table public.etiqueta_rfid
  add column if not exists id_orden_origen bigint references public.orden_importacion(id_orden) on delete set null;
create index if not exists etiqueta_rfid_orden_origen_idx on public.etiqueta_rfid (id_orden_origen);

alter table public.unidad_serializada
  add column if not exists id_orden_origen bigint references public.orden_importacion(id_orden) on delete set null;
create index if not exists unidad_serializada_orden_origen_idx on public.unidad_serializada (id_orden_origen);

create table if not exists public.etiqueta_aporte_orden (
  id_aporte bigint generated always as identity primary key,
  id_etiqueta bigint not null references public.etiqueta_rfid(id_etiqueta) on delete cascade,
  id_orden bigint not null references public.orden_importacion(id_orden) on delete cascade,
  id_sesion bigint references public.sesion_recepcion(id_sesion) on delete set null,
  cajas integer not null default 0,
  unidades numeric not null default 0,
  motivo text,
  fecha timestamptz not null default now()
);
create index if not exists etiqueta_aporte_orden_etiqueta_idx on public.etiqueta_aporte_orden (id_etiqueta);
create index if not exists etiqueta_aporte_orden_orden_idx on public.etiqueta_aporte_orden (id_orden);

alter table public.etiqueta_aporte_orden enable row level security;
drop policy if exists etiqueta_aporte_orden_select on public.etiqueta_aporte_orden;
create policy etiqueta_aporte_orden_select on public.etiqueta_aporte_orden
  for select to authenticated using (true);

-- Anota el aporte de una orden a un tag; si el tag es nuevo, la orden queda como su origen
create or replace function public.registrar_aporte_orden(
  p_id_etiqueta bigint,
  p_id_orden bigint,
  p_id_sesion bigint,
  p_cajas integer,
  p_unidades numeric,
  p_nueva boolean,
  p_motivo text default null
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if p_id_etiqueta is null or p_id_orden is null then
    return;
  end if;
  insert into public.etiqueta_aporte_orden (id_etiqueta, id_orden, id_sesion, cajas, unidades, motivo)
  values (p_id_etiqueta, p_id_orden, p_id_sesion, coalesce(p_cajas, 0), coalesce(p_unidades, 0), p_motivo);
  if p_nueva then
    update public.etiqueta_rfid set id_orden_origen = p_id_orden where id_etiqueta = p_id_etiqueta;
  end if;
end;
$function$;
revoke all on function public.registrar_aporte_orden(bigint, bigint, bigint, integer, numeric, boolean, text) from public, anon, authenticated;

-- Historial: lo ya recibido por sesión de recepción
insert into public.etiqueta_aporte_orden (id_etiqueta, id_orden, id_sesion, cajas, unidades, motivo, fecha)
select m.id_etiqueta, s.id_orden, m.id_sesion,
  coalesce(round(m.cantidad_afectada / nullif(r.unidades_por_caja, 0))::integer, 0),
  m.cantidad_afectada, m.motivo, m.fecha_hora
from public.movimiento m
join public.sesion_recepcion s on s.id_sesion = m.id_sesion
left join public.regla_empaque r on r.id_producto = m.id_producto
where m.id_etiqueta is not null
  and m.tipo in ('INGRESO_COMPLETO', 'INGRESO_PUCHO')
  and not exists (select 1 from public.etiqueta_aporte_orden a where a.id_etiqueta = m.id_etiqueta and a.id_sesion = m.id_sesion);

update public.etiqueta_rfid e set id_orden_origen = x.id_orden
from (
  select distinct on (m.id_etiqueta) m.id_etiqueta, s.id_orden, m.id_sesion
  from public.movimiento m
  left join public.sesion_recepcion s on s.id_sesion = m.id_sesion
  where m.id_etiqueta is not null and m.tipo in ('INGRESO_COMPLETO', 'INGRESO_PUCHO')
  order by m.id_etiqueta, m.id_movimiento
) x
where e.id_etiqueta = x.id_etiqueta and x.id_orden is not null and e.id_orden_origen is null;

-- ---------------------------------------------------------------------------------------------
-- 2. Validaciones de recepción para todos los modos
-- ---------------------------------------------------------------------------------------------
drop function if exists public.preparar_sesion_recepcion(bigint, bigint, bigint);

create or replace function public.preparar_sesion_recepcion(
  p_id_orden bigint,
  p_id_producto bigint,
  p_id_almacen bigint,
  p_solo_paletizado boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_orden record;
  v_id_usuario bigint;
  v_modo varchar;
  v_upc integer;
  v_por integer;
  v_id_sesion bigint;
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Solo Administrador u Operario pueden recibir mercadería.';
  end if;

  select id_usuario into v_id_usuario from public.usuario where auth_user_id = auth.uid() and activo;
  if v_id_usuario is null then
    raise exception 'Tu usuario no está registrado o está inactivo.';
  end if;

  select id_orden, numero_orden, estado, id_contenedor_recepcion, numero_contenedor_recepcion into v_orden
  from public.orden_importacion where id_orden = p_id_orden;
  if not found then
    raise exception 'La orden % no existe.', p_id_orden;
  end if;
  if v_orden.estado <> 'TRANSITO' then
    raise exception 'La orden % no está en tránsito: no se puede recibir.', v_orden.numero_orden;
  end if;
  if v_orden.numero_contenedor_recepcion is null then
    raise exception 'Vincula primero el contenedor que se descarga para la orden %.', v_orden.numero_orden;
  end if;
  if not exists (select 1 from public.detalle_orden where id_orden = p_id_orden and id_producto = p_id_producto) then
    raise exception 'El producto no pertenece a la orden %.', v_orden.numero_orden;
  end if;

  select coalesce(c.modo_manejo, 'PALETIZADO') into v_modo
  from public.producto p left join public.categoria c on c.id_categoria = p.id_categoria
  where p.id_producto = p_id_producto;

  if p_solo_paletizado and v_modo <> 'PALETIZADO' then
    raise exception 'Este producto se maneja como % y no se recibe por paleta con tag.', v_modo;
  end if;
  if not p_solo_paletizado and v_modo = 'PALETIZADO' then
    raise exception 'Este producto es paletizado: se recibe por paleta con su tag.';
  end if;

  select r.unidades_por_caja, coalesce(r.cajas_por_camada, 1) * coalesce(r.numero_camadas, 1)
  into v_upc, v_por
  from public.regla_empaque r where r.id_producto = p_id_producto;

  if v_modo = 'PALETIZADO' and v_upc is null then
    raise exception 'Este producto aún no tiene su empaque: anótalo en el packing list de la orden % (unidades por caja, cajas por cama y camas por paleta).', v_orden.numero_orden;
  end if;
  if v_modo = 'PICKING_CAJA' and v_upc is null then
    raise exception 'Este producto aún no tiene cuántas unidades trae cada caja: anótalo en el packing list de la orden %.', v_orden.numero_orden;
  end if;

  select id_sesion into v_id_sesion
  from public.sesion_recepcion
  where id_orden = p_id_orden and id_producto = p_id_producto and id_almacen = p_id_almacen and estado = 'ACTIVA'
  for update;

  if v_id_sesion is null then
    insert into public.sesion_recepcion (id_orden, id_producto, id_almacen, id_usuario, estado, id_contenedor)
    values (p_id_orden, p_id_producto, p_id_almacen, v_id_usuario, 'ACTIVA', v_orden.id_contenedor_recepcion)
    returning id_sesion into v_id_sesion;
  end if;

  return jsonb_build_object(
    'id_sesion', v_id_sesion,
    'id_usuario', v_id_usuario,
    'id_orden', v_orden.id_orden,
    'numero_orden', v_orden.numero_orden,
    'numero_contenedor', v_orden.numero_contenedor_recepcion,
    'id_contenedor', v_orden.id_contenedor_recepcion,
    'modo', v_modo,
    'upc', v_upc,
    'por_paleta', v_por
  );
end;
$function$;
revoke all on function public.preparar_sesion_recepcion(bigint, bigint, bigint, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Núcleo de cajas paletizadas con la orden que aporta
-- ---------------------------------------------------------------------------------------------
drop function if exists public.sumar_cajas_paletizado(bigint, bigint, integer, text[], text, bigint);

create or replace function public.sumar_cajas_paletizado(
  p_id_producto bigint,
  p_id_almacen bigint,
  p_cajas integer,
  p_tags text[],
  p_motivo text default null,
  p_id_sesion bigint default null,
  p_id_orden bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_id_usuario bigint;
  v_modo varchar;
  v_upc integer;
  v_por integer;
  v_tags text[] := '{}';
  v_t text;
  v_pucho record;
  v_hay_pucho boolean;
  v_resto integer;
  v_a integer;
  v_completada boolean;
  v_unid numeric;
  v_stock numeric;
  v_minimo numeric;
  v_necesarios integer;
  v_i integer := 1;
  v_uid text;
  v_tipo public.tipo_paleta;
  v_res jsonb;
  v_id bigint;
  v_items jsonb := '[]'::jsonb;
  v_motivo text := coalesce(nullif(trim(p_motivo), ''), 'Ingreso de stock');
  v_orden bigint := p_id_orden;
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Solo Administrador u Operario pueden ingresar stock.';
  end if;
  if p_cajas is null or p_cajas <= 0 then
    raise exception 'Indica cuántas cajas entran.';
  end if;

  if v_orden is null and p_id_sesion is not null then
    select id_orden into v_orden from public.sesion_recepcion where id_sesion = p_id_sesion;
  end if;

  select id_usuario into v_id_usuario from public.usuario where auth_user_id = auth.uid();

  select coalesce(c.modo_manejo, 'PALETIZADO'), r.unidades_por_caja,
         coalesce(r.cajas_por_camada, 1) * coalesce(r.numero_camadas, 1)
  into v_modo, v_upc, v_por
  from public.producto p
  left join public.categoria c on c.id_categoria = p.id_categoria
  left join public.regla_empaque r on r.id_producto = p.id_producto
  where p.id_producto = p_id_producto;
  if not found then
    raise exception 'Producto % no encontrado.', p_id_producto;
  end if;
  if v_modo <> 'PALETIZADO' then
    raise exception 'Este producto se maneja como % y no por paleta.', v_modo;
  end if;
  if v_upc is null then
    raise exception 'Este producto aún no tiene su empaque: anota unidades por caja, cajas por cama y camas por paleta.';
  end if;

  foreach v_t in array coalesce(p_tags, '{}'::text[]) loop
    v_t := upper(trim(coalesce(v_t, '')));
    if v_t <> '' and not (v_t = any (v_tags)) then
      v_tags := v_tags || v_t;
    end if;
  end loop;

  select id_etiqueta, uid_tag, cantidad_paquetes, unidades_sueltas into v_pucho
  from public.etiqueta_rfid
  where id_producto = p_id_producto and id_almacen_actual = p_id_almacen and tipo_paleta = 'PUCHO' and estado = 'ACTIVA'
  for update;
  v_hay_pucho := found;

  v_resto := p_cajas;
  v_a := 0;
  if v_hay_pucho then
    v_a := least(v_resto, v_por - coalesce(v_pucho.cantidad_paquetes, 0));
    v_resto := v_resto - v_a;
  end if;

  v_necesarios := (v_resto / v_por) + case when mod(v_resto, v_por) > 0 then 1 else 0 end;
  if v_necesarios > coalesce(array_length(v_tags, 1), 0) then
    raise exception 'Hacen falta % código(s) libres para las paletas nuevas y solo hay %: no se ingresó nada.',
      v_necesarios, coalesce(array_length(v_tags, 1), 0);
  end if;

  -- 1) Unir con el pucho existente
  if v_hay_pucho and v_a > 0 then
    v_completada := coalesce(v_pucho.cantidad_paquetes, 0) + v_a >= v_por;
    if v_completada and coalesce(v_pucho.unidades_sueltas, 0) > 0 then
      raise exception 'El pucho % tiene una caja abierta (% u sueltas): ciérrala o despáchala antes de unirle cajas.',
        v_pucho.uid_tag, v_pucho.unidades_sueltas;
    end if;
    v_unid := v_a * v_upc;

    update public.etiqueta_rfid set
      cantidad_paquetes = coalesce(cantidad_paquetes, 0) + v_a,
      cantidad_actual = coalesce(cantidad_actual, 0) + v_unid,
      tipo_paleta = case when v_completada then 'COMPLETO'::public.tipo_paleta else 'PUCHO'::public.tipo_paleta end,
      notas = format('Se le unieron %s cajas', v_a)
    where id_etiqueta = v_pucho.id_etiqueta;

    insert into public.inventario (id_producto, id_almacen, stock_real, stock_minimo, estado_semaforo)
    values (p_id_producto, p_id_almacen, v_unid, v_por * v_upc, 'VERDE')
    on conflict (id_producto, id_almacen) do update set stock_real = public.inventario.stock_real + excluded.stock_real
    returning stock_real, stock_minimo into v_stock, v_minimo;

    update public.inventario set estado_semaforo = case
        when v_stock <= 0 then 'ROJO' when v_stock <= v_minimo then 'AMARILLO' else 'VERDE' end
    where id_producto = p_id_producto and id_almacen = p_id_almacen;

    insert into public.movimiento (id_usuario, id_etiqueta, id_producto, tipo, cantidad_afectada, destino_almacen, motivo, id_sesion)
    values (v_id_usuario, v_pucho.id_etiqueta, p_id_producto, 'INGRESO_PUCHO', v_unid, p_id_almacen,
      format('%s · %s cajas unidas al pucho %s%s', v_motivo, v_a, v_pucho.uid_tag,
        case when v_completada then ', que queda como paleta completa' else '' end),
      p_id_sesion);

    perform public.registrar_aporte_orden(v_pucho.id_etiqueta, v_orden, p_id_sesion, v_a, v_unid, false, v_motivo);

    v_items := v_items || jsonb_build_object(
      'uid_tag', v_pucho.uid_tag, 'id_etiqueta', v_pucho.id_etiqueta, 'cajas', v_a, 'unidades', v_unid,
      'tipo', case when v_completada then 'COMPLETO' else 'PUCHO' end, 'unido', true);
  end if;

  -- 2) Lo que sobra: paletas completas y, al final, un solo pucho
  while v_resto > 0 loop
    v_uid := v_tags[v_i];
    v_i := v_i + 1;
    if v_resto >= v_por then
      v_tipo := 'COMPLETO';
      v_a := v_por;
    else
      v_tipo := 'PUCHO';
      v_a := v_resto;
    end if;

    v_res := public.registrar_ingreso_inventario(
      p_id_producto, p_id_almacen,
      jsonb_build_object('uid_tag', v_uid, 'tipo_paleta', v_tipo::text, 'empaques', v_a, 'unidades_sueltas', 0),
      v_motivo);
    v_id := (v_res->>'id_etiqueta')::bigint;

    if p_id_sesion is not null then
      update public.movimiento set id_sesion = p_id_sesion
      where id_movimiento = (
        select max(id_movimiento) from public.movimiento
        where id_etiqueta = v_id and tipo in ('INGRESO_COMPLETO', 'INGRESO_PUCHO') and id_sesion is null
      );
    end if;

    perform public.registrar_aporte_orden(v_id, v_orden, p_id_sesion, v_a, (v_res->>'unidades')::numeric, true, v_motivo);

    v_items := v_items || jsonb_build_object(
      'uid_tag', v_uid, 'id_etiqueta', v_id, 'cajas', v_a, 'unidades', (v_res->>'unidades')::numeric,
      'tipo', v_tipo::text, 'unido', false);
    v_resto := v_resto - v_a;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'cajas', p_cajas,
    'unidades', p_cajas * v_upc,
    'paletas', v_items,
    'tags_usados', coalesce(v_tags[1:v_i - 1], '{}'::text[])
  );
end;
$function$;

revoke all on function public.sumar_cajas_paletizado(bigint, bigint, integer, text[], text, bigint, bigint) from public, anon;
grant execute on function public.sumar_cajas_paletizado(bigint, bigint, integer, text[], text, bigint, bigint) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Paleta completa en recepción: queda ligada a su orden
-- ---------------------------------------------------------------------------------------------
create or replace function public.registrar_paleta_recepcion(
  p_id_orden bigint,
  p_id_producto bigint,
  p_id_almacen bigint,
  p_uid_tag text,
  p_tipo_paleta text default 'COMPLETO',
  p_empaques integer default null,
  p_unidades_sueltas numeric default 0
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_ctx jsonb;
  v_id_sesion bigint;
  v_motivo text;
  v_uid text := upper(trim(coalesce(p_uid_tag, '')));
  v_tipo public.tipo_paleta := coalesce(nullif(trim(p_tipo_paleta), ''), 'COMPLETO')::public.tipo_paleta;
  v_res jsonb;
  v_items jsonb;
  v_it jsonb;
  v_id bigint;
  v_paquetes integer;
  v_unido_a text;
  v_completada boolean := false;
  v_final text;
begin
  v_ctx := public.preparar_sesion_recepcion(p_id_orden, p_id_producto, p_id_almacen, true);
  v_id_sesion := (v_ctx->>'id_sesion')::bigint;
  v_motivo := format('Recepción orden %s, contenedor %s', v_ctx->>'numero_orden', v_ctx->>'numero_contenedor');

  if v_uid = '' then
    raise exception 'El código del tag es obligatorio.';
  end if;
  if exists (select 1 from public.recepcion_lectura where id_sesion = v_id_sesion and uid_tag = v_uid) then
    raise exception 'El tag % ya se registró en esta recepción.', v_uid;
  end if;

  if v_tipo = 'PUCHO' then
    if coalesce(p_empaques, 0) <= 0 then
      raise exception 'Indica cuántas cajas trae el pucho.';
    end if;
    if p_empaques >= (v_ctx->>'por_paleta')::integer then
      raise exception 'Un pucho debe tener menos de % cajas; con esa cantidad es una paleta completa.', v_ctx->>'por_paleta';
    end if;
    if coalesce(p_unidades_sueltas, 0) > 0 then
      raise exception 'En la recepción el pucho se registra solo con cajas cerradas.';
    end if;
    v_res := public.sumar_cajas_paletizado(p_id_producto, p_id_almacen, p_empaques, array[v_uid], v_motivo, v_id_sesion, p_id_orden);
    v_items := v_res->'paletas';
  else
    v_res := public.registrar_ingreso_inventario(
      p_id_producto, p_id_almacen,
      jsonb_build_object('uid_tag', v_uid, 'tipo_paleta', 'COMPLETO', 'empaques', null, 'unidades_sueltas', 0),
      v_motivo);
    v_id := (v_res->>'id_etiqueta')::bigint;
    select cantidad_paquetes into v_paquetes from public.etiqueta_rfid where id_etiqueta = v_id;
    update public.movimiento set id_sesion = v_id_sesion
    where id_movimiento = (
      select max(id_movimiento) from public.movimiento
      where id_etiqueta = v_id and tipo in ('INGRESO_COMPLETO', 'INGRESO_PUCHO') and id_sesion is null
    );
    perform public.registrar_aporte_orden(v_id, p_id_orden, v_id_sesion, coalesce(v_paquetes, 0),
      (v_res->>'unidades')::numeric, true, v_motivo);
    v_items := jsonb_build_array(jsonb_build_object(
      'uid_tag', v_uid, 'id_etiqueta', v_id, 'cajas', coalesce(v_paquetes, 0),
      'unidades', (v_res->>'unidades')::numeric, 'tipo', 'COMPLETO', 'unido', false));
  end if;

  perform public.registrar_lecturas_sesion(v_id_sesion, v_items, (v_ctx->>'id_contenedor')::bigint);

  for v_it in select * from jsonb_array_elements(v_items) loop
    if (v_it->>'unido')::boolean then
      v_unido_a := v_it->>'uid_tag';
      v_completada := v_it->>'tipo' = 'COMPLETO';
    else
      v_final := v_it->>'uid_tag';
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'id_sesion', v_id_sesion,
    'uid_tag', coalesce(v_final, v_unido_a),
    'cajas', (select coalesce(sum((x->>'cajas')::integer), 0) from jsonb_array_elements(v_items) x),
    'unidades', (select coalesce(sum((x->>'unidades')::numeric), 0) from jsonb_array_elements(v_items) x),
    'unido_a', v_unido_a,
    'completada', v_completada,
    'tag_sin_usar', case when v_final is null then v_uid else null end,
    'paletas', v_items,
    'numero_orden', v_ctx->>'numero_orden'
  );
end;
$function$;

revoke all on function public.registrar_paleta_recepcion(bigint, bigint, bigint, text, text, integer, numeric) from public, anon;
grant execute on function public.registrar_paleta_recepcion(bigint, bigint, bigint, text, text, integer, numeric) to authenticated;

-- Excedente ingresado ahora: la orden sale de la sesión (sin cambios de firma)
create or replace function public.registrar_excedente_recepcion(
  p_id_orden bigint,
  p_id_producto bigint,
  p_id_almacen bigint,
  p_cajas integer,
  p_ingresar boolean,
  p_tags text[] default '{}',
  p_notas text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_ctx jsonb;
  v_id_sesion bigint;
  v_res jsonb := null;
  v_items jsonb := '[]'::jsonb;
  v_tags text[] := '{}';
  v_id bigint;
begin
  if p_cajas is null or p_cajas <= 0 then
    raise exception 'Indica cuántas cajas llegaron de más.';
  end if;

  v_ctx := public.preparar_sesion_recepcion(p_id_orden, p_id_producto, p_id_almacen, true);
  v_id_sesion := (v_ctx->>'id_sesion')::bigint;

  if coalesce(p_ingresar, false) then
    v_res := public.sumar_cajas_paletizado(
      p_id_producto, p_id_almacen, p_cajas, p_tags,
      format('Excedente de la orden %s, contenedor %s', v_ctx->>'numero_orden', v_ctx->>'numero_contenedor'),
      v_id_sesion, p_id_orden);
    v_items := v_res->'paletas';
    v_tags := array(select jsonb_array_elements_text(v_res->'tags_usados'));
    perform public.registrar_lecturas_sesion(v_id_sesion, v_items, (v_ctx->>'id_contenedor')::bigint);
  end if;

  insert into public.excedente_recepcion (id_orden, id_producto, id_almacen, cajas, unidades, estado, tags, id_usuario, notas)
  values (p_id_orden, p_id_producto, p_id_almacen, p_cajas, p_cajas * (v_ctx->>'upc')::integer,
    case when coalesce(p_ingresar, false) then 'INGRESADO' else 'PENDIENTE_ERP' end,
    v_tags, (v_ctx->>'id_usuario')::bigint, nullif(trim(coalesce(p_notas, '')), ''))
  returning id_excedente into v_id;

  return jsonb_build_object(
    'ok', true,
    'id_excedente', v_id,
    'estado', case when coalesce(p_ingresar, false) then 'INGRESADO' else 'PENDIENTE_ERP' end,
    'cajas', p_cajas,
    'unidades', p_cajas * (v_ctx->>'upc')::integer,
    'paletas', v_items,
    'tags_usados', to_jsonb(v_tags)
  );
end;
$function$;

revoke all on function public.registrar_excedente_recepcion(bigint, bigint, bigint, integer, boolean, text[], text) from public, anon;
grant execute on function public.registrar_excedente_recepcion(bigint, bigint, bigint, integer, boolean, text[], text) to authenticated;

-- Excedente anotado que se ingresa después desde Inventario: también queda ligado a su orden
create or replace function public.ingresar_excedente_pendiente(
  p_id_excedente bigint,
  p_tags text[] default '{}',
  p_motivo text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_exc record;
  v_numero text;
  v_id_usuario bigint;
  v_res jsonb;
  v_tags text[];
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Solo Administrador u Operario pueden ingresar stock.';
  end if;

  select id_usuario into v_id_usuario from public.usuario where auth_user_id = auth.uid() and activo;
  if v_id_usuario is null then
    raise exception 'Tu usuario no está registrado o está inactivo.';
  end if;

  select * into v_exc from public.excedente_recepcion where id_excedente = p_id_excedente for update;
  if not found then
    raise exception 'El excedente % no existe.', p_id_excedente;
  end if;
  if v_exc.estado <> 'PENDIENTE_ERP' then
    raise exception 'Este excedente ya se ingresó.';
  end if;

  select numero_orden into v_numero from public.orden_importacion where id_orden = v_exc.id_orden;

  v_res := public.sumar_cajas_paletizado(
    v_exc.id_producto,
    v_exc.id_almacen,
    v_exc.cajas,
    coalesce(p_tags, '{}'::text[]),
    coalesce(nullif(trim(p_motivo), ''), format('Excedente de la orden %s', v_numero)),
    null,
    v_exc.id_orden
  );
  v_tags := array(select jsonb_array_elements_text(v_res->'tags_usados'));

  update public.excedente_recepcion set
    estado = 'INGRESADO',
    unidades = (v_res->>'unidades')::numeric,
    tags = v_tags,
    fecha_ingreso = now(),
    id_usuario_ingreso = v_id_usuario
  where id_excedente = p_id_excedente;

  return v_res || jsonb_build_object('id_excedente', p_id_excedente, 'numero_orden', v_numero);
end;
$function$;

revoke all on function public.ingresar_excedente_pendiente(bigint, text[], text) from public, anon;
grant execute on function public.ingresar_excedente_pendiente(bigint, text[], text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. Recepción de productos por caja, serializados y sueltos en campo
-- ---------------------------------------------------------------------------------------------
create table if not exists public.recepcion_item (
  id_item bigint generated always as identity primary key,
  id_sesion bigint not null references public.sesion_recepcion(id_sesion) on delete cascade,
  modo text not null check (modo in ('PICKING_CAJA', 'SERIALIZADO', 'SUELTO_CAMPO')),
  cajas integer not null default 0 check (cajas >= 0),
  unidades_sueltas integer not null default 0 check (unidades_sueltas >= 0),
  cantidad numeric not null check (cantidad > 0),
  numero_serie text,
  id_unidad bigint references public.unidad_serializada(id_unidad) on delete set null,
  id_contenedor bigint,
  id_usuario bigint references public.usuario(id_usuario),
  leido_en timestamptz not null default now()
);
create index if not exists recepcion_item_sesion_idx on public.recepcion_item (id_sesion);

alter table public.recepcion_item enable row level security;
drop policy if exists recepcion_item_select on public.recepcion_item;
create policy recepcion_item_select on public.recepcion_item
  for select to authenticated using (true);

create or replace function public.registrar_item_recepcion(
  p_id_orden bigint,
  p_id_producto bigint,
  p_id_almacen bigint,
  p_datos jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_ctx jsonb;
  v_id_sesion bigint;
  v_modo text;
  v_motivo text;
  v_datos jsonb;
  v_res jsonb;
  v_cajas integer := 0;
  v_sueltas integer := 0;
  v_serie text;
  v_id_unidad bigint;
  v_id_item bigint;
  v_cant numeric;
begin
  v_ctx := public.preparar_sesion_recepcion(p_id_orden, p_id_producto, p_id_almacen, false);
  v_id_sesion := (v_ctx->>'id_sesion')::bigint;
  v_modo := v_ctx->>'modo';
  v_motivo := format('Recepción orden %s, contenedor %s', v_ctx->>'numero_orden', v_ctx->>'numero_contenedor');

  if v_modo = 'PICKING_CAJA' then
    if coalesce(p_datos->>'cajas', '0') !~ '^\d+$' or coalesce(p_datos->>'unidades_sueltas', '0') !~ '^\d+$' then
      raise exception 'Las cajas y las unidades sueltas van en números enteros.';
    end if;
    v_cajas := coalesce((p_datos->>'cajas')::integer, 0);
    v_sueltas := coalesce((p_datos->>'unidades_sueltas')::integer, 0);
    v_datos := jsonb_build_object('cajas', v_cajas, 'unidades_sueltas', v_sueltas);
  elsif v_modo = 'SERIALIZADO' then
    v_serie := upper(trim(coalesce(p_datos->>'numero_serie', '')));
    v_datos := jsonb_build_object('numero_serie', v_serie, 'estado', coalesce(p_datos->>'estado', 'DISPONIBLE'));
  else
    if coalesce(p_datos->>'cantidad', '') !~ '^\d+$' then
      raise exception 'La cantidad va en números enteros.';
    end if;
    v_datos := jsonb_build_object('cantidad', (p_datos->>'cantidad')::integer);
  end if;

  v_res := public.registrar_ingreso_inventario(p_id_producto, p_id_almacen, v_datos, v_motivo);
  v_cant := (v_res->>'unidades')::numeric;

  update public.movimiento set id_sesion = v_id_sesion
  where id_movimiento = (
    select max(id_movimiento) from public.movimiento
    where id_producto = p_id_producto and destino_almacen = p_id_almacen and id_sesion is null
      and tipo = 'INGRESO_COMPLETO'
  );

  if v_modo = 'SERIALIZADO' then
    update public.unidad_serializada set id_orden_origen = p_id_orden
    where id_producto = p_id_producto and numero_serie = v_serie
    returning id_unidad into v_id_unidad;
  end if;

  insert into public.recepcion_item (id_sesion, modo, cajas, unidades_sueltas, cantidad, numero_serie, id_unidad,
    id_contenedor, id_usuario)
  values (v_id_sesion, v_modo, v_cajas, v_sueltas, v_cant, v_serie, v_id_unidad,
    (v_ctx->>'id_contenedor')::bigint, (v_ctx->>'id_usuario')::bigint)
  returning id_item into v_id_item;

  update public.sesion_recepcion set fecha_ultima_actividad = now() where id_sesion = v_id_sesion;

  return jsonb_build_object(
    'ok', true,
    'id_item', v_id_item,
    'id_sesion', v_id_sesion,
    'modo', v_modo,
    'cajas', v_cajas,
    'unidades_sueltas', v_sueltas,
    'cantidad', v_cant,
    'numero_serie', v_serie,
    'detalle', v_res->>'detalle',
    'numero_orden', v_ctx->>'numero_orden'
  );
end;
$function$;

revoke all on function public.registrar_item_recepcion(bigint, bigint, bigint, jsonb) from public, anon;
grant execute on function public.registrar_item_recepcion(bigint, bigint, bigint, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 6. Liquidar: cuenta paletas y también lo recibido sin paleta
-- ---------------------------------------------------------------------------------------------
create or replace function public.liquidar_recepcion_orden(
  p_id_orden bigint,
  p_dictamen text,
  p_observaciones text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_orden record;
  v_id_usuario bigint;
  v_paletas integer;
  v_items integer;
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Solo Administrador u Operario pueden liquidar una recepción.';
  end if;
  if p_dictamen not in ('COMPLETA', 'FALTANTES', 'SOBRANTES') then
    raise exception 'Dictamen no válido: %.', p_dictamen;
  end if;

  select id_usuario into v_id_usuario from public.usuario where auth_user_id = auth.uid() and activo;

  select id_orden, numero_orden, estado, id_contenedor_recepcion into v_orden
  from public.orden_importacion where id_orden = p_id_orden for update;
  if not found then
    raise exception 'La orden % no existe.', p_id_orden;
  end if;
  if v_orden.estado <> 'TRANSITO' then
    raise exception 'La orden % no está en tránsito: no se puede liquidar.', v_orden.numero_orden;
  end if;

  select count(*) into v_paletas
  from public.recepcion_lectura l join public.sesion_recepcion s on s.id_sesion = l.id_sesion
  where s.id_orden = p_id_orden and l.valido;
  select count(*) into v_items
  from public.recepcion_item i join public.sesion_recepcion s on s.id_sesion = i.id_sesion
  where s.id_orden = p_id_orden;
  if v_paletas + v_items = 0 then
    raise exception 'Registra al menos una paleta o ingreso antes de liquidar la orden %.', v_orden.numero_orden;
  end if;

  update public.sesion_recepcion set estado = 'FINALIZADA', fecha_finalizacion = now(), fecha_ultima_actividad = now()
  where id_orden = p_id_orden and estado <> 'FINALIZADA';

  update public.orden_importacion set
    estado = 'RECIBIDA',
    dictamen_recepcion = p_dictamen,
    observaciones_recepcion = nullif(trim(coalesce(p_observaciones, '')), ''),
    recibido_por = v_id_usuario,
    fecha_recepcion = now()
  where id_orden = p_id_orden;

  if v_orden.id_contenedor_recepcion is not null then
    update public.control_contenedor set estado = 'DESCARGADO'
    where id_contenedor = v_orden.id_contenedor_recepcion and estado in ('EN_PATIO', 'EN_DESCARGA');
  end if;

  return jsonb_build_object('ok', true, 'numero_orden', v_orden.numero_orden, 'paletas', v_paletas,
    'items', v_items, 'dictamen', p_dictamen);
end;
$function$;
