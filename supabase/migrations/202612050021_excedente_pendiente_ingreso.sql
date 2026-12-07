-- MOD-02 / MOD-04: un excedente anotado en recepción ("se sube al ERP después") se ingresa luego desde
-- Inventario > Ingresar stock. Al hacerlo, las cajas entran con la regla de un solo pucho
-- (sumar_cajas_paletizado) y el excedente pasa a INGRESADO en la misma transacción.

alter table public.excedente_recepcion
  add column if not exists fecha_ingreso timestamptz,
  add column if not exists id_usuario_ingreso bigint references public.usuario(id_usuario);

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
    coalesce(nullif(trim(p_motivo), ''), format('Excedente de la orden %s', v_numero))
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
