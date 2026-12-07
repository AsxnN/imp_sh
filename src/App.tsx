import { type ReactNode, useEffect, useState } from 'react'
import { useAuth } from './auth/AuthProvider'
import { ThemeToggle } from './lib/ThemeToggle'
import { canAccess } from './lib/roles'
import { AuditsPage } from './pages/AuditsPage'
import { ContainersPage } from './pages/ContainersPage'
import { DashboardPage } from './pages/DashboardPage'
import { InventoryPage } from './pages/inventory'
import { LoginPage } from './pages/LoginPage'
import { MovementsPage } from './pages/movements'
import { DespachosConstruccionPage } from './pages/despachos/DespachosConstruccionPage'
import { CoolersPage } from './pages/coolers/CoolersPage'
import { ProductsPage } from './pages/ProductsPage'
import { ProjectionsPage, TemplatesPage } from './pages/projections'
import { ReceptionsPage } from './pages/ReceptionsPage'
import { UsersPage } from './pages/UsersPage'

type Section =
  | 'dashboard'
  | 'productos'
  | 'inventario'
  | 'movimientos'
  | 'despachos'
  | 'coolers'
  | 'recepciones'
  | 'auditorias'
  | 'ordenes'
  | 'plantillas'
  | 'contenedores'
  | 'usuarios'

type Profile = ReturnType<typeof useAuth>['profile']

interface NavItem {
  id: Section
  label: string
  hint: string
  icon: ReactNode
  visible?: (profile: Profile) => boolean
}

interface NavGroup {
  label: string | null
  items: NavItem[]
}

const icon = (children: ReactNode) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

const BOX_PATHS = (
  <>
    <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
    <path d="m3.3 7 8.7 5 8.7-5" />
    <path d="M12 22V12" />
  </>
)

// Navegación agrupada por el recorrido de la mercadería: se planifica, llega, se guarda y se controla.
const NAV_GROUPS: NavGroup[] = [
  {
    label: null,
    items: [
      {
        id: 'dashboard',
        label: 'Resumen',
        hint: 'Indicadores y tareas pendientes del día',
        icon: icon(
          <>
            <rect width="7" height="9" x="3" y="3" rx="1" />
            <rect width="7" height="5" x="14" y="3" rx="1" />
            <rect width="7" height="9" x="14" y="12" rx="1" />
            <rect width="7" height="5" x="3" y="16" rx="1" />
          </>,
        ),
      },
    ],
  },
  {
    label: 'Abastecimiento',
    items: [
      {
        id: 'ordenes',
        label: 'Órdenes y proyecciones',
        hint: 'Planificación de compras y packing list',
        icon: icon(
          <>
            <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
            <polyline points="16 7 22 7 22 13" />
          </>,
        ),
        visible: (p) => canAccess(p, 'ORDENES.VER', ['ADMINISTRADOR', 'COMPRADOR']),
      },
      {
        id: 'plantillas',
        label: 'Plantillas de proyección',
        hint: 'Encabezados y fórmulas para órdenes nuevas',
        icon: icon(
          <>
            <rect width="18" height="18" x="3" y="3" rx="2" />
            <path d="M3 9h18" />
            <path d="M9 21V9" />
          </>,
        ),
        visible: (p) => canAccess(p, 'ORDENES.VER', ['ADMINISTRADOR', 'COMPRADOR']),
      },
      {
        id: 'contenedores',
        label: 'Contenedores',
        hint: 'Patio, garita, cuadrilla y fotos',
        icon: icon(
          <>
            <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
            <path d="M15 18H9" />
            <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
            <circle cx="17" cy="18" r="2" />
            <circle cx="7" cy="18" r="2" />
          </>,
        ),
        visible: (p) => canAccess(p, 'RECEPCIONES.VER', ['ADMINISTRADOR', 'OPERARIO', 'COMPRADOR', 'AUDITOR']),
      },
      {
        id: 'recepciones',
        label: 'Recepciones RFID',
        hint: 'Descarga, asignación de tags y conciliación ciega',
        icon: icon(
          <>
            <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
            <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" />
            <circle cx="12" cy="12" r="2" />
            <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" />
            <path d="M19.1 4.9C23 8.8 23 15.1 19.1 19" />
          </>,
        ),
        visible: (p) => canAccess(p, 'RECEPCIONES.VER', ['ADMINISTRADOR', 'OPERARIO', 'AUDITOR']),
      },
    ],
  },
  {
    label: 'Almacén',
    items: [
      {
        id: 'inventario',
        label: 'Inventario',
        hint: 'Existencias, paletas y racks por almacén',
        icon: icon(
          <>
            <path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.9a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />
            <path d="m22 12.5-8.58 3.9a2 2 0 0 1-1.66 0L3.18 12.5" />
            <path d="m22 17.5-8.58 3.9a2 2 0 0 1-1.66 0L3.18 17.5" />
          </>,
        ),
      },
      {
        id: 'movimientos',
        label: 'Movimientos',
        hint: 'Transferencias, despachos y kardex',
        icon: icon(
          <>
            <path d="m16 3 4 4-4 4" />
            <path d="M20 7H4" />
            <path d="m8 21-4-4 4-4" />
            <path d="M4 17h16" />
          </>,
        ),
      },
      {
        id: 'despachos',
        label: 'Despachos de construcción',
        hint: 'Envíos de material de construcción a las agencias',
        icon: icon(
          <>
            <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
            <path d="M15 18H9" />
            <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
            <circle cx="17" cy="18" r="2" />
            <circle cx="7" cy="18" r="2" />
          </>,
        ),
        visible: (p) => canAccess(p, 'INVENTARIO.VER', ['ADMINISTRADOR', 'OPERARIO']),
      },
      {
        id: 'coolers',
        label: 'Coolers',
        hint: 'Avance del taller de coolers y envíos a agencias',
        icon: icon(
          <>
            <rect x="3" y="7" width="18" height="13" rx="1" />
            <path d="M3 11h18" />
            <path d="M8 7V4h8v3" />
            <path d="M10 15h4" />
          </>,
        ),
        visible: (p) => canAccess(p, 'INVENTARIO.VER', ['ADMINISTRADOR', 'OPERARIO', 'AUDITOR', 'COMPRADOR']),
      },
      {
        id: 'auditorias',
        label: 'Auditorías ERI',
        hint: 'Conteos cíclicos y exactitud del inventario',
        icon: icon(
          <>
            <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
            <path d="m9 14 2 2 4-4" />
            <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
          </>,
        ),
        visible: (p) => canAccess(p, 'AUDITORIAS.VER', ['ADMINISTRADOR', 'AUDITOR']),
      },
    ],
  },
  {
    label: 'Catálogo',
    items: [
      {
        id: 'productos',
        label: 'Maestros y empaque',
        hint: 'Productos, categorías, proveedores y reglas de empaque',
        icon: icon(BOX_PATHS),
      },
    ],
  },
  {
    label: 'Administración',
    items: [
      {
        id: 'usuarios',
        label: 'Usuarios y roles',
        hint: 'Cuentas, permisos y auditoría de acciones',
        icon: icon(
          <>
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </>,
        ),
        visible: (p) => canAccess(p, 'USUARIOS.VER', ['ADMINISTRADOR']),
      },
    ],
  },
]

const SECTION_TITLES: Record<Section, string> = {
  dashboard: 'Resumen operativo',
  productos: 'Maestros y empaque',
  inventario: 'Inventario y almacenes',
  movimientos: 'Movimientos y transferencias',
  despachos: 'Despachos de construcción',
  coolers: 'Coolers',
  recepciones: 'Recepciones RFID',
  auditorias: 'Auditorías ERI',
  ordenes: 'Órdenes y proyecciones',
  plantillas: 'Plantillas de proyección',
  contenedores: 'Control de contenedores',
  usuarios: 'Usuarios y roles',
}

function toSentenceCase(value: string) {
  const lower = value.toLowerCase().replace(/_/g, ' ')
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

function initialsOf(value: string) {
  const parts = value.split(/[\s@.]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? 'U') + (parts[1]?.[0] ?? '')).toUpperCase()
}

function useOnlineStatus() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])
  return online
}

const todayLabel = new Intl.DateTimeFormat('es-PE', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())

export default function App() {
  const { loading, user, profile, signOut } = useAuth()
  const [section, setSection] = useState<Section>('dashboard')
  // Pestaña con que abre Maestros cuando se llega desde otro módulo (p. ej. Agencias desde Despachos)
  const [productsTab, setProductsTab] = useState<'productos' | 'agencias'>('productos')
  // Pestaña con que abre Inventario (Configuración, para los destinos de salida desde Movimientos)
  const [inventoryTab, setInventoryTab] = useState<'stock' | 'config'>('stock')
  useEffect(() => {
    if (section !== 'productos') setProductsTab('productos')
    if (section !== 'inventario') setInventoryTab('stock')
  }, [section])
  const [targetContainerForReception, setTargetContainerForReception] = useState<number | null>(null)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('shalom_sidebar_collapsed') === 'true'
    } catch {
      return false
    }
  })
  const online = useOnlineStatus()

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem('shalom_sidebar_collapsed', String(next))
      } catch {
        // ignore
      }
      return next
    })
  }

  if (loading) return <main className="screen-message">Cargando sesión…</main>
  if (!user) return <LoginPage />

  const groups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.visible || item.visible(profile)),
  })).filter((group) => group.items.length > 0)

  const activeGroup = groups.find((g) => g.items.some((i) => i.id === section))?.label ?? null
  const displayName = profile?.nombre_completo ?? user.email ?? 'Usuario'
  const roleLabel = profile?.roles?.length ? profile.roles.map(toSentenceCase).join(', ') : 'Sin rol asignado'

  return (
    <div className={`app-layout ${sidebarCollapsed ? 'is-collapsed' : ''}`}>
      <aside className={`app-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`} aria-label="Navegación principal">
        <div className="sidebar-header">
          <button
            type="button"
            className="sidebar-brand"
            onClick={() => setSection('dashboard')}
            title="Ir al resumen"
          >
            <span className="sidebar-brand-badge" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                {BOX_PATHS}
              </svg>
            </span>
            <span className="sidebar-brand-text">
              <span className="sidebar-brand-title">Shalom</span>
              <span className="sidebar-brand-subtitle">Importaciones</span>
            </span>
          </button>
          <button
            type="button"
            className="sidebar-collapse-btn"
            onClick={toggleSidebar}
            title={sidebarCollapsed ? 'Expandir menú' : 'Contraer menú'}
            aria-label={sidebarCollapsed ? 'Expandir menú' : 'Contraer menú'}
            aria-expanded={!sidebarCollapsed}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M9 4v16" />
              {sidebarCollapsed ? <path d="m13 10 2 2-2 2" /> : <path d="m16 10-2 2 2 2" />}
            </svg>
          </button>
        </div>

        <nav className="sidebar-nav">
          {groups.map((group, gi) => (
            <div className="sidebar-group" key={group.label ?? `g${gi}`}>
              {group.label && <span className="sidebar-group-label">{group.label}</span>}
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`sidebar-nav-item ${section === item.id ? 'active' : ''}`}
                  onClick={() => setSection(item.id)}
                  title={sidebarCollapsed ? item.label : item.hint}
                  aria-current={section === item.id ? 'page' : undefined}
                >
                  <span className="sidebar-nav-icon">{item.icon}</span>
                  <span className="sidebar-nav-label">{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user" title={`${displayName} · ${roleLabel}`}>
            <span className="sidebar-user-avatar" aria-hidden="true">
              {initialsOf(displayName)}
            </span>
            <span className="sidebar-user-info">
              <span className="sidebar-user-name">{displayName}</span>
              <span className="sidebar-user-role">{roleLabel}</span>
            </span>
          </div>
          <button
            type="button"
            className="sidebar-logout-btn"
            onClick={() => void signOut()}
            title="Cerrar sesión"
            aria-label="Cerrar sesión"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span className="sidebar-logout-label">Cerrar sesión</span>
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="app-header">
          <nav className="breadcrumb-bar" aria-label="Ruta">
            {section === 'dashboard' ? (
              <span className="breadcrumb-active" aria-current="page">Inicio</span>
            ) : (
              <>
                <button type="button" className="breadcrumb-link" onClick={() => setSection('dashboard')}>
                  Inicio
                </button>
                <span className="breadcrumb-sep" aria-hidden="true">/</span>
                {activeGroup && (
                  <>
                    <span className="breadcrumb-group">{activeGroup}</span>
                    <span className="breadcrumb-sep" aria-hidden="true">/</span>
                  </>
                )}
                <span className="breadcrumb-active" aria-current="page">{SECTION_TITLES[section]}</span>
              </>
            )}
          </nav>

          <div className="header-actions">
            <span className="header-date">{todayLabel}</span>
            <span className={`connection-status ${online ? 'is-online' : 'is-offline'}`} role="status">
              <span className="status-dot" aria-hidden="true" />
              {online ? 'Conectado' : 'Sin conexión'}
            </span>
            <ThemeToggle showLabel={false} />
          </div>
        </header>

        <main className="app-workspace">
          {section === 'productos' ? (
            <ProductsPage key={productsTab} initialTab={productsTab} onBack={() => setSection('dashboard')} />
          ) : section === 'inventario' ? (
            <InventoryPage
              key={inventoryTab}
              initialTab={inventoryTab}
              onBack={() => setSection('dashboard')}
              onGoToMovements={() => setSection('movimientos')}
            />
          ) : section === 'movimientos' ? (
            <MovementsPage
              onBack={() => setSection('dashboard')}
              onGoToDestinations={() => {
                setInventoryTab('config')
                setSection('inventario')
              }}
            />
          ) : section === 'despachos' ? (
            <DespachosConstruccionPage
              onGoToAgencies={() => {
                setProductsTab('agencias')
                setSection('productos')
              }}
            />
          ) : section === 'coolers' ? (
            <CoolersPage
              onGoToAgencies={() => {
                setProductsTab('agencias')
                setSection('productos')
              }}
            />
          ) : section === 'recepciones' ? (
            <ReceptionsPage
              onBack={() => setSection('dashboard')}
              onNavigateToInventory={() => setSection('inventario')}
              initialContainerId={targetContainerForReception}
              onGoToOrders={() => setSection('ordenes')}
            />
          ) : section === 'auditorias' ? (
            <AuditsPage onBack={() => setSection('dashboard')} />
          ) : section === 'ordenes' ? (
            <ProjectionsPage
              onBack={() => setSection('dashboard')}
              onOpenReceptions={() => setSection('recepciones')}
              onOpenTemplates={() => setSection('plantillas')}
            />
          ) : section === 'plantillas' ? (
            <TemplatesPage onBack={() => setSection('ordenes')} />
          ) : section === 'contenedores' ? (
            <ContainersPage
              onBack={() => setSection('dashboard')}
              onOpenReceptions={(containerId) => {
                setTargetContainerForReception(containerId ?? null)
                setSection('recepciones')
              }}
            />
          ) : section === 'usuarios' ? (
            <UsersPage onBack={() => setSection('dashboard')} />
          ) : (
            <DashboardPage
              profile={profile}
              onOpenProducts={() => setSection('productos')}
              onOpenInventory={() => setSection('inventario')}
              onOpenMovements={() => setSection('movimientos')}
              onOpenReceptions={() => setSection('recepciones')}
              onOpenAudits={() => setSection('auditorias')}
              onOpenProjections={() => setSection('ordenes')}
              onOpenContainers={() => setSection('contenedores')}
              onOpenUsers={() => setSection('usuarios')}
            />
          )}
        </main>
      </div>
    </div>
  )
}
