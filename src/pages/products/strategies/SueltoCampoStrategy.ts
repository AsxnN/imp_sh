import type { EstrategiaManejo } from './EstrategiaManejo'

/**
 * Suelto en campo: material que no se paletiza ni va en cajas (fierro, tubos, sacos, planchas).
 * No tiene perfil propio: se cuenta por unidad entera en la zona de campo, sin regla de empaque.
 * Si el producto venía de otro modo, su regla anterior se conserva (no se borra al cambiar de categoría).
 */
export class SueltoCampoStrategy implements EstrategiaManejo<Record<string, never>> {
  readonly codigoModo = 'SUELTO_CAMPO'
  readonly nombre = 'Suelto en campo'
  readonly descripcion = 'Unidades sueltas en la zona de campo, sin cajas, paletas ni tags'
  readonly requiereReglaEmpaque = false
  readonly requiereSerie = false
  readonly permitePuchos = false

  obtenerValoresPorDefecto(): Record<string, never> {
    return {}
  }

  mapearDesdeProducto(): Record<string, never> {
    return {}
  }

  validar(): { valido: boolean; errores: string[] } {
    return { valido: true, errores: [] }
  }

  async guardarPerfil(): Promise<void> {
    // Nada que guardar
  }

  async eliminarPerfil(): Promise<void> {
    // Nada que borrar
  }
}

export const sueltoCampoStrategy = new SueltoCampoStrategy()
