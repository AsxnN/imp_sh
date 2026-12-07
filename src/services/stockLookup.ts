// Stock en vivo para la proyección: se busca por producto (id) y, si no hay id, por nombre normalizado.
// El nombre se normaliza (mayúsculas, sin tildes ni espacios dobles) porque la proyección guarda el
// nombre en mayúsculas o como viene en el Excel, que no siempre coincide letra por letra con Maestros.

export const normalizarNombre = (nombre: string | null | undefined): string =>
  (nombre ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()

export const claveProducto = (id: number) => `#${id}`

/** Stock total del producto, o undefined si no está en el inventario */
export function buscarStock(
  mapa: Map<string, number> | undefined,
  idProducto: number | null | undefined,
  nombre: string | null | undefined
): number | undefined {
  if (!mapa) return undefined
  if (idProducto != null && mapa.has(claveProducto(idProducto))) return mapa.get(claveProducto(idProducto))
  const n = normalizarNombre(nombre)
  return n && mapa.has(n) ? mapa.get(n) : undefined
}
