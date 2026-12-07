import { useMemo, useRef, useState, type ClipboardEvent, type FormEvent } from 'react'
import { useEscape } from '../../../lib/useEscape'
import { AYUDA_FUNCIONES } from '../../../services/projectionFormulaEngine'
import type { ColumnDisplayFormat } from '../../../types/projections'
import { FORMATOS, TokenPicker, formatearValor } from './FormulaParts'
import {
  DATOS_FILA,
  EJEMPLO,
  FIJAS,
  NOMBRES_DATOS,
  aNombres,
  aVariables,
  calcularEjemplo,
  desdeExcel,
  diccionario,
  fijaDe,
  normalizarNombre,
  pareceExcel,
  revisarFormula,
  variableLibre,
  variablesPara,
  type Encabezado,
  type ParametrosEjemplo,
  type Rol
} from '../templateHeaders'

interface TemplateHeaderModalProps {
  /** Encabezados que ya tiene la plantilla. */
  encabezados: Encabezado[]
  /** Encabezado a editar; null para uno nuevo. */
  inicial: Encabezado | null
  parametros: ParametrosEjemplo
  onGuardar: (e: Encabezado) => void
  onQuitar: (clave: string) => void
  onClose: () => void
}

/** Ventana para crear o editar un encabezado de la plantilla: qué calcula, su nombre y su fórmula. */
export function TemplateHeaderModal({ encabezados, inicial, parametros, onGuardar, onQuitar, onClose }: TemplateHeaderModalProps) {
  const nuevo = inicial === null
  const libres = FIJAS.filter((f) => !encabezados.some((e) => e.rol === f.id))
  const [rol, setRol] = useState<Rol>(inicial?.rol ?? 'propia')
  const [clavePropia] = useState(() => inicial?.clave ?? `col_${Date.now()}`)
  const [nombre, setNombre] = useState(inicial?.nombre ?? '')
  const unidad = parametros.lead_time_unidad
  // La fórmula se escribe con nombres de columnas ([Stock mínimo]); se guarda con sus códigos
  const [texto, setTexto] = useState(() => (inicial ? aNombres(inicial.formula, diccionario(encabezados, unidad)) : ''))
  const [avisos, setAvisos] = useState<string[]>([])
  const [formato, setFormato] = useState<ColumnDisplayFormat>(inicial?.formato ?? 'entero')
  const [visible, setVisible] = useState(inicial?.visible ?? true)
  const [confirmarQuitar, setConfirmarQuitar] = useState(false)
  const [intentado, setIntentado] = useState(false)
  const formulaRef = useRef<HTMLTextAreaElement>(null)

  useEscape(() => (confirmarQuitar ? setConfirmarQuitar(false) : onClose()))

  const fija = fijaDe(rol)
  const clave = fija ? fija.id : clavePropia
  const otros = encabezados.filter((e) => e.clave !== clave)
  // Un encabezado propio guarda su variable interna; a uno nuevo se le arma con el nombre
  const variable = fija
    ? fija.token
    : inicial?.rol === 'propia'
      ? inicial.variable
      : variableLibre(nombre, new Set(otros.map((e) => e.variable.toUpperCase())))
  const dic = diccionario([...otros, { nombre: nombre.trim(), variable, rol }], unidad)
  const convertida = aVariables(texto, dic)
  const borrador: Encabezado = {
    clave,
    rol,
    nombre: nombre.trim(),
    variable,
    formula: convertida.formula,
    formato: fija ? (fija.id === 'meses_duracion' ? 'decimal' : 'entero') : formato,
    visible: fija ? visible : true,
    descripcion: inicial?.descripcion
  }

  const { antes, conocidas, posteriores } = variablesPara(encabezados, borrador)

  const errores: { nombre?: string; formula?: string } = {}
  const nombreNorm = normalizarNombre(borrador.nombre)
  if (!borrador.nombre) errores.nombre = 'Escribe el nombre del encabezado.'
  else if (/[[\]"';]/.test(borrador.nombre)) errores.nombre = 'El nombre no puede llevar corchetes, comillas ni punto y coma.'
  else if (otros.some((e) => normalizarNombre(e.nombre) === nombreNorm)) errores.nombre = 'Otro encabezado ya se llama así.'
  else if (NOMBRES_DATOS.has(nombreNorm)) errores.nombre = 'Ese nombre ya lo usa un dato de la fila; elige otro.'
  if (!texto.trim()) {
    if (!fija?.auto) errores.formula = 'Escribe la fórmula.'
  } else if (convertida.error) {
    errores.formula = convertida.error
  } else if (new RegExp(`\\b${variable}\\b`, 'i').test(borrador.formula.replace(/"[^"]*"/g, ''))) {
    errores.formula = 'Una columna no puede usarse en su propia fórmula.'
  } else {
    const r = revisarFormula(borrador.formula, conocidas, posteriores)
    if (r) errores.formula = r
  }
  const valido = Object.keys(errores).length === 0

  // Resultado para un producto de ejemplo, con el encabezado tal como se está escribiendo
  const ejemplo = useMemo(() => {
    if (errores.formula) return null
    const lista = [...encabezados.filter((e) => e.clave !== borrador.clave && e.rol !== borrador.rol), borrador]
    const v = calcularEjemplo(lista, parametros)[borrador.clave]
    if (v === undefined) return null
    return typeof v === 'string' ? v || '(vacío)' : formatearValor(v, borrador.formato)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(borrador), encabezados, parametros, errores.formula])

  const variables = [
    ...DATOS_FILA.map((d) => ({ token: `[${d.nombre}]`, label: d.nombre })),
    ...antes.map((e) => {
      const n = dic.nombreDe.get(e.variable.toUpperCase()) ?? e.variable
      return { token: `[${n}]`, label: n }
    })
  ]

  /** Inserta en el cursor, como al hacer clic en una celda de Excel mientras se escribe una fórmula. */
  function insertar(trozo: string) {
    const el = formulaRef.current
    const ini = el?.selectionStart ?? texto.length
    const fin = el?.selectionEnd ?? texto.length
    const nuevo = texto.slice(0, ini) + trozo + texto.slice(fin)
    setTexto(nuevo)
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(ini + trozo.length, ini + trozo.length)
    })
  }

  /** Una fórmula copiada de Excel se convierte sola: Tabla2[[#This Row],[Stock]] → [Stock] */
  function pegar(e: ClipboardEvent<HTMLTextAreaElement>) {
    const pegado = e.clipboardData.getData('text')
    if (!pareceExcel(pegado)) return
    e.preventDefault()
    const r = desdeExcel(pegado, unidad)
    insertar(r.texto)
    setAvisos(['Se convirtió la fórmula de Excel.', ...r.avisos])
  }

  function elegirRol(r: Rol) {
    setRol(r)
    const f = fijaDe(r)
    if (f && (!nombre.trim() || FIJAS.some((x) => x.nombre === nombre.trim()))) setNombre(f.nombre)
    if (!f && FIJAS.some((x) => x.nombre === nombre.trim())) setNombre('')
  }

  function guardar(e: FormEvent) {
    e.preventDefault()
    setIntentado(true)
    if (!valido) return
    // Si la fórmula da texto (REPONER, BIEN…), la columna se guarda con formato texto
    const lista = [...encabezados.filter((x) => x.clave !== borrador.clave && x.rol !== borrador.rol), borrador]
    const valor = calcularEjemplo(lista, parametros)[borrador.clave]
    onGuardar(!fija && typeof valor === 'string' ? { ...borrador, formato: 'texto' } : borrador)
  }

  // Los errores se muestran después de escribir la fórmula o de intentar guardar
  const verError = (k: keyof typeof errores) => (intentado || (k === 'formula' && borrador.formula) ? errores[k] : undefined)
  const errorFormula = verError('formula')

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-window pf-window loc-modal fx-modal th-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="th-title"
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="th-title" className="pf-title">
              {nuevo ? 'Nuevo encabezado' : `Encabezado ${inicial?.nombre}`}
            </h2>
            <p className="loc-modal-sub">Cómo se calcula esta columna para cada producto de la proyección.</p>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose}>
            Cerrar
          </button>
        </header>

        <form className="mc-form pf-section" onSubmit={guardar} noValidate>
          {nuevo ? (
            <fieldset className="mc-modes th-roles">
              <legend>¿Qué calcula?</legend>
              <label className={`mc-mode${rol === 'propia' ? ' is-selected' : ''}`}>
                <input type="radio" name="th-rol" checked={rol === 'propia'} onChange={() => elegirRol('propia')} />
                <span className="mc-mode-title">Un cálculo propio</span>
                <span className="mc-mode-text">Cualquier dato: estado, cajas a pedir, costo… Puede dar número o texto.</span>
              </label>
              {libres.map((f) => (
                <label key={f.id} className={`mc-mode${rol === f.id ? ' is-selected' : ''}`}>
                  <input type="radio" name="th-rol" checked={rol === f.id} onChange={() => elegirRol(f.id)} />
                  <span className="mc-mode-title">{f.nombre}</span>
                  <span className="mc-mode-text">{f.ayuda}</span>
                </label>
              ))}
            </fieldset>
          ) : (
            fija && (
              <p className="pf-note">
                <strong>{fija.nombre}.</strong> {fija.ayuda}
              </p>
            )
          )}

          <div className="ct-row">
            <label>
              Nombre del encabezado
              <input
                value={nombre}
                autoFocus
                aria-invalid={Boolean(verError('nombre'))}
                placeholder={fija?.nombre ?? 'Estado'}
                onChange={(e) => setNombre(e.target.value)}
              />
              {verError('nombre') ? (
                <span className="us-help is-danger">{verError('nombre')}</span>
              ) : (
                <span className="us-help">Otras fórmulas la usan escribiendo [{borrador.nombre || 'Nombre'}].</span>
              )}
            </label>
          </div>

          <label className="ct-full">
            Fórmula
            <textarea
              ref={formulaRef}
              rows={3}
              className={`fx-input th-formula${errorFormula ? ' is-invalid' : ''}`}
              value={texto}
              onChange={(e) => {
                setTexto(e.target.value)
                if (avisos.length) setAvisos([])
              }}
              onPaste={pegar}
              placeholder={fija?.auto ? 'Vacía: cálculo automático' : 'REDONDEAR.MAS([Promedio exacto] * 0,5; 0)'}
              aria-invalid={Boolean(errorFormula)}
              aria-describedby="th-formula-estado"
              spellCheck={false}
            />
            {errorFormula ? (
              <span id="th-formula-estado" className="pf-level is-danger">
                {errorFormula}
              </span>
            ) : texto.trim() ? (
              <span id="th-formula-estado" className="pf-level is-success">
                La fórmula es válida
              </span>
            ) : (
              <span id="th-formula-estado" className="us-help">
                {fija?.auto ??
                  'Escríbela como en Excel, con las columnas entre corchetes, o pégala desde Excel: las columnas se reconocen por su nombre.'}
              </span>
            )}
            {avisos.length > 0 && (
              <span className="th-avisos" role="status">
                {avisos.join(' ')}
              </span>
            )}
          </label>

          <TokenPicker variables={variables} onInsert={insertar} />
          <details className="th-funcs">
            <summary>Funciones de Excel que puedes usar</summary>
            <ul className="th-funcs-list">
              {AYUDA_FUNCIONES.map((f) => (
                <li key={f.nombre}>
                  <code className="fx-code">{f.uso}</code>
                  <span className="us-help">en inglés {f.ingles}</span>
                </li>
              ))}
            </ul>
            <p className="us-help">
              Comparaciones como {'<='} o {'<>'}, textos entre comillas como "REPONER". Separa con ; o con coma.
            </p>
          </details>

          <div className="ct-row">
            {fija ? (
              <label className="mp-check th-check">
                <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
                Mostrar en el cuadro
                <span className="us-help">Si la ocultas, se sigue calculando y otras fórmulas la pueden usar.</span>
              </label>
            ) : (
              <label>
                Formato
                <select className="mp-select" value={formato} onChange={(e) => setFormato(e.target.value as ColumnDisplayFormat)}>
                  {FORMATOS.map(([valor, texto]) => (
                    <option key={valor} value={valor}>
                      {texto}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="th-ejemplo" aria-live="polite">
              <span className="th-var-label">Prueba</span>
              <span className="us-help">
                Producto con promedio {EJEMPLO.promedio} y stock real {EJEMPLO.stock}
              </span>
              <strong className="th-ejemplo-valor">{ejemplo ?? '—'}</strong>
            </div>
          </div>

          <div className="mc-form-actions th-actions">
            {!nuevo &&
              (confirmarQuitar ? (
                <span className="tp-confirm">
                  ¿Quitar {inicial?.nombre} de la plantilla?
                  <button type="button" className="button danger button-sm" onClick={() => onQuitar(inicial!.clave)}>
                    Quitar
                  </button>
                  <button type="button" className="button secondary button-sm" onClick={() => setConfirmarQuitar(false)}>
                    Cancelar
                  </button>
                </span>
              ) : (
                <button type="button" className="link-button tp-danger" onClick={() => setConfirmarQuitar(true)}>
                  Quitar encabezado
                </button>
              ))}
            <span className="tp-actions-end">
              <button type="button" className="button secondary" onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="button" disabled={intentado && !valido}>
                {nuevo ? 'Agregar encabezado' : 'Guardar encabezado'}
              </button>
            </span>
          </div>
        </form>
      </div>
    </div>
  )
}
