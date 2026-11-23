import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { userService } from '../services/userService'
import type { AppUser, RoleItem } from '../types/users'
import { UserFormModal, type UserFormValues } from './users/UserFormModal'
import { ROL_LABEL, esAdminActivo, rolLabel } from './users/roles'

interface UsersPageProps {
  onBack: () => void
}

type Estado = 'ALL' | 'ACTIVE' | 'INACTIVE'
type Confirmacion = { tipo: 'desactivar' | 'eliminar'; user: AppUser }

export function UsersPage(_props: UsersPageProps) {
  const { user: sesion } = useAuth()
  const [users, setUsers] = useState<AppUser[]>([])
  const [roles, setRoles] = useState<RoleItem[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  const [busqueda, setBusqueda] = useState('')
  const [rolFiltro, setRolFiltro] = useState('ALL')
  const [estado, setEstado] = useState<Estado>('ALL')

  const [formAbierto, setFormAbierto] = useState(false)
  const [editando, setEditando] = useState<AppUser | null>(null)
  const [confirmar, setConfirmar] = useState<Confirmacion | null>(null)
  const [ocupado, setOcupado] = useState(false)

  const cargar = useCallback(async () => {
    setLoading(true)
    try {
      const [u, r] = await Promise.all([userService.getUsers(), userService.getRoles()])
      setUsers(u)
      setRoles(r)
      setErrorMsg(null)
    } catch (err) {
      setErrorMsg(`No se pudieron cargar los usuarios. ${err instanceof Error ? err.message : ''}`.trim())
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const esPropio = useCallback((u: AppUser) => Boolean(sesion?.id && u.auth_user_id === sesion.id), [sesion?.id])
  const adminsActivos = users.filter(esAdminActivo).length
  const esUnicoAdmin = (u: AppUser) => esAdminActivo(u) && adminsActivos <= 1

  const activos = users.filter((u) => u.activo).length
  const operarios = users.filter((u) => u.activo && u.roles.includes('OPERARIO'))
  const operariosSinCodigo = operarios.filter((u) => !u.codigo_operario).length
  const sinCuenta = users.filter((u) => !u.auth_user_id).length

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return users.filter((u) => {
      if (estado === 'ACTIVE' && !u.activo) return false
      if (estado === 'INACTIVE' && u.activo) return false
      if (rolFiltro !== 'ALL' && !u.roles.includes(rolFiltro)) return false
      if (!q) return true
      return [u.nombre_completo, u.correo, u.codigo_operario].some((x) => (x || '').toLowerCase().includes(q))
    })
  }, [users, busqueda, rolFiltro, estado])

  const hayFiltros = busqueda.trim() !== '' || rolFiltro !== 'ALL' || estado !== 'ALL'

  const abrirCrear = () => {
    setEditando(null)
    setFormAbierto(true)
  }
  const abrirEditar = (u: AppUser) => {
    setEditando(u)
    setFormAbierto(true)
  }

  const guardar = async (v: UserFormValues): Promise<string | null> => {
    const base = {
      nombre_completo: v.nombre.trim(),
      correo: v.correo.trim(),
      codigo_operario: v.codigo.trim(),
      roles: v.roles,
      activo: v.activo
    }
    const res = editando
      ? await userService.updateUser({
          ...base,
          id_usuario: editando.id_usuario,
          auth_user_id: editando.auth_user_id,
          password: v.password.trim() || undefined
        })
      : await userService.createUser({ ...base, password: v.password })
    if (!res.success) return res.error || 'No se pudo guardar el usuario.'
    setFormAbierto(false)
    setErrorMsg(null)
    setSuccessMsg(editando ? `Guardaste los cambios de ${base.nombre_completo}.` : `Creaste la cuenta de ${base.nombre_completo}.`)
    await cargar()
    return null
  }

  const activar = async (u: AppUser) => {
    const res = await userService.toggleUserStatus(u.id_usuario, true)
    if (!res.success) return setErrorMsg(res.error || 'No se pudo activar la cuenta.')
    setSuccessMsg(`Activaste la cuenta de ${u.nombre_completo}.`)
    await cargar()
  }

  const ejecutarConfirmacion = async () => {
    if (!confirmar) return
    const { tipo, user: u } = confirmar
    setOcupado(true)
    const res =
      tipo === 'desactivar' ? await userService.toggleUserStatus(u.id_usuario, false) : await userService.deleteUser(u.id_usuario)
    setOcupado(false)
    setConfirmar(null)
    if (!res.success) return setErrorMsg(res.error || `No se pudo ${tipo} la cuenta.`)
    setErrorMsg(null)
    // deleteUser devuelve un aviso en `error` cuando desactivó en vez de borrar (tiene historial)
    setSuccessMsg(
      tipo === 'desactivar'
        ? `Desactivaste la cuenta de ${u.nombre_completo}.`
        : res.error || `Eliminaste la cuenta de ${u.nombre_completo}.`
    )
    await cargar()
  }

  const motivoBloqueo = (u: AppUser) =>
    esPropio(u) ? 'Es tu cuenta' : esUnicoAdmin(u) ? 'Único administrador activo' : null

  return (
    <section className="mo-page us-page" aria-labelledby="us-title">
      <header className="page-head">
        <div>
          <h1 id="us-title" className="page-title">
            Usuarios y roles
          </h1>
          <p className="page-lead">Quién entra al sistema, con qué permisos y con qué código en la app móvil.</p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="button" onClick={abrirCrear}>
            Crear usuario
          </button>
        </div>
      </header>

      {successMsg && (
        <div className="notice-bar is-success" role="status">
          <span>{successMsg}</span>
          <button type="button" className="notice-bar-close" onClick={() => setSuccessMsg(null)} aria-label="Cerrar aviso">
            ×
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="notice-bar is-danger" role="alert">
          <span>{errorMsg}</span>
          <button type="button" className="notice-bar-close" onClick={() => setErrorMsg(null)} aria-label="Cerrar aviso">
            ×
          </button>
        </div>
      )}

      <dl className="kpi-strip" aria-label="Resumen de usuarios">
        <div className="kpi">
          <dt className="kpi-label">Cuentas activas</dt>
          <dd className="kpi-value">{activos}</dd>
          <dd className="kpi-context">
            De {users.length} {users.length === 1 ? 'cuenta' : 'cuentas'}
            {users.length - activos > 0 ? `, ${users.length - activos} desactivadas` : ''}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Administradores</dt>
          <dd className={`kpi-value${adminsActivos <= 1 ? ' ct-warn' : ''}`}>{adminsActivos}</dd>
          <dd className="kpi-context">
            {adminsActivos <= 1 ? 'Conviene tener un segundo administrador' : 'Con control total'}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Operarios</dt>
          <dd className="kpi-value">{operarios.length}</dd>
          <dd className="kpi-context">
            {operariosSinCodigo > 0
              ? `${operariosSinCodigo} sin código para la app`
              : operarios.length > 0
                ? 'Todos con código para la app'
                : 'Sin operarios activos'}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Sin cuenta de acceso</dt>
          <dd className={`kpi-value${sinCuenta > 0 ? ' ct-warn' : ''}`}>{sinCuenta}</dd>
          <dd className="kpi-context">{sinCuenta > 0 ? 'No pueden iniciar sesión' : 'Todos pueden iniciar sesión'}</dd>
        </div>
      </dl>

      <div className="mp-toolbar">
        <input
          type="search"
          className="mp-search"
          placeholder="Buscar por nombre, correo o código"
          aria-label="Buscar por nombre, correo o código"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
        <select className="mp-select" value={rolFiltro} onChange={(e) => setRolFiltro(e.target.value)} aria-label="Rol">
          <option value="ALL">Todos los roles</option>
          {Object.entries(ROL_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l.varios}
            </option>
          ))}
        </select>
        <div className="mp-segmented" role="group" aria-label="Estado de la cuenta">
          <button type="button" aria-pressed={estado === 'ALL'} onClick={() => setEstado('ALL')}>
            Todas <span>{users.length}</span>
          </button>
          <button type="button" aria-pressed={estado === 'ACTIVE'} onClick={() => setEstado('ACTIVE')}>
            Activas <span>{activos}</span>
          </button>
          <button type="button" aria-pressed={estado === 'INACTIVE'} onClick={() => setEstado('INACTIVE')}>
            Desactivadas <span>{users.length - activos}</span>
          </button>
        </div>
      </div>

      {loading && users.length === 0 ? (
        <p className="mp-state">Cargando usuarios…</p>
      ) : filtrados.length === 0 ? (
        <div className="mp-state mp-state-empty">
          <p>{hayFiltros ? 'Ningún usuario coincide con los filtros.' : 'Todavía no hay usuarios.'}</p>
          {hayFiltros && (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setBusqueda('')
                setRolFiltro('ALL')
                setEstado('ALL')
              }}
            >
              Quitar filtros
            </button>
          )}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="mp-table us-table">
            <thead>
              <tr>
                <th scope="col">Usuario</th>
                <th scope="col">Roles</th>
                <th scope="col">Código app</th>
                <th scope="col">Estado</th>
                <th scope="col">Alta</th>
                <th scope="col">
                  <span className="visually-hidden">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map((u) => {
                const bloqueo = motivoBloqueo(u)
                return (
                  <tr key={u.id_usuario} className={u.activo ? undefined : 'is-inactive'}>
                    <td>
                      <button type="button" className="mp-name-link" onClick={() => abrirEditar(u)}>
                        {u.nombre_completo}
                        {esPropio(u) && <span className="us-you"> (tú)</span>}
                      </button>
                      <span className="mp-sub">{u.correo || 'Sin correo'}</span>
                      {!u.auth_user_id && <span className="mp-sub us-warn">Sin cuenta de acceso vinculada</span>}
                    </td>
                    <td className="ct-cell">
                      {u.roles.length > 0 ? u.roles.map(rolLabel).join(', ') : <span className="us-danger">Sin rol</span>}
                    </td>
                    <td className="ct-cell">
                      {u.codigo_operario ||
                        (u.roles.includes('OPERARIO') ? <span className="us-warn">Falta</span> : <span className="ct-muted">—</span>)}
                    </td>
                    <td>
                      <span className={`pf-level ${u.activo ? 'is-success' : ''}`}>{u.activo ? 'Activa' : 'Desactivada'}</span>
                    </td>
                    <td className="ct-muted">
                      {u.created_at
                        ? new Date(u.created_at).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' })
                        : '—'}
                    </td>
                    <td>
                      <div className="pk-actions">
                        <button type="button" className="btn-detail" onClick={() => abrirEditar(u)}>
                          Editar
                        </button>
                        {bloqueo ? (
                          <span className="us-lock" title="No se puede desactivar ni eliminar">
                            {bloqueo}
                          </span>
                        ) : u.activo ? (
                          <button type="button" className="btn-detail" onClick={() => setConfirmar({ tipo: 'desactivar', user: u })}>
                            Desactivar
                          </button>
                        ) : (
                          <button type="button" className="btn-detail" onClick={() => void activar(u)}>
                            Activar
                          </button>
                        )}
                        {!bloqueo && (
                          <button
                            type="button"
                            className="btn-detail-danger"
                            onClick={() => setConfirmar({ tipo: 'eliminar', user: u })}
                          >
                            Eliminar
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {formAbierto && (
        <UserFormModal
          key={editando?.id_usuario ?? 'nuevo'}
          editing={editando}
          roles={roles}
          esPropio={editando ? esPropio(editando) : false}
          unicoAdmin={editando ? esUnicoAdmin(editando) : false}
          correosUsados={users
            .filter((u) => u.id_usuario !== editando?.id_usuario && u.correo)
            .map((u) => (u.correo as string).toLowerCase())}
          onClose={() => setFormAbierto(false)}
          onSave={guardar}
        />
      )}

      {confirmar && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="us-confirm-title">
          <div className="modal-window confirm-dialog">
            <h2 id="us-confirm-title" className="confirm-title">
              {confirmar.tipo === 'desactivar'
                ? `¿Desactivar la cuenta de ${confirmar.user.nombre_completo}?`
                : `¿Eliminar la cuenta de ${confirmar.user.nombre_completo}?`}
            </h2>
            <p className="confirm-text">
              {confirmar.tipo === 'desactivar'
                ? 'No podrá iniciar sesión en la web ni en la app. Su historial se conserva y puedes activarla cuando quieras.'
                : 'Si ya registró movimientos, recepciones o auditorías, la cuenta se desactiva en lugar de borrarse, para no perder la trazabilidad.'}
            </p>
            <div className="confirm-actions">
              <button type="button" className="button secondary" onClick={() => setConfirmar(null)} disabled={ocupado}>
                Cancelar
              </button>
              <button type="button" className="button danger" onClick={() => void ejecutarConfirmacion()} disabled={ocupado}>
                {ocupado ? 'Procesando…' : confirmar.tipo === 'desactivar' ? 'Desactivar cuenta' : 'Eliminar cuenta'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
