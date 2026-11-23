-- =============================================================================
-- Aprobada por el usuario y aplicada el 2026-11-19
-- MOD-06: evidencia de la orden de compra del ERP al aprobar una orden
--
-- Al confirmar el resumen de aprobación (paso a TRANSITO) se exige:
--   * el número de la orden de compra registrada en el ERP
--   * una foto o PDF de esa orden de compra, guardada en Storage
-- y se registra quién aprobó y cuándo (hoy solo queda dentro del JSON
-- snapshot_proyeccion, sin usuario).
-- =============================================================================

-- 1. Datos de aprobación en la orden
alter table public.orden_importacion
  add column if not exists numero_oc_erp    varchar(60),
  add column if not exists oc_erp_path      text,
  add column if not exists aprobado_por     bigint references public.usuario(id_usuario),
  add column if not exists fecha_aprobacion timestamptz;

comment on column public.orden_importacion.numero_oc_erp is 'Número de la orden de compra registrada en el ERP';
comment on column public.orden_importacion.oc_erp_path is 'Ruta en el bucket ordenes-compra-erp de la foto o PDF de la OC del ERP';
comment on column public.orden_importacion.aprobado_por is 'Usuario que confirmó la aprobación';
comment on column public.orden_importacion.fecha_aprobacion is 'Momento de la aprobación';

-- Un mismo número de OC del ERP no puede respaldar dos órdenes
create unique index if not exists orden_importacion_numero_oc_erp_key
  on public.orden_importacion (numero_oc_erp)
  where numero_oc_erp is not null;

-- 2. Bucket privado para las fotos de la OC (10 MB, imágenes y PDF)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ordenes-compra-erp',
  'ordenes-compra-erp',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do nothing;

-- Ver: quien maneja órdenes y quien recibe o audita la mercadería
drop policy if exists "storage_oc_erp_select" on storage.objects;
create policy "storage_oc_erp_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'ordenes-compra-erp'
    and public.tiene_rol(array['ADMINISTRADOR', 'COMPRADOR', 'OPERARIO', 'AUDITOR'])
  );

-- Subir: solo quien aprueba órdenes
drop policy if exists "storage_oc_erp_insert" on storage.objects;
create policy "storage_oc_erp_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'ordenes-compra-erp'
    and public.tiene_rol(array['ADMINISTRADOR', 'COMPRADOR'])
  );

-- Sin políticas de update ni delete: la evidencia no se reemplaza ni se borra desde la app.

-- 3. Regla en la base: no se pasa a TRANSITO sin evidencia
--    (solo al cambiar de estado; las órdenes que ya están en TRANSITO o RECIBIDA no se tocan)
create or replace function public.validar_aprobacion_orden()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id_usuario bigint;
begin
  if new.estado = 'TRANSITO'
     and (tg_op = 'INSERT' or (old.estado is distinct from 'TRANSITO' and old.estado <> 'RECIBIDA')) then
    if coalesce(trim(new.numero_oc_erp), '') = '' then
      raise exception 'Falta el número de la orden de compra del ERP para aprobar la orden %.', new.numero_orden
        using errcode = 'P0001';
    end if;

    if new.oc_erp_path is null or not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'ordenes-compra-erp' and o.name = new.oc_erp_path
    ) then
      raise exception 'Falta la foto de la orden de compra del ERP para aprobar la orden %.', new.numero_orden
        using errcode = 'P0001';
    end if;

    select u.id_usuario into v_id_usuario
    from public.usuario u
    where u.auth_user_id = auth.uid();

    -- Quién y cuándo los fija el servidor, no el cliente
    new.aprobado_por := v_id_usuario;
    new.fecha_aprobacion := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validar_aprobacion_orden on public.orden_importacion;
create trigger trg_validar_aprobacion_orden
  before insert or update of estado on public.orden_importacion
  for each row
  execute function public.validar_aprobacion_orden();
