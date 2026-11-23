import { useMemo, useState } from 'react'
import type { PalletRecord } from '../../../types/locations'
import type { PalletFilterType } from '../types'

interface ActivePalletsSubViewProps {
  warehouseName?: string
  pallets: PalletRecord[]
  loading: boolean
  onSelectPalletForOperation: (palletId: string) => void
}

const num = (n: number) => n.toLocaleString('es-PE')

const esSerial = (p: PalletRecord) => p.producto?.modo_manejo === 'SERIALIZADO'
const tipoDe = (p: PalletRecord): Exclude<PalletFilterType, 'ALL'> =>
  esSerial(p) ? 'SERIALIZADO' : p.tipo_paleta === 'COMPLETO' ? 'COMPLETO' : 'PUCHO'

const TIPO_LABEL: Record<Exclude<PalletFilterType, 'ALL'>, string> = {
  COMPLETO: 'Completa',
  PUCHO: 'Pucho',
  SERIALIZADO: 'Equipo'
}

export function ActivePalletsSubView({ warehouseName, pallets, loading, onSelectPalletForOperation }: ActivePalletsSubViewProps) {
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<PalletFilterType>('ALL')

  const counts = useMemo(() => {
    const c = { ALL: pallets.length, COMPLETO: 0, PUCHO: 0, SERIALIZADO: 0 }
    for (const p of pallets) c[tipoDe(p)] += 1
    return c
  }, [pallets])

  const visibles = useMemo(() => {
    const q = search.toLowerCase().trim()
    return pallets
      .filter((p) => typeFilter === 'ALL' || tipoDe(p) === typeFilter)
      .filter(
        (p) =>
          !q ||
          p.uid_tag.toLowerCase().includes(q) ||
          p.producto?.sku?.toLowerCase().includes(q) ||
          p.producto?.nombre?.toLowerCase().includes(q) ||
          p.codigo_ubicacion?.toLowerCase().includes(q)
      )
      .sort(
        (a, b) =>
          (a.producto?.nombre ?? '').localeCompare(b.producto?.nombre ?? '', 'es') || a.uid_tag.localeCompare(b.uid_tag)
      )
  }, [pallets, typeFilter, search])

  const filtros = (['ALL', 'COMPLETO', 'PUCHO', 'SERIALIZADO'] as const).filter((k) => k === 'ALL' || counts[k] > 0)
  const hayFiltros = search.trim() !== '' || typeFilter !== 'ALL'

  if (loading) return <p className="mp-state">Cargando paletas…</p>

  if (pallets.length === 0) {
    return (
      <div className="mp-state mp-state-empty">
        <p>{warehouseName ?? 'Este almacén'} no tiene paletas activas.</p>
      </div>
    )
  }

  return (
    <section className="inv-stock" aria-label={`Paletas activas en ${warehouseName ?? 'el almacén'}`}>
      <div className="mp-toolbar">
        <input
          type="search"
          className="mp-search"
          placeholder="Buscar por tag, SKU, producto o ubicación"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Buscar paleta"
        />
        {filtros.length > 2 && (
          <div className="mp-segmented" role="group" aria-label="Tipo de paleta">
            {filtros.map((k) => (
              <button key={k} type="button" aria-pressed={typeFilter === k} onClick={() => setTypeFilter(k)}>
                {k === 'ALL' ? 'Todas' : k === 'COMPLETO' ? 'Completas' : k === 'PUCHO' ? 'Puchos' : 'Equipos'}{' '}
                <span>{counts[k]}</span>
              </button>
            ))}
          </div>
        )}
        {hayFiltros && (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setSearch('')
              setTypeFilter('ALL')
            }}
          >
            Quitar filtros
          </button>
        )}
      </div>

      {visibles.length === 0 ? (
        <p className="pf-empty">Ninguna paleta coincide con la búsqueda.</p>
      ) : (
        <>
          <p className="mp-count">
            {visibles.length === pallets.length
              ? `${pallets.length} ${pallets.length === 1 ? 'paleta' : 'paletas'}, ordenadas por producto`
              : `${visibles.length} de ${pallets.length} paletas`}
          </p>
          <div className="table-wrap">
            <table className="mp-table">
              <thead>
                <tr>
                  <th scope="col">Producto</th>
                  <th scope="col">Tag</th>
                  <th scope="col">Tipo</th>
                  <th scope="col" className="num-col">
                    Unidades
                  </th>
                  <th scope="col">Ubicación</th>
                  <th scope="col">
                    <span className="visually-hidden">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((p, i) => {
                  const tipo = tipoDe(p)
                  // Paletas del mismo producto van juntas: el nombre se muestra solo en la primera
                  const mismoProducto = i > 0 && visibles[i - 1].id_producto === p.id_producto
                  const enCampo = p.tipo_ubicacion === 'CAMPO' || p.codigo_ubicacion?.includes('CAMPO')
                  return (
                    <tr key={p.id_etiqueta} className={mismoProducto ? 'mv-same' : 'mv-group'}>
                      <td>
                        {mismoProducto ? (
                          <span className="visually-hidden">{p.producto?.nombre}</span>
                        ) : (
                          <>
                            <span className="mp-main inv-name">{p.producto?.nombre}</span>
                            <span className="mp-sub">{p.producto?.sku}</span>
                          </>
                        )}
                      </td>
                      <td>
                        <span className="sku-badge">{p.uid_tag}</span>
                      </td>
                      <td>
                        <span className={tipo === 'PUCHO' ? 'loc-warn' : undefined}>{TIPO_LABEL[tipo]}</span>
                        {tipo !== 'SERIALIZADO' && (
                          <span className="mp-sub">{num(Number(p.cantidad_paquetes) || 0)} paquetes</span>
                        )}
                      </td>
                      <td className="num-col">
                        <span className="inv-stock-value">{num(Number(p.cantidad_actual) || 0)}</span>
                      </td>
                      <td>
                        {enCampo ? (
                          <span className="inv-campo">Zona de campo</span>
                        ) : (
                          p.codigo_ubicacion ?? <span className="loc-warn">Sin ubicación</span>
                        )}
                      </td>
                      <td className="inv-actions">
                        <button
                          type="button"
                          className="btn-detail"
                          onClick={() => onSelectPalletForOperation(String(p.id_etiqueta))}
                        >
                          Mover
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
