-- MOD-01 / MOD-02: modo de manejo "Suelto en campo".
-- Material que no se paletiza ni va en cajas (fierro, tubos, sacos, planchas): se cuenta por cantidad
-- en la unidad de medida del producto, sin tags ni cajas, y vive en la zona de campo del almacén.
-- Como todo el sistema, se cuenta en números enteros (sin decimales).
-- 1. Alta del modo.
-- 2. Ingreso de stock con el caso nuevo.
-- 3. Ajuste por conteo físico para este modo.
-- 4. El despacho de construcción acepta productos sueltos en campo.
-- 5. El cuadre con paletas solo toca productos paletizados (antes ponía en 0 los de caja y fallaba por updated_at).

-- ---------------------------------------------------------------------------
-- 1. Modo
-- ---------------------------------------------------------------------------
insert into public.modo_manejo (codigo, nombre, descripcion, requiere_regla_empaque, requiere_serie, permite_puchos, activo)
values (
  'SUELTO_CAMPO',
  'Suelto en campo',
  'Material que no se paletiza ni va en cajas. Se cuenta por cantidad en su unidad de medida y se guarda en la zona de campo.',
  false, false, false, true
)
on conflict (codigo) do update set
  nombre = excluded.nombre,
  descripcion = excluded.descripcion,
  requiere_regla_empaque = false,
  requiere_serie = false,
  permite_puchos = false,
  activo = true;

-- ---------------------------------------------------------------------------
-- 2. Ingreso de stock (igual que antes + caso SUELTO_CAMPO)
--    p_datos para este modo: { "cantidad": 120 }
-- ---------------------------------------------------------------------------
create or replace function public.registrar_ingreso_inventario(p_id_producto bigint, p_id_almacen bigint, p_datos jsonb, p_motivo text default null::text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_modo varchar;
  v_upc integer;
  v_por_paleta integer;
  v_unidad_medida text;
  v_id_usuario bigint;
  v_unidades numeric := 0;
  v_tipo_mov public.movimiento_tipo := 'INGRESO_COMPLETO';
  v_id_etiqueta bigint;
  v_detalle text;
  v_uid text;
  v_tipo_paleta public.tipo_paleta;
  v_empaques integer;
  v_sueltas numeric;
  v_tag record;
  v_id_campo bigint;
  v_cajas integer;
  v_cerradas integer;
  v_abierta numeric;
  v_serie text;
  v_estado text;
  v_stock numeric;
  v_minimo numeric;
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Acceso denegado: solo Administrador u Operario pueden ingresar stock.';
  end if;

  select coalesce(c.modo_manejo, 'PALETIZADO'), r.unidades_por_caja,
         coalesce(r.cajas_por_camada, 1) * coalesce(r.numero_camadas, 1),
         lower(coalesce(nullif(trim(p.unidad_medida), ''), 'unidad'))
  into v_modo, v_upc, v_por_paleta, v_unidad_medida
  from public.producto p
  left join public.categoria c on c.id_categoria = p.id_categoria
  left join public.regla_empaque r on r.id_producto = p.id_producto
  where p.id_producto = p_id_producto;

  if not found then
    raise exception 'Producto % no encontrado.', p_id_producto;
  end if;
  if not exists (select 1 from public.almacen where id_almacen = p_id_almacen and activo) then
    raise exception 'El almacén % no existe o está inactivo.', p_id_almacen;
  end if;

  select id_usuario into v_id_usuario from public.usuario where auth_user_id = auth.uid();

  if v_modo = 'PALETIZADO' then
    if v_upc is null then
      raise exception 'El producto no tiene regla de empaque: complétala en Maestros y empaque.';
    end if;

    v_uid := upper(trim(coalesce(p_datos->>'uid_tag', '')));
    v_tipo_paleta := coalesce(p_datos->>'tipo_paleta', 'COMPLETO')::public.tipo_paleta;
    if v_uid = '' then
      raise exception 'El código del tag RFID es obligatorio.';
    end if;

    if v_tipo_paleta = 'COMPLETO' then
      v_empaques := v_por_paleta;
      v_sueltas := 0;
    else
      v_empaques := coalesce((p_datos->>'empaques')::integer, 0);
      v_sueltas := coalesce((p_datos->>'unidades_sueltas')::numeric, 0);
      if v_empaques < 0 or v_sueltas < 0 or (v_empaques = 0 and v_sueltas = 0) then
        raise exception 'Indica los empaques cerrados y/o las unidades sueltas del pucho.';
      end if;
      if v_sueltas >= v_upc then
        raise exception 'Las unidades sueltas (%) completan un empaque de %: regístralas como empaque cerrado.', v_sueltas, v_upc;
      end if;
      if v_empaques >= v_por_paleta then
        raise exception 'Un pucho debe tener menos de % empaques; con esa cantidad es una paleta completa.', v_por_paleta;
      end if;
      if exists (select 1 from public.etiqueta_rfid where id_producto = p_id_producto
                   and id_almacen_actual = p_id_almacen and tipo_paleta = 'PUCHO' and estado = 'ACTIVA') then
        raise exception 'Ya existe un pucho activo de este producto en el almacén: solo se permite uno.';
      end if;
    end if;

    v_unidades := v_empaques * v_upc + v_sueltas;
    v_tipo_mov := case when v_tipo_paleta = 'COMPLETO' then 'INGRESO_COMPLETO' else 'INGRESO_PUCHO' end;
    v_id_campo := public.asegurar_zona_campo(p_id_almacen);

    select id_etiqueta, estado into v_tag from public.etiqueta_rfid where uid_tag = v_uid for update;
    if found and v_tag.estado = 'ACTIVA' then
      raise exception 'El tag % ya está activo en otra paleta.', v_uid;
    end if;

    if found then
      update public.etiqueta_rfid set
        id_producto = p_id_producto, id_almacen_actual = p_id_almacen, id_celda = v_id_campo,
        tipo_paleta = v_tipo_paleta, cantidad_paquetes = v_empaques, cantidad_actual = v_unidades,
        unidades_sueltas = v_sueltas, estado = 'ACTIVA', fecha_enrolamiento = now(),
        notas = 'Reactivada por ingreso en almacén'
      where id_etiqueta = v_tag.id_etiqueta
      returning id_etiqueta into v_id_etiqueta;
    else
      insert into public.etiqueta_rfid (uid_tag, id_producto, id_almacen_actual, id_celda, tipo_paleta,
        cantidad_paquetes, cantidad_actual, unidades_sueltas, estado)
      values (v_uid, p_id_producto, p_id_almacen, v_id_campo, v_tipo_paleta,
        v_empaques, v_unidades, v_sueltas, 'ACTIVA')
      returning id_etiqueta into v_id_etiqueta;
    end if;

    v_detalle := format('%s %s: %s empaques%s = %s u',
      case when v_tipo_paleta = 'COMPLETO' then 'Paleta' else 'Pucho' end, v_uid, v_empaques,
      case when v_sueltas > 0 then format(' + %s u sueltas', v_sueltas) else '' end, v_unidades);
    v_minimo := v_por_paleta * v_upc;

  elsif v_modo = 'PICKING_CAJA' then
    if v_upc is null then
      raise exception 'El producto no tiene regla de empaque: complétala en Maestros y empaque.';
    end if;

    v_cajas := coalesce((p_datos->>'cajas')::integer, 0);
    v_sueltas := coalesce((p_datos->>'unidades_sueltas')::numeric, 0);
    if v_cajas < 0 or v_sueltas < 0 or (v_cajas = 0 and v_sueltas = 0) then
      raise exception 'Indica las cajas cerradas y/o las unidades sueltas a ingresar.';
    end if;
    if v_sueltas >= v_upc then
      raise exception 'Las unidades sueltas (%) completan una caja de %: regístralas como caja cerrada.', v_sueltas, v_upc;
    end if;

    select cajas_cerradas, unidades_caja_abierta into v_cerradas, v_abierta
    from public.inventario where id_producto = p_id_producto and id_almacen = p_id_almacen for update;
    v_cerradas := coalesce(v_cerradas, 0) + v_cajas;
    v_abierta := coalesce(v_abierta, 0) + v_sueltas;
    if v_abierta >= v_upc then
      v_cerradas := v_cerradas + floor(v_abierta / v_upc)::integer;
      v_abierta := mod(v_abierta, v_upc);
    end if;

    v_unidades := v_cajas * v_upc + v_sueltas;
    v_detalle := format('%s cajas cerradas%s = %s u', v_cajas,
      case when v_sueltas > 0 then format(' + %s u sueltas', v_sueltas) else '' end, v_unidades);
    v_minimo := v_upc;

  elsif v_modo = 'SUELTO_CAMPO' then
    v_unidades := nullif(p_datos->>'cantidad', '')::numeric;
    if v_unidades is null or v_unidades <= 0 then
      raise exception 'Indica la cantidad que entra.';
    end if;
    if v_unidades <> trunc(v_unidades) then
      raise exception 'La cantidad va en números enteros.';
    end if;
    perform public.asegurar_zona_campo(p_id_almacen);
    v_detalle := format('%s %s en zona de campo', trim_scale(v_unidades), v_unidad_medida);
    v_minimo := 0;

  elsif v_modo = 'SERIALIZADO' then
    v_serie := trim(coalesce(p_datos->>'numero_serie', ''));
    v_estado := coalesce(p_datos->>'estado', 'DISPONIBLE');
    if v_serie = '' then
      raise exception 'El número de serie es obligatorio.';
    end if;
    if v_estado not in ('DISPONIBLE', 'EN_MANTENIMIENTO') then
      raise exception 'Estado inicial no válido: %.', v_estado;
    end if;
    if exists (select 1 from public.unidad_serializada where id_producto = p_id_producto and numero_serie = v_serie) then
      raise exception 'El número de serie % ya está registrado para este producto.', v_serie;
    end if;

    insert into public.unidad_serializada (id_producto, numero_serie, id_almacen, estado)
    values (p_id_producto, v_serie, p_id_almacen, v_estado);

    v_unidades := 1;
    v_detalle := format('Equipo serie %s', v_serie);
    v_minimo := 1;
  else
    raise exception 'Modo de manejo % no soportado.', v_modo;
  end if;

  insert into public.inventario (id_producto, id_almacen, stock_real, stock_minimo, estado_semaforo,
    cajas_cerradas, unidades_caja_abierta)
  values (p_id_producto, p_id_almacen, v_unidades, v_minimo, 'VERDE',
    coalesce(v_cerradas, 0), coalesce(v_abierta, 0))
  on conflict (id_producto, id_almacen) do update set
    stock_real = public.inventario.stock_real + excluded.stock_real,
    cajas_cerradas = case when v_modo = 'PICKING_CAJA' then excluded.cajas_cerradas else public.inventario.cajas_cerradas end,
    unidades_caja_abierta = case when v_modo = 'PICKING_CAJA' then excluded.unidades_caja_abierta else public.inventario.unidades_caja_abierta end
  returning stock_real, stock_minimo into v_stock, v_minimo;

  update public.inventario set estado_semaforo = case
      when v_stock <= 0 then 'ROJO' when v_stock <= v_minimo then 'AMARILLO' else 'VERDE' end
  where id_producto = p_id_producto and id_almacen = p_id_almacen;

  insert into public.movimiento (id_usuario, id_etiqueta, id_producto, tipo, cantidad_afectada, destino_almacen, motivo)
  values (v_id_usuario, v_id_etiqueta, p_id_producto, v_tipo_mov, v_unidades, p_id_almacen,
    coalesce(nullif(trim(p_motivo), ''), 'Ingreso de stock') || ' · ' || v_detalle);

  return jsonb_build_object('ok', true, 'modo', v_modo, 'unidades', v_unidades,
    'stock_nuevo', v_stock, 'detalle', v_detalle, 'id_etiqueta', v_id_etiqueta);
end;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Ajuste por conteo físico (suelto en campo): fija la cantidad contada
-- ---------------------------------------------------------------------------
create or replace function public.ajustar_stock_suelto(
  p_id_producto bigint,
  p_id_almacen  bigint,
  p_cantidad    numeric,
  p_motivo      text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_modo      text;
  v_um        text;
  v_anterior  numeric;
  v_id_usuario bigint;
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Acceso denegado: solo Administrador u Operario pueden ajustar conteos.' using errcode = '42501';
  end if;

  select c.modo_manejo, lower(coalesce(nullif(trim(p.unidad_medida), ''), 'unidad'))
    into v_modo, v_um
    from public.producto p join public.categoria c on c.id_categoria = p.id_categoria
   where p.id_producto = p_id_producto;
  if v_modo is distinct from 'SUELTO_CAMPO' then
    raise exception 'Este ajuste solo aplica a productos sueltos en campo.';
  end if;
  if p_cantidad is null or p_cantidad < 0 then
    raise exception 'La cantidad contada no puede ser negativa.';
  end if;
  if p_cantidad <> trunc(p_cantidad) then
    raise exception 'La cantidad va en números enteros.';
  end if;
  if not exists (select 1 from public.almacen where id_almacen = p_id_almacen and activo) then
    raise exception 'El almacén % no existe o está inactivo.', p_id_almacen;
  end if;

  select stock_real into v_anterior from public.inventario
   where id_producto = p_id_producto and id_almacen = p_id_almacen for update;
  v_anterior := coalesce(v_anterior, 0);

  insert into public.inventario (id_producto, id_almacen, stock_real, stock_minimo, estado_semaforo)
  values (p_id_producto, p_id_almacen, p_cantidad, 0, case when p_cantidad <= 0 then 'ROJO' else 'VERDE' end)
  on conflict (id_producto, id_almacen) do update set
    stock_real = excluded.stock_real,
    estado_semaforo = case when excluded.stock_real <= 0 then 'ROJO'
      when excluded.stock_real <= public.inventario.stock_minimo then 'AMARILLO' else 'VERDE' end;

  select id_usuario into v_id_usuario from public.usuario where auth_user_id = auth.uid();
  if p_cantidad <> v_anterior then
    insert into public.movimiento (id_usuario, id_producto, tipo, cantidad_afectada, destino_almacen, motivo)
    values (v_id_usuario, p_id_producto, 'AJUSTE', abs(p_cantidad - v_anterior), p_id_almacen,
      format('%s · conteo en campo: %s %s (antes %s)', coalesce(nullif(trim(p_motivo), ''), 'Conteo físico'),
        trim_scale(p_cantidad), v_um, trim_scale(v_anterior)));
  end if;

  return jsonb_build_object('ok', true, 'stock_anterior', v_anterior, 'stock_nuevo', p_cantidad);
end;
$$;

revoke all on function public.ajustar_stock_suelto(bigint, bigint, numeric, text) from public, anon;
grant execute on function public.ajustar_stock_suelto(bigint, bigint, numeric, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Despacho de construcción: acepta SUELTO_CAMPO (descuenta la cantidad; todas las líneas en enteros)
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

  for v_linea in select * from jsonb_array_elements(p_lineas) loop
    v_id_producto := nullif(v_linea ->> 'id_producto', '')::bigint;
    v_cantidad    := nullif(v_linea ->> 'cantidad', '')::numeric;

    if v_id_producto is null or v_cantidad is null or v_cantidad <= 0 then
      raise exception 'Cada línea necesita un producto y una cantidad mayor a cero.';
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
    if v_modo not in ('PICKING_CAJA', 'PALETIZADO', 'SUELTO_CAMPO') then
      raise exception '% (%) se controla por número de serie: despáchalo por unidad desde Movimientos.', v_nombre, v_sku;
    end if;
    if v_cantidad <> trunc(v_cantidad) then
      raise exception 'La cantidad de % va en números enteros.', v_nombre;
    end if;
    v_upc := coalesce(v_upc, 1);

    select i.stock_real into v_stock
      from public.inventario i
     where i.id_producto = v_id_producto and i.id_almacen = p_id_almacen
       for update;
    v_stock := coalesce(v_stock, 0);

    if v_modo in ('PICKING_CAJA', 'SUELTO_CAMPO') then
      if v_cantidad > v_stock then
        raise exception 'No hay suficiente %: pides % y hay % en %.', v_nombre, trim_scale(v_cantidad), trim_scale(v_stock), v_almacen;
      end if;

      v_queda := v_stock - v_cantidad;
      if v_modo = 'PICKING_CAJA' then
        update public.inventario
           set stock_real            = v_queda,
               cajas_cerradas        = floor(v_queda / v_upc)::integer,
               unidades_caja_abierta = v_queda - floor(v_queda / v_upc) * v_upc,
               consumo_abs           = coalesce(consumo_abs, 0) + v_cantidad,
               estado_semaforo       = case when v_queda <= 0 then 'ROJO' when v_queda <= stock_minimo then 'AMARILLO' else 'VERDE' end
         where id_producto = v_id_producto and id_almacen = p_id_almacen;
      else
        update public.inventario
           set stock_real      = v_queda,
               consumo_abs     = coalesce(consumo_abs, 0) + v_cantidad,
               estado_semaforo = case when v_queda <= 0 then 'ROJO' when v_queda <= stock_minimo then 'AMARILLO' else 'VERDE' end
         where id_producto = v_id_producto and id_almacen = p_id_almacen;
      end if;

      insert into public.movimiento (id_usuario, id_producto, tipo, cantidad_afectada, motivo, id_despacho_construccion)
      values (v_id_usuario, v_id_producto, 'SALIDA', v_cantidad,
              v_motivo || case when v_modo = 'SUELTO_CAMPO' then '. Desde zona de campo' else '' end, v_id_despacho);

    else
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

-- Las pruebas en transacciones revertidas consumen números de la secuencia (no se revierten):
-- se alinea con el último código emitido para que no queden saltos en DC-AAAA-NNNNN.
select setval(
  'public.despacho_construccion_numero_seq',
  greatest(1, coalesce((select max(substring(codigo from '(\d+)$')::bigint) from public.despacho_construccion), 1)),
  exists (select 1 from public.despacho_construccion)
);

-- ---------------------------------------------------------------------------
-- 5. Cuadre con paletas: solo productos paletizados
--    (antes recorría todo el inventario: dejaba en 0 lo de caja o suelto, y usaba una columna updated_at inexistente)
-- ---------------------------------------------------------------------------
create or replace function public.sincronizar_stock_con_paletas_almacen(p_id_almacen bigint)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_rec record;
  v_cant_fisica numeric;
  v_ajustes integer := 0;
  v_id_usuario bigint;
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Acceso denegado: rol no autorizado para sincronizar inventario.';
  end if;

  select id_usuario into v_id_usuario from public.usuario where auth_user_id = auth.uid();

  for v_rec in
    select i.id_producto, i.stock_real, i.stock_minimo
      from public.inventario i
      join public.producto p on p.id_producto = i.id_producto
      join public.categoria c on c.id_categoria = p.id_categoria
     where i.id_almacen = p_id_almacen
       and c.modo_manejo = 'PALETIZADO'
  loop
    select coalesce(sum(coalesce(cantidad_actual, 0)), 0)
      into v_cant_fisica
      from public.etiqueta_rfid
     where id_almacen_actual = p_id_almacen
       and id_producto = v_rec.id_producto
       and estado = 'ACTIVA';

    if v_cant_fisica <> v_rec.stock_real then
      update public.inventario
         set stock_real = v_cant_fisica,
             estado_semaforo = case
               when v_cant_fisica <= 0 then 'ROJO'
               when v_cant_fisica <= v_rec.stock_minimo then 'AMARILLO'
               else 'VERDE'
             end
       where id_almacen = p_id_almacen
         and id_producto = v_rec.id_producto;

      insert into public.movimiento (id_usuario, id_producto, tipo, cantidad_afectada, destino_almacen, motivo)
      values (v_id_usuario, v_rec.id_producto, 'AJUSTE', abs(v_cant_fisica - v_rec.stock_real), p_id_almacen,
        format('Cuadre con paletas físicas: de %s a %s unidades', trim_scale(v_rec.stock_real), trim_scale(v_cant_fisica)));

      v_ajustes := v_ajustes + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'success', true,
    'mensaje', format('Inventario cuadrado. Se ajustaron %s productos paletizados.', v_ajustes),
    'productos_ajustados', v_ajustes
  );
end;
$function$;
