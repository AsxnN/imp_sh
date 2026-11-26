-- =============================================================================
-- RPC para liberar la ubicación de una paleta (quedar "Sin ubicar").
--
-- La web lo hace con un UPDATE directo a etiqueta_rfid (locationService.unassignPallet:
-- id_celda = null, notas = null). La app móvil no escribe directo en etiqueta_rfid: usa esta
-- función, que valida rol, tag y almacén. La paleta sigue en el almacén y conserva su stock;
-- no se escribe kardex (no cambia el stock), igual que la web.
-- =============================================================================

create or replace function public.liberar_ubicacion_paleta(
  p_uid_tag    text,
  p_id_almacen bigint
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid  text := upper(regexp_replace(coalesce(p_uid_tag, ''), '\s', '', 'g'));
  v_tag  record;
  v_cod  text;
  v_tipo text;
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO']) then
    raise exception 'Acceso denegado: solo Administrador u Operario pueden liberar ubicaciones.';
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
  if v_tag.id_celda is null then
    raise exception 'La paleta % ya está sin ubicación.', v_uid;
  end if;

  select codigo_ubicacion, tipo_ubicacion into v_cod, v_tipo
    from public.celda_rack
   where id_celda = v_tag.id_celda;

  update public.etiqueta_rfid
     set id_celda = null,
         notas = null
   where id_etiqueta = v_tag.id_etiqueta;

  return jsonb_build_object(
    'ok', true,
    'uid_tag', v_uid,
    'ubicacion_anterior', case when v_tipo = 'RACK' then v_cod else 'Zona de campo' end
  );
end;
$function$;

revoke all on function public.liberar_ubicacion_paleta(text, bigint) from public, anon;
grant execute on function public.liberar_ubicacion_paleta(text, bigint) to authenticated;

notify pgrst, 'reload schema';
