-- MOD-02/03 Movimientos: destinos de salida.
-- Lugares a los que sale una paleta y que el sistema no gestiona como almacén
-- (Store, Abastecimiento, Huachipa CO 1, CO 2, CO 3…). Solo se anota a dónde fue:
-- la paleta sale del stock de este almacén y no se crea en ningún otro.

create table if not exists public.destino_salida (
  id_destino  bigint generated always as identity primary key,
  nombre      text not null check (length(btrim(nombre)) > 0),
  nombre_clave text generated always as (lower(regexp_replace(btrim(nombre), '\s+', ' ', 'g'))) stored,
  activo      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint destino_salida_nombre_unico unique (nombre_clave)
);

insert into public.destino_salida (nombre)
values ('Store'), ('Abastecimiento'), ('Huachipa CO 1'), ('Huachipa CO 2'), ('Huachipa CO 3')
on conflict (nombre_clave) do nothing;

alter table public.destino_salida enable row level security;

drop policy if exists destino_salida_lectura on public.destino_salida;
create policy destino_salida_lectura on public.destino_salida for select to authenticated
  using (public.tiene_rol(array['ADMINISTRADOR', 'OPERARIO', 'AUDITOR', 'COMPRADOR']));

drop policy if exists destino_salida_insertar on public.destino_salida;
create policy destino_salida_insertar on public.destino_salida for insert to authenticated
  with check (public.tiene_rol(array['ADMINISTRADOR']));

drop policy if exists destino_salida_editar on public.destino_salida;
create policy destino_salida_editar on public.destino_salida for update to authenticated
  using (public.tiene_rol(array['ADMINISTRADOR']))
  with check (public.tiene_rol(array['ADMINISTRADOR']));

revoke all on public.destino_salida from anon;

-- El kardex guarda a qué destino salió (null = salida sin destino de la lista)
alter table public.movimiento
  add column if not exists id_destino_salida bigint references public.destino_salida (id_destino);

create index if not exists movimiento_id_destino_salida_idx
  on public.movimiento (id_destino_salida) where id_destino_salida is not null;

-- dar_baja_etiqueta_rfid: mismo comportamiento, con un tercer parámetro opcional para el destino
drop function if exists public.dar_baja_etiqueta_rfid(text, text);

create or replace function public.dar_baja_etiqueta_rfid(
  p_uid_tag text,
  p_motivo text default 'Baja de etiqueta',
  p_id_destino_salida bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id_usuario bigint;
  v_e public.etiqueta_rfid%rowtype;
  v_almacen bigint;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  select u.id_usuario into v_id_usuario
  from public.usuario u
  where u.auth_user_id = auth.uid() and u.activo = true
  limit 1;

  if not found then
    raise exception 'Usuario no válido o inactivo.';
  end if;

  if p_id_destino_salida is not null
     and not exists (select 1 from public.destino_salida where id_destino = p_id_destino_salida and activo) then
    raise exception 'El destino elegido no existe o está inactivo.';
  end if;

  select * into v_e
  from public.etiqueta_rfid
  where uid_tag = trim(p_uid_tag)
  for update;

  if not found then
    raise exception 'La etiqueta % no existe.', p_uid_tag;
  end if;

  if v_e.estado <> 'ACTIVA' then
    raise exception 'La etiqueta % no está activa (estado: %).', p_uid_tag, v_e.estado;
  end if;

  v_almacen := v_e.id_almacen_actual;

  if v_e.cantidad_actual > 0 then
    insert into public.movimiento (
      id_usuario, id_etiqueta, id_producto, tipo,
      cantidad_afectada, destino_almacen, motivo, id_destino_salida
    )
    values (
      v_id_usuario, v_e.id_etiqueta, v_e.id_producto,
      'RETIRO_PARCIAL'::public.movimiento_tipo,
      v_e.cantidad_actual, null,
      format('Baja de etiqueta %s. %s', v_e.uid_tag, p_motivo),
      p_id_destino_salida
    );

    if v_almacen is not null then
      update public.inventario
      set stock_real = greatest(0, stock_real - v_e.cantidad_actual),
          consumo_abs = coalesce(consumo_abs, 0) + v_e.cantidad_actual,
          estado_semaforo = case
            when greatest(0, stock_real - v_e.cantidad_actual) <= 0 then 'ROJO'
            when greatest(0, stock_real - v_e.cantidad_actual) <= stock_minimo then 'AMARILLO'
            else 'VERDE'
          end
      where id_producto = v_e.id_producto
        and id_almacen = v_almacen;
    end if;
  end if;

  update public.etiqueta_rfid
  set estado = 'VACIA',
      cantidad_paquetes = 0,
      cantidad_actual = 0,
      id_almacen_actual = null,
      id_celda = null,
      notas = trim(coalesce(notas, '') || ' Baja: ' || p_motivo)
  where id_etiqueta = v_e.id_etiqueta;

  return jsonb_build_object(
    'ok', true,
    'uid_tag', v_e.uid_tag,
    'estado_anterior', v_e.estado,
    'estado_nuevo', 'VACIA',
    'mensaje', 'Etiqueta dada de baja. El historial se conserva.'
  );
end;
$$;

revoke all on function public.dar_baja_etiqueta_rfid(text, text, bigint) from public, anon;
grant execute on function public.dar_baja_etiqueta_rfid(text, text, bigint) to authenticated;
