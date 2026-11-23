-- =============================================================================
-- Aprobada por el usuario y aplicada el 2026-11-19
-- MOD-04: cada paleta recibida queda ligada a su orden en la base
--
-- Hoy la pantalla de recepción crea la paleta con locationService.createPallet:
-- el stock entra, pero la paleta no sabe de qué orden vino, el contenedor y el
-- avance viven solo en el navegador (localStorage) y un Operario no puede pasar
-- la orden a RECIBIDA (la política de orden_importacion solo deja a Admin y
-- Comprador; el error se ignoraba).
--
-- Con esta migración la cadena queda en la base:
--   paleta (etiqueta_rfid)
--     → recepcion_lectura (tag, cajas, unidades, contenedor, hora)
--       → sesion_recepcion (orden + producto + almacén + usuario)
--         → orden_importacion (aprobación, foto de la OC del ERP, contenedor,
--                              dictamen de la recepción)
--   y el ingreso del kardex (movimiento.id_sesion) apunta a la misma sesión.
--
-- Las 25 paletas que ya ingresaron no se pueden ligar: no hay dato de su orden.
--
-- Contenedores: MOD-07 todavía guarda los contenedores en el navegador y
-- control_contenedor está vacía. Por eso la orden guarda siempre el NÚMERO del
-- contenedor y la referencia a control_contenedor solo cuando existe en la base.
-- =============================================================================

-- 1. Datos de la recepción en la orden ---------------------------------------
alter table public.orden_importacion
  add column if not exists id_contenedor_recepcion bigint references public.control_contenedor(id_contenedor) on delete set null,
  add column if not exists numero_contenedor_recepcion varchar(30),
  add column if not exists dictamen_recepcion      varchar(20),
  add column if not exists observaciones_recepcion text,
  add column if not exists recibido_por            bigint references public.usuario(id_usuario),
  add column if not exists fecha_recepcion         timestamptz;

alter table public.orden_importacion
  drop constraint if exists orden_importacion_dictamen_recepcion_chk;
alter table public.orden_importacion
  add constraint orden_importacion_dictamen_recepcion_chk
  check (dictamen_recepcion is null or dictamen_recepcion in ('COMPLETA', 'FALTANTES', 'SOBRANTES'));

comment on column public.orden_importacion.id_contenedor_recepcion is 'Contenedor del patio que se descarga (solo si existe en control_contenedor)';
comment on column public.orden_importacion.numero_contenedor_recepcion is 'Número del contenedor que se descarga para esta orden';
comment on column public.orden_importacion.dictamen_recepcion is 'Resultado al liquidar: COMPLETA, FALTANTES o SOBRANTES';
comment on column public.orden_importacion.recibido_por is 'Usuario que liquidó la recepción';

-- 2. Una sola sesión abierta por orden, producto y almacén -------------------
create index if not exists sesion_recepcion_id_orden_idx on public.sesion_recepcion (id_orden);
create unique index if not exists sesion_recepcion_abierta_key
  on public.sesion_recepcion (id_orden, id_producto, id_almacen)
  where estado = 'ACTIVA';
create index if not exists movimiento_id_sesion_idx on public.movimiento (id_sesion) where id_sesion is not null;

-- 3. Vincular el contenedor del patio a la orden -----------------------------
create or replace function public.vincular_contenedor_recepcion(
  p_id_orden bigint,
  p_numero_contenedor text,
  p_id_contenedor bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_orden record;
  v_numero text := upper(trim(coalesce(p_numero_contenedor, '')));
  v_id_cont bigint;
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Solo Administrador u Operario pueden recibir mercadería.';
  end if;
  if v_numero = '' then
    raise exception 'Indica el número del contenedor que se descarga.';
  end if;

  select id_orden, numero_orden, estado into v_orden
  from public.orden_importacion where id_orden = p_id_orden for update;
  if not found then
    raise exception 'La orden % no existe.', p_id_orden;
  end if;
  if v_orden.estado <> 'TRANSITO' then
    raise exception 'La orden % no está en tránsito: no se puede recibir.', v_orden.numero_orden;
  end if;

  -- Referencia al contenedor solo si existe en la base (por id o por número)
  select id_contenedor into v_id_cont
  from public.control_contenedor
  where (p_id_contenedor is not null and id_contenedor = p_id_contenedor)
     or upper(numero_contenedor) = v_numero
  order by (id_contenedor = p_id_contenedor) desc nulls last
  limit 1;

  update public.orden_importacion
  set numero_contenedor_recepcion = v_numero, id_contenedor_recepcion = v_id_cont
  where id_orden = p_id_orden;

  if v_id_cont is not null then
    update public.control_contenedor set estado = 'EN_DESCARGA' where id_contenedor = v_id_cont and estado = 'EN_PATIO';
  end if;

  update public.sesion_recepcion set id_contenedor = v_id_cont, fecha_ultima_actividad = now()
  where id_orden = p_id_orden and estado = 'ACTIVA';

  return jsonb_build_object('ok', true, 'numero_orden', v_orden.numero_orden,
    'numero_contenedor', v_numero, 'en_base', v_id_cont is not null);
end;
$$;

-- 4. Registrar una paleta recibida (todo o nada) -----------------------------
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
set search_path = public
as $$
declare
  v_orden record;
  v_id_usuario bigint;
  v_modo varchar;
  v_id_sesion bigint;
  v_uid text := upper(trim(coalesce(p_uid_tag, '')));
  v_tipo public.tipo_paleta := coalesce(nullif(trim(p_tipo_paleta), ''), 'COMPLETO')::public.tipo_paleta;
  v_res jsonb;
  v_id_etiqueta bigint;
  v_unidades numeric;
  v_paquetes integer;
  v_id_lectura bigint;
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Solo Administrador u Operario pueden recibir mercadería.';
  end if;

  select id_usuario into v_id_usuario from public.usuario where auth_user_id = auth.uid() and activo;
  if v_id_usuario is null then
    raise exception 'Tu usuario no está registrado o está inactivo.';
  end if;

  -- La orden: debe estar en tránsito, con contenedor y con este producto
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

  if v_uid = '' then
    raise exception 'El código del tag es obligatorio.';
  end if;

  -- Sesión abierta de esta orden, producto y almacén (se crea con la primera paleta)
  select id_sesion into v_id_sesion
  from public.sesion_recepcion
  where id_orden = p_id_orden and id_producto = p_id_producto and id_almacen = p_id_almacen and estado = 'ACTIVA'
  for update;

  if v_id_sesion is null then
    insert into public.sesion_recepcion (id_orden, id_producto, id_almacen, id_usuario, estado, id_contenedor)
    values (p_id_orden, p_id_producto, p_id_almacen, v_id_usuario, 'ACTIVA', v_orden.id_contenedor_recepcion)
    returning id_sesion into v_id_sesion;
  end if;

  if exists (select 1 from public.recepcion_lectura where id_sesion = v_id_sesion and uid_tag = v_uid) then
    raise exception 'El tag % ya se registró en esta recepción.', v_uid;
  end if;

  -- Paleta + stock + kardex con la función de ingreso existente (misma transacción)
  v_res := public.registrar_ingreso_inventario(
    p_id_producto,
    p_id_almacen,
    jsonb_build_object(
      'uid_tag', v_uid,
      'tipo_paleta', v_tipo::text,
      'empaques', p_empaques,
      'unidades_sueltas', coalesce(p_unidades_sueltas, 0)
    ),
    format('Recepción orden %s, contenedor %s', v_orden.numero_orden, v_orden.numero_contenedor_recepcion)
  );

  v_id_etiqueta := (v_res->>'id_etiqueta')::bigint;
  v_unidades := (v_res->>'unidades')::numeric;
  select cantidad_paquetes into v_paquetes from public.etiqueta_rfid where id_etiqueta = v_id_etiqueta;

  -- El ingreso del kardex queda ligado a la sesión (y por ella a la orden)
  update public.movimiento set id_sesion = v_id_sesion
  where id_movimiento = (
    select max(id_movimiento) from public.movimiento
    where id_etiqueta = v_id_etiqueta and tipo in ('INGRESO_COMPLETO', 'INGRESO_PUCHO') and id_sesion is null
  );

  insert into public.recepcion_lectura (id_sesion, id_etiqueta, uid_tag, tipo_carga, cantidad_paquetes,
    cantidad_unidades, valido, id_contenedor)
  values (v_id_sesion, v_id_etiqueta, v_uid, v_tipo, coalesce(v_paquetes, 0), v_unidades, true,
    v_orden.id_contenedor_recepcion)
  returning id_lectura into v_id_lectura;

  update public.sesion_recepcion set
    total_paletas_completas = total_paletas_completas + case when v_tipo = 'COMPLETO' then 1 else 0 end,
    total_paquetes_puchos = total_paquetes_puchos + case when v_tipo = 'PUCHO' then coalesce(v_paquetes, 0) else 0 end,
    fecha_ultima_actividad = now()
  where id_sesion = v_id_sesion;

  return jsonb_build_object(
    'ok', true,
    'id_sesion', v_id_sesion,
    'id_lectura', v_id_lectura,
    'id_etiqueta', v_id_etiqueta,
    'uid_tag', v_uid,
    'unidades', v_unidades,
    'cajas', v_paquetes,
    'numero_orden', v_orden.numero_orden
  );
end;
$$;

-- 5. Liquidar la recepción de la orden ---------------------------------------
create or replace function public.liquidar_recepcion_orden(
  p_id_orden bigint,
  p_dictamen text,
  p_observaciones text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_orden record;
  v_id_usuario bigint;
  v_paletas integer;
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
  if v_paletas = 0 then
    raise exception 'Registra al menos una paleta antes de liquidar la orden %.', v_orden.numero_orden;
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

  return jsonb_build_object('ok', true, 'numero_orden', v_orden.numero_orden, 'paletas', v_paletas, 'dictamen', p_dictamen);
end;
$$;

-- 6. Permisos: las funciones se llaman desde la app ---------------------------
revoke all on function public.vincular_contenedor_recepcion(bigint, text, bigint) from public;
revoke all on function public.registrar_paleta_recepcion(bigint, bigint, bigint, text, text, integer, numeric) from public;
revoke all on function public.liquidar_recepcion_orden(bigint, text, text) from public;
grant execute on function public.vincular_contenedor_recepcion(bigint, text, bigint) to authenticated;
grant execute on function public.registrar_paleta_recepcion(bigint, bigint, bigint, text, text, integer, numeric) to authenticated;
grant execute on function public.liquidar_recepcion_orden(bigint, text, text) to authenticated;
