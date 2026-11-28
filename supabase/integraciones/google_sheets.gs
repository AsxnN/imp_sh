/**
 * Importaciones Shalom → Google Sheets
 *
 * Recibe los registros que manda el sistema (Supabase, cada minuto) y los escribe en la hoja de su módulo:
 * Kardex, Despachos de construcción, Recepciones, Auditorías ERI, Órdenes de importación, Contenedores,
 * Coolers taller, Coolers envíos, Productos y Agencias.
 * - Si la hoja no existe, la crea con sus encabezados.
 * - "agregar": agrega las filas nuevas; si el ID ya está en la hoja, no lo repite.
 * - "actualizar": reemplaza la fila de ese ID (o la agrega si no está).
 * - Un registro con varias filas (un despacho con varios productos, un envío con varios coolers) se une:
 *   las celdas del registro (ID, código, fecha, agencia…) quedan como una sola celda a la izquierda de sus filas.
 * No hace falta tocar este script cuando el sistema agrega columnas u hojas: vienen en cada envío.
 *
 * Instalación (una sola vez):
 *   1. Crea un Google Sheets vacío → Extensiones → Apps Script.
 *   2. Borra lo que haya, pega este archivo completo y guarda.
 *   3. Configuración del proyecto (engranaje) → Propiedades de la secuencia de comandos →
 *      Agregar propiedad: TOKEN = la clave que te dio el sistema.
 *   4. Implementar → Nueva implementación → Tipo: Aplicación web.
 *      Ejecutar como: Yo. Quién tiene acceso: Cualquier usuario.
 *   5. Autoriza los permisos y copia la URL de la aplicación web (termina en /exec).
 * No cambies los nombres de las hojas ni borres la columna ID: el sistema las usa para no repetir filas.
 */

function doPost(e) {
  const lock = LockService.getScriptLock()
  lock.waitLock(30000)
  try {
    const datos = JSON.parse(e.postData.contents)
    const token = PropertiesService.getScriptProperties().getProperty('TOKEN')
    if (!token || datos.token !== token) return respuesta({ ok: false, error: 'Clave incorrecta' })

    // Agrupar por hoja para escribir cada una de una sola vez
    const porHoja = {}
    ;(datos.items || []).forEach(function (item) {
      if (!porHoja[item.hoja]) porHoja[item.hoja] = []
      porHoja[item.hoja].push(item)
    })

    const libro = SpreadsheetApp.getActiveSpreadsheet()
    let filas = 0
    Object.keys(porHoja).forEach(function (nombre) {
      filas += escribirHoja(libro, nombre, porHoja[nombre])
    })
    return respuesta({ ok: true, filas: filas })
  } catch (err) {
    return respuesta({ ok: false, error: String(err) })
  } finally {
    lock.releaseLock()
  }
}

function escribirHoja(libro, nombre, items) {
  const primero = items[0]
  const hoja = obtenerHoja(libro, nombre, primero.encabezados, primero.numericas || [])
  const ancho = primero.encabezados.length

  // Filas que ya están, por ID (columna A)
  const ultima = hoja.getLastRow()
  const ids = {}
  if (ultima > 1) {
    hoja.getRange(2, 1, ultima - 1, 1).getValues().forEach(function (v, i) {
      const id = String(v[0])
      if (!(id in ids)) ids[id] = i + 2
    })
  }

  const nuevas = []
  const bloques = [] // registros de varias filas (un despacho con varios productos)
  items.forEach(function (item) {
    const id = String(item.id)
    const filas = (item.filas || []).map(function (f) { return ajustar(f, ancho) })
    if (filas.length === 0) return
    if (item.modo === 'actualizar') {
      if (id in ids) {
        hoja.getRange(ids[id], 1, 1, ancho).setValues([filas[0]])
      } else {
        ids[id] = -1
        nuevas.push(filas[0])
      }
    } else if (!(id in ids)) {
      ids[id] = -1
      if (filas.length > 1) bloques.push({ desde: nuevas.length, filas: filas })
      filas.forEach(function (f) { nuevas.push(f) })
    }
  })

  if (nuevas.length > 0) {
    const desde = hoja.getLastRow() + 1
    const faltan = desde + nuevas.length - 1 - hoja.getMaxRows()
    if (faltan > 0) hoja.insertRowsAfter(hoja.getMaxRows(), faltan)
    hoja.getRange(desde, 1, nuevas.length, ancho).setValues(nuevas)
    bloques.forEach(function (b) { unirBloque(hoja, desde + b.desde, b.filas, ancho) })
  }
  return nuevas.length
}

// Une hacia abajo las primeras columnas que se repiten en todas las filas del registro
// (ID, código, fecha, agencia…): los productos quedan juntos bajo la celda de su agencia.
function unirBloque(hoja, fila, filas, ancho) {
  let comunes = 0
  while (comunes < ancho && filas.every(function (f) { return String(f[comunes]) === String(filas[0][comunes]) })) comunes++
  if (comunes === 0) return
  hoja.getRange(fila, 1, filas.length, comunes).mergeVertically().setVerticalAlignment('top')
  hoja.getRange(fila, 1, filas.length, ancho).setBorder(true, null, true, null, null, null)
}

function obtenerHoja(libro, nombre, encabezados, numericas) {
  let hoja = libro.getSheetByName(nombre)
  if (!hoja) {
    hoja = libro.insertSheet(nombre)
    hoja.setFrozenRows(1)
    // Texto plano: que Sheets no cambie fechas, códigos ni tags
    hoja.getRange(1, 1, hoja.getMaxRows(), Math.max(encabezados.length, 1)).setNumberFormat('@')
    // Cantidades como número, para poder sumarlas
    numericas.forEach(function (c) {
      hoja.getRange(2, c + 1, hoja.getMaxRows() - 1, 1).setNumberFormat('#,##0.##')
    })
  }
  // Encabezados al día (si el sistema agrega una columna, aparece sola)
  const actual = hoja.getRange(1, 1, 1, encabezados.length).getValues()[0]
  if (actual.join('|') !== encabezados.join('|')) {
    hoja.getRange(1, 1, 1, encabezados.length).setValues([encabezados]).setFontWeight('bold')
  }
  colorearIntercalado(hoja, encabezados.length)
  return hoja
}

// Colorea un registro sí y otro no. COUNTA($A$2:$A2) cuenta los ID hasta esa fila: en las filas unidas de un
// mismo despacho la columna A está vacía, así que todo el bloque toma el mismo color.
function colorearIntercalado(hoja, ancho) {
  if (hoja.getConditionalFormatRules().length > 0) return
  const ultima = String.fromCharCode(64 + ancho) // ancho máximo de las hojas: 16 columnas (P)
  const regla = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=AND(COUNTA($A2:$' + ultima + '2)>0,ISEVEN(COUNTA($A$2:$A2)))')
    .setBackground('#E4F1F3')
    .setRanges([hoja.getRange('A2:' + ultima)])
    .build()
  hoja.setConditionalFormatRules([regla])
}

function ajustar(fila, ancho) {
  const f = fila.slice(0, ancho)
  while (f.length < ancho) f.push('')
  return f.map(function (v) { return v === null || v === undefined ? '' : v })
}

function respuesta(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON)
}
