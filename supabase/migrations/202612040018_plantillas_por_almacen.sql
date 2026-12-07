-- MOD-03: plantillas de proyección por almacén (Importaciones y Store).
-- Cada plantilla define sus columnas (nombre y si se muestran), sus fórmulas y el almacén al que pertenece.
-- El flujo de la orden (aprobación con OC del ERP, packing list, recepción) es el mismo para todas.

alter table public.plantilla_proyeccion
  add column if not exists id_almacen bigint references public.almacen (id_almacen) on delete set null,
  add column if not exists columnas_estandar jsonb not null default '{}'::jsonb,
  add column if not exists lead_time_unidad varchar(5) not null default 'MESES';

alter table public.plantilla_proyeccion
  drop constraint if exists plantilla_proyeccion_lead_time_unidad_check;
alter table public.plantilla_proyeccion
  add constraint plantilla_proyeccion_lead_time_unidad_check check (lead_time_unidad in ('MESES', 'DIAS'));

comment on column public.plantilla_proyeccion.id_almacen is 'Almacén al que pertenece la plantilla: se propone sola al crear una orden para ese almacén.';
comment on column public.plantilla_proyeccion.columnas_estandar is 'Nombre y visibilidad de las columnas fijas: {"stock_min": {"nombre": "...", "visible": true}, ...}.';
comment on column public.plantilla_proyeccion.lead_time_unidad is 'Unidad con que se muestra y edita el lead time. lead_time_meses siempre se guarda en meses.';

create index if not exists plantilla_proyeccion_id_almacen_idx on public.plantilla_proyeccion (id_almacen);

-- Plantilla de importaciones: la de siempre (reposición cada 3 meses).
insert into public.plantilla_proyeccion (
  codigo, nombre, descripcion, id_almacen, lead_time_meses, lead_time_unidad, seguridad_pct, factor_compra, dias_por_mes,
  formula_stock_min, formula_seguridad, formula_stock_min_f, formula_stock_redondeado, formula_compra, formula_meses_duracion,
  columnas_estandar, columnas_personalizadas
)
select 'IMPORTACIONES', 'Importaciones', 'Reposición por contenedor, cada 3 meses aproximadamente.',
  (select id_almacen from public.almacen where nombre ilike 'IMPORTACIONES%' order by id_almacen limit 1),
  3, 'MESES', 0.20, 2, 30,
  'PROM_MEN * LEAD_TIME', 'STOCK_MIN * SEGURIDAD_PCT', 'STOCK_MIN + SEG', '', 'STOCK_REDONDEADO * FACTOR_COMPRA', '',
  '{}'::jsonb, '[]'::jsonb
where not exists (select 1 from public.plantilla_proyeccion where codigo = 'IMPORTACIONES');

-- Plantilla de Store: reposición frecuente por producto (lead time en días), igual que el Excel "DATA STORE".
insert into public.plantilla_proyeccion (
  codigo, nombre, descripcion, id_almacen, lead_time_meses, lead_time_unidad, seguridad_pct, factor_compra, dias_por_mes,
  formula_stock_min, formula_seguridad, formula_stock_min_f, formula_stock_redondeado, formula_compra, formula_meses_duracion,
  columnas_meses, mes_inicio_promedio, mes_fin_promedio,
  columnas_estandar, columnas_personalizadas
)
select 'STORE', 'Store', 'Reposición frecuente por producto. Estado: REPONER, REVISAR o BIEN.',
  (select id_almacen from public.almacen where nombre ilike 'STORE%' order by id_almacen limit 1),
  round(1 / 30.0, 6), 'DIAS', 0, 1, 30,
  'CEIL(PROM_EXACTO * 0.5)',
  'CEIL(PROM_EXACTO / 30 * LEAD_TIME_DIAS)',
  'STOCK_MIN + SEG',
  'PROM_EXACTO * 2',
  'SI(STOCK_REAL <= STOCK_MIN_F, MAX(0, STOCK_REDONDEADO - STOCK_REAL), 0)',
  '',
  array['JUN','JUL','AGO','SEP','OCT','NOV'], 'JUN', 'NOV',
  '{
    "stock_min": {"nombre": "Stock mínimo"},
    "seguridad": {"nombre": "Consumo en el lead time", "visible": false},
    "stock_min_f": {"nombre": "Punto de reorden"},
    "stock_min_redondeado": {"nombre": "Stock objetivo"},
    "compra_sugerida": {"nombre": "Reposición sugerida"}
  }'::jsonb,
  '[
    {"id": "estado", "codigo_variable": "ESTADO", "nombre": "Estado", "formato": "texto",
     "formula": "SI(STOCK_REAL <= STOCK_MIN_F, \"REPONER\", SI(STOCK_REAL < STOCK_REDONDEADO, \"REVISAR\", \"BIEN\"))",
     "descripcion": "REPONER si el stock llegó al punto de reorden; REVISAR si está debajo del objetivo; si no, BIEN."},
    {"id": "categoria", "codigo_variable": "CATEGORIA_TXT", "nombre": "Categoría", "formato": "texto",
     "formula": "CATEGORIA", "descripcion": "Categoría del producto en el catálogo."}
  ]'::jsonb
where not exists (select 1 from public.plantilla_proyeccion where codigo = 'STORE');
