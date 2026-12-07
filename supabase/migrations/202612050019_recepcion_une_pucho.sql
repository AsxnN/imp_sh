-- MOD-04: al recibir un pucho, se une con el pucho que ya existe en el almacén (regla: un solo pucho por producto).
--   Caso 1: existente + nuevas < cajas por paleta  -> las cajas pasan al pucho existente (sigue siendo pucho).
--   Caso 2: existente + nuevas = cajas por paleta  -> el pucho existente queda como paleta completa.
--   Caso 3: existente + nuevas > cajas por paleta  -> el existente se completa y el resto queda en el tag nuevo
--                                                     como único pucho.
-- El tag nuevo que no se usa queda libre al liquidar la orden.
-- Además: si el producto no tiene su empaque, se avisa que se anota en el packing list de la orden.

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
  -- Unión de puchos
  v_upc integer;
  v_por_paleta integer;
  v_pucho record;
  v_nuevas integer;
  v_a_unir integer := 0;
  v_resto integer := 0;
  v_completada boolean := false;
  v_stock numeric;
  v_minimo numeric;
  v_unidades_unidas numeric := 0;
  v_unido_a text;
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
  into v_upc, v_por_paleta
  from public.regla_empaque r where r.id_producto = p_id_producto;
  if v_upc is null then
    raise exception 'Este producto aún no tiene su empaque: anótalo en el packing list de la orden % (unidades por caja, cajas por cama y camas por paleta).', v_orden.numero_orden;
  end if;

  if v_uid = '' then
    raise exception 'El código del tag es obligatorio.';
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

  if exists (select 1 from public.recepcion_lectura where id_sesion = v_id_sesion and uid_tag = v_uid) then
    raise exception 'El tag % ya se registró en esta recepción.', v_uid;
  end if;

  -- ---------- Pucho: se une con el que ya está en el almacén ----------
  if v_tipo = 'PUCHO' then
    v_nuevas := coalesce(p_empaques, 0);
    if v_nuevas <= 0 then
      raise exception 'Indica cuántas cajas trae el pucho.';
    end if;
    if v_nuevas >= v_por_paleta then
      raise exception 'Un pucho debe tener menos de % cajas; con esa cantidad es una paleta completa.', v_por_paleta;
    end if;

    select id_etiqueta, uid_tag, cantidad_paquetes, unidades_sueltas into v_pucho
    from public.etiqueta_rfid
    where id_producto = p_id_producto and id_almacen_actual = p_id_almacen and tipo_paleta = 'PUCHO' and estado = 'ACTIVA'
    for update;

    if found then
      v_a_unir := least(v_nuevas, v_por_paleta - coalesce(v_pucho.cantidad_paquetes, 0));
      v_resto := v_nuevas - v_a_unir;
      v_completada := coalesce(v_pucho.cantidad_paquetes, 0) + v_a_unir >= v_por_paleta;
      if v_completada and coalesce(v_pucho.unidades_sueltas, 0) > 0 then
        raise exception 'El pucho % tiene una caja abierta (% u sueltas): ciérrala o despáchala antes de unirle las cajas que llegan.',
          v_pucho.uid_tag, v_pucho.unidades_sueltas;
      end if;
      v_unidades_unidas := v_a_unir * v_upc;
      v_unido_a := v_pucho.uid_tag;

      update public.etiqueta_rfid set
        cantidad_paquetes = coalesce(cantidad_paquetes, 0) + v_a_unir,
        cantidad_actual = coalesce(cantidad_actual, 0) + v_unidades_unidas,
        tipo_paleta = case when v_completada then 'COMPLETO'::public.tipo_paleta else 'PUCHO'::public.tipo_paleta end,
        notas = format('Se unieron %s cajas de la orden %s', v_a_unir, v_orden.numero_orden)
      where id_etiqueta = v_pucho.id_etiqueta;

      insert into public.inventario (id_producto, id_almacen, stock_real, stock_minimo, estado_semaforo)
      values (p_id_producto, p_id_almacen, v_unidades_unidas, v_por_paleta * v_upc, 'VERDE')
      on conflict (id_producto, id_almacen) do update set stock_real = public.inventario.stock_real + excluded.stock_real
      returning stock_real, stock_minimo into v_stock, v_minimo;

      update public.inventario set estado_semaforo = case
          when v_stock <= 0 then 'ROJO' when v_stock <= v_minimo then 'AMARILLO' else 'VERDE' end
      where id_producto = p_id_producto and id_almacen = p_id_almacen;

      insert into public.movimiento (id_usuario, id_etiqueta, id_producto, tipo, cantidad_afectada, destino_almacen, motivo, id_sesion)
      values (v_id_usuario, v_pucho.id_etiqueta, p_id_producto, 'INGRESO_PUCHO', v_unidades_unidas, p_id_almacen,
        format('Recepción orden %s, contenedor %s · %s cajas unidas al pucho %s%s',
          v_orden.numero_orden, v_orden.numero_contenedor_recepcion, v_a_unir, v_pucho.uid_tag,
          case when v_completada then ', que queda como paleta completa' else '' end),
        v_id_sesion);

      insert into public.recepcion_lectura (id_sesion, id_etiqueta, uid_tag, tipo_carga, cantidad_paquetes,
        cantidad_unidades, valido, id_contenedor)
      values (v_id_sesion, v_pucho.id_etiqueta, v_pucho.uid_tag,
        case when v_completada then 'COMPLETO'::public.tipo_paleta else 'PUCHO'::public.tipo_paleta end,
        v_a_unir, v_unidades_unidas, true, v_orden.id_contenedor_recepcion)
      returning id_lectura into v_id_lectura;

      update public.sesion_recepcion set
        total_paletas_completas = total_paletas_completas + case when v_completada then 1 else 0 end,
        total_paquetes_puchos = total_paquetes_puchos + case when v_completada then 0 else v_a_unir end,
        fecha_ultima_actividad = now()
      where id_sesion = v_id_sesion;

      if v_resto = 0 then
        return jsonb_build_object(
          'ok', true,
          'id_sesion', v_id_sesion,
          'id_lectura', v_id_lectura,
          'id_etiqueta', v_pucho.id_etiqueta,
          'uid_tag', v_pucho.uid_tag,
          'unidades', v_unidades_unidas,
          'cajas', v_a_unir,
          'unido_a', v_pucho.uid_tag,
          'completada', v_completada,
          'tag_sin_usar', v_uid,
          'numero_orden', v_orden.numero_orden
        );
      end if;
      -- Caso 3: el resto queda en el tag nuevo como único pucho
      p_empaques := v_resto;
    end if;
  end if;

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
    'unidades', v_unidades + v_unidades_unidas,
    'cajas', coalesce(v_paquetes, 0) + v_a_unir,
    'unido_a', v_unido_a,
    'completada', v_completada,
    'numero_orden', v_orden.numero_orden
  );
end;
$function$;

revoke all on function public.registrar_paleta_recepcion(bigint, bigint, bigint, text, text, integer, numeric) from public;
grant execute on function public.registrar_paleta_recepcion(bigint, bigint, bigint, text, text, integer, numeric) to authenticated;
