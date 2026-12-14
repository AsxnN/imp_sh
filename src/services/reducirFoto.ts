/**
 * Reduce una foto antes de subirla a Storage para que el plan gratuito de Supabase dure años.
 * Una foto de celular (~4000 px, 2 a 5 MB) queda en JPEG de unos cientos de KB y se sigue viendo igual en pantalla.
 * Si la foto ya es liviana, no se puede leer (por ejemplo HEIC) o la versión reducida pesa más, se sube la original.
 */
export interface PerfilFoto {
  /** Lado más largo en píxeles */
  maxLado: number
  /** Calidad JPEG entre 0 y 1 */
  calidad: number
}

/** Fotos generales: carga, contenedor vacío, camión, coolers */
export const FOTO_GENERAL: PerfilFoto = { maxLado: 1600, calidad: 0.8 }

/** Fotos donde hay que leer letras o números: guías de remisión, precinto, placa */
export const FOTO_DOCUMENTO: PerfilFoto = { maxLado: 2400, calidad: 0.85 }

/** Por debajo de este peso, una foto que ya cabe en el tamaño máximo se sube tal cual */
const YA_LIVIANA = 400 * 1024

export async function reducirFoto(original: Blob, perfil: PerfilFoto): Promise<Blob> {
  if (!original.type.startsWith('image/')) return original

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(original, { imageOrientation: 'from-image' })
  } catch {
    return original
  }

  try {
    const lado = Math.max(bitmap.width, bitmap.height)
    if (lado <= perfil.maxLado && original.size <= YA_LIVIANA) return original

    const escala = Math.min(1, perfil.maxLado / lado)
    const ancho = Math.max(1, Math.round(bitmap.width * escala))
    const alto = Math.max(1, Math.round(bitmap.height * escala))

    const canvas = document.createElement('canvas')
    canvas.width = ancho
    canvas.height = alto
    const ctx = canvas.getContext('2d')
    if (!ctx) return original
    // Fondo blanco: un PNG con transparencia no queda negro en JPEG
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, ancho, alto)
    ctx.drawImage(bitmap, 0, 0, ancho, alto)

    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', perfil.calidad))
    if (!jpeg || jpeg.size >= original.size) return original
    return jpeg
  } finally {
    bitmap.close()
  }
}
