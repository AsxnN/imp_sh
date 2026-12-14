# Aviso por WhatsApp en Azure, paso a paso

Esta guía arma el servidor de avisos en una máquina virtual de Azure usando la cuenta gratuita. Cada paso
explica **qué estás creando y por qué**, para que entiendas cómo queda y puedas arreglarlo si algo falla.

Los nombres de los menús están en español y, entre paréntesis, en inglés por si tu portal está en inglés.

## Archivos de esta carpeta

| Archivo | Qué es |
|---|---|
| `docker-compose.yml` | Evolution API (con su Postgres y Redis) y Caddy, con límites de memoria para la máquina de 1 GB |
| `Caddyfile` | HTTPS automático y filtro que publica solo el envío de fotos |
| `.env.example` | Variables a completar (en la máquina se copia como `.env`) |
| `../../supabase/functions/aviso-whatsapp/index.ts` | Función de Supabase que recibe el aviso del sistema y lo envía |

> **Riesgo que hay que aceptar.** Evolution API no es oficial: se conecta como si fuera WhatsApp Web. Va contra
> las condiciones de WhatsApp y el número puede ser bloqueado. Usa un **chip aparte** solo para esto, nunca el
> número principal de la empresa, y no lo uses para mandar mensajes masivos.

---

## 0. Cómo va a quedar

```
Sistema web o app ──► Supabase (función aviso-whatsapp)
                            │  HTTPS
                            ▼
              ┌──────── Máquina virtual de Azure ────────┐
              │  Caddy ──► Evolution API ──► WhatsApp ──► grupo
              │ (HTTPS)    (número vinculado)            │
              └──────────────────────────────────────────┘
```

| Pieza | Qué hace | ¿Se ve desde internet? |
|---|---|---|
| **Máquina virtual (VM)** | Una computadora Linux que Azure te presta, prendida 24 horas | Solo por los puertos 80 y 443 (y 22 para ti) |
| **Caddy** | Pone el candado HTTPS y deja pasar solo el envío de fotos (`POST /message/sendMedia/...`) | Sí, es la puerta |
| **Evolution API** | Se conecta a WhatsApp como un "dispositivo vinculado" del chip aparte y envía la foto al grupo | Solo el envío, y con token; el panel no |
| **Postgres y Redis** | Guardan la sesión del número de WhatsApp (no los mensajes ni las fotos) | No |

---

## 1. Entender la cuenta gratuita (lee esto antes de crear nada)

Tu cuenta normal de Azure trae tres cosas distintas:

1. **200 USD de crédito que vencen a los 30 días.** Sirven para cualquier cosa. Lo que no uses se pierde.
2. **Servicios gratis por tiempo limitado o siempre**, con un límite al mes. Lo que nos interesa:
   - **Máquinas pequeñas tipo B** (B1s, B2ats v2, B2pts v2): 750 horas al mes, o sea, una prendida todo el mes.
   - **Discos SSD de 64 GB** (tipo P6).
   - Salida de datos a internet: los avisos usan muy poco.
3. **A los 30 días** Azure te pide **pasar a pago por uso** (*Upgrade*).
   - Si **no** lo haces: la suscripción se desactiva y la máquina se apaga.
   - Si lo haces: lo gratuito sigue gratis, y **solo se cobra lo que pase los límites gratuitos**.

> **Revisa siempre lo que es gratis en tu cuenta.** En el buscador de arriba del portal escribe
> **"Servicios gratuitos"** (*Free services*). Ahí aparecen los tamaños de máquina y discos que entran gratis
> y cuánto llevas usado. Microsoft cambia la oferta a veces; esa página manda sobre esta guía.

**El plan para sacarle provecho:**

| Cuándo | Qué haces | Quién paga |
|---|---|---|
| Días 1 a 25 | Máquina **B2s (4 GB)**: instalas y pruebas todo con memoria de sobra | El crédito de 200 USD |
| Día 25 | **Cambias el tamaño** de la misma máquina a **B2ats v2 (1 GB)**. Todo lo instalado se conserva | Gratis |
| Día 30 | Decides si pasas a pago por uso (con el presupuesto del paso 2 protegiéndote) | Gratis mientras no salgas de lo gratuito |

---

## 2. Poner un presupuesto con alertas (lo primero)

**Qué es:** un aviso por correo cuando el gasto llega a cierto monto. No apaga nada, pero te enteras a tiempo.

1. En el buscador del portal escribe **"Administración de costos"** (*Cost Management*) y entra.
2. Menú izquierdo: **Presupuestos** (*Budgets*) > **+ Agregar** (*Add*).
3. **Ámbito** (*Scope*): tu suscripción (normalmente se llama "Azure subscription 1" o "Evaluación gratuita").
4. Completa:
   - **Nombre:** `alerta-shalom`
   - **Período de restablecimiento:** Mensual
   - **Importe:** `5` (USD)
5. **Siguiente** > en **Condiciones de alerta** agrega dos:
   - Tipo **Real** (*Actual*), **50 %**
   - Tipo **Real**, **100 %**
6. En **Destinatarios de alertas** pon tu correo > **Crear**.

Durante los 30 días el crédito paga, así que puedes recibir alertas aunque no te cobren. Lo importante es
después del día 30: ahí cualquier alerta significa que algo **sí** se está cobrando a tu tarjeta.

---

## 3. Crear la máquina virtual

**Qué es:** la computadora Linux donde correrá todo. Se crea una vez y queda prendida.

1. Buscador del portal: **"Máquinas virtuales"** (*Virtual machines*) > **+ Crear** > **Máquina virtual de Azure**.

### Pestaña "Datos básicos" (*Basics*)

| Campo | Qué poner | Por qué |
|---|---|---|
| Suscripción | Tu suscripción gratuita | Es la que tiene el crédito |
| Grupo de recursos | **Crear nuevo** > `rg-shalom-whatsapp` | Una "carpeta" que agrupa la máquina, su disco, su IP y su red. Si algún día borras el grupo, se borra todo junto y deja de costar |
| Nombre de la máquina virtual | `vm-shalom-avisos` | Solo para reconocerla |
| Región | **(US) East US 2** u otra de EE. UU. | Suelen ser más baratas y tener los tamaños gratuitos. La distancia no afecta a los avisos |
| Opciones de disponibilidad | **No se requiere redundancia de infraestructura** | La redundancia duplica máquinas y cuesta más |
| Tipo de seguridad | **Estándar** (o el que venga por defecto) | No cambia el costo |
| Imagen | **Ubuntu Server 24.04 LTS - x64 Gen2** | Linux estable con soporte hasta 2029; x64 evita problemas de compatibilidad con Evolution API |
| Arquitectura de VM | **x64** | Igual que arriba |
| Tamaño | **B2s** (2 vCPU, 4 GB) para la prueba. Clic en **Ver todos los tamaños** y búscalo | Con 4 GB configuras sin preocuparte por la memoria. Al día 25 lo bajas a B2ats v2 |
| Tipo de autenticación | **Clave pública SSH** | Más segura que una contraseña: sin el archivo de la llave nadie entra |
| Nombre de usuario | `azureuser` | El usuario de Linux con el que entrarás |
| Origen de la clave pública SSH | **Generar un nuevo par de claves** | Azure crea la llave y te la deja descargar una sola vez |
| Nombre del par de claves | `vm-shalom-avisos_key` | |
| Puertos de entrada públicos | **Permitir los puertos seleccionados** | |
| Seleccionar puertos de entrada | **SSH (22), HTTP (80), HTTPS (443)** | 22 para que tú entres; 80 y 443 para que Caddy saque el certificado y reciba los avisos |

> El portal mostrará una advertencia de que los puertos quedan abiertos a internet. Es esperado: en el paso 5
> limitamos el 22 solo a tu casa. El 80 y el 443 los protege Caddy.

### Pestaña "Discos" (*Disks*)

| Campo | Qué poner | Por qué |
|---|---|---|
| Tamaño del disco del sistema operativo | **64 GiB (P6)** | **Es la trampa más común:** el tamaño por defecto (30 GiB, tipo P4) no entra en lo gratuito, el de 64 GiB sí |
| Tipo de disco | **SSD Premium (almacenamiento con redundancia local)** | Es el tipo que incluye la oferta gratuita |
| Eliminar con la máquina virtual | ✔ Marcado | Si borras la máquina, el disco no queda cobrando solo |

### Pestaña "Redes" (*Networking*)

Deja lo que propone, revisando que:

- **Red virtual** y **Subred**: nuevas (las crea solas). Es la red privada donde vive la máquina.
- **IP pública**: nueva. Es la dirección de internet de la máquina. Las de tipo *Standard* son fijas: no cambian
  mientras exista la máquina.
- **Grupo de seguridad de red de NIC**: Básico, con los puertos 22, 80 y 443. Es el **cortafuegos** de la máquina.
- ✔ **Eliminar la IP pública y la NIC cuando se elimine la VM**.

> La IP pública puede costar unos pocos dólares al mes si no entra en tus servicios gratuitos. Durante los 30
> días la paga el crédito. Revísalo en "Servicios gratuitos" y en "Análisis de costos".

### Pestaña "Administración" (*Management*)

- **Habilitar el apagado automático:** ❌ **desmarcado**. La máquina debe estar prendida para recibir avisos.

### Pestaña "Supervisión" (*Monitoring*)

- **Diagnósticos de arranque:** puedes dejarlo en *Habilitar con una cuenta de almacenamiento administrada*.
  Sirve para ver la pantalla de la máquina si un día no arranca; cuesta centavos.

### Crear

1. **Revisar y crear** (*Review + create*). Abajo muestra el precio por hora de la B2s: lo paga el crédito.
2. **Crear**. Aparece **Descargar clave privada y crear recurso**: haz clic y **guarda el archivo `.pem`**.
   Azure no te lo vuelve a dar. Si lo pierdes, tendrás que restablecer la llave desde el portal.
3. Espera a que diga **"Se completó la implementación"** > **Ir al recurso**.

---

## 4. Darle un nombre a la máquina (dominio gratis)

**Qué es:** Caddy necesita un nombre, no solo una IP, para sacar el certificado HTTPS. Azure te da uno gratis.

1. En la página de la máquina, en **Información esencial** (*Essentials*), busca **Nombre DNS** (*DNS name*):
   dice **No configurado**. Haz clic ahí.
2. Se abre la configuración de la IP pública. En **Etiqueta de nombre DNS** (*DNS name label*) escribe
   `shalom-avisos` (si está ocupado, prueba otra variante).
3. **Guardar**. Tu dominio queda como:
   `shalom-avisos.eastus2.cloudapp.azure.com` (la parte de la región cambia según la que elegiste).

Anota ese nombre completo: es tu **DOMINIO** para todo lo que sigue.

---

## 5. Limitar el SSH a tu casa (recomendado)

**Qué es:** hoy el puerto 22 acepta intentos de conexión desde cualquier lugar del mundo. Aunque sin tu llave no
pueden entrar, es mejor cerrarlo.

1. Máquina > **Redes** (*Networking*) > **Configuración de red**.
2. En las reglas de entrada, abre la regla **SSH** (puerto 22).
3. **Origen**: **Mi dirección IP** (*My IP address*) > **Guardar**.

Si un día no puedes entrar por SSH, probablemente cambió la IP de tu casa: repite este paso.

---

## 6. Entrar a la máquina desde tu PC

**Qué es SSH:** una conexión segura con la que escribes comandos en la máquina como si estuvieras frente a ella.

En **PowerShell** de tu PC:

```powershell
mkdir $HOME\.ssh -Force
Move-Item $HOME\Downloads\vm-shalom-avisos_key.pem $HOME\.ssh\
```

Windows exige que solo tú puedas leer la llave; si no, SSH la rechaza:

```powershell
icacls $HOME\.ssh\vm-shalom-avisos_key.pem /inheritance:r
icacls $HOME\.ssh\vm-shalom-avisos_key.pem /grant:r "$($env:USERNAME):(R)"
```

Conéctate (cambia el dominio por el tuyo):

```powershell
ssh -i $HOME\.ssh\vm-shalom-avisos_key.pem azureuser@shalom-avisos.eastus2.cloudapp.azure.com
```

La primera vez pregunta si confías en la máquina: escribe `yes`. Verás algo como `azureuser@vm-shalom-avisos:~$`.
**Todo lo que sigue con fondo `bash` se escribe ahí**, dentro de la máquina.

---

## 7. Preparar Linux

### 7.1 Actualizar el sistema

```bash
sudo apt update && sudo apt upgrade -y
```

`sudo` ejecuta como administrador; `apt` es el instalador de programas de Ubuntu.

### 7.2 Crear memoria swap

**Qué es:** espacio del disco que Linux usa como memoria de respaldo cuando la memoria real se llena. Con la
B2s (4 GB) casi no se usará, pero cuando bajes a la B2ats v2 (1 GB) es lo que evita que los programas se cierren.

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swap.conf
sudo sysctl -p /etc/sysctl.d/99-swap.conf
free -h
```

En `free -h` debe aparecer **Swap: 2.0Gi**. La línea de `/etc/fstab` hace que siga activa al reiniciar, y
`swappiness=10` le dice a Linux que use el swap solo cuando haga falta.

### 7.3 Instalar Docker

**Qué es Docker:** cada programa (Evolution API, Caddy, etc.) corre en su propio "contenedor" ya preparado, sin
instalar nada a mano. **Docker Compose** los levanta todos juntos con un solo archivo.

```bash
sudo apt install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker azureuser
exit
```

`usermod` te permite usar Docker sin `sudo`; el cambio se aplica al volver a entrar, por eso el `exit`.

---

## 8. Subir los archivos y configurar

Desde **PowerShell en tu PC**, parado en la carpeta del proyecto (`imp_sh`):

```powershell
scp -i $HOME\.ssh\vm-shalom-avisos_key.pem -r .\infra\whatsapp azureuser@shalom-avisos.eastus2.cloudapp.azure.com:~/whatsapp
```

`scp` copia archivos por la misma conexión segura de SSH.

Vuelve a entrar por SSH (paso 6) y:

```bash
cd ~/whatsapp
cp .env.example .env
openssl rand -hex 32
openssl rand -hex 32
```

Los dos `openssl` te dan dos claves al azar. Cópialas y abre el archivo de configuración:

```bash
nano .env
```

Completa:

| Variable | Valor |
|---|---|
| `DOMINIO` | Tu nombre del paso 4, sin `https://` |
| `EVOLUTION_API_KEY` | Primera clave. Es la clave global de Evolution API: guárdala, la usarás en el paso 11 |
| `EVOLUTION_DB_PASSWORD` | Segunda clave |

En `nano`: guardas con **Ctrl + O** y Enter, sales con **Ctrl + X**.

El archivo `.env` tiene tus claves: nunca lo subas a git ni lo compartas.

---

## 9. Levantar todo

```bash
docker compose up -d
```

La primera vez descarga las imágenes (unos minutos). `-d` lo deja corriendo en segundo plano. Revisa:

```bash
docker compose ps
```

Los cuatro servicios (`caddy`, `evolution-api`, `evolution-db`, `evolution-redis`) deben decir **Up** o
**running**.

**Prueba el HTTPS:** en el navegador de tu PC abre `https://TU_DOMINIO/`. Debe mostrar **No encontrado** con el
candado. Eso confirma tres cosas: el puerto 443 está abierto, Caddy sacó el certificado y no publica nada más
que el envío de fotos.

Si no carga, mira qué dice Caddy:

```bash
docker compose logs --tail 50 caddy
```

Como todos los servicios tienen `restart: unless-stopped`, **se vuelven a levantar solos** si la máquina se
reinicia.

---

## 10. Abrir el panel de Evolution API por un túnel SSH

**Qué es un túnel SSH:** hace que `localhost:8080` de tu PC llegue a la máquina de Azure por la conexión
segura. Así el panel de Evolution API **nunca queda en internet**.

En **PowerShell de tu PC**, deja esta ventana abierta mientras configuras:

```powershell
ssh -i $HOME\.ssh\vm-shalom-avisos_key.pem -L 8080:localhost:8080 azureuser@shalom-avisos.eastus2.cloudapp.azure.com
```

Con esa ventana abierta, en el navegador de tu PC: **`http://localhost:8080/manager`**

Si cierras la ventana, esa dirección deja de abrir. Los avisos siguen funcionando igual: no dependen del túnel.

---

## 11. Vincular el número de WhatsApp

**Qué pasa aquí:** Evolution API se vuelve un "dispositivo vinculado" del chip aparte, igual que cuando abres
WhatsApp Web en una computadora.

> Usa un **chip aparte**, nunca el número principal de la empresa. Evolution API no es oficial y WhatsApp puede
> bloquear el número.

### 11.1 Crear la instancia con su token

**Qué es:** la **instancia** es la conexión de un número. Su **token** es una clave que solo sirve para enviar
con esa instancia; es la que le darás a Supabase. Tu `EVOLUTION_API_KEY` (la global) administra todo y nunca
sale de la máquina.

En la máquina (por SSH):

```bash
openssl rand -hex 32
```

Copia el resultado: es tu **TOKEN_INSTANCIA**. Guárdalo, lo usarás en los pasos 12 y 13. Crea la instancia:

```bash
curl -X POST http://localhost:8080/instance/create \
  -H "apikey: TU_EVOLUTION_API_KEY" -H "Content-Type: application/json" \
  -d '{"instanceName":"shalom","token":"TOKEN_INSTANCIA","integration":"WHATSAPP-BAILEYS","qrcode":true}'
```

### 11.2 Escanear el QR

1. Abre `http://localhost:8080/manager` (con el túnel del paso 10 abierto).
2. Ingresa con la URL `http://localhost:8080` y tu `EVOLUTION_API_KEY`.
3. Abre la instancia `shalom` y muestra el **código QR**.
4. En el celular del chip: **WhatsApp > Dispositivos vinculados > Vincular un dispositivo** y escanea.

Ese celular debe abrir WhatsApp al menos una vez cada 14 días; si no, WhatsApp desvincula los dispositivos y hay
que volver a escanear.

### 11.3 Elegir el grupo

Evolution API puede enviar a **cualquier grupo donde el número sea miembro**, también al que ya usan.

1. Agrega el número del chip al grupo.
   - Si el grupo tiene *Solo los administradores pueden enviar mensajes*, haz administrador al número.
2. En la máquina (por SSH), lista los grupos del número:
   ```bash
   curl "http://localhost:8080/group/fetchAllGroups/shalom?getParticipants=false" -H "apikey: TU_EVOLUTION_API_KEY"
   ```
3. Busca el nombre del grupo en `subject` y copia su `id`, que termina en `@g.us`. Ese es tu **ID_GRUPO**.

---

## 12. Probar el envío desde tu PC

**Qué pruebas:** que desde internet, pasando por Caddy y con el token, Evolution API envía al grupo. Es
exactamente el camino que usará Supabase.

En **PowerShell de tu PC** (cambia `ID_GRUPO`, `TU_DOMINIO` y `TOKEN_INSTANCIA`):

```powershell
$cuerpo = '{"number":"ID_GRUPO@g.us","mediatype":"image","mimetype":"image/png","caption":"Producto: Prueba\nCantidad: 1 unidad","media":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==","fileName":"prueba.png"}'
Invoke-RestMethod -Method Post -Uri "https://TU_DOMINIO/message/sendMedia/shalom" -Headers @{ apikey = "TOKEN_INSTANCIA" } -ContentType "application/json" -Body $cuerpo
```

Al grupo debe llegar una imagen de 1 píxel con el texto "Producto: Prueba". PowerShell muestra los datos del
mensaje enviado (`key`, `status`...).

Prueba también que el filtro funciona: con un token inventado debe dar error, y `https://TU_DOMINIO/manager`
debe decir **No encontrado**.

---

## 13. Conectar Supabase

**Qué pasa aquí:** la función `aviso-whatsapp` de Supabase ya está lista; solo le falta saber a dónde enviar,
con qué token y a qué grupo. Esos datos van como **secretos**, nunca dentro del código.

1. Supabase > proyecto de **pruebas** > **Edge Functions > Secrets**.
2. Agrega:

   | Secreto | Valor |
   |---|---|
   | `EVOLUTION_URL` | `https://TU_DOMINIO` (sin `/` al final) |
   | `EVOLUTION_TOKEN` | Tu `TOKEN_INSTANCIA` |
   | `EVOLUTION_INSTANCIA` | `shalom` |
   | `WHATSAPP_GRUPO_ID` | Tu `ID_GRUPO` (termina en `@g.us`) |

3. En el sistema web haz un movimiento, sube una foto y pulsa **Enviar al grupo**.

Para cambiar de grupo más adelante solo cambias `WHATSAPP_GRUPO_ID`; no hay que tocar el servidor.

---

## 14. Día 25: bajar a la máquina gratuita

**Qué pasa aquí:** cambias el "tamaño" de la misma máquina. El disco no cambia, así que la configuración y la
sesión de WhatsApp se conservan. La máquina se reinicia (un par de minutos sin avisos).

1. Portal > tu máquina > **Tamaño** (*Size*).
2. Busca **B2ats v2** (o el tamaño que "Servicios gratuitos" diga que es gratis) > **Cambiar tamaño**.
3. Cuando vuelva a estar en ejecución, entra por SSH y revisa:
   ```bash
   cd ~/whatsapp
   docker compose ps
   free -h
   ```
4. Haz otra prueba de **Enviar al grupo** desde el sistema.

Con 1 GB todo entra gracias a los límites de memoria del `docker-compose.yml` y al swap del paso 7.2.
Puede ir un poco más lento la primera vez de cada envío; es normal.

---

## 15. Día 30: decidir

En el portal aparecerá un aviso para **actualizar a pago por uso** (*Upgrade*).

- **Si actualizas:** la máquina sigue prendida. Lo gratuito sigue sin costo; se cobra a tu tarjeta solo lo que
  pase los límites (por ejemplo, la IP pública si no entra en lo gratis). El presupuesto del paso 2 te avisa.
- **Si no actualizas:** la suscripción se desactiva y la máquina se apaga. Puedes actualizar después para
  reactivarla.

Revisa una vez por semana **Administración de costos > Análisis de costos** (*Cost analysis*): si todo está en
0, vas bien.

---

## Mantenimiento

| Tarea | Comando en la máquina |
|---|---|
| Ver si todo está arriba | `docker compose ps` |
| Ver errores de un servicio | `docker compose logs --tail 100 evolution-api` |
| Ver el uso de memoria | `docker stats --no-stream` y `free -h` |
| Actualizar las imágenes | `docker compose pull && docker compose up -d` |
| Actualizar Ubuntu | `sudo apt update && sudo apt upgrade -y` |

**Para borrar todo y que no cueste nada:** portal > **Grupos de recursos** > `rg-shalom-whatsapp` >
**Eliminar grupo de recursos**. Borra la máquina, el disco, la IP y la red de una vez. No se puede deshacer.

---

## Si algo falla

| Qué pasa | Qué revisar |
|---|---|
| SSH dice *Permission denied (publickey)* | La ruta del `.pem` o sus permisos (paso 6) |
| SSH se queda esperando | Cambió la IP de tu casa: actualiza la regla SSH (paso 5) |
| `https://TU_DOMINIO` no carga | Reglas 80/443 en **Redes**; que la máquina esté en ejecución; `logs caddy` |
| Certificado inválido | La etiqueta DNS del paso 4 no está guardada o el puerto 80 está cerrado |
| `localhost:8080/manager` no abre | La ventana del túnel SSH (paso 10) está cerrada |
| Un servicio se reinicia solo | Falta memoria: revisa `free -h` (¿está el swap?) y `docker stats` |
| El sistema dice "El servidor de WhatsApp no responde" | La máquina está apagada, o Caddy o Evolution API se cayó |
| El sistema dice "rechazó la clave" | `EVOLUTION_TOKEN` no es el token de la instancia |
| El sistema dice "no encuentra el número vinculado" | `EVOLUTION_INSTANCIA` mal escrito o `EVOLUTION_URL` equivocado |
| El sistema dice "WhatsApp no aceptó el mensaje" | El número se desvinculó (vuelve a escanear el QR), no está en el grupo, no es admin en un grupo solo de admins, o `WHATSAPP_GRUPO_ID` está mal |

El movimiento siempre queda registrado en el sistema aunque el aviso falle.
