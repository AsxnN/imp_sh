-- Google Sheets: la hoja Productos muestra el stock actual.
-- Agrega al final las columnas Stock (unidades), Stock mínimo, Estado de stock y Paletas en almacén,
-- y la fila del producto se actualiza cada vez que cambia su inventario o una de sus paletas.

create or replace function public.sheets_definicion(p_hoja text)
returns jsonb language sql immutable set search_path = public as $$
  select case p_hoja
    when 'kardex' then jsonb_build_object('nombre', 'Kardex', 'modo', 'agregar', 'numericas', '[8]'::jsonb,
      'encabezados', '["ID","Fecha","Hora","Movimiento","Detalle","Tag","SKU","Producto","Unidades","Almacén","Destino","Motivo","Registró"]'::jsonb)
    when 'despachos' then jsonb_build_object('nombre', 'Despachos de construcción', 'modo', 'agregar', 'numericas', '[8]'::jsonb,
      'encabezados', '["ID","Código","Fecha","Agencia","Almacén","Documento","SKU","Producto","Cantidad","Observación","Registró"]'::jsonb)
    when 'recepciones' then jsonb_build_object('nombre', 'Recepciones', 'modo', 'agregar', 'numericas', '[6,7]'::jsonb,
      'encabezados', '["ID","Orden","Contenedor","SKU","Producto","Almacén","Paletas completas","Paquetes en pucho","Inicio","Fin","Registró"]'::jsonb)
    when 'auditorias' then jsonb_build_object('nombre', 'Auditorías ERI', 'modo', 'agregar', 'numericas', '[4,5,6,7]'::jsonb,
      'encabezados', '["ID","Fecha","Hora","Almacén","Tags esperados","Tags leídos","Diferencia","Exactitud %","Observaciones","Auditor"]'::jsonb)
    when 'ordenes' then jsonb_build_object('nombre', 'Órdenes de importación', 'modo', 'actualizar', 'numericas', '[6,7,8]'::jsonb,
      'encabezados', '["ID","N.° orden","Proveedor","Estado","Emisión","Tipo de contenedor","Volumen m³","Ítems","Unidades","OC del ERP","Aprobada por","Fecha de aprobación","Contenedor recibido","Dictamen","Fecha de recepción","Recibida por"]'::jsonb)
    when 'contenedores' then jsonb_build_object('nombre', 'Contenedores', 'modo', 'actualizar', 'numericas', '[11,14]'::jsonb,
      'encabezados', '["ID","N.° contenedor","Estado","Rampa","Placa","Transporte","Conductor","Llegada del contenedor","Salida del contenedor","Personal","Cuadrilla","Estibadores","Llegada de la cuadrilla","Salida de la cuadrilla","Fotos","Observaciones"]'::jsonb)
    when 'coolers_taller' then jsonb_build_object('nombre', 'Coolers taller', 'modo', 'agregar', 'numericas', '[]'::jsonb,
      'encabezados', '["ID","Fecha","Hora de registro","Trabajo","Código","Observación","Registró"]'::jsonb)
    when 'coolers_envios' then jsonb_build_object('nombre', 'Coolers envíos', 'modo', 'agregar', 'numericas', '[6]'::jsonb,
      'encabezados', '["ID","Envío","Fecha","Agencia","Dirección","Código","Fotos","Observación","Registró"]'::jsonb)
    when 'productos' then jsonb_build_object('nombre', 'Productos', 'modo', 'actualizar', 'numericas', '[8,10,11,13]'::jsonb,
      'encabezados', '["ID","SKU","Nombre","Categoría","Línea","Modo de manejo","Unidad","ABC","Peso kg","Activo","Stock (unidades)","Stock mínimo","Estado de stock","Paletas en almacén"]'::jsonb)
    when 'agencias' then jsonb_build_object('nombre', 'Agencias', 'modo', 'actualizar', 'numericas', '[]'::jsonb,
      'encabezados', '["ID","Nombre","Dirección","Activa"]'::jsonb)
  end
$$;

create or replace function public.sheets_filas(p_hoja text, p_clave bigint)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case p_hoja
  when 'kardex' then (
    select jsonb_build_array(jsonb_build_array(
      'M-' || m.id_movimiento,
      sheets_fecha(m.fecha_hora),
      sheets_hora(m.fecha_hora),
      case k.clase when 'INGRESO' then 'Ingreso' when 'TRASLADO_ENTRA' then 'Traslado, entra'
                   when 'TRASLADO_SALE' then 'Traslado, sale' when 'ENVIO' then 'Envío a sede'
                   when 'SALIDA' then 'Salida de la empresa' when 'AJUSTE' then 'Ajuste de conteo' else 'Otro' end,
      case m.tipo::text when 'INGRESO_COMPLETO' then 'Paleta completa' when 'INGRESO_PUCHO' then 'Pucho'
                        when 'DESPACHO_COMPLETO' then 'Paleta completa' when 'RETIRO_PARCIAL' then 'Retiro parcial'
                        when 'AJUSTE' then 'Ajuste' else 'Salida' end,
      coalesce(e.uid_tag, ''),
      coalesce(p.sku, ''),
      coalesce(p.nombre, ''),
      case when k.clase in ('INGRESO', 'TRASLADO_ENTRA') then m.cantidad_afectada
           when k.clase in ('TRASLADO_SALE', 'ENVIO', 'SALIDA') then -m.cantidad_afectada
           else m.cantidad_afectada end,
      coalesce(case when k.clase in ('INGRESO', 'TRASLADO_ENTRA') then ad.nombre end, ao.nombre, ad.nombre, ''),
      coalesce(case k.clase when 'TRASLADO_SALE' then ad.nombre when 'ENVIO' then ds.nombre end,
               case when k.clase = 'SALIDA' then substring(m.motivo from 'Destino: ([^.]+)\.') end, ''),
      coalesce(m.motivo, ''),
      coalesce(u.nombre_completo, '')))
    from public.movimiento m
    left join public.etiqueta_rfid e on e.id_etiqueta = m.id_etiqueta
    left join public.producto p on p.id_producto = m.id_producto
    left join public.usuario u on u.id_usuario = m.id_usuario
    left join public.almacen ad on ad.id_almacen = m.destino_almacen
    left join public.destino_salida ds on ds.id_destino = m.id_destino_salida
    left join lateral (
      select a.id_almacen, a.nombre from public.almacen a
       where a.prefijo_rfid is not null and e.uid_tag like a.prefijo_rfid || '%'
       order by length(a.prefijo_rfid) desc limit 1) ao on true
    cross join lateral (
      select case
        when m.tipo::text = 'AJUSTE' then 'AJUSTE'
        when m.tipo::text in ('INGRESO_COMPLETO', 'INGRESO_PUCHO') then
          case when lower(btrim(coalesce(m.motivo, ''))) like 'transferencia%' then 'TRASLADO_ENTRA' else 'INGRESO' end
        when m.tipo::text in ('DESPACHO_COMPLETO', 'RETIRO_PARCIAL', 'SALIDA') then
          -- Un "destino" igual al almacén de origen (registros antiguos) es una salida, no un traslado
          case when m.destino_almacen is not null and m.destino_almacen is distinct from ao.id_almacen then 'TRASLADO_SALE'
               when m.id_destino_salida is not null then 'ENVIO' else 'SALIDA' end
        else 'OTRO' end as clase) k
    where m.id_movimiento = p_clave)

  when 'despachos' then (
    select jsonb_agg(jsonb_build_array(
      'D-' || d.id_despacho, d.codigo, sheets_dia(d.fecha_despacho), coalesce(ag.nombre, ''), coalesce(al.nombre, ''),
      coalesce(d.documento_ref, ''), coalesce(p.sku, ''), coalesce(p.nombre, ''), det.cantidad,
      coalesce(d.observacion, ''), coalesce(u.nombre_completo, '')) order by det.id_detalle)
    from public.despacho_construccion d
    join public.despacho_construccion_detalle det on det.id_despacho = d.id_despacho
    left join public.producto p on p.id_producto = det.id_producto
    left join public.agencia ag on ag.id_agencia = d.id_agencia
    left join public.almacen al on al.id_almacen = d.id_almacen
    left join public.usuario u on u.id_usuario = d.id_usuario
    where d.id_despacho = p_clave)

  when 'recepciones' then (
    select jsonb_build_array(jsonb_build_array(
      'R-' || s.id_sesion, coalesce(o.numero_orden, ''), coalesce(c.numero_contenedor, ''), coalesce(p.sku, ''),
      coalesce(p.nombre, ''), coalesce(al.nombre, ''), coalesce(s.total_paletas_completas, 0),
      coalesce(s.total_paquetes_puchos, 0), sheets_fecha_hora(s.fecha_inicio), sheets_fecha_hora(s.fecha_finalizacion),
      coalesce(u.nombre_completo, '')))
    from public.sesion_recepcion s
    left join public.orden_importacion o on o.id_orden = s.id_orden
    left join public.control_contenedor c on c.id_contenedor = s.id_contenedor
    left join public.producto p on p.id_producto = s.id_producto
    left join public.almacen al on al.id_almacen = s.id_almacen
    left join public.usuario u on u.id_usuario = s.id_usuario
    where s.id_sesion = p_clave)

  when 'auditorias' then (
    select jsonb_build_array(jsonb_build_array(
      'A-' || a.id_auditoria, sheets_fecha(a.fecha_auditoria), sheets_hora(a.fecha_auditoria), coalesce(al.nombre, ''),
      coalesce(a.tags_esperados, 0), coalesce(a.tags_leidos, 0),
      coalesce(a.tags_leidos, 0) - coalesce(a.tags_esperados, 0), coalesce(a.porcentaje_eri, 0),
      coalesce(a.observaciones, ''), coalesce(u.nombre_completo, '')))
    from public.auditoria_eri a
    left join public.almacen al on al.id_almacen = a.id_almacen
    left join public.usuario u on u.id_usuario = a.id_usuario
    where a.id_auditoria = p_clave)

  when 'ordenes' then (
    select jsonb_build_array(jsonb_build_array(
      'O-' || o.id_orden, coalesce(o.numero_orden, ''), coalesce(pr.razon_social, ''),
      case o.estado::text when 'BORRADOR' then 'Borrador' when 'FALTA_APROBACION' then 'Falta aprobación'
                          when 'TRANSITO' then 'En tránsito' when 'RECIBIDA' then 'Recibida' else o.estado::text end,
      sheets_dia(o.fecha_emision), coalesce(o.tipo_contenedor::text, ''), coalesce(o.volumen_ocupado_m3, 0),
      coalesce(o.total_items, 0), coalesce(o.total_unidades, 0), coalesce(o.numero_oc_erp, ''),
      coalesce(ua.nombre_completo, ''), sheets_fecha_hora(o.fecha_aprobacion), coalesce(o.numero_contenedor_recepcion, ''),
      case o.dictamen_recepcion when 'COMPLETA' then 'Completa' when 'FALTANTES' then 'Con faltantes'
                                when 'SOBRANTES' then 'Con sobrantes' else '' end,
      sheets_fecha_hora(o.fecha_recepcion), coalesce(ur.nombre_completo, '')))
    from public.orden_importacion o
    left join public.proveedor pr on pr.id_proveedor = o.id_proveedor
    left join public.usuario ua on ua.id_usuario = o.aprobado_por
    left join public.usuario ur on ur.id_usuario = o.recibido_por
    where o.id_orden = p_clave)

  when 'contenedores' then (
    select jsonb_build_array(jsonb_build_array(
      'C-' || c.id_contenedor, coalesce(c.numero_contenedor, ''),
      case c.estado when 'EN_PATIO' then 'En patio' when 'EN_DESCARGA' then 'En descarga'
                    when 'DESCARGADO' then 'Descargado' when 'DESPACHADO' then 'Despachado' else coalesce(c.estado, '') end,
      coalesce(c.rampa, ''), coalesce(c.placa_camion, ''), coalesce(c.empresa_transporte, ''), coalesce(c.nombre_conductor, ''),
      sheets_fecha_hora(c.hora_llegada_contenedor), sheets_fecha_hora(c.hora_salida_contenedor),
      case c.tipo_personal when 'PROPIO' then 'Propio' when 'CUADRILLA_EXTERNA' then 'Cuadrilla externa' else '' end,
      coalesce(c.nombre_cuadrilla, ''), coalesce(c.num_estibadores, 0),
      sheets_fecha_hora(c.hora_llegada_cuadrilla), sheets_fecha_hora(c.hora_salida_cuadrilla),
      jsonb_array_length(coalesce(c.fotos, '[]'::jsonb)), coalesce(c.observaciones, '')))
    from public.control_contenedor c
    where c.id_contenedor = p_clave)

  when 'coolers_taller' then (
    select jsonb_agg(jsonb_build_array(
      'T-' || a.id_avance, sheets_dia(a.fecha), sheets_hora(a.created_at),
      case a.tipo when 'PLACA_NUEVA' then 'Placa nueva remachada' when 'PLACA_EXISTENTE' then 'Ya tenía código'
                  else 'Reparación' end,
      cod.codigo, coalesce(a.observacion, ''), coalesce(u.nombre_completo, '')) order by cod.orden)
    from public.cooler_avance a
    left join public.usuario u on u.id_usuario = a.id_usuario
    cross join lateral unnest(a.codigos) with ordinality as cod(codigo, orden)
    where a.id_avance = p_clave)

  when 'coolers_envios' then (
    select jsonb_agg(jsonb_build_array(
      'E-' || e.id_envio, e.codigo, sheets_dia(e.fecha_envio), coalesce(ag.nombre, ''), coalesce(ag.direccion, ''),
      cod.codigo, jsonb_array_length(e.fotos), coalesce(e.observacion, ''), coalesce(u.nombre_completo, '')) order by cod.orden)
    from public.cooler_envio e
    left join public.agencia ag on ag.id_agencia = e.id_agencia
    left join public.usuario u on u.id_usuario = e.id_usuario
    cross join lateral unnest(e.codigos) with ordinality as cod(codigo, orden)
    where e.id_envio = p_clave)

  when 'productos' then (
    select jsonb_build_array(jsonb_build_array(
      'P-' || p.id_producto, coalesce(p.sku, ''), coalesce(p.nombre, ''), coalesce(c.nombre, ''), coalesce(lc.nombre, ''),
      coalesce(mm.nombre, ''), coalesce(p.unidad_medida, ''), coalesce(p.clasificacion_abc::text, ''),
      coalesce(p.peso_unitario_kg, 0), case when p.activo then 'Sí' else 'No' end,
      coalesce(round(st.stock), 0)::bigint, coalesce(round(st.minimo), 0)::bigint,
      case st.semaforo when 1 then 'Sin stock' when 2 then 'Stock bajo' when 3 then 'Normal' else 'Sin registro' end,
      pa.paletas))
    from public.producto p
    left join lateral (
      select sum(i.stock_real) as stock, sum(i.stock_minimo) as minimo,
             min(case i.estado_semaforo when 'ROJO' then 1 when 'AMARILLO' then 2 when 'VERDE' then 3 end) as semaforo
        from public.inventario i where i.id_producto = p.id_producto) st on true
    left join lateral (
      select count(*) as paletas from public.etiqueta_rfid e
       where e.id_producto = p.id_producto and e.estado = 'ACTIVA') pa on true
    left join public.categoria c on c.id_categoria = p.id_categoria
    left join public.linea_categoria lc on lc.codigo = c.linea
    left join public.modo_manejo mm on mm.codigo = c.modo_manejo
    where p.id_producto = p_clave)

  when 'agencias' then (
    select jsonb_build_array(jsonb_build_array(
      'G-' || a.id_agencia, a.nombre, coalesce(a.direccion, ''), case when a.activo then 'Sí' else 'No' end))
    from public.agencia a
    where a.id_agencia = p_clave)
  end
$$;

revoke all on function public.sheets_filas(text, bigint) from public, anon, authenticated;

drop trigger if exists trg_sheets_productos_stock on public.inventario;
create trigger trg_sheets_productos_stock after insert or update on public.inventario
  for each row execute function public.trg_sheets_encolar('productos', 'id_producto');

drop trigger if exists trg_sheets_productos_paletas on public.etiqueta_rfid;
create trigger trg_sheets_productos_paletas after insert or update of estado, id_producto on public.etiqueta_rfid
  for each row when (new.id_producto is not null)
  execute function public.trg_sheets_encolar('productos', 'id_producto');
