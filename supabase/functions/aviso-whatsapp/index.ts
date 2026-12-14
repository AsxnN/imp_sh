// Aviso de un movimiento al grupo de WhatsApp.
// Recibe la foto y los datos desde la web o el móvil (usuario con sesión) y los envía directo a Evolution API,
// que los publica en el grupo con el número vinculado. La foto solo pasa en memoria: no se guarda en Supabase.
//
// Secretos de la función (Supabase > Edge Functions > Secrets):
//   EVOLUTION_URL        https://<nombre DNS de la máquina de Azure>   (sin / al final)
//   EVOLUTION_TOKEN      token de la instancia (no la clave global de Evolution API)
//   EVOLUTION_INSTANCIA  nombre de la instancia; si falta se usa "shalom"
//   WHATSAPP_GRUPO_ID    id del grupo, termina en @g.us

import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
}

const TIPOS = new Set(['image/jpeg', 'image/png', 'image/webp'])
// ~5 MB de imagen en base64
const MAX_BASE64 = 7_000_000

function respuesta(status: number, cuerpo: Record<string, unknown>) {
  return new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

/** Mismo texto que la web: solo producto y cantidad */
function textoAviso(producto: string, unidades: number) {
  return `Producto: ${producto}\nCantidad: ${unidades.toLocaleString('es-PE')} ${unidades === 1 ? 'unidad' : 'unidades'}`
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return respuesta(405, { error: 'Método no permitido.' })

  // Solo usuarios con sesión del sistema
  const authorization = req.headers.get('Authorization') ?? ''
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } }
  })
  const { data: usuario, error: errorUsuario } = await supabase.auth.getUser()
  if (errorUsuario || !usuario?.user) return respuesta(401, { error: 'Inicia sesión para enviar el aviso.' })

  let cuerpo: { producto?: unknown; unidades?: unknown; foto_base64?: unknown; mimetype?: unknown }
  try {
    cuerpo = await req.json()
  } catch {
    return respuesta(400, { error: 'El aviso llegó incompleto.' })
  }

  const producto = typeof cuerpo.producto === 'string' ? cuerpo.producto.trim().slice(0, 200) : ''
  const unidades = Number(cuerpo.unidades)
  const foto = typeof cuerpo.foto_base64 === 'string' ? cuerpo.foto_base64 : ''
  const mimetype = typeof cuerpo.mimetype === 'string' ? cuerpo.mimetype : ''

  if (!producto) return respuesta(400, { error: 'Falta el producto.' })
  if (!Number.isInteger(unidades) || unidades < 1) return respuesta(400, { error: 'La cantidad va en números enteros.' })
  if (!foto) return respuesta(400, { error: 'Falta la foto de la paleta.' })
  if (foto.length > MAX_BASE64) return respuesta(413, { error: 'La foto pesa demasiado. Toma otra con menos resolución.' })
  if (!TIPOS.has(mimetype)) return respuesta(400, { error: 'La foto debe ser JPG, PNG o WebP.' })

  const base = (Deno.env.get('EVOLUTION_URL') ?? '').replace(/\/+$/, '')
  const token = Deno.env.get('EVOLUTION_TOKEN')
  const instancia = Deno.env.get('EVOLUTION_INSTANCIA') || 'shalom'
  const grupo = Deno.env.get('WHATSAPP_GRUPO_ID') ?? ''
  if (!base || !token || !grupo.endsWith('@g.us')) {
    return respuesta(503, { error: 'El envío directo a WhatsApp aún no está configurado.' })
  }

  const extension = mimetype === 'image/png' ? 'png' : mimetype === 'image/webp' ? 'webp' : 'jpg'

  try {
    const r = await fetch(`${base}/message/sendMedia/${encodeURIComponent(instancia)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: token
      },
      body: JSON.stringify({
        number: grupo,
        mediatype: 'image',
        mimetype,
        caption: textoAviso(producto, unidades),
        media: foto,
        fileName: `movimiento.${extension}`
      }),
      signal: AbortSignal.timeout(30_000)
    })
    if (!r.ok) {
      const detalle = await r.text().catch(() => '')
      console.error('[aviso-whatsapp] Evolution API respondió', r.status, detalle.slice(0, 300))
      const error =
        r.status === 401 || r.status === 403
          ? 'El servidor de WhatsApp rechazó la clave. Revisa el token configurado.'
          : r.status === 404
            ? 'El servidor de WhatsApp no encuentra el número vinculado. Revisa la instancia configurada.'
            : 'WhatsApp no aceptó el mensaje. Revisa que el número siga conectado y dentro del grupo.'
      return respuesta(502, { error })
    }
    return respuesta(200, { ok: true })
  } catch (err) {
    console.error('[aviso-whatsapp] sin respuesta de Evolution API', err instanceof Error ? err.message : err)
    return respuesta(504, { error: 'El servidor de WhatsApp no responde. Puede estar apagado o sin internet.' })
  }
})
