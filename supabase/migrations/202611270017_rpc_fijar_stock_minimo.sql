-- MOD-01/02: el Administrador fija el stock mínimo de un producto (unidades enteras).
-- Si el producto aún no tiene fila de inventario en el almacén (por ejemplo, de Construcción sin stock), la crea
-- con stock 0. Recalcula el semáforo con la misma regla del sistema: stock <= 0 → ROJO, <= mínimo → AMARILLO,
-- resto → VERDE. Deja el cambio en auditoria_catalogo. El trigger de Google Sheets actualiza la hoja Productos.

create or replace function public.fijar_stock_minimo(
  p_id_producto bigint,
  p_minimo integer,
  p_id_almacen bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_almacen  bigint := p_id_almacen;
  v_activos  integer;
  v_anterior numeric;
  r          public.inventario%rowtype;
begin
  if not public.tiene_rol(array['ADMINISTRADOR']) then
    raise exception 'Solo el Administrador puede cambiar el stock mínimo.' using errcode = '42501';
  end if;
  if p_minimo is null or p_minimo < 0 then
    raise exception 'El stock mínimo debe ser un número entero de 0 o más.';
  end if;
  if not exists (select 1 from public.producto where id_producto = p_id_producto) then
    raise exception 'El producto no existe.';
  end if;

  if v_almacen is null then
    select count(*), min(id_almacen) into v_activos, v_almacen from public.almacen where activo;
    if v_activos <> 1 then
      raise exception 'Hay % almacenes activos: indica en cuál se fija el mínimo.', v_activos;
    end if;
  elsif not exists (select 1 from public.almacen where id_almacen = v_almacen and activo) then
    raise exception 'El almacén no existe o está inactivo.';
  end if;

  select stock_minimo into v_anterior
    from public.inventario where id_producto = p_id_producto and id_almacen = v_almacen;

  insert into public.inventario (id_producto, id_almacen, stock_real, stock_minimo, estado_semaforo)
  values (p_id_producto, v_almacen, 0, p_minimo, 'ROJO')
  on conflict (id_producto, id_almacen) do update
     set stock_minimo = excluded.stock_minimo,
         estado_semaforo = case
           when public.inventario.stock_real <= 0 then 'ROJO'
           when public.inventario.stock_real <= excluded.stock_minimo then 'AMARILLO'
           else 'VERDE'
         end
  returning * into r;

  insert into public.auditoria_catalogo (tabla, operacion, id_registro, auth_user_id, datos_anteriores, datos_nuevos)
  values ('inventario', case when v_anterior is null then 'INSERT' else 'UPDATE' end, r.id_inventario::text, auth.uid(),
          case when v_anterior is null then null else jsonb_build_object('stock_minimo', v_anterior) end,
          jsonb_build_object('id_producto', p_id_producto, 'id_almacen', v_almacen, 'stock_minimo', p_minimo));

  return jsonb_build_object(
    'ok', true,
    'stock_minimo', r.stock_minimo,
    'stock_real', r.stock_real,
    'estado_semaforo', r.estado_semaforo
  );
end;
$$;

revoke all on function public.fijar_stock_minimo(bigint, integer, bigint) from public, anon;
grant execute on function public.fijar_stock_minimo(bigint, integer, bigint) to authenticated;
