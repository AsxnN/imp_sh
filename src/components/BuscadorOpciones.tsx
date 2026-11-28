import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'

export type Opcion = {
  value: string
  /** Línea principal (nombre). */
  titulo: string
  /** Línea secundaria debajo del nombre (dirección, SKU, paletas…). */
  detalle?: string
}

type Props = {
  opciones: Opcion[]
  value: string
  onChange: (value: string) => void
  placeholder: string
  ariaLabel: string
  /** Para los textos de conteo: "producto" / "productos". */
  singular: string
  plural: string
  /** Texto del botón para cambiar la elección (en un filtro puede ser "Ver todos"). */
  textoCambiar?: string
  /** Texto de la segunda línea cuando la opción no trae detalle. */
  sinDetalle?: string
}

const MAX_RESULTADOS = 60

/** Sin mayúsculas, tildes ni espacios repetidos: "Huarochirí" se encuentra escribiendo "huarochiri". */
const normalizar = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

/**
 * Buscador con lista: se escribe para filtrar (varias palabras, sin importar tildes) y se elige con clic,
 * flechas o Enter. Cada opción muestra su nombre y, debajo, un detalle. Se usa para agencias y productos.
 */
export function BuscadorOpciones({
  opciones,
  value,
  onChange,
  placeholder,
  ariaLabel,
  singular,
  plural,
  textoCambiar = 'Cambiar',
  sinDetalle
}: Props) {
  const idLista = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [texto, setTexto] = useState('')
  const [activa, setActiva] = useState(0)

  const indice = useMemo(
    () => opciones.map((o) => ({ o, clave: normalizar(`${o.titulo} ${o.detalle ?? ''}`) })),
    [opciones]
  )
  const elegida = opciones.find((o) => o.value === value) ?? null

  const palabras = normalizar(texto).split(' ').filter(Boolean)
  const coinciden = palabras.length
    ? indice.filter((x) => palabras.every((p) => x.clave.includes(p))).map((x) => x.o)
    : opciones
  const visibles = coinciden.slice(0, MAX_RESULTADOS)

  function elegir(o: Opcion) {
    onChange(o.value)
    setTexto('')
    setActiva(0)
  }

  function cambiar() {
    onChange('')
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiva((i) => Math.min(i + 1, visibles.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiva((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' && visibles[activa]) {
      e.preventDefault()
      elegir(visibles[activa])
    }
  }

  if (elegida) {
    return (
      <div className="op-picked">
        <div className="op-item-text">
          <span className="op-name">{elegida.titulo}</span>
          {(elegida.detalle || sinDetalle) && <span className="op-detail">{elegida.detalle || sinDetalle}</span>}
        </div>
        <button type="button" className="btn-detail" onClick={cambiar}>
          {textoCambiar}
        </button>
      </div>
    )
  }

  const total = opciones.length.toLocaleString('es-PE')
  return (
    <div className="op-picker">
      <input
        ref={inputRef}
        type="search"
        className="mp-search op-search"
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded="true"
        aria-controls={idLista}
        aria-activedescendant={visibles[activa] ? `${idLista}-${activa}` : undefined}
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value)
          setActiva(0)
        }}
        onKeyDown={onKeyDown}
      />
      <p className="op-count" aria-live="polite">
        {palabras.length === 0
          ? `${total} ${opciones.length === 1 ? singular : plural}. Escribe para buscar.`
          : coinciden.length === 0
            ? `Ningún resultado. Prueba con otra palabra.`
            : coinciden.length > MAX_RESULTADOS
              ? `${coinciden.length.toLocaleString('es-PE')} coinciden. Se muestran los primeros ${MAX_RESULTADOS}; escribe más para afinar.`
              : `${coinciden.length} ${coinciden.length === 1 ? `${singular} coincide` : `${plural} coinciden`}.`}
      </p>
      {visibles.length > 0 && (
        <ul className="op-list" id={idLista} role="listbox" aria-label={ariaLabel}>
          {visibles.map((o, i) => (
            <li
              key={o.value}
              id={`${idLista}-${i}`}
              role="option"
              aria-selected={i === activa}
              className={`op-item${i === activa ? ' is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => elegir(o)}
              onMouseEnter={() => setActiva(i)}
            >
              <span className="op-item-text">
                <span className="op-name">{o.titulo}</span>
                {(o.detalle || sinDetalle) && <span className="op-detail">{o.detalle || sinDetalle}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
