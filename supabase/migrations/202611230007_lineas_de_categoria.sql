-- MOD-01: la línea de una categoría pasa a ser una lista ampliable.
-- Opciones iniciales: Almacén (antes STORE) y Construcción. Para agregar otra en el futuro basta con
-- insertar una fila en linea_categoria; la columna categoria.linea la referencia.
-- Solo Construcción aparece en Despachos de construcción (registrar_despacho_construccion no cambia).

create table if not exists public.linea_categoria (
  codigo      text primary key check (codigo ~ '^[A-Z_]+$'),
  nombre      text not null unique,
  descripcion text,
  orden       integer not null default 0,
  activo      boolean not null default true,
  created_at  timestamptz not null default now()
);

insert into public.linea_categoria (codigo, nombre, descripcion, orden) values
  ('ALMACEN', 'Almacén', 'Productos que se guardan en el almacén y salen por Movimientos.', 1),
  ('CONSTRUCCION', 'Construcción', 'Material de construcción: se envía a las agencias con Despachos de construcción.', 2)
on conflict (codigo) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, orden = excluded.orden;

alter table public.linea_categoria enable row level security;

drop policy if exists linea_categoria_lectura on public.linea_categoria;
create policy linea_categoria_lectura on public.linea_categoria
  for select to authenticated using (true);

drop policy if exists linea_categoria_edicion on public.linea_categoria;
create policy linea_categoria_edicion on public.linea_categoria
  for all to authenticated
  using (public.tiene_rol(array['ADMINISTRADOR']))
  with check (public.tiene_rol(array['ADMINISTRADOR']));

-- categoria.linea: de la lista fija STORE/CONSTRUCCION a la tabla
alter table public.categoria drop constraint if exists categoria_linea_check;
update public.categoria set linea = 'ALMACEN' where linea = 'STORE';
alter table public.categoria alter column linea set default 'ALMACEN';

alter table public.categoria drop constraint if exists categoria_linea_fkey;
alter table public.categoria
  add constraint categoria_linea_fkey foreign key (linea)
  references public.linea_categoria (codigo) on update cascade on delete restrict;

comment on column public.categoria.linea is
  'Línea de la categoría (tabla linea_categoria): ALMACEN o CONSTRUCCION por ahora. Solo CONSTRUCCION aparece en Despachos de construcción.';
