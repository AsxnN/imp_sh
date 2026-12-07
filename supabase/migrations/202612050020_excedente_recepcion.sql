-- MOD-04 / MOD-02: excedentes que llegan en el contenedor y unión de cajas con el pucho del almacén.
--
-- Regla: un solo pucho por producto y almacén. Cuando entran cajas sueltas (pucho de la orden, excedente
-- o ingreso desde Inventario) se suman primero al pucho que ya existe; si se completa pasa a paleta
-- completa y lo que sobra forma paletas o un pucho nuevo con los tags que se indiquen (en recepción,
-- los códigos de contingencia de la orden).
--
-- Excedente en recepción:
--   * Se ingresa ahora (se sube al ERP en ese momento): entra al stock con la regla de arriba.
--   * Se sube al ERP después: solo se anota; el stock se suma luego desde Inventario > Ingresar.
--
-- Objetos:
--   excedente_recepcion                 tabla de excedentes anotados por orden y producto
--   sumar_cajas_paletizado(...)          núcleo: suma cajas uniendo con el pucho (también lo usa Inventario)
--   preparar_sesion_recepcion(...)       validaciones de recepción y sesión activa (interna)
--   registrar_lecturas_sesion(...)       lecturas de la sesión y totales (interna)
--   registrar_paleta_recepcion(...)      redefinida: el pucho usa el núcleo
--   registrar_excedente_recepcion(...)   nuevo: ingresa o anota el excedente

-- ---------------------------------------------------------------------------------------------
-- 1. Tabla de excedentes
-- ---------------------------------------------------------------------------------------------
create table if not exists public.excedente_recepcion (
  id_excedente bigint generated always as identity primary key,
  id_orden bigint not null references public.orden_importacion(id_orden) on delete cascade,
  id_producto bigint not null references public.producto(id_producto),
  id_almacen bigint not null references public.almacen(id_almacen),
  cajas integer not null check (cajas > 0),
  unidades numeric not null default 0 check (unidades >= 0),
  estado text not null default 'PENDIENTE_ERP' check (estado in ('PENDIENTE_ERP', 'INGRESADO')),
  tags text[] not null default '{}',
  id_usuario bigint references public.usuario(id_usuario),
  fecha timestamptz not null default now(),
  notas text
);

create index if not exists excedente_recepcion_orden_idx on public.excedente_recepcion (id_orden);
create index if not exists excedente_recepcion_producto_idx on public.excedente_recepcion (id_producto);

alter table public.excedente_recepcion enable row level security;

drop policy if exists excedente_recepcion_select on public.excedente_recepcion;
create policy excedente_recepcion_select on public.excedente_recepcion
  for select to authenticated using (true);
-- Se escribe solo por las funciones de abajo.

-- ---------------------------------------------------------------------------------------------
-- 2. Núcleo: sumar cajas a un producto paletizado uniéndolas con el pucho del almacén
-- ---------------------------------------------------------------------------------------------
create or replace function public.sumar_cajas_paletizado(
  p_id_producto bigint,
  p_id_almacen bigint,
  p_cajas integer,
  p_tags text[],
  p_motivo text default null,
  p_id_sesion bigint default null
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
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Solo Administrador u Operario pueden ingresar stock.';
  end if;
  if p_cajas is null or p_cajas <= 0 then
    raise exception 'Indica cuántas cajas entran.';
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

  -- Tags en orden, sin vacíos ni repetidos
  foreach v_t in array coalesce(p_tags, '{}'::text[]) loop
    v_t := upper(trim(coalesce(v_t, '')));
    if v_t <> '' and not (v_t = any (v_tags)) then
      v_tags := v_tags || v_t;
    end if;
  end loop;

  -- ¿Hay pucho en el almacén?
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

  -- Tags que harán falta para las paletas nuevas (completas + pucho final)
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

revoke all on function public.sumar_cajas_paletizado(bigint, bigint, integer, text[], text, bigint) from public, anon;
grant execute on function public.sumar_cajas_paletizado(bigint, bigint, integer, text[], text, bigint) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Validaciones de recepción y sesión activa (interna)
-- ---------------------------------------------------------------------------------------------
create or replace function public.preparar_sesion_recepcion(
  p_id_orden bigint,
  p_id_producto bigint,
  p_id_almacen bigint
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
  if v_modo <> 'PALETIZADO' then
    raise exception 'Este producto se maneja como % y no se recibe por paleta con tag.', v_modo;
  end if;

  select r.unidades_por_caja, coalesce(r.cajas_por_camada, 1) * coalesce(r.numero_camadas, 1)
  into v_upc, v_por
  from public.regla_empaque r where r.id_producto = p_id_producto;
  if v_upc is null then
    raise exception 'Este producto aún no tiene su empaque: anótalo en el packing list de la orden % (unidades por caja, cajas por cama y camas por paleta).', v_orden.numero_orden;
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
    'numero_orden', v_orden.numero_orden,
    'numero_contenedor', v_orden.numero_contenedor_recepcion,
    'id_contenedor', v_orden.id_contenedor_recepcion,
    'upc', v_upc,
    'por_paleta', v_por
  );
end;
$function$;

revoke all on function public.preparar_sesion_recepcion(bigint, bigint, bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Lecturas de la sesión (si el tag ya se leyó en la sesión, se le suman las cajas) y totales
-- ---------------------------------------------------------------------------------------------
create or replace function public.registrar_lecturas_sesion(
  p_id_sesion bigint,
  p_items jsonb,
  p_id_contenedor bigint
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_it jsonb;
begin
  for v_it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    insert into public.recepcion_lectura (id_sesion, id_etiqueta, uid_tag, tipo_carga, cantidad_paquetes,
      cantidad_unidades, valido, id_contenedor)
    values (p_id_sesion, (v_it->>'id_etiqueta')::bigint, v_it->>'uid_tag', (v_it->>'tipo')::public.tipo_paleta,
      (v_it->>'cajas')::integer, (v_it->>'unidades')::numeric, true, p_id_contenedor)
    on conflict (id_sesion, uid_tag) do update set
      cantidad_paquetes = public.recepcion_lectura.cantidad_paquetes + excluded.cantidad_paquetes,
      cantidad_unidades = public.recepcion_lectura.cantidad_unidades + excluded.cantidad_unidades,
      tipo_carga = excluded.tipo_carga;
  end loop;

  update public.sesion_recepcion s set
    total_paletas_completas = (select count(*) from public.recepcion_lectura l
                               where l.id_sesion = s.id_sesion and l.tipo_carga = 'COMPLETO'),
    total_paquetes_puchos = (select coalesce(sum(l.cantidad_paquetes), 0) from public.recepcion_lectura l
                             where l.id_sesion = s.id_sesion and l.tipo_carga = 'PUCHO'),
    fecha_ultima_actividad = now()
  where s.id_sesion = p_id_sesion;
end;
$function$;

revoke all on function public.registrar_lecturas_sesion(bigint, jsonb, bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. Registrar paleta en recepción (redefinida)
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
  v_ctx := public.preparar_sesion_recepcion(p_id_orden, p_id_producto, p_id_almacen);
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
    -- Se une con el pucho del almacén; el tag que llega solo se usa si sobran cajas
    v_res := public.sumar_cajas_paletizado(p_id_producto, p_id_almacen, p_empaques, array[v_uid], v_motivo, v_id_sesion);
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

-- ---------------------------------------------------------------------------------------------
-- 6. Excedente en recepción: se ingresa ahora o se anota para subirlo después
-- ---------------------------------------------------------------------------------------------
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

  v_ctx := public.preparar_sesion_recepcion(p_id_orden, p_id_producto, p_id_almacen);
  v_id_sesion := (v_ctx->>'id_sesion')::bigint;

  if coalesce(p_ingresar, false) then
    v_res := public.sumar_cajas_paletizado(
      p_id_producto, p_id_almacen, p_cajas, p_tags,
      format('Excedente de la orden %s, contenedor %s', v_ctx->>'numero_orden', v_ctx->>'numero_contenedor'),
      v_id_sesion);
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
