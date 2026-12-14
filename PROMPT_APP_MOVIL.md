# Prompt para el agente de la app móvil — Importaciones Shalom

Copia desde la línea "---" hasta el final y pégalo como primer mensaje al agente, abierto en la carpeta
`C:\Users\FAMILIA\Desktop\Importaciones_shalom_movil`. Antes, completa los campos marcados con «…».

---

Vas a construir la app móvil de **Importaciones Shalom**, un WMS de importaciones. La plataforma web ya
funciona y comparte la misma base de datos Supabase que usará la app. Tu trabajo es la app; la base y la web
no se tocan sin mi permiso.

## 1. Dónde trabajar

- **Repositorio de la app:** esta carpeta (`Importaciones_shalom_movil`). Ya tiene un borrador en Expo 57 /
  React Native 0.86 con `react-native-nfc-manager`, `@supabase/supabase-js`, `expo-haptics` y AsyncStorage
  (pantallas en `src/screens/`, servicios en `src/services/`). Ese borrador se escribió para una versión
  anterior de la base: **revísalo contra la base real antes de reutilizar nada**. Sus archivos `.sql` y su
  `mapa_de_navegacion.txt` (pensado para un lector ESP32) son históricos, no instrucciones.
- **Repositorio web (solo lectura, referencia):** `C:\Users\FAMILIA\Desktop\imp_sh`.
  - `CONTEXTO_SISTEMA.md`: arquitectura, módulos y changelog. Puede estar desactualizado en detalles; si
    contradice a la base, manda la base.
  - `supabase/migrations/`: la fuente de verdad del esquema, las RPC y las políticas RLS.
  - `src/services/` y `src/pages/`: cómo la web ya resuelve cada flujo. Reutiliza su lógica.
  - `src/index.css`, `AGENTS.md` y `skill_design.md`: tokens y reglas de diseño.
- **Supabase:** proyecto `pzsxzzfrwpamjkyyjodj`. La URL y la clave pública (anon/publishable) van en el `.env`
  de la app como `EXPO_PUBLIC_SUPABASE_URL` y `EXPO_PUBLIC_SUPABASE_ANON_KEY`. **Nunca** uses ni pidas la
  clave `service_role` dentro de la app. Si tienes el conector de Supabase, úsalo para *leer* el esquema
  (`list_tables`, `pg_get_functiondef`), no para escribir.

## 2. Dispositivo y hardware

- Equipo: «modelo del celular o colector Android».
- **Dos formas de leer, siempre disponibles las dos:**
  - **NFC con el sensor del celular:** al acercar el tag RFID/NFC (HF 13.56 MHz, «NTAG213 / MIFARE Classic /
    el que uses») el celular lo lee solo (`react-native-nfc-manager`).
  - **Código de barras con la cámara:** la etiqueta impresa de la paleta lleva el mismo código en código de
    barras; se escanea con la cámara (`expo-camera`). La web imprime las etiquetas en **Code 128**
    (`src/components/BarcodeSVG.tsx`, `PalletStickerModal.tsx`); acepta también Code 39, EAN y QR.
- **Regla obligatoria:** en **todo** campo donde se ingrese un código (tag de paleta, celda, SKU, número de
  serie, contenedor, etc.) la app ofrece las tres opciones: acercar el tag NFC (escucha activa mientras el
  campo está en pantalla), botón **"Escanear con cámara"** y, como último recurso, escribirlo a mano. Nunca un
  campo de código que solo se pueda escribir.
- El código leído se normaliza igual por los tres caminos: mayúsculas, sin espacios
  (`etiqueta_rfid.uid_tag`). Los tags creados por el sistema siguen el prefijo del almacén + número
  (ej. `IMP00001`).
- Permisos de Android: NFC y cámara (con el texto de por qué se pide). Si el celular no tiene NFC o está
  apagado, avisarlo y dejar la cámara como opción principal.
- Solo Android, orientación vertical, uso con guantes: botones grandes, una acción principal por pantalla,
  vibración y sonido al leer, al duplicar y al fallar.

## 3. Usuarios y permisos

- Inicio de sesión con correo y contraseña de Supabase Auth. El perfil y los roles salen de la RPC
  `mi_perfil_acceso()`. Cada rol ve solo los módulos que la web le permite (ADMINISTRADOR, COMPRADOR,
  OPERARIO, AUDITOR); revisa `src/lib/roles.ts` y las políticas RLS.
- Para probar usa la cuenta de prueba **Operario móvil de prueba** (`operario.movil@shalom.com`, código
  `OP-MOVIL`, rol OPERARIO). **No escribas ni guardes
  contraseñas en el código, en archivos ni en el chat**; yo inicio sesión.

## 4. Qué hace la app: las mismas vistas de la web, para subir datos

La app **se parece a la web**: mismo menú agrupado (Abastecimiento, Almacén, Catálogo), mismos nombres de
módulos y pestañas, mismas palabras y mismos estados. Antes de diseñar una pantalla, abre la vista equivalente
de la web (`src/pages/…`) y copia su estructura, su orden de campos y sus textos, adaptados a una columna.
La diferencia: **la app es para subir datos**, no para analizarlos. No lleva matrices de proyección,
reportes, Usuarios ni Configuración de almacén.

Hay dos tipos de módulo:
- **Solo subida de datos:** leer tags, ingresar cantidades, conteos y fotos sobre registros que ya existen.
- **Subida y creación:** además se pueden crear registros nuevos (marcados con «Crea»).

| Grupo | Módulo (nombre de la web) | En la app | Referencia web |
|---|---|---|---|
| — | Resumen | Pantalla de inicio, versión simple. **Se rediseñará más adelante**: no la sobrediseñes. | `src/pages/DashboardPage.tsx` |
| Abastecimiento | Órdenes y proyecciones | **Crea** órdenes de importación en estado `BORRADOR` con sus líneas (producto y cantidad). Aprobar, adjuntar la OC del ERP y proyecciones siguen en la web. | `src/pages/projections/`, `projectionService.ts` |
| Abastecimiento | Contenedores | **Crea** el registro de llegada en garita y **sube fotos** con la cámara (bucket `contenedores-fotos`); marca llegada y salida de cuadrilla y salida del contenedor. | `src/pages/containers/`, `containerService.ts` |
| Abastecimiento | Recepciones RFID | Sube: orden `TRANSITO` con contenedor vinculado → producto → cada paleta leyendo el tag con `registrar_paleta_recepcion(...)`. Contador ciego. La liquidación queda en la web. | `src/pages/receptions/`, `orderReceptionService.ts` |
| Almacén | Inventario | Sube: *Ingresar stock* (`registrar_ingreso_inventario`), *Ajustar conteo* (`ajustar_conteo_cajas`, `ajustar_stock_suelto`), *Ubicar paleta* (ver `locationService.assignPalletToCell`) y consulta de existencias. | `src/pages/inventory/` |
| Almacén | Movimientos | Sube: *Mover o dar salida* leyendo el tag: despacho completo o retiro parcial con `ejecutar_movimiento_despacho(...)`, transferencia con `transferir_carga_entre_almacenes(...)`. Lee el cuerpo de cada RPC antes de usarla. Al terminar, **aviso por WhatsApp con foto de la cámara** (ver 7.4). | `src/pages/movements/`, `modals/WhatsAppReportModal.tsx` |
| Almacén | Despachos de construcción | **Crea** despachos a una agencia con varios productos de la línea Construcción: `registrar_despacho_construccion(..., p_idempotency_key)`. | `src/pages/despachos/`, `despachoConstruccionService.ts` |
| Almacén | Auditorías ERI | Sube: conteo de paletas por producto leyendo tags, con nota de cierre. | `src/pages/AuditsPage.tsx`, `auditService.ts` |
| Catálogo | Maestros y empaque | **Crea** y edita productos (con su regla de empaque según el modo), categorías (con línea y modo), proveedores y agencias, uno por uno. La importación CSV/Excel queda en la web. | `src/pages/products/`, `agenciaService.ts` |

Pantallas comunes: **Iniciar sesión**, **Elegir almacén** (queda guardado), **Consultar tag** y
**Pendientes sin conexión**.

**Orden de trabajo:** sistema de diseño (`src/theme.ts`, sección 7) → inicio de sesión y almacén → Resumen →
Consultar tag → Inventario → Recepciones → Movimientos → Despachos de construcción → Contenedores →
Auditorías → Maestros → Órdenes. Un módulo a la vez; muéstramelo antes de pasar al siguiente.

**Sin conexión:** toda subida o creación hecha sin red se guarda en el teléfono con un id único y se envía al
volver la señal, sin duplicarse. Usa el parámetro de idempotencia cuando la RPC lo tenga
(`p_idempotency_key`, `p_id_transaccion_offline`); si no lo tiene, avísame antes de permitirla sin conexión.

## 5. Reglas del negocio que no se pueden romper

- **Solo números enteros** en cantidades, paquetes y unidades. Nunca decimales: teclado numérico sin punto ni
  coma, y validación antes de enviar ("La cantidad va en números enteros.").
- El **modo de manejo** está en la categoría del producto (`categoria.modo_manejo`):
  - `PALETIZADO`: paleta con tag; regla en `regla_empaque` (unidades por paquete × paquetes por fila ×
    número de filas). Una paleta incompleta es un **pucho**; solo puede haber **un pucho activo por producto
    y almacén**.
  - `PICKING_CAJA`: se cuentan cajas cerradas + unidades de una caja abierta; sin tag por paleta.
  - `SUELTO_CAMPO`: se cuenta por unidad entera en la zona de campo; sin tag.
  - `SERIALIZADO`: una unidad por número de serie.
- Un producto sin regla de empaque no puede recibir stock: avísalo, no lo inventes.
- La línea de la categoría (`ALMACEN` o `CONSTRUCCION`) importa: los productos de Construcción salen por
  *Despachos de construcción*, no por Movimientos.
- Toda escritura de stock va por las **RPC** existentes (son transaccionales y escriben el kardex
  `movimiento`). No hagas `insert`/`update` directos a `inventario`, `movimiento` ni `etiqueta_rfid`.
- Los errores de las RPC ya vienen en español claro: muéstralos tal cual.

## 6. Base de datos: límites

- **La base tiene datos reales de producción.** No crees, borres ni modifiques datos para probar sin
  preguntarme. Para pruebas que escriban, pídeme un almacén de pruebas o una rama de Supabase.
- No apliques migraciones ni cambies RPC/RLS. Si falta una función (por ejemplo, una RPC atómica para ubicar
  paletas), escríbela como archivo en el repositorio web `supabase/migrations/`, muéstrame el SQL y espera mi OK.

## 7. Diseño: la misma identidad que la web

Lee `skill_design.md`, `AGENTS.md` y `src/index.css` del repositorio web. Crea primero `src/theme.ts` con estos
tokens y úsalos en todas las pantallas: **ningún color escrito a mano** fuera de ese archivo. Solo modo claro.

### 7.1 Colores

| Token | Hex | Uso en la app |
|---|---|---|
| `canvas` | `#F2F6F8` | Fondo de todas las pantallas |
| `surface` | `#FFFFFF` | Tarjetas, listas, formularios, hojas inferiores, barra superior |
| `surfaceRaised` | `#FAFDFE` | Bloques de cálculo o resumen dentro de una tarjeta |
| `brandDeep` | `#e51b24` | Rojo de marca: menú lateral, franja del login, título de pantalla. **No** para botones ni errores |
| `brand` | `#167D8D` | Botón primario, pestaña activa, enlaces, ítem seleccionado, lector NFC listo |
| `brandPressed` | `#136673` | Botón primario presionado |
| `brandSoft` | `#E4F1F3` | Fila seleccionada, foco, chips suaves, zona "Acerca el tag" |
| `textPrimary` | `#1A202C` | Texto principal y valores |
| `textSecondary` | `#627985` | Etiquetas, ayudas, metadatos, miga de pan |
| `textSubtle` | `#8298A3` | Placeholders y texto deshabilitado |
| `border` | `#D8E3E7` | Bordes de 1 px de tarjetas, inputs y divisores |
| `borderSubtle` | `#E6EFF2` | Divisores entre filas; celdas ocupadas o deshabilitadas |
| `success` | `#2F7D4F` | Hecho, conforme, semáforo verde. Fondo `rgba(47,125,79,0.10)`, borde `rgba(47,125,79,0.28)` |
| `warning` | `#BC791F` | Atención: pucho, stock bajo, pendiente de enviar. Fondo `rgba(188,121,31,0.10)`, borde `rgba(188,121,31,0.28)` |
| `danger` | `#B3402A` | Error, tag duplicado, faltante, acción destructiva. Fondo `rgba(179,64,42,0.10)`, borde `rgba(179,64,42,0.28)` |
| `overlay` | `rgba(15,23,42,0.6)` | Fondo detrás de diálogos y hojas inferiores |

Sin sombras (`elevation: 0`): la jerarquía se marca con bordes de 1 px y el contraste canvas/surface. Sin
degradados ni fondos crema. Un estado nunca se comunica solo con color: siempre lleva texto (y vibración al
leer un tag).

### 7.2 Tipografía

- **Barlow Semi Condensed** (500, 600, 700) para títulos: título de pantalla 24–26 px semibold en `brandDeep`;
  título de sección 18–20 px semibold en `textPrimary`; números grandes de indicadores y contadores 28–32 px.
- **Source Sans 3** (400, 500, 600) para lo demás: cuerpo 16 px, listas 15 px, metadatos 13–14 px, botones
  16 px medium.
- Cárgalas con `@expo-google-fonts`. *Sentence case* siempre (nunca TODO MAYÚSCULAS, tampoco en pestañas ni
  cabeceras), títulos alineados a la izquierda, sin cursiva, sin monospace para datos (el UID del tag va en
  Source Sans 3 600).

### 7.3 Estructura común de pantalla

- **Barra superior** blanca con borde inferior de 1 px: atrás o menú a la izquierda; título en `brandDeep`;
  debajo, en `textSecondary`, la miga de pan corta (ej. "Almacén › Inventario") y el almacén activo; a la
  derecha el estado de conexión con punto y texto: verde "En línea", ámbar "3 pendientes", rojo "Sin conexión".
- **Menú lateral** igual al sidebar de la web: fondo `brandDeep`, texto blanco y `brandSoft`, agrupado en
  Resumen / Abastecimiento / Almacén / Catálogo; ítem activo con fondo blanco al 12 % y texto blanco; perfil y
  "Cerrar sesión" al pie.
- **Pestañas** de cada módulo con los nombres de la web (ej. Inventario: Existencias, Ubicaciones): activa en
  `brand` con subrayado de 2 px, inactivas en `textSecondary`.
- **Contenido** en `canvas`, márgenes de 16 px, separación de 16–24 px; tarjetas `surface`, radio 8 px, borde
  `border`.
- **Una sola acción primaria** por pantalla, fija abajo, a todo el ancho, alto mínimo 52 px, fondo `brand`,
  texto blanco. Secundarias: fondo `surface`, borde `border`, texto `brand`. Destructivas: texto `danger`,
  siempre con confirmación.
- Áreas táctiles de 48 px como mínimo. Estados vacíos con una frase que diga qué hacer
  (ej. "Aún no hay paletas registradas. Acerca el primer tag.").

### 7.4 Detalle por vista

- **Iniciar sesión:** franja superior `brandDeep` con el logo y "Importaciones Shalom" en blanco (como el panel
  de marca del login web); debajo, tarjeta `surface` con correo, contraseña (Mostrar/Ocultar) y botón
  "Ingresar" en `brand`. Errores en una caja `danger` suave bajo el formulario.
- **Elegir almacén:** tarjetas `surface` con nombre, tipo y prefijo de tags en `textSecondary`; la elegida con
  fondo `brandSoft` y borde `brand`. Botón "Continuar".
- **Resumen (temporal):** cuadrícula 2 × 2 con los indicadores de la web: *Unidades en stock*, *Paletas
  activas*, *Órdenes en tránsito*, *Contenedores en patio*; etiqueta en `textSecondary`, número en Barlow 28 px
  `textPrimary`, y al tocar abre su módulo. Debajo, "Atención requerida" ordenada por urgencia, cada ítem con
  barra izquierda de 3 px `danger` o `warning`; si no hay nada: "No hay tareas pendientes para hoy." Luego
  accesos directos a los módulos.
- **Lectura de código (componente reutilizable, se usa en todo campo de código):** zona grande `brandSoft` con
  borde punteado `brand`, ícono NFC y "Acerca el tag al teléfono" (NFC escuchando). Debajo, dos botones del
  mismo ancho: **"Escanear con cámara"** (secundario, ícono de cámara) y "Escribir código". La cámara abre a
  pantalla completa con un recuadro guía en `brand`, linterna y "Cancelar"; al detectar el código vibra y se
  cierra sola. Lectura correcta (por NFC o cámara): vibración corta y la zona pasa a `success` suave con el
  código y cómo se leyó ("Leído por NFC" / "Leído con cámara"). Tag duplicado o de otro producto: vibración
  larga, zona `danger` suave y el mensaje de la base.
- **Consultar tag:** tarjeta con producto (nombre en Barlow 20 px, SKU en `textSecondary`), chip de tipo
  (*Paleta completa* en `success` suave, *Pucho* en `warning` suave), paquetes, unidades y ubicación (celda
  del rack o "Zona de campo").
- **Inventario › Existencias:** buscador, chips de modo (Paletizado, Por caja, Suelto en campo) y lista de
  productos con la presentación de la web ("12 paletas + 1 pucho", "4 cajas cerradas + 18 u",
  "42 unidades sueltas") y punto de semáforo `success` / `warning` / `danger` con su texto. Acciones en hoja
  inferior: *Ingresar stock*, *Ajustar conteo*.
- **Ingresar stock / Ajustar conteo:** el formulario cambia según el modo (paleta: tag + completa/pucho; caja:
  cajas cerradas + unidades sueltas; suelto: cantidad). Debajo, bloque `surfaceRaised` "Así queda" con el
  cálculo en vivo (ej. "33 paquetes × 24 = 792 u"); en ajustes, la diferencia en `success` (+) o `danger` (−).
- **Inventario › Ubicaciones (ubicar paleta):** paso 1 leer el tag de la paleta, paso 2 elegir celda por carril
  y nivel (libres en `surface`, ocupadas en `borderSubtle` deshabilitadas, la elegida en `brandSoft` con borde
  `brand`). Indicador de pasos arriba en `brand`.
- **Recepciones RFID:** órdenes en tránsito (número, proveedor, contenedor) → productos de la orden → escaneo
  con contador ciego grande en Barlow 32 px ("Paletas leídas 12", "Puchos 1"), sin mostrar lo esperado; lista
  de lecturas recientes con la última en `brandSoft`. Botón "Terminar producto".
- **Movimientos › Mover o dar salida:** leer tag → tarjeta del producto → acción en botones grandes
  (*Despacho completo*, *Retiro parcial*, *Transferir*) → datos (paquetes a retirar con el pucho restante
  calculado, almacén destino o tipo de salida, documento) → confirmación con resumen antes de enviar.
- **Aviso por WhatsApp al terminar un movimiento** (envío a sede, traslado o salida; igual que la web en
  `src/pages/movements/modals/WhatsAppReportModal.tsx`):
  - Solo se abre **después** de que la RPC del movimiento respondió bien (o quedó en la cola sin conexión). Si el
    aviso falla o se cancela, el movimiento no cambia.
  - Hoja inferior "Avisar el movimiento por WhatsApp" con el botón **"Tomar foto"** que abre la cámara trasera
    (`expo-image-picker` `launchCameraAsync` o `expo-camera`). **Una sola foto**, con vista previa y
    "Volver a tomar".
  - El mensaje lleva solo estas dos líneas, sin título ni otros datos:
    ```
    Producto: Juego de cartas
    Cantidad: 128 unidades
    ```
    Cantidad en enteros con separador de miles (es-PE); "1 unidad" en singular. Es la cantidad que se movió.
  - Botón primario **"Enviar al grupo"** (igual que la web desde 1.52.0): reduce la foto a JPEG de máximo
    1600 px y calidad 0.8 en base64 (`expo-image-manipulator`, `base64: true`) y llama a la Edge Function
    `supabase.functions.invoke('aviso-whatsapp', { body: { producto, unidades, foto_base64, mimetype: 'image/jpeg' } })`
    con la sesión del usuario. La función arma el mismo texto y lo publica con la foto en el grupo configurado
    (Evolution API); la app no conoce el grupo ni ninguna clave. Mientras envía muestra "Enviando…"; si responde
    bien, el botón queda en **"Enviado"** (deshabilitado, para no repetir) y aparece "Enviado al grupo de WhatsApp."
    en `success`. Si falla, muestra el `error` que devuelve la función (por ejemplo "El servidor de WhatsApp no
    responde…"); si el estado es 404 o no hay conexión: "El envío directo a WhatsApp aún no está configurado." o
    "Sin conexión: comparte la foto por WhatsApp.". El aviso **no entra en la cola offline**.
  - Secundario **"Compartir por WhatsApp"** (alternativa si falla el envío directo): comparte la foto con el texto
    como pie para que el operario elija el grupo (por ejemplo `react-native-share` con `url` del archivo,
    `message` y `social: WHATSAPP` / `shareSingle`; `Share` de React Native no adjunta archivos). Si WhatsApp
    no está instalado, avisarlo. Botón de cierre "Ahora no" (o "Terminar" después de enviar).
  - **La foto no se guarda en Supabase ni en ningún servidor**: la función solo la reenvía en memoria. En el
    teléfono queda en la caché temporal mientras se envía o comparte y se borra al cerrar la hoja (`FileSystem.deleteAsync`). No se guarda en la galería.
  - Sin registro del envío en la base por ahora.
- **Despachos de construcción:** elegir agencia (buscador) → agregar productos de la línea Construcción con su
  cantidad, mostrando disponible y efecto ("quedan 30 u") en `textSecondary`, o en `danger` si no alcanza →
  revisar y "Registrar despacho". Al guardar, el número DC-AAAA-NNNNN en una tarjeta `success` suave.
- **Contenedores:** pestañas "En patio" / "Salieron"; "Registrar llegada" con placa, n.º de contenedor,
  personal y fotos (cuadrícula de miniaturas, tope 10, tipo de foto). Las marcas de hora son botones grandes
  que, una vez registradas, muestran la hora en `success`.
- **Fotos que se suben a Storage (contenedores, envíos de coolers): reducirlas antes de subir**, igual que la web
  (`src/services/reducirFoto.ts`, desde 1.53.0) para no llenar el 1 GB del plan gratuito. Con
  `expo-image-manipulator`: JPEG, lado mayor de **2400 px y calidad 0.85** para guía de remisión, precinto y placa
  (hay que leer texto), y **1600 px y 0.8** para el resto. Si la foto ya es más chica que eso, subirla sin reducir.
- **Auditorías ERI:** productos con estado *Pendiente* (`danger` suave) o *Auditado* (`success` suave); dentro,
  paletas esperadas con su ubicación que pasan de rojo a verde al leer su tag; cierre con nota obligatoria.
- **Maestros y empaque:** pestañas Productos, Categorías, Proveedores, Agencias; listas con buscador y botón
  primario "Nuevo …". Producto por pasos (datos → categoría → empaque según el modo, con la vista previa
  "Así se arma la paleta" de la web). Categoría con selector de línea (Almacén / Construcción) y modo.
- **Órdenes de importación:** lista por estado con chips (*Borrador* en `textSecondary` sobre `borderSubtle`,
  *Falta aprobación* `warning`, *En tránsito* `brand`, *Recibida* `success`), igual que la web. "Nueva orden":
  proveedor, fecha y líneas de producto con cantidad entera; se guarda como Borrador.
- **Pendientes sin conexión:** operaciones en cola con ícono, hora y estado (*Pendiente* `warning`, *Enviada*
  `success`, *Con error* `danger` con el mensaje y botón "Reintentar").

## 8. Cómo trabajar conmigo

- Antes de programar, dime qué del borrador actual sirve, qué hay que rehacer y en qué orden lo harás.
- Verifica cada pantalla (typecheck y prueba en el equipo o emulador) antes de decir que está lista.
- No hagas commit ni push sin que te lo pida.
- Mantén un `CONTEXTO_APP_MOVIL.md` en este repositorio con pantallas, RPC usadas y un changelog con fecha.

## 9. Actualizaciones para la app (lee esto si ya trabajaste antes en la app)

Cambios de la web que la app debe tener. Revisa tu `CONTEXTO_APP_MOVIL.md` y aplica solo lo que falte.

### 2026-12-13: envío directo a WhatsApp ya configurado en la base real (web 1.52.0)

- La Edge Function `aviso-whatsapp` está publicada en el proyecto real `pzsxzzfrwpamjkyyjodj` y ya tiene sus
  secretos, así que **"Enviar al grupo" envía de verdad** al grupo de WhatsApp del área.
- El contrato no cambió: `supabase.functions.invoke('aviso-whatsapp', { body: { producto, unidades, foto_base64,
  mimetype: 'image/jpeg' } })` con la sesión del usuario. Responde `{ ok: true }` o `{ error }` en español: muestra
  ese texto tal cual. Errores posibles: 401 sin sesión, 400 datos inválidos, 413 foto muy pesada, 503 sin
  configurar, 502 (clave rechazada, número no encontrado o WhatsApp no aceptó), 504 servidor sin respuesta.
- **No pruebes con movimientos en la base real**: un movimiento cambia el stock real y el aviso llega al grupo
  del área. Si necesitas probar, pídemelo.

### 2026-12-13: reducir las fotos antes de subirlas a Storage (web 1.53.0)

- La web ya no sube las fotos tal como salen del celular (2 a 5 MB): las reduce con
  `src/services/reducirFoto.ts` para no llenar el 1 GB del plan gratuito de Supabase. La app debe hacer lo mismo
  en **Contenedores** (bucket `contenedores-fotos`) y **envíos de Coolers** (bucket `coolers-fotos`).
- Con `expo-image-manipulator` (ya instalado): JPEG, lado mayor máximo y calidad según el tipo de foto:

  | Fotos | Lado mayor | Calidad |
  |---|---|---|
  | Contenedores `GUIA_REMISION`, `PRECINTO`, `PLACA_CAMION` (hay que leer texto) | 2400 px | 0.85 |
  | Todas las demás de contenedores y las de coolers | 1600 px | 0.8 |

- Si la foto ya es más chica que ese lado, no la agrandes. Sube el JPEG resultante con
  `contentType: 'image/jpeg'` y extensión `.jpg` en la ruta. Las fotos ya subidas no se tocan.
- La foto del aviso de WhatsApp sigue igual (1600 px, 0.8, sin subir a Storage).

### Generar el APK

- Después de estos cambios, genera un APK nuevo con el perfil `preview` de `eas.json` (`buildType: apk`):
  `eas build -p android --profile preview`.
- Antes, sube `expo.version` en `app.json` (por ejemplo a 1.1.0) y `expo.android.versionCode`, para que el APK
  nuevo se instale encima del anterior sin desinstalarlo.
- Verifica typecheck y lint antes del build, anota el cambio en el changelog de `CONTEXTO_APP_MOVIL.md` y dime el
  enlace del build cuando termine. No hagas commit ni push sin que te lo pida.
