import { concordar, nombreEmpaque } from '../products/empaque'
import type { ProductoConstruccion } from '../../services/despachoConstruccionService'

export const num = (v: number) => v.toLocaleString('es-PE')

/** 23 u con cajas de 10 = "2 cajas + 3 u". */
export function enEmpaques(unidades: number, p: Pick<ProductoConstruccion, 'unidadesPorEmpaque' | 'tipoEmpaque'>) {
  if (p.unidadesPorEmpaque <= 1) return `${num(unidades)} u`
  const cerrados = Math.floor(unidades / p.unidadesPorEmpaque)
  const sueltas = unidades - cerrados * p.unidadesPorEmpaque
  const partes: string[] = []
  if (cerrados > 0) partes.push(`${num(cerrados)} ${nombreEmpaque(p.tipoEmpaque, cerrados)}`)
  if (sueltas > 0 || cerrados === 0) partes.push(`${num(sueltas)} u`)
  return partes.join(' + ')
}

/** Qué pasa con el stock de una línea, con la misma regla que la base. */
export function efectoLinea(p: ProductoConstruccion, cantidad: number): string {
  const queda = p.disponible - cantidad
  if (p.modo === 'SUELTO_CAMPO') {
    return queda <= 0
      ? `${p.nombre}: se acaba en la zona de campo.`
      : `${p.nombre}: quedan ${num(queda)} u sueltas en la zona de campo.`
  }
  if (p.modo === 'PICKING_CAJA') {
    if (queda <= 0) return `${p.nombre}: se acaba en este almacén.`
    const cerradas = Math.floor(queda / p.unidadesPorEmpaque)
    const abierta = queda - cerradas * p.unidadesPorEmpaque
    return `${p.nombre}: quedan ${num(cerradas)} ${nombreEmpaque(p.tipoEmpaque, cerradas)} ${concordar(
      p.tipoEmpaque,
      cerradas,
      'cerrad'
    )}${abierta > 0 ? ` y 1 ${concordar(p.tipoEmpaque, 1, 'abiert')} con ${num(abierta)} u` : ''}.`
  }
  // Paletizado: primero el pucho, luego las paletas más antiguas
  let resta = cantidad
  const vacias: string[] = []
  let partida: { tag: string; queda: number } | null = null
  for (const pal of p.paletas) {
    if (resta <= 0) break
    const toma = Math.min(resta, pal.unidades)
    if (pal.unidades - toma <= 0) vacias.push(pal.uid_tag)
    else partida = { tag: pal.uid_tag, queda: pal.unidades - toma }
    resta -= toma
  }
  const partes: string[] = []
  if (vacias.length) partes.push(`${vacias.length === 1 ? 'se vacía' : 'se vacían'} ${vacias.join(', ')}`)
  if (partida) partes.push(`${partida.tag} queda como pucho con ${num(partida.queda)} u`)
  return `${p.nombre}: ${partes.join('; ') || 'sin cambios'}.`
}
