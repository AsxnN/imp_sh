import { useMemo, useState, type DragEvent } from 'react'
import { useEscape } from '../../../lib/useEscape'
import { projectionService } from '../../../services/projectionService'
import type { ExcelImportResult, ProjectionItem, ProjectionTemplate } from '../../../types/projections'

interface ExcelImportModalProps {
  isOpen: boolean
  onClose: () => void
  template: ProjectionTemplate
  items: ProjectionItem[]
  catalogProducts?: Array<{ id_producto?: number | null; sku?: string; nombre: string }>
  onApply: (updatedItems: ProjectionItem[], detectedMonths: string[]) => void
}

const EXTENSIONES = ['.xlsx', '.xls', '.csv']
const num = (v: number | undefined) => (v !== undefined ? Math.abs(v).toLocaleString('es-PE') : '—')

export function ExcelImportModal(props: ExcelImportModalProps) {
  if (!props.isOpen) return null
  return <ExcelImportForm {...props} />
}

function ExcelImportForm({ onClose, template, items, catalogProducts, onApply }: ExcelImportModalProps) {
  const [file, setFile] = useState<File | null>(null)
  const [parsing, setParsing] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [importResult, setImportResult] = useState<ExcelImportResult | null>(null)
  const [parsedItems, setParsedItems] = useState<ProjectionItem[] | null>(null)
  const [activeTab, setActiveTab] = useState<'poseo' | 'no_poseo'>('poseo')
  const [filterTerm, setFilterTerm] = useState('')
  const [arrastrando, setArrastrando] = useState(false)

  useEscape(() => !parsing && onClose())

  const q = filterTerm.trim().toLowerCase()
  const filteredPoseo = useMemo(
    () =>
      (importResult?.productosPoseo ?? []).filter(
        (p) =>
          !q ||
          p.nombre_producto.toLowerCase().includes(q) ||
          p.nombre_en_excel.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q)
      ),
    [importResult, q]
  )
  const filteredNoPoseo = useMemo(
    () => (importResult?.productosNoPoseo ?? []).filter((p) => !q || p.nombre_en_excel.toLowerCase().includes(q)),
    [importResult, q]
  )

  const leerArchivo = async (selected: File) => {
    if (!EXTENSIONES.some((ext) => selected.name.toLowerCase().endsWith(ext))) {
      setErrorMsg('El archivo debe ser .xlsx, .xls o .csv.')
      return
    }
    setFile(selected)
    setErrorMsg(null)
    setImportResult(null)
    setParsedItems(null)
    setActiveTab('poseo')
    setFilterTerm('')
    setParsing(true)
    try {
      const res = await projectionService.parseMonthlyOutputsExcel(selected, template, items, catalogProducts)
      if (!res.success || !res.result || !res.updatedItems) {
        setErrorMsg(res.error || 'No se pudieron leer datos del archivo.')
      } else {
        setImportResult(res.result)
        setParsedItems(res.updatedItems)
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo leer el archivo.')
    } finally {
      setParsing(false)
    }
  }

  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault()
    setArrastrando(false)
    const f = e.dataTransfer.files?.[0]
    if (f && !parsing) void leerArchivo(f)
  }

  const aplicar = () => {
    if (!parsedItems || !importResult) return
    onApply(parsedItems, importResult.detectedMonths)
    onClose()
  }

  const meses = importResult?.detectedMonths ?? []
  const nPoseo = importResult?.productosPoseo.length ?? 0
  const nNo = importResult?.productosNoPoseo.length ?? 0

  return (
    <div className="modal-overlay" onClick={() => !parsing && onClose()}>
      <div
        className="modal-window pf-window loc-modal xi-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="xi-title"
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="xi-title" className="pf-title">
              Cargar salidas desde Excel
            </h2>
            <p className="loc-modal-sub">
              El reporte de salidas a agencias llena los meses de la matriz. Solo entran los productos del catálogo.
            </p>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose} disabled={parsing}>
            Cerrar
          </button>
        </header>

        <div className="pf-section xi-body">
          {errorMsg && (
            <p className="mi-alert is-danger" role="alert">
              {errorMsg}
            </p>
          )}

          <details className="xi-guide" open={!importResult}>
            <summary>Qué columnas debe tener el archivo</summary>
            <dl className="pf-facts">
              <div>
                <dt>Fecha</dt>
                <dd>Del despacho, por ejemplo 15/06/2026. De aquí salen los meses.</dd>
              </div>
              <div>
                <dt>Producto o SKU</dt>
                <dd>Se compara con el catálogo de Maestros y empaque.</dd>
              </div>
              <div>
                <dt>Cantidad</dt>
                <dd>Unidades despachadas. Se suman por mes y por producto.</dd>
              </div>
              <div>
                <dt>Agencia (opcional)</dt>
                <dd>La sede de destino.</dd>
              </div>
            </dl>
            <p className="us-help">También sirve un archivo con los meses como columnas (JUN, JUL, AGO, SET).</p>
          </details>

          <label
            className={`xi-drop${arrastrando ? ' is-over' : ''}${parsing ? ' is-busy' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              setArrastrando(true)
            }}
            onDragLeave={() => setArrastrando(false)}
            onDrop={onDrop}
          >
            <input
              type="file"
              accept={EXTENSIONES.join(',')}
              className="visually-hidden"
              disabled={parsing}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void leerArchivo(f)
              }}
            />
            <span className="xi-drop-title">
              {parsing ? 'Leyendo el archivo…' : file ? file.name : 'Elige el archivo o arrástralo aquí'}
            </span>
            <span className="us-help">
              {parsing
                ? 'Comparando cada producto con el catálogo.'
                : file
                  ? `${(file.size / 1024).toLocaleString('es-PE', { maximumFractionDigits: 1 })} KB. Elige otro para cambiarlo.`
                  : 'Excel (.xlsx, .xls) o .csv'}
            </span>
          </label>

          {importResult && (
            <>
              <dl className="kpi-strip" aria-label="Resultado de la lectura">
                <div className="kpi">
                  <dt className="kpi-label">Se cargan</dt>
                  <dd className="kpi-value">{nPoseo}</dd>
                  <dd className="kpi-context">Productos del catálogo</dd>
                </div>
                <div className="kpi">
                  <dt className="kpi-label">Se omiten</dt>
                  <dd className={`kpi-value${nNo > 0 ? ' ct-warn' : ''}`}>{nNo}</dd>
                  <dd className="kpi-context">{nNo > 0 ? 'No están en el catálogo' : 'Ninguno'}</dd>
                </div>
                <div className="kpi">
                  <dt className="kpi-label">Meses</dt>
                  <dd className="kpi-value">{meses.length}</dd>
                  <dd className="kpi-context">{meses.join(', ') || 'Ninguno'}</dd>
                </div>
                <div className="kpi">
                  <dt className="kpi-label">Filas leídas</dt>
                  <dd className="kpi-value">{importResult.totalExcelRows.toLocaleString('es-PE')}</dd>
                  <dd className="kpi-context">En la hoja del archivo</dd>
                </div>
              </dl>

              {nNo > 0 ? (
                <p className="mi-alert is-warning">
                  <strong>
                    {nNo} {nNo === 1 ? 'producto del archivo no está' : 'productos del archivo no están'} en el catálogo y se
                    omiten.
                  </strong>{' '}
                  Para incluirlos, regístralos primero en Maestros y empaque con su regla de empaque.
                </p>
              ) : (
                <p className="mi-alert is-success">Todos los productos del archivo están en el catálogo.</p>
              )}

              <div className="mp-toolbar">
                <div className="mp-segmented" role="group" aria-label="Lista">
                  <button
                    type="button"
                    aria-pressed={activeTab === 'poseo'}
                    onClick={() => setActiveTab('poseo')}
                  >
                    Se cargan <span>{nPoseo}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeTab === 'no_poseo'}
                    onClick={() => setActiveTab('no_poseo')}
                  >
                    Se omiten <span>{nNo}</span>
                  </button>
                </div>
                <input
                  type="search"
                  className="mp-search"
                  placeholder="Buscar producto"
                  aria-label="Buscar producto"
                  value={filterTerm}
                  onChange={(e) => setFilterTerm(e.target.value)}
                />
              </div>

              {activeTab === 'poseo' ? (
                filteredPoseo.length === 0 ? (
                  <p className="mp-state mp-state-empty">
                    {nPoseo === 0
                      ? 'Ningún producto del archivo coincide con el catálogo.'
                      : `Ningún producto coincide con «${filterTerm.trim()}».`}
                  </p>
                ) : (
                  <div className="table-wrap xi-table">
                    <table className="mp-table">
                      <thead>
                        <tr>
                          <th scope="col">Producto</th>
                          {meses.map((m) => (
                            <th key={m} scope="col" className="num-col">
                              {m}
                            </th>
                          ))}
                          <th scope="col" className="num-col">
                            Total
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredPoseo.map((p) => (
                          <tr key={p.id_producto}>
                            <td>
                              <div className="mp-main">{p.nombre_producto}</div>
                              <span className="mp-sub">
                                SKU {p.sku || '—'}
                                {p.nombre_en_excel !== p.nombre_producto ? `, en el Excel: ${p.nombre_en_excel}` : ''}
                              </span>
                            </td>
                            {meses.map((m) => (
                              <td key={m} className="num-col">
                                {num(p.valoresMeses[m])}
                              </td>
                            ))}
                            <td className="num-col pk-strong">{p.totalSalidas.toLocaleString('es-PE')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : filteredNoPoseo.length === 0 ? (
                <p className="mp-state mp-state-empty">
                  {nNo === 0 ? 'No se omite ningún producto.' : `Ningún producto coincide con «${filterTerm.trim()}».`}
                </p>
              ) : (
                <div className="table-wrap xi-table">
                  <table className="mp-table">
                    <thead>
                      <tr>
                        <th scope="col">Nombre en el Excel</th>
                        {meses.map((m) => (
                          <th key={m} scope="col" className="num-col">
                            {m}
                          </th>
                        ))}
                        <th scope="col" className="num-col">
                          Total
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredNoPoseo.map((p, i) => (
                        <tr key={`${p.nombre_en_excel}-${i}`}>
                          <td className="mp-main">{p.nombre_en_excel}</td>
                          {meses.map((m) => (
                            <td key={m} className="num-col">
                              {num(p.valoresMeses[m])}
                            </td>
                          ))}
                          <td className="num-col pk-strong">{p.totalSalidas.toLocaleString('es-PE')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          <div className="mc-form-actions xi-actions">
            <span className="us-help">
              {importResult
                ? `Se cargan los consumos de ${nPoseo} ${nPoseo === 1 ? 'producto' : 'productos'} y el promedio se recalcula.`
                : 'Elige un archivo para ver qué se va a cargar.'}
            </span>
            <span className="fx-spacer" />
            <button type="button" className="button secondary" onClick={onClose} disabled={parsing}>
              Cancelar
            </button>
            <button type="button" className="button" onClick={aplicar} disabled={!parsedItems || nPoseo === 0 || parsing}>
              {importResult ? `Cargar ${nPoseo} ${nPoseo === 1 ? 'producto' : 'productos'} a la matriz` : 'Cargar a la matriz'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
