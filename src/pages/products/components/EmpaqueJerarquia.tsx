import { calcularPaleta, formatoNumero, nombreEmpaque } from '../empaque'

type Props = {
  tipoEmpaque: string
  unidadesPorEmpaque: unknown
  /** Solo modo paletizado */
  empaquesPorFila?: unknown
  /** Solo modo paletizado */
  filasPorPaleta?: unknown
  usaPaleta: boolean
}

/**
 * Muestra la jerarquía de empaque del producto:
 *   Paletizado: unidades -> empaque -> fila -> paleta (con totales)
 *   Por caja:   unidades -> caja
 */
export function EmpaqueJerarquia({ tipoEmpaque, unidadesPorEmpaque, empaquesPorFila, filasPorPaleta, usaPaleta }: Props) {
  const calc = calcularPaleta(unidadesPorEmpaque, usaPaleta ? empaquesPorFila : 1, usaPaleta ? filasPorPaleta : 1)
  const singular = nombreEmpaque(tipoEmpaque, 1)

  return (
    <div className="empaque-jerarquia" aria-label="Jerarquía de empaque">
      <div className="empaque-nivel">
        <span className="empaque-nivel-valor">{formatoNumero(calc.unidadesPorEmpaque)}</span>
        <span className="empaque-nivel-label">{calc.unidadesPorEmpaque === 1 ? "unidad" : "unidades"}</span>
      </div>
      <span className="empaque-flecha" aria-hidden="true">→</span>
      <div className="empaque-nivel">
        <span className="empaque-nivel-valor">1</span>
        <span className="empaque-nivel-label">{singular}</span>
      </div>

      {usaPaleta && (
        <>
          <span className="empaque-flecha" aria-hidden="true">→</span>
          <div className="empaque-nivel">
            <span className="empaque-nivel-valor">{formatoNumero(calc.empaquesPorFila)}</span>
            <span className="empaque-nivel-label">{nombreEmpaque(tipoEmpaque, calc.empaquesPorFila)} = 1 fila</span>
          </div>
          <span className="empaque-flecha" aria-hidden="true">→</span>
          <div className="empaque-nivel">
            <span className="empaque-nivel-valor">{formatoNumero(calc.filasPorPaleta)}</span>
            <span className="empaque-nivel-label">{calc.filasPorPaleta === 1 ? "fila" : "filas"} = 1 paleta</span>
          </div>
          <div className="empaque-total">
            <span>1 paleta</span>
            <strong>
              {formatoNumero(calc.empaquesPorPaleta)} {nombreEmpaque(tipoEmpaque, calc.empaquesPorPaleta)}, {formatoNumero(calc.unidadesPorPaleta)} {calc.unidadesPorPaleta === 1 ? "unidad" : "unidades"}
            </strong>
          </div>
        </>
      )}

      {!usaPaleta && (
        <div className="empaque-total">
          <span>Contenido de cada {singular}</span>
          <strong>{formatoNumero(calc.unidadesPorEmpaque)} unidades. Stock en empaques cerrados y máximo 1 abierto</strong>
        </div>
      )}
    </div>
  )
}
