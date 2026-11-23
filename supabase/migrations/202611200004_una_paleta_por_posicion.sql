-- MOD-02 Ubicaciones: una posición de rack admite una sola paleta activa.
-- Hasta ahora solo lo validaba la pantalla; la base aceptaba dos paletas en la misma celda.
-- También se exige que la ubicación exista, sea del mismo almacén que la paleta y esté activa.
-- La zona de campo (tipo CAMPO) sigue admitiendo varias paletas.

create or replace function public.trg_validar_celda_unica()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tipo     text;
  v_almacen  bigint;
  v_activa   boolean;
  v_codigo   text;
  v_ocupante text;
begin
  -- Solo importa una paleta activa que queda en una ubicación
  if new.id_celda is null or new.estado <> 'ACTIVA' then
    return new;
  end if;

  -- Se bloquea la fila de la celda: dos ubicaciones a la vez en la misma posición se atienden una tras otra
  select c.tipo_ubicacion, c.id_almacen, c.activo, c.codigo_ubicacion
    into v_tipo, v_almacen, v_activa, v_codigo
    from public.celda_rack c
   where c.id_celda = new.id_celda
     for update;

  if not found then
    raise exception 'La ubicación % no existe.', new.id_celda using errcode = '23503';
  end if;

  if v_almacen is distinct from new.id_almacen_actual then
    raise exception 'La ubicación % es de otro almacén.', v_codigo using errcode = '23514';
  end if;

  if v_tipo <> 'RACK' then
    return new; -- la zona de campo admite varias paletas
  end if;

  if not v_activa then
    raise exception 'La posición % está desactivada.', v_codigo using errcode = '23514';
  end if;

  select e.uid_tag
    into v_ocupante
    from public.etiqueta_rfid e
   where e.id_celda = new.id_celda
     and e.estado = 'ACTIVA'
     and e.id_etiqueta <> new.id_etiqueta
   limit 1;

  if found then
    raise exception 'La posición % ya está ocupada por la paleta %.', v_codigo, v_ocupante using errcode = '23505';
  end if;

  return new;
end;
$$;

revoke all on function public.trg_validar_celda_unica() from public, anon, authenticated;

drop trigger if exists trg_validar_celda_unica on public.etiqueta_rfid;
create trigger trg_validar_celda_unica
  before insert or update of id_celda, estado, id_almacen_actual on public.etiqueta_rfid
  for each row
  execute function public.trg_validar_celda_unica();
