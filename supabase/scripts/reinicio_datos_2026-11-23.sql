-- Reinicio de datos (2026-11-23): se borra todo salvo el usuario admin@shalom.com
-- y la configuración del sistema (roles, permisos, modos de manejo y líneas de categoría).
-- Sin copia de seguridad (decisión del usuario). Una sola transacción: si algo falla, no se borra nada.

begin;

-- 1. Borrado de datos (los contadores vuelven a 1)
truncate table
  public.agencia, public.alerta_sistema, public.almacen, public.auditoria_catalogo,
  public.auditoria_eri, public.auditoria_sesion, public.auditoria_sesion_lectura,
  public.auditoria_sesion_producto, public.carril, public.categoria, public.celda_rack,
  public.conciliacion_ciega, public.control_contenedor, public.despacho_construccion,
  public.despacho_construccion_detalle, public.detalle_orden, public.dispositivo_iot,
  public.esquema_camita, public.etiqueta_asignacion_historial, public.etiqueta_rfid,
  public.inventario, public.item_proyeccion, public.movimiento, public.nivel_carril,
  public.orden_importacion, public.perfil_serializado, public.plantilla_proyeccion,
  public.producto, public.proveedor, public.recepcion_lectura, public.regla_empaque,
  public.secuencia_rfid, public.sesion_recepcion, public.unidad_serializada
restart identity;

alter sequence public.despacho_construccion_numero_seq restart with 1;

-- 2. Usuarios: solo queda admin@shalom.com
delete from public.usuario_rol
 where id_usuario in (select id_usuario from public.usuario where correo <> 'admin@shalom.com');
delete from public.usuario where correo <> 'admin@shalom.com';
delete from auth.users where email <> 'admin@shalom.com';

-- Seguridad: si el admin no quedó, se deshace todo
do $$
begin
  if (select count(*) from auth.users where email = 'admin@shalom.com') <> 1
     or (select count(*) from public.usuario where correo = 'admin@shalom.com') <> 1 then
    raise exception 'El usuario admin@shalom.com no quedó: se cancela el reinicio';
  end if;
end $$;

commit;
