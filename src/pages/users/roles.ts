import type { AppUser } from '../../types/users'

export const ROL_LABEL: Record<string, { uno: string; varios: string }> = {
  ADMINISTRADOR: { uno: 'Administrador', varios: 'Administradores' },
  COMPRADOR: { uno: 'Comprador', varios: 'Compradores' },
  OPERARIO: { uno: 'Operario', varios: 'Operarios' },
  AUDITOR: { uno: 'Auditor', varios: 'Auditores' }
}

export const rolLabel = (r: string) => ROL_LABEL[r]?.uno ?? r.charAt(0) + r.slice(1).toLowerCase()

export const esAdminActivo = (u: AppUser) => u.activo && u.roles.includes('ADMINISTRADOR')
