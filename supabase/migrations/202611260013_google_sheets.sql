-- Google Sheets: cada registro nuevo de cada módulo se copia a su hoja en un mismo libro de Google Sheets.
-- Apps Script del lado de Google: supabase/integraciones/google_sheets.gs
--
-- Cómo funciona
--   1. Un trigger en cada tabla anota el registro en public.sheets_cola (no sale nada a internet todavía).
--   2. Cada minuto, pg_cron corre sheets_procesar_cola(): arma las filas con los datos ya guardados y las manda
--      en un solo envío (pg_net) a la aplicación web de Apps Script, que las escribe en la hoja del módulo.
--   3. Si Google no responde, el registro vuelve a la cola y se reintenta (hasta 10 veces).
--      La hoja no repite filas: revisa la columna ID.
--   Si falla cualquier cosa del envío, el registro del sistema se guarda igual.
--
-- La URL de la aplicación web y la clave van en Vault (no en este archivo):
--   sheets_url   → https://script.google.com/macros/s/.../exec
--   sheets_token → la misma clave que la propiedad TOKEN del Apps Script
-- Mientras no estén, la cola se acumula y se manda completa cuando se configuren.
--
-- Hojas (modo "agregar" = una fila nueva por registro; "actualizar" = una fila por registro que se reemplaza
-- cuando cambia):
--   Kardex, Despachos de construcción, Recepciones, Auditorías ERI, Coolers taller, Coolers envíos → agregar
--   Órdenes de importación, Contenedores, Productos, Agencias → actualizar

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

-- Cola de envíos -----------------------------------------------------------------------------------------
create table if not exists public.sheets_cola (
  id          bigint generated always as identity primary key,
  hoja        text not null,
  clave       bigint not null,
  estado      text not null default 'PENDIENTE' check (estado in ('PENDIENTE', 'ENVIANDO', 'ENVIADO', 'OMITIDO', 'ERROR')),
  intentos    integer not null default 0,
  request_id  bigint,
  error       text,
  creado_en   timestamptz not null default now(),
  ultimo_envio timestamptz,
  enviado_en  timestamptz
);

create index if not exists sheets_cola_pendiente_idx on public.sheets_cola (id) where estado = 'PENDIENTE';
create index if not exists sheets_cola_enviando_idx on public.sheets_cola (request_id) where estado = 'ENVIANDO';

-- Solo la usan las funciones de este archivo
alter table public.sheets_cola enable row level security;
revoke all on public.sheets_cola from anon, authenticated;

-- Formatos (hora de Lima) ------------------------------------------------------------------------------
create or replace function public.sheets_fecha(p timestamptz)
returns text language sql stable set search_path = public as $$
  select coalesce(to_char(p at time zone 'America/Lima', 'DD/MM/YYYY'), '')
$$;

create or replace function public.sheets_hora(p timestamptz)
returns text language sql stable set search_path = public as $$
  select coalesce(to_char(p at time zone 'America/Lima', 'HH24:MI'), '')
$$;

create or replace function public.sheets_fecha_hora(p timestamptz)
returns text language sql stable set search_path = public as $$
  select coalesce(to_char(p at time zone 'America/Lima', 'DD/MM/YYYY HH24:MI'), '')
$$;

create or replace function public.sheets_dia(p date)
returns text language sql immutable set search_path = public as $$
  select coalesce(to_char(p, 'DD/MM/YYYY'), '')
$$;

-- Definición de cada hoja: nombre, modo, encabezados y columnas numéricas (desde 0) --------------------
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
    when 'productos' then jsonb_build_object('nombre', 'Productos', 'modo', 'actualizar', 'numericas', '[8]'::jsonb,
      'encabezados', '["ID","SKU","Nombre","Categoría","Línea","Modo de manejo","Unidad","ABC","Peso kg","Activo"]'::jsonb)
    when 'agencias' then jsonb_build_object('nombre', 'Agencias', 'modo', 'actualizar', 'numericas', '[]'::jsonb,
      'encabezados', '["ID","Nombre","Dirección","Activa"]'::jsonb)
  end
$$;

-- Filas de un registro (null si ya no existe) -----------------------------------------------------------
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
      coalesce(p.peso_unitario_kg, 0), case when p.activo then 'Sí' else 'No' end))
    from public.producto p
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

-- Trigger genérico: anota el registro en la cola (args: hoja, columna de la clave) ---------------------
create or replace function public.trg_sheets_encolar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hoja  text := tg_argv[0];
  v_clave bigint := (to_jsonb(new) ->> tg_argv[1])::bigint;
begin
  begin
    -- En las hojas que se actualizan basta un pendiente por registro (se manda con los datos del momento)
    if public.sheets_definicion(v_hoja) ->> 'modo' = 'actualizar'
       and exists (select 1 from public.sheets_cola where hoja = v_hoja and clave = v_clave and estado = 'PENDIENTE') then
      return new;
    end if;
    insert into public.sheets_cola (hoja, clave) values (v_hoja, v_clave);
  exception when others then
    raise warning 'No se pudo anotar en la cola de Google Sheets: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists trg_sheets_kardex on public.movimiento;
create trigger trg_sheets_kardex after insert on public.movimiento
  for each row execute function public.trg_sheets_encolar('kardex', 'id_movimiento');

drop trigger if exists trg_sheets_despachos on public.despacho_construccion;
create trigger trg_sheets_despachos after insert on public.despacho_construccion
  for each row execute function public.trg_sheets_encolar('despachos', 'id_despacho');

drop trigger if exists trg_sheets_recepciones_ins on public.sesion_recepcion;
create trigger trg_sheets_recepciones_ins after insert on public.sesion_recepcion
  for each row when (new.estado = 'FINALIZADA')
  execute function public.trg_sheets_encolar('recepciones', 'id_sesion');

drop trigger if exists trg_sheets_recepciones_upd on public.sesion_recepcion;
create trigger trg_sheets_recepciones_upd after update of estado on public.sesion_recepcion
  for each row when (new.estado = 'FINALIZADA' and old.estado is distinct from new.estado)
  execute function public.trg_sheets_encolar('recepciones', 'id_sesion');

drop trigger if exists trg_sheets_auditorias on public.auditoria_eri;
create trigger trg_sheets_auditorias after insert on public.auditoria_eri
  for each row execute function public.trg_sheets_encolar('auditorias', 'id_auditoria');

drop trigger if exists trg_sheets_ordenes on public.orden_importacion;
create trigger trg_sheets_ordenes after insert or update on public.orden_importacion
  for each row execute function public.trg_sheets_encolar('ordenes', 'id_orden');

drop trigger if exists trg_sheets_contenedores on public.control_contenedor;
create trigger trg_sheets_contenedores after insert or update on public.control_contenedor
  for each row execute function public.trg_sheets_encolar('contenedores', 'id_contenedor');

drop trigger if exists trg_sheets_coolers_taller on public.cooler_avance;
create trigger trg_sheets_coolers_taller after insert on public.cooler_avance
  for each row execute function public.trg_sheets_encolar('coolers_taller', 'id_avance');

drop trigger if exists trg_sheets_coolers_envios on public.cooler_envio;
create trigger trg_sheets_coolers_envios after insert on public.cooler_envio
  for each row execute function public.trg_sheets_encolar('coolers_envios', 'id_envio');

drop trigger if exists trg_sheets_productos on public.producto;
create trigger trg_sheets_productos after insert or update on public.producto
  for each row execute function public.trg_sheets_encolar('productos', 'id_producto');

drop trigger if exists trg_sheets_agencias on public.agencia;
create trigger trg_sheets_agencias after insert or update on public.agencia
  for each row execute function public.trg_sheets_encolar('agencias', 'id_agencia');

-- Envío (cada minuto con pg_cron) ----------------------------------------------------------------------
create or replace function public.sheets_procesar_cola()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url    text;
  v_token  text;
  v_items  jsonb := '[]'::jsonb;
  v_ids    bigint[] := '{}';
  v_omit   bigint[] := '{}';
  v_req    bigint;
  r        record;
  v_def    jsonb;
  v_filas  jsonb;
begin
  -- 1. Resultado de los envíos anteriores
  update public.sheets_cola c
     set estado = case when x.status_code between 200 and 399 then 'ENVIADO'
                       when c.intentos >= 10 then 'ERROR' else 'PENDIENTE' end,
         enviado_en = case when x.status_code between 200 and 399 then now() end,
         error = case when x.status_code between 200 and 399 then null
                      else left(coalesce(x.error_msg, 'HTTP ' || x.status_code::text, 'Sin respuesta'), 500) end
    from net._http_response x
   where c.estado = 'ENVIANDO' and x.id = c.request_id;

  -- Sin respuesta en 10 minutos: se reintenta
  update public.sheets_cola
     set estado = case when intentos >= 10 then 'ERROR' else 'PENDIENTE' end, error = 'Sin respuesta de Google'
   where estado = 'ENVIANDO' and ultimo_envio < now() - interval '10 minutes'
     and not exists (select 1 from net._http_response x where x.id = request_id);

  -- Limpieza: lo enviado hace más de 30 días
  delete from public.sheets_cola where estado in ('ENVIADO', 'OMITIDO') and coalesce(enviado_en, creado_en) < now() - interval '30 days';

  -- 2. Configuración
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'sheets_url';
  select decrypted_secret into v_token from vault.decrypted_secrets where name = 'sheets_token';
  if v_url is null or v_token is null then
    return jsonb_build_object('ok', false, 'motivo', 'Google Sheets aún no está configurado');
  end if;

  -- 3. Lote: hasta 300 pendientes, en el orden en que ocurrieron (un registro repetido va una sola vez)
  for r in
    select hoja, clave, array_agg(id) as ids, min(id) as primero
      from (select id, hoja, clave from public.sheets_cola
             where estado = 'PENDIENTE' order by id limit 300 for update skip locked) q
     group by hoja, clave
     order by primero
  loop
    v_def := public.sheets_definicion(r.hoja);
    v_filas := public.sheets_filas(r.hoja, r.clave);
    if v_def is null or v_filas is null or jsonb_array_length(v_filas) = 0 then
      v_omit := v_omit || r.ids;
      continue;
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'hoja', v_def ->> 'nombre',
      'modo', v_def ->> 'modo',
      'encabezados', v_def -> 'encabezados',
      'numericas', v_def -> 'numericas',
      'id', v_filas -> 0 ->> 0,
      'filas', v_filas));
    v_ids := v_ids || r.ids;
  end loop;

  if array_length(v_omit, 1) > 0 then
    update public.sheets_cola set estado = 'OMITIDO', enviado_en = now(), error = 'El registro ya no existe'
     where id = any (v_omit);
  end if;

  if jsonb_array_length(v_items) = 0 then
    return jsonb_build_object('ok', true, 'enviados', 0);
  end if;

  v_req := net.http_post(
    url := v_url,
    body := jsonb_build_object('token', v_token, 'items', v_items),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 60000
  );

  update public.sheets_cola
     set estado = 'ENVIANDO', request_id = v_req, intentos = intentos + 1, ultimo_envio = now()
   where id = any (v_ids);

  return jsonb_build_object('ok', true, 'enviados', jsonb_array_length(v_items), 'request_id', v_req);
end;
$$;

-- Reenvío de lo que ya existía (Administrador): manda los registros de una hoja en un rango de fechas
create or replace function public.sheets_reenviar(p_hoja text, p_desde date default null, p_hasta date default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
  v_desde timestamptz := coalesce(p_desde, date '2000-01-01')::timestamp at time zone 'America/Lima';
  v_hasta timestamptz := (coalesce(p_hasta, date '2999-12-31') + 1)::timestamp at time zone 'America/Lima';
begin
  if not public.tiene_rol(array['ADMINISTRADOR']) then
    raise exception 'Solo el Administrador puede reenviar a Google Sheets.' using errcode = '42501';
  end if;
  if public.sheets_definicion(p_hoja) is null then
    raise exception 'Hoja desconocida: %', p_hoja;
  end if;

  insert into public.sheets_cola (hoja, clave)
  select p_hoja, clave from (
    select id_movimiento as clave, fecha_hora as f from public.movimiento where p_hoja = 'kardex'
    union all select id_despacho, created_at from public.despacho_construccion where p_hoja = 'despachos'
    union all select id_sesion, fecha_finalizacion from public.sesion_recepcion where p_hoja = 'recepciones' and estado = 'FINALIZADA'
    union all select id_auditoria, fecha_auditoria from public.auditoria_eri where p_hoja = 'auditorias'
    union all select id_orden, fecha_emision::timestamp at time zone 'America/Lima' from public.orden_importacion where p_hoja = 'ordenes'
    union all select id_contenedor, created_at from public.control_contenedor where p_hoja = 'contenedores'
    union all select id_avance, created_at from public.cooler_avance where p_hoja = 'coolers_taller'
    union all select id_envio, created_at from public.cooler_envio where p_hoja = 'coolers_envios'
    union all select id_producto, created_at from public.producto where p_hoja = 'productos'
    union all select id_agencia, created_at from public.agencia where p_hoja = 'agencias'
  ) t
  where t.f is null or (t.f >= v_desde and t.f < v_hasta)
  order by t.f nulls first, t.clave;

  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'hoja', p_hoja, 'en_cola', v_n);
end;
$$;

-- Estado de la integración (Administrador)
create or replace function public.sheets_estado()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.tiene_rol(array['ADMINISTRADOR']) then
    raise exception 'Solo el Administrador puede ver el estado de Google Sheets.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'configurado', exists (select 1 from vault.decrypted_secrets where name = 'sheets_url'),
    'por_hoja', coalesce((
      select jsonb_object_agg(hoja, conteo) from (
        select hoja, jsonb_object_agg(estado, n) as conteo
          from (select hoja, estado, count(*) n from public.sheets_cola group by 1, 2) a
         group by hoja) b), '{}'::jsonb),
    'ultimo_error', (select error from public.sheets_cola where error is not null order by id desc limit 1));
end;
$$;

revoke all on function public.sheets_filas(text, bigint) from public, anon, authenticated;
revoke all on function public.trg_sheets_encolar() from public, anon, authenticated;
revoke all on function public.sheets_procesar_cola() from public, anon, authenticated;
revoke all on function public.sheets_reenviar(text, date, date) from public, anon;
revoke all on function public.sheets_estado() from public, anon;
grant execute on function public.sheets_reenviar(text, date, date) to authenticated;
grant execute on function public.sheets_estado() to authenticated;

-- Cada minuto
select cron.unschedule(jobid) from cron.job where jobname = 'google-sheets';
select cron.schedule('google-sheets', '* * * * *', 'select public.sheets_procesar_cola()');
