import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { AppUser, RoleItem } from '../../types/users'
import { rolLabel } from './roles'

export interface UserFormValues {
  nombre: string
  correo: string
  password: string
  codigo: string
  roles: string[]
  activo: boolean
}

interface Props {
  editing: AppUser | null
  roles: RoleItem[]
  /** La cuenta que se edita es la de quien está en sesión */
  esPropio: boolean
  /** Es el único administrador activo: no puede perder el rol ni desactivarse */
  unicoAdmin: boolean
  correosUsados: string[]
  onClose: () => void
  onSave: (values: UserFormValues) => Promise<string | null>
}

type Campo = 'nombre' | 'correo' | 'password' | 'roles'
const CORREO_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function UserFormModal({ editing, roles, esPropio, unicoAdmin, correosUsados, onClose, onSave }: Props) {
  const [v, setV] = useState<UserFormValues>(() => ({
    nombre: editing?.nombre_completo ?? '',
    correo: editing?.correo ?? '',
    password: '',
    codigo: editing?.codigo_operario ?? '',
    roles: editing ? [...editing.roles] : ['OPERARIO'],
    activo: editing?.activo ?? true
  }))
  const [verClave, setVerClave] = useState(false)
  const [intento, setIntento] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [errorServidor, setErrorServidor] = useState<string | null>(null)

  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // No se puede perder el acceso de administración por accidente
  const adminBloqueado = Boolean(editing) && (esPropio || unicoAdmin) && editing!.roles.includes('ADMINISTRADOR')
  const activoBloqueado = Boolean(editing) && (esPropio || unicoAdmin)

  const errores = useMemo(() => {
    const e: Partial<Record<Campo, string>> = {}
    if (!v.nombre.trim()) e.nombre = 'Escribe el nombre completo.'
    const correo = v.correo.trim().toLowerCase()
    if (!correo) e.correo = 'Escribe el correo con el que va a ingresar.'
    else if (!CORREO_OK.test(correo)) e.correo = 'El correo no tiene un formato válido.'
    else if (correosUsados.includes(correo)) e.correo = 'Ya hay un usuario con ese correo.'
    const clave = v.password.trim()
    if (!editing && clave.length < 6) e.password = 'La contraseña inicial debe tener al menos 6 caracteres.'
    else if (editing && clave && clave.length < 6) e.password = 'La nueva contraseña debe tener al menos 6 caracteres.'
    if (v.roles.length === 0) e.roles = 'Elige al menos un rol.'
    return e
  }, [v, editing, correosUsados])

  const mostrar = (c: Campo) => (intento ? errores[c] : undefined)

  const alternarRol = (rol: string) =>
    setV((s) => ({ ...s, roles: s.roles.includes(rol) ? s.roles.filter((r) => r !== rol) : [...s.roles, rol] }))

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setIntento(true)
    if (Object.keys(errores).length > 0) return
    setGuardando(true)
    setErrorServidor(null)
    const err = await onSave(v)
    setGuardando(false)
    if (err) setErrorServidor(err)
  }

  const sinCodigo = v.roles.includes('OPERARIO') && !v.codigo.trim()

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-window pf-window loc-modal us-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="us-modal-title"
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="us-modal-title" className="pf-title">
              {editing ? `Editar a ${editing.nombre_completo}` : 'Crear usuario'}
            </h2>
            <p className="loc-modal-sub">
              {editing
                ? esPropio
                  ? 'Es tu propia cuenta.'
                  : 'Los cambios de rol se aplican en su próximo ingreso.'
                : 'Podrá ingresar a la web y a la app móvil con su correo y contraseña.'}
            </p>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose}>
            Cerrar
          </button>
        </header>

        <form className="mc-form pf-section" onSubmit={handleSubmit} noValidate>
          {errorServidor && (
            <p className="mi-alert is-danger" role="alert">
              {errorServidor}
            </p>
          )}

          <label>
            Nombre completo
            <input
              value={v.nombre}
              onChange={(e) => setV({ ...v, nombre: e.target.value })}
              placeholder="Nombre y apellidos"
              aria-invalid={Boolean(mostrar('nombre'))}
              autoFocus
            />
            {mostrar('nombre') && <span className="field-error">{mostrar('nombre')}</span>}
          </label>

          <div className="ct-row">
            <label>
              Correo
              <input
                type="email"
                value={v.correo}
                onChange={(e) => setV({ ...v, correo: e.target.value })}
                placeholder="nombre@shalom.pe"
                autoComplete="off"
                aria-invalid={Boolean(mostrar('correo'))}
              />
              {mostrar('correo') && <span className="field-error">{mostrar('correo')}</span>}
            </label>
            <label>
              Código para la app móvil
              <input
                value={v.codigo}
                onChange={(e) => setV({ ...v, codigo: e.target.value.toUpperCase() })}
                placeholder="OP-101"
                aria-describedby="us-code-help"
              />
              <span id="us-code-help" className={sinCodigo ? 'us-help is-warning' : 'us-help'}>
                {sinCodigo ? 'Los operarios lo usan para registrar en la app.' : 'Opcional.'}
              </span>
            </label>
          </div>

          <label>
            {editing ? 'Nueva contraseña' : 'Contraseña inicial'}
            <span className="us-password">
              <input
                type={verClave ? 'text' : 'password'}
                value={v.password}
                onChange={(e) => setV({ ...v, password: e.target.value })}
                placeholder={editing ? 'Déjala en blanco para no cambiarla' : 'Al menos 6 caracteres'}
                autoComplete="new-password"
                aria-invalid={Boolean(mostrar('password'))}
              />
              <button type="button" className="btn-detail" onClick={() => setVerClave((x) => !x)} aria-pressed={verClave}>
                {verClave ? 'Ocultar' : 'Mostrar'}
              </button>
            </span>
            {mostrar('password') && <span className="field-error">{mostrar('password')}</span>}
          </label>

          <fieldset className="mc-modes us-roles">
            <legend>Roles</legend>
            {roles.map((r) => {
              const marcado = v.roles.includes(r.nombre_rol)
              const bloqueado = r.nombre_rol === 'ADMINISTRADOR' && adminBloqueado
              return (
                <label key={r.id_rol} className={`mc-mode us-role${marcado ? ' is-selected' : ''}${bloqueado ? ' is-locked' : ''}`}>
                  <input type="checkbox" checked={marcado} disabled={bloqueado} onChange={() => alternarRol(r.nombre_rol)} />
                  <span className="mc-mode-title">{rolLabel(r.nombre_rol)}</span>
                  <span className="mc-mode-text">
                    {bloqueado
                      ? esPropio
                        ? 'No puedes quitarte este rol a ti mismo.'
                        : 'Es el único administrador activo.'
                      : r.descripcion || 'Sin descripción'}
                  </span>
                </label>
              )
            })}
          </fieldset>
          {mostrar('roles') && <span className="field-error">{mostrar('roles')}</span>}

          <label className="mp-check">
            <input
              type="checkbox"
              checked={v.activo}
              disabled={activoBloqueado}
              onChange={(e) => setV({ ...v, activo: e.target.checked })}
            />
            <span>
              Cuenta activa
              {activoBloqueado && (esPropio ? ' (no puedes desactivar tu propia cuenta)' : ' (es el único administrador activo)')}
            </span>
          </label>

          <div className="mc-form-actions">
            <button type="button" className="button secondary" onClick={onClose} disabled={guardando}>
              Cancelar
            </button>
            <button type="submit" className="button" disabled={guardando}>
              {guardando ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear usuario'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
