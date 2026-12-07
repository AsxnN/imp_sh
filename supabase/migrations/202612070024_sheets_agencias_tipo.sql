-- Google Sheets: la hoja Agencias muestra el tipo de operación después del nombre.
-- Se cambian solo las partes de "agencias" en sheets_definicion y sheets_filas (el resto de hojas queda igual)
-- y se vuelven a encolar todas las agencias para que cada fila se reescriba con la columna nueva.

do $migracion$
declare
  v_def text := pg_get_functiondef('public.sheets_definicion(text)'::regprocedure);
  v_filas text := pg_get_functiondef('public.sheets_filas(text,bigint)'::regprocedure);
  v_def_viejo constant text := '"ID","Nombre","Dirección","Activa"';
  v_def_nuevo constant text := '"ID","Nombre","Tipo de operación","Dirección","Activa"';
  v_fila_viejo constant text := '''G-'' || a.id_agencia, a.nombre, coalesce(a.direccion, ''''),';
  v_fila_nuevo constant text := '''G-'' || a.id_agencia, a.nombre, coalesce(a.tipo_operacion, ''''), coalesce(a.direccion, ''''),';
begin
  if position(v_def_nuevo in v_def) = 0 then
    if position(v_def_viejo in v_def) = 0 then
      raise exception 'sheets_definicion no tiene los encabezados esperados de Agencias.';
    end if;
    execute replace(v_def, v_def_viejo, v_def_nuevo);
  end if;

  if position('coalesce(a.tipo_operacion' in v_filas) = 0 then
    if position(v_fila_viejo in v_filas) = 0 then
      raise exception 'sheets_filas no tiene la fila esperada de Agencias.';
    end if;
    execute replace(v_filas, v_fila_viejo, v_fila_nuevo);
  end if;
end
$migracion$;

revoke all on function public.sheets_filas(text, bigint) from public, anon, authenticated;

-- Reescribir todas las filas de la hoja con la columna nueva
insert into public.sheets_cola (hoja, clave)
select 'agencias', a.id_agencia
from public.agencia a
where not exists (
  select 1 from public.sheets_cola c where c.hoja = 'agencias' and c.clave = a.id_agencia and c.estado = 'PENDIENTE'
);
