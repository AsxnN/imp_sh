-- Agencias: tipo de operación según el maestro de agencias de Shalom
-- (Sucursales, CO, Agencia de Paso, Transbordo; vacío si el maestro no lo indica).
-- La carga desde Excel también lo recibe (columna opcional "tipo_operacion").

alter table public.agencia
  add column if not exists tipo_operacion text;

alter table public.agencia drop constraint if exists agencia_tipo_operacion_check;
alter table public.agencia add constraint agencia_tipo_operacion_check
  check (tipo_operacion is null or tipo_operacion in ('Sucursales', 'CO', 'Agencia de Paso', 'Transbordo'));

create or replace function public.importar_agencias(p_filas jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fila    jsonb;
  v_nombre  text;
  v_tipo    text;
  v_nuevas  integer := 0;
  v_actual  integer := 0;
  v_omit    integer := 0;
  v_insert  boolean;
begin
  if not public.tiene_rol(array['ADMINISTRADOR', 'COMPRADOR']) then
    raise exception 'Solo Administrador o Comprador pueden cargar agencias.' using errcode = '42501';
  end if;
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 then
    raise exception 'El archivo no trae agencias.';
  end if;

  for v_fila in select * from jsonb_array_elements(p_filas) loop
    v_nombre := regexp_replace(trim(coalesce(v_fila ->> 'nombre', '')), '\s+', ' ', 'g');
    if v_nombre = '' then
      v_omit := v_omit + 1;
      continue;
    end if;
    -- Tipo reconocido sin importar mayúsculas; cualquier otro valor se ignora
    v_tipo := case lower(regexp_replace(trim(coalesce(v_fila ->> 'tipo_operacion', '')), '\s+', ' ', 'g'))
      when 'sucursales' then 'Sucursales'
      when 'sucursal' then 'Sucursales'
      when 'co' then 'CO'
      when 'agencia de paso' then 'Agencia de Paso'
      when 'transbordo' then 'Transbordo'
      else null end;

    insert into public.agencia (nombre, direccion, tipo_operacion)
    values (v_nombre, nullif(regexp_replace(trim(coalesce(v_fila ->> 'direccion', '')), '\s+', ' ', 'g'), ''), v_tipo)
    on conflict (nombre_clave) do update set
      direccion      = coalesce(excluded.direccion, public.agencia.direccion),
      tipo_operacion = coalesce(excluded.tipo_operacion, public.agencia.tipo_operacion),
      activo         = true,
      updated_at     = now()
    returning (xmax = 0) into v_insert;

    if v_insert then v_nuevas := v_nuevas + 1; else v_actual := v_actual + 1; end if;
  end loop;

  return jsonb_build_object('ok', true, 'nuevas', v_nuevas, 'actualizadas', v_actual, 'omitidas', v_omit);
end;
$$;

revoke all on function public.importar_agencias(jsonb) from public, anon;
grant execute on function public.importar_agencias(jsonb) to authenticated;
