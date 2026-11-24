-- =============================================================================
-- RPC atómica para ubicar una paleta en una posición del rack o en la zona de campo.
--
-- Hasta ahora la web ubicaba con un UPDATE directo a etiqueta_rfid
-- (locationService.assignPalletToCell). La app móvil no escribe directo en etiqueta_rfid:
-- usa esta función, que valida rol, tag, almacén y ubicación en una sola transacción.
-- La regla "una paleta por posición de rack" la sigue imponiendo el trigger
-- trg_validar_celda_unica (202611200004_una_paleta_por_posicion.sql).
--
-- p_id_celda NULL = zona de campo del almacén (se crea si no existe).
-- No escribe en el kardex: cambiar de ubicación no cambia el stock (igual que la web hoy).
-- =============================================================================

create or replace function public.ubicar_paleta(
  p_uid_tag    text,
  p_id_celda   bigint,
  p_id_almacen bigint
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid   text := upper(regexp_replace(coalesce(p_uid_tag, ''), '\s', '', 'g'));
  v_tag   record;
  v_celda record;
  v_id_celda bigint := p_id_celda;
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Acceso denegado: solo Administrador u Operario pueden ubicar paletas.';
  end if;

  if v_uid = '' then
    raise exception 'Lee el tag de la paleta.';
  end if;

  select id_etiqueta, estado, id_almacen_actual, id_celda
    into v_tag
    from public.etiqueta_rfid
   where uid_tag = v_uid
     for update;

  if not found then
    raise exception 'El tag % no está registrado.', v_uid;
  end if;
  if v_tag.estado <> 'ACTIVA' then
    raise exception 'El tag % no tiene una paleta activa.', v_uid;
  end if;
  if v_tag.id_almacen_actual is distinct from p_id_almacen then
    raise exception 'La paleta % está en otro almacén.', v_uid;
  end if;

  if v_id_celda is null then
    v_id_celda := public.asegurar_zona_campo(p_id_almacen);
  end if;

  select id_celda, id_almacen, tipo_ubicacion, codigo_ubicacion, activo
    into v_celda
    from public.celda_rack
   where id_celda = v_id_celda;

  if not found then
    raise exception 'La ubicación no existe.';
  end if;
  if v_celda.id_almacen <> p_id_almacen then
    raise exception 'La ubicación % es de otro almacén.', v_celda.codigo_ubicacion;
  end if;
  if v_tag.id_celda = v_id_celda then
    raise exception 'La paleta % ya está en %.', v_uid,
      case when v_celda.tipo_ubicacion = 'RACK' then v_celda.codigo_ubicacion else 'la zona de campo' end;
  end if;

  -- El trigger trg_validar_celda_unica rechaza una posición de rack ocupada o desactivada
  update public.etiqueta_rfid
     set id_celda = v_id_celda,
         notas = case when v_celda.tipo_ubicacion = 'RACK' then null else 'ZONA_CAMPO' end
   where id_etiqueta = v_tag.id_etiqueta;

  return jsonb_build_object(
    'ok', true,
    'uid_tag', v_uid,
    'id_celda', v_id_celda,
    'tipo_ubicacion', v_celda.tipo_ubicacion,
    'codigo_ubicacion', v_celda.codigo_ubicacion
  );
end;
$function$;

revoke all on function public.ubicar_paleta(text, bigint, bigint) from public, anon;
grant execute on function public.ubicar_paleta(text, bigint, bigint) to authenticated;

notify pgrst, 'reload schema';
