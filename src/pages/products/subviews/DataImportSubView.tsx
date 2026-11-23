import { useState, type ChangeEvent } from 'react'
import { logCatalogChange } from '../../../lib/audit'
import { supabase } from '../../../lib/supabase'

type ImportTarget = 'categoria' | 'producto' | 'proveedor' | 'regla_empaque'

type Props = {
  onRefreshAll: () => void
  onError: (msg: string | null) => void
}

// Modos válidos en el CSV de categorías (ver empaque.ts)
const MODOS_CSV: Record<string, string> = {
  PALETIZADO: 'PALETIZADO',
  POR_CAJA: 'PICKING_CAJA',
  PICKING_CAJA: 'PICKING_CAJA',
  SERIALIZADO: 'SERIALIZADO'
}
const TIPOS_EMPAQUE_CSV = ['CAJA', 'PAQUETE', 'BOLSA', 'ROLLO', 'FARDO']

const templates: Record<ImportTarget, { headers: string; example: string; ayuda: string }> = {
  categoria: {
    headers: 'nombre,descripcion,modo_manejo',
    example: 'Iluminación,Luminarias y reflectores,POR_CAJA\nEmbalaje y paquetería,Paquetes y bolsas,PALETIZADO',
    ayuda: 'modo_manejo: PALETIZADO, POR_CAJA o SERIALIZADO (si se omite, PALETIZADO).'
  },
  producto: {
    headers: 'sku,nombre,categoria,unidad_medida,peso_unitario_kg,costo_unitario,clasificacion_abc',
    example: 'SKU-00030,Cinta de embalaje 2x100m,"Cintas, film y precintos",ROLLO,0.25,2.50,A\nSKU-00031,Luminaria panel LED 40W,Iluminación,UNIDAD,1.10,18.00,B',
    ayuda: 'categoria: nombre exacto de una categoría existente; define el modo de manejo del producto.'
  },
  proveedor: {
    headers: 'razon_social,calificacion_otif,tiempo_lead_time_dias',
    example: 'Proveedor Internacional Asia S.A.,96.5,35\nDistribuidora Nacional Shalom SAC,88.0,15',
    ayuda: 'calificacion_otif en % (0 a 100); tiempo_lead_time_dias en días.'
  },
  regla_empaque: {
    headers: 'sku,tipo_empaque,unidades_por_empaque,empaques_por_fila,filas_por_paleta,largo_cm,ancho_cm,alto_cm,peso_kg',
    example: 'SKU-0010,PAQUETE,20,11,9,40,30,25,4.5\nSKU-00022,CAJA,10,,,35,25,20,3.2',
    ayuda: 'tipo_empaque: CAJA, PAQUETE, BOLSA, ROLLO o FARDO. Para productos por caja deja vacíos empaques_por_fila y filas_por_paleta.'
  }
}

const REQUIRED: Record<ImportTarget, string[]> = {
  categoria: ['nombre'],
  producto: ['sku', 'nombre'],
  proveedor: ['razon_social'],
  regla_empaque: ['sku', 'unidades_por_empaque']
}

const TARGET_INFO: Record<ImportTarget, { label: string; text: string }> = {
  producto: { label: 'Productos', text: 'SKU, nombre, categoría, costo y clasificación ABC.' },
  regla_empaque: { label: 'Reglas de empaque', text: 'Unidades por empaque, empaques por fila y filas por paleta de cada SKU.' },
  categoria: { label: 'Categorías', text: 'Nombre, descripción y modo de manejo.' },
  proveedor: { label: 'Proveedores', text: 'Razón social, OTIF y tiempo de entrega.' }
}

/** Separa una línea CSV respetando comillas ("a, b",c). */
function splitCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (const ch of line) {
    if (ch === '"') {
      quoted = !quoted
    } else if (ch === ',' && !quoted) {
      out.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  out.push(cur.trim())
  return out
}

export function DataImportSubView({ onRefreshAll, onError }: Props) {
  const [target, setTarget] = useState<ImportTarget>('producto')
  const [rawText, setRawText] = useState('')
  const [parsedRows, setParsedRows] = useState<Record<string, string>[]>([])
  const [importing, setImporting] = useState(false)
  const [resultMessage, setResultMessage] = useState<string | null>(null)
  const [importErrors, setImportErrors] = useState<string[]>([])
  const [lastResult, setLastResult] = useState<{ ok: number; fail: number } | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [headers, setHeaders] = useState<string[]>([])

  function parseCSV(text: string) {
    const lines = text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    setHeaders(lines.length ? splitCsvLine(lines[0]) : [])
    if (lines.length < 2) {
      setParsedRows([])
      return
    }

    const headers = splitCsvLine(lines[0])
    const rows = lines.slice(1).map((line) => {
      const values = splitCsvLine(line)
      const obj: Record<string, string> = {}
      headers.forEach((h, i) => {
        obj[h] = values[i] ?? ''
      })
      return obj
    })

    setParsedRows(rows)
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setFileName(file.name)
    setResultMessage(null)
    setLastResult(null)
    setImportErrors([])

    const reader = new FileReader()
    reader.onload = (event) => {
      const content = event.target?.result as string
      setRawText(content)
      parseCSV(content)
    }
    reader.readAsText(file)
  }

  function handleTextChange(text: string) {
    setRawText(text)
    parseCSV(text)
  }

  function loadExample() {
    const tmpl = templates[target]
    const fullText = `${tmpl.headers}\n${tmpl.example}`
    setRawText(fullText)
    parseCSV(fullText)
    setFileName(null)
    setResultMessage(null)
    setLastResult(null)
    setImportErrors([])
  }

  async function handleImport() {
    if (parsedRows.length === 0) {
      onError('No hay filas válidas para importar.')
      return
    }

    setImporting(true)
    onError(null)
    setResultMessage(null)
    setLastResult(null)
    setImportErrors([])

    let successCount = 0
    let errorCount = 0
    const errors: string[] = []

    try {
      if (target === 'categoria') {
        for (const row of parsedRows) {
          if (!row.nombre) continue
          const modoCsv = (row.modo_manejo || 'PALETIZADO').trim().toUpperCase().replace(/\s+/g, '_')
          const modo = MODOS_CSV[modoCsv]
          if (!modo) {
            errorCount++
            errors.push(`${row.nombre}: modo "${row.modo_manejo}" no válido (usa PALETIZADO, POR_CAJA o SERIALIZADO).`)
            continue
          }
          const { error } = await supabase.from('categoria').insert({
            nombre: row.nombre.trim(),
            descripcion: row.descripcion?.trim() || row.nombre.trim(),
            modo_manejo: modo,
            activo: true
          })
          if (error) {
            errorCount++
            errors.push(`${row.nombre}: ${error.message}`)
          } else {
            successCount++
          }
        }
      } else if (target === 'producto') {
        for (const row of parsedRows) {
          if (!row.sku || !row.nombre) continue
          let idCategoria: number | null = null
          if (row.categoria?.trim()) {
            const { data: cat } = await supabase
              .from('categoria')
              .select('id_categoria')
              .eq('nombre', row.categoria.trim())
              .maybeSingle()
            if (!cat) {
              errorCount++
              errors.push(`${row.sku}: la categoría "${row.categoria}" no existe.`)
              continue
            }
            idCategoria = cat.id_categoria
          }
          const { error } = await supabase.from('producto').insert({
            sku: row.sku.trim(),
            id_categoria: idCategoria,
            nombre: row.nombre.trim(),
            descripcion: row.nombre.trim(),
            unidad_medida: row.unidad_medida?.trim() || 'UNIDAD',
            peso_unitario_kg: row.peso_unitario_kg ? Number(row.peso_unitario_kg) : null,
            costo_unitario: row.costo_unitario ? Number(row.costo_unitario) : null,
            clasificacion_abc: row.clasificacion_abc?.trim() || 'B',
            activo: true
          })
          if (error) {
            errorCount++
            errors.push(`${row.sku}: ${error.message}`)
          } else {
            successCount++
          }
        }
      } else if (target === 'proveedor') {
        for (const row of parsedRows) {
          if (!row.razon_social) continue
          const { error } = await supabase.from('proveedor').insert({
            razon_social: row.razon_social.trim(),
            calificacion_otif: row.calificacion_otif ? Number(row.calificacion_otif) : null,
            tiempo_lead_time_dias: row.tiempo_lead_time_dias ? Number(row.tiempo_lead_time_dias) : 30,
            activo: true
          })
          if (error) {
            errorCount++
            errors.push(`${row.razon_social}: ${error.message}`)
          } else {
            successCount++
          }
        }
      } else if (target === 'regla_empaque') {
        for (const row of parsedRows) {
          if (!row.sku) continue
          // Buscar el producto y el modo de su categoría
          const { data: prod } = await supabase
            .from('producto')
            .select('id_producto, categoria:categoria(modo_manejo)')
            .eq('sku', row.sku.trim())
            .maybeSingle()

          if (!prod) {
            errorCount++
            errors.push(`SKU ${row.sku} no existe en el catálogo de productos.`)
            continue
          }

          const cat = prod.categoria as unknown as { modo_manejo?: string } | null
          const modo = cat?.modo_manejo || 'PALETIZADO'
          if (modo === 'SERIALIZADO') {
            errorCount++
            errors.push(`${row.sku}: es serializado (maquinaria) y no lleva regla de empaque.`)
            continue
          }
          const usaPaleta = modo === 'PALETIZADO'

          const tipo = (row.tipo_empaque || 'CAJA').trim().toUpperCase()
          if (!TIPOS_EMPAQUE_CSV.includes(tipo)) {
            errorCount++
            errors.push(`${row.sku}: tipo de empaque "${row.tipo_empaque}" no válido.`)
            continue
          }

          const esEntero = (v: string | undefined) => Number.isInteger(Number(v)) && Number(v) > 0
          if (!esEntero(row.unidades_por_empaque) || (usaPaleta && (!esEntero(row.empaques_por_fila) || !esEntero(row.filas_por_paleta)))) {
            errorCount++
            errors.push(
              `${row.sku}: ${usaPaleta ? 'unidades_por_empaque, empaques_por_fila y filas_por_paleta deben ser' : 'unidades_por_empaque debe ser'} un entero mayor a 0.`
            )
            continue
          }

          const uEmpaque = Number(row.unidades_por_empaque)
          const porFila = usaPaleta ? Number(row.empaques_por_fila) : 1
          const filas = usaPaleta ? Number(row.filas_por_paleta) : 1
          const l = Number(row.largo_cm) || null
          const w = Number(row.ancho_cm) || null
          const h = Number(row.alto_cm) || null
          const vEmpaque = l && w && h ? (l * w * h) / 1000000 : null

          const { error } = await supabase.from('regla_empaque').upsert(
            {
              id_producto: prod.id_producto,
              tipo_empaque: tipo,
              unidades_por_caja: uEmpaque,
              cajas_por_camada: porFila,
              numero_camadas: filas,
              largo_caja_cm: l,
              ancho_caja_cm: w,
              alto_caja_cm: h,
              peso_caja_kg: Number(row.peso_kg) || null,
              volumen_caja_m3: vEmpaque,
              volumen_total_m3: usaPaleta && vEmpaque ? vEmpaque * porFila * filas : null,
              permite_puchos: usaPaleta
            },
            { onConflict: 'id_producto' }
          )

          if (error) {
            errorCount++
            errors.push(`${row.sku}: ${error.message}`)
          } else {
            successCount++
          }
        }
      }

      await logCatalogChange({
        tabla: target,
        operacion: 'INSERT',
        id_registro: `IMPORT_${Date.now()}`,
        datos_nuevos: { exitosos: successCount, errores: errorCount }
      })

      setLastResult({ ok: successCount, fail: errorCount })
      setImportErrors(errors)
      setResultMessage(
        successCount > 0 ? `Se importaron ${successCount} ${successCount === 1 ? 'registro' : 'registros'}.` : null
      )

      onRefreshAll()
    } catch (err) {
      onError(err instanceof Error ? err.message : 'La importación se detuvo por un error inesperado.')
    } finally {
      setImporting(false)
    }
  }

  function selectTarget(t: ImportTarget) {
    setTarget(t)
    setParsedRows([])
    setHeaders([])
    setRawText('')
    setFileName(null)
    setResultMessage(null)
    setLastResult(null)
    setImportErrors([])
  }

  function downloadTemplate() {
    const tmpl = templates[target]
    const blob = new Blob([`﻿${tmpl.headers}\n${tmpl.example}\n`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `plantilla_${target}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const expected = templates[target].headers.split(',')
  const required = REQUIRED[target]
  const missingRequired = headers.length > 0 ? required.filter((h) => !headers.includes(h)) : []
  const unknownColumns = headers.filter((h) => h && !expected.includes(h))
  const canImport = parsedRows.length > 0 && missingRequired.length === 0 && !importing

  return (
    <section className="mi-view">
      {/* Paso 1 */}
      <section className="mi-step" aria-labelledby="mi-step-1">
        <h2 id="mi-step-1" className="mi-step-title">
          <span className="mi-step-num" aria-hidden="true">1</span>
          Elige qué vas a importar
        </h2>
        <div className="mi-targets" role="radiogroup" aria-label="Catálogo de destino">
          {(Object.keys(TARGET_INFO) as ImportTarget[]).map((t) => (
            <label key={t} className={`mc-mode${target === t ? ' is-selected' : ''}`}>
              <input type="radio" name="mi-target" checked={target === t} onChange={() => selectTarget(t)} />
              <span className="mc-mode-title">{TARGET_INFO[t].label}</span>
              <span className="mc-mode-text">{TARGET_INFO[t].text}</span>
            </label>
          ))}
        </div>
      </section>

      {/* Paso 2 */}
      <section className="mi-step" aria-labelledby="mi-step-2">
        <h2 id="mi-step-2" className="mi-step-title">
          <span className="mi-step-num" aria-hidden="true">2</span>
          Carga el archivo o pega los datos
        </h2>

        <div className="mi-columns">
          <span className="mi-columns-label">Columnas del archivo</span>
          <ul className="mi-chips">
            {expected.map((h) => {
              const present = headers.includes(h)
              const isReq = required.includes(h)
              const state = headers.length === 0 ? '' : present ? ' is-ok' : isReq ? ' is-missing' : ''
              return (
                <li key={h} className={`mi-chip${state}`}>
                  {h}
                  {isReq && <span className="mi-chip-req">obligatoria</span>}
                </li>
              )
            })}
          </ul>
          <p className="mp-hint">{templates[target].ayuda}</p>
        </div>

        <div className="mi-source">
          <label className="mi-file">
            <input type="file" accept=".csv,text/csv" onChange={handleFileChange} />
            <span className="mi-file-title">{fileName ?? 'Elegir archivo CSV'}</span>
            <span className="mi-file-text">
              {fileName ? 'Haz clic para cambiarlo' : 'Separado por comas, con la fila de encabezados primero'}
            </span>
          </label>
          <div className="mi-source-actions">
            <button className="button secondary button-sm" type="button" onClick={downloadTemplate}>
              Descargar plantilla
            </button>
            <button className="link-button" type="button" onClick={loadExample}>
              Pegar datos de ejemplo
            </button>
          </div>
        </div>

        <label className="mi-textarea-label">
          O pega el contenido aquí
          <textarea
            className="mi-textarea"
            rows={6}
            value={rawText}
            onChange={(e) => {
              setFileName(null)
              setLastResult(null)
              setImportErrors([])
              setResultMessage(null)
              handleTextChange(e.target.value)
            }}
            placeholder={`${templates[target].headers}\n${templates[target].example.split('\n')[0]}`}
            spellCheck={false}
          />
        </label>
      </section>

      {/* Paso 3 */}
      <section className="mi-step" aria-labelledby="mi-step-3">
        <div className="mi-step-head">
          <h2 id="mi-step-3" className="mi-step-title">
            <span className="mi-step-num" aria-hidden="true">3</span>
            Revisa e importa
          </h2>
          <button className="button" type="button" disabled={!canImport} onClick={() => void handleImport()}>
            {importing
              ? 'Importando…'
              : parsedRows.length > 0
                ? `Importar ${parsedRows.length} ${parsedRows.length === 1 ? 'fila' : 'filas'}`
                : 'Importar'}
          </button>
        </div>

        {missingRequired.length > 0 && (
          <p className="mi-alert is-danger" role="alert">
            Falta {missingRequired.length === 1 ? 'la columna obligatoria' : 'las columnas obligatorias'}{' '}
            <strong>{missingRequired.join(', ')}</strong>. Revisa la primera fila del archivo.
          </p>
        )}
        {unknownColumns.length > 0 && (
          <p className="mi-alert is-warning" role="status">
            Se ignorarán {unknownColumns.length === 1 ? 'la columna' : 'las columnas'} <strong>{unknownColumns.join(', ')}</strong>.
          </p>
        )}

        {lastResult && (
          <div className={`mi-result ${lastResult.fail > 0 ? 'has-errors' : ''}`} role="status">
            <p className="mi-result-line">
              {resultMessage ?? 'No se importó ningún registro.'}
              {lastResult.fail > 0 && ` ${lastResult.fail} ${lastResult.fail === 1 ? 'fila tuvo' : 'filas tuvieron'} errores:`}
            </p>
            {importErrors.length > 0 && (
              <ul className="mi-result-errors">
                {importErrors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {parsedRows.length === 0 ? (
          <p className="mi-empty">La vista previa aparece cuando cargas un archivo o pegas los datos.</p>
        ) : (
          <>
            <p className="mp-count">
              {parsedRows.length > 10
                ? `Primeras 10 de ${parsedRows.length} filas`
                : `${parsedRows.length} ${parsedRows.length === 1 ? 'fila' : 'filas'}`}
            </p>
            <div className="table-wrap mi-preview">
              <table>
                <thead>
                  <tr>
                    {headers.map((header) => (
                      <th key={header} scope="col" className={expected.includes(header) ? undefined : 'mi-col-ignored'}>
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parsedRows.slice(0, 10).map((row, idx) => (
                    <tr key={idx}>
                      {headers.map((h, colIdx) => (
                        <td key={colIdx} className={required.includes(h) && !row[h] ? 'mi-cell-missing' : undefined}>
                          {row[h] || '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </section>
  )
}
