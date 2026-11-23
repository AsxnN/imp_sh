import { useMemo, useState, type FormEvent } from 'react'
import type { PalletRecord } from '../../../types/locations'
import type { DestinationMode, TipoSalida, Warehouse } from '../types'

interface TransferOrDispatchSubViewProps {
  selectedWarehouse: Warehouse | null
  availableDestinations: Warehouse[]
  activePallets: PalletRecord[]
  selectedPalletId: string
  onSelectPalletId: (id: string) => void
  destinationMode: DestinationMode
  onChangeDestinationMode: (mode: DestinationMode) => void
  targetWarehouseId: string
  onChangeTargetWarehouseId: (id: string) => void
  tipoSalida: TipoSalida
  onChangeTipoSalida: (tipo: TipoSalida) => void
  destinatario: string
  onChangeDestinatario: (val: string) => void
  documentoRef: string
  onChangeDocumentoRef: (val: string) => void
  motivo: string
  onChangeMotivo: (val: string) => void
  dispatchUnits: string
  onChangeDispatchUnits: (val: string) => void
  executing: boolean
  onSubmit: (e: FormEvent) => void
}

const TIPOS_SALIDA: { value: TipoSalida; label: string }[] = [
  { value: 'VENTA_CLIENTE', label: 'Venta a cliente final' },
  { value: 'DISTRIBUCION_EXTERNA', label: 'Entrega a transportista o tercero' },
  { value: 'MERMA_EXTERNA', label: 'Merma o desecho' },
  { value: 'DEVOLUCION_PROVEEDOR', label: 'Devolución a proveedor' },
  { value: 'OTRO', label: 'Otro retiro' }
]

const MOTIVOS_TRASLADO = [
  'Reposición de tienda',
  'Balanceo de stock entre almacenes',
  'Racks saturados',
  'Preparar despacho local'
]

const num = (n: number) => n.toLocaleString('es-PE')

export function TransferOrDispatchSubView({
  selectedWarehouse,
  availableDestinations,
  activePallets,
  selectedPalletId,
  onSelectPalletId,
  destinationMode,
  onChangeDestinationMode,
  targetWarehouseId,
  onChangeTargetWarehouseId,
  tipoSalida,
  onChangeTipoSalida,
  destinatario,
  onChangeDestinatario,
  documentoRef,
  onChangeDocumentoRef,
  motivo,
  onChangeMotivo,
  dispatchUnits,
  onChangeDispatchUnits,
  executing,
  onSubmit
}: TransferOrDispatchSubViewProps) {
  const [palletSearch, setPalletSearch] = useState('')

  const currentPallet = useMemo(
    () => (selectedPalletId ? activePallets.find((p) => String(p.id_etiqueta) === selectedPalletId) ?? null : null),
    [selectedPalletId, activePallets]
  )

  const opciones = useMemo(() => {
    const q = palletSearch.toLowerCase().trim()
    const lista = !q
      ? activePallets
      : activePallets.filter(
          (p) =>
            p.uid_tag.toLowerCase().includes(q) ||
            p.producto?.sku?.toLowerCase().includes(q) ||
            p.producto?.nombre?.toLowerCase().includes(q) ||
            p.codigo_ubicacion?.toLowerCase().includes(q)
        )
    // La paleta elegida se mantiene en la lista aunque no coincida con el filtro
    return currentPallet && !lista.includes(currentPallet) ? [currentPallet, ...lista] : lista
  }, [activePallets, palletSearch, currentPallet])

  const destino = availableDestinations.find((w) => String(w.id_almacen) === targetWarehouseId) ?? null
  const sinDestinos = availableDestinations.length === 0
  const esSalida = destinationMode === 'OUTSIDE'

  const totalUnits = Number(currentPallet?.cantidad_actual) || Number(currentPallet?.cantidad_paquetes) || 1
  const pedidas = Number(dispatchUnits) || totalUnits
  const unidades = Math.max(1, Math.min(pedidas, totalUnits))
  const esParcial = esSalida && pedidas > 0 && pedidas < totalUnits
  const excede = esSalida && pedidas > totalUnits
  const esSerial = currentPallet?.producto?.modo_manejo === 'SERIALIZADO'
  const enCampo = currentPallet?.tipo_ubicacion === 'CAMPO' || currentPallet?.codigo_ubicacion?.includes('CAMPO')
  const ubicacion = !currentPallet ? '' : enCampo ? 'Zona de campo' : currentPallet.codigo_ubicacion ?? 'Sin ubicación'

  const puedeEnviar = Boolean(currentPallet) && !executing && !excede && (esSalida || Boolean(destino))
  const tipoLabel = TIPOS_SALIDA.find((t) => t.value === tipoSalida)?.label ?? ''

  if (activePallets.length === 0) {
    return (
      <div className="mp-state mp-state-empty">
        <p>
          {selectedWarehouse?.nombre ?? 'Este almacén'} no tiene paletas activas. Ingrésalas desde Inventario o Recepciones
          para poder moverlas.
        </p>
      </div>
    )
  }

  return (
    <form className="mv-operate" onSubmit={onSubmit}>
      <div className="mv-steps">
        {/* Paso 1 */}
        <section className="mi-step" aria-labelledby="mv-step-1">
          <h2 id="mv-step-1" className="mi-step-title">
            <span className="mi-step-num" aria-hidden="true">1</span>
            Elige la paleta
          </h2>
          <div className="mv-pick">
            <input
              type="search"
              className="mp-search"
              placeholder="Filtrar por tag, SKU, producto o ubicación"
              value={palletSearch}
              onChange={(e) => setPalletSearch(e.target.value)}
              aria-label="Filtrar paletas"
            />
            <select
              className="mp-select mv-pick-select"
              value={selectedPalletId}
              onChange={(e) => onSelectPalletId(e.target.value)}
              required
              aria-label="Paleta a mover"
            >
              <option value="">
                {opciones.length === activePallets.length
                  ? `Elige una de las ${activePallets.length} paletas de ${selectedWarehouse?.nombre ?? 'este almacén'}`
                  : `${opciones.length} ${opciones.length === 1 ? 'paleta coincide' : 'paletas coinciden'}`}
              </option>
              {opciones.map((p) => (
                <option key={p.id_etiqueta} value={String(p.id_etiqueta)}>
                  {p.uid_tag}, {p.producto?.sku}, {p.producto?.nombre}
                  {p.producto?.modo_manejo === 'SERIALIZADO' ? ', 1 equipo' : `, ${num(Number(p.cantidad_actual) || 0)} u`}
                </option>
              ))}
            </select>
          </div>

          {currentPallet && (
            <dl className="pf-facts mv-pallet">
              <div>
                <dt>Producto</dt>
                <dd>{currentPallet.producto?.nombre}</dd>
              </div>
              <div>
                <dt>Tag</dt>
                <dd>
                  <span className="sku-badge">{currentPallet.uid_tag}</span>
                </dd>
              </div>
              <div>
                <dt>Contenido</dt>
                <dd>
                  {esSerial
                    ? '1 equipo por número de serie'
                    : `${num(Number(currentPallet.cantidad_paquetes) || 0)} paquetes, ${num(Number(currentPallet.cantidad_actual) || 0)} unidades`}
                </dd>
              </div>
              <div>
                <dt>Tipo y ubicación</dt>
                <dd>
                  {currentPallet.tipo_paleta === 'COMPLETO' ? 'Completa' : 'Pucho'},{' '}
                  <span className={enCampo ? 'inv-campo' : undefined}>{ubicacion.toLowerCase()}</span>
                </dd>
              </div>
            </dl>
          )}
        </section>

        {/* Paso 2 */}
        <section className="mi-step" aria-labelledby="mv-step-2">
          <h2 id="mv-step-2" className="mi-step-title">
            <span className="mi-step-num" aria-hidden="true">2</span>
            ¿A dónde va?
          </h2>
          <div className="mv-modes" role="radiogroup" aria-label="Destino de la paleta">
            <label className={`mc-mode${!esSalida ? ' is-selected' : ''}${sinDestinos ? ' is-disabled' : ''}`}>
              <input
                type="radio"
                name="mv-destino"
                checked={!esSalida}
                disabled={sinDestinos}
                onChange={() => onChangeDestinationMode('INTERNAL')}
              />
              <span className="mc-mode-title">A otro almacén de la empresa</span>
              <span className="mc-mode-text">
                {sinDestinos
                  ? 'No hay otro almacén activo. Regístralo en Inventario, pestaña Configuración.'
                  : 'Recibe un tag nuevo con el prefijo del almacén de destino.'}
              </span>
            </label>
            <label className={`mc-mode mv-mode-out${esSalida ? ' is-selected' : ''}`}>
              <input type="radio" name="mv-destino" checked={esSalida} onChange={() => onChangeDestinationMode('OUTSIDE')} />
              <span className="mc-mode-title">Fuera de la empresa</span>
              <span className="mc-mode-text">Venta, entrega a terceros, merma o devolución. Se descuenta del stock.</span>
            </label>
          </div>
        </section>

        {/* Paso 3 */}
        <section className="mi-step" aria-labelledby="mv-step-3">
          <h2 id="mv-step-3" className="mi-step-title">
            <span className="mi-step-num" aria-hidden="true">3</span>
            {esSalida ? 'Datos de la salida' : 'Datos del traslado'}
          </h2>

          <div className="mc-form mv-fields">
            {!esSalida ? (
              <>
                <label>
                  Almacén de destino
                  <select
                    className="mp-select"
                    value={targetWarehouseId}
                    onChange={(e) => onChangeTargetWarehouseId(e.target.value)}
                    required
                  >
                    <option value="">Elige el almacén</option>
                    {availableDestinations.map((w) => (
                      <option key={w.id_almacen} value={String(w.id_almacen)}>
                        {w.nombre}
                        {w.prefijo_rfid ? ` (tags ${w.prefijo_rfid})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Motivo (opcional)
                  <input
                    type="text"
                    placeholder="Reposición de tienda"
                    value={motivo}
                    onChange={(e) => onChangeMotivo(e.target.value)}
                  />
                </label>
                <div className="mv-suggest" aria-label="Motivos frecuentes">
                  {MOTIVOS_TRASLADO.map((s) => (
                    <button key={s} type="button" className="mv-chip" aria-pressed={motivo === s} onClick={() => onChangeMotivo(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="loc-form-row mv-row-even">
                  <label>
                    Tipo de salida
                    <select className="mp-select" value={tipoSalida} onChange={(e) => onChangeTipoSalida(e.target.value as TipoSalida)}>
                      {TIPOS_SALIDA.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Unidades que salen
                    <span className="mv-units">
                      <input
                        type="number"
                        min="1"
                        max={totalUnits}
                        value={dispatchUnits}
                        onChange={(e) => onChangeDispatchUnits(e.target.value)}
                        disabled={!currentPallet}
                        aria-invalid={excede}
                        required
                      />
                      <span className="mv-units-of">{currentPallet ? `de ${num(totalUnits)}` : 'Elige la paleta primero'}</span>
                      {currentPallet && pedidas !== totalUnits && (
                        <button type="button" className="link-button" onClick={() => onChangeDispatchUnits(String(totalUnits))}>
                          Todas
                        </button>
                      )}
                    </span>
                    {excede && <span className="field-error">La paleta solo tiene {num(totalUnits)} unidades.</span>}
                  </label>
                </div>
                <div className="loc-form-row mv-row-even">
                  <label>
                    Destinatario (opcional)
                    <input
                      type="text"
                      placeholder="Cliente o transportista"
                      value={destinatario}
                      onChange={(e) => onChangeDestinatario(e.target.value)}
                    />
                  </label>
                  <label>
                    Documento (opcional)
                    <input
                      type="text"
                      placeholder="Guía GR-001-4459 o factura F01-120"
                      value={documentoRef}
                      onChange={(e) => onChangeDocumentoRef(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Motivo (opcional)
                  <input
                    type="text"
                    placeholder="Despacho a cliente con orden verificada"
                    value={motivo}
                    onChange={(e) => onChangeMotivo(e.target.value)}
                  />
                </label>
              </>
            )}
          </div>
        </section>
      </div>

      {/* Resumen de lo que va a pasar */}
      <aside className="mv-summary" aria-live="polite" aria-labelledby="mv-summary-title">
        <h2 id="mv-summary-title" className="mp-preview-title">
          Qué va a pasar
        </h2>

        {!currentPallet ? (
          <p className="pf-empty">Elige una paleta para ver el resumen.</p>
        ) : (
          <>
            <ol className="mv-route">
              <li>
                <span className="mv-route-label">Sale de</span>
                <strong>{selectedWarehouse?.nombre}</strong>
                <span className="mv-route-sub">
                  {currentPallet.uid_tag}, {ubicacion.toLowerCase()}
                </span>
              </li>
              <li className={esSalida ? 'is-out' : undefined}>
                <span className="mv-route-label">{esSalida ? 'Destino' : 'Llega a'}</span>
                <strong>{esSalida ? 'Fuera de la empresa' : destino?.nombre ?? 'Elige el almacén'}</strong>
                <span className="mv-route-sub">
                  {esSalida
                    ? [tipoLabel, destinatario.trim()].filter(Boolean).join(', ')
                    : destino
                      ? `Con un tag nuevo ${destino.prefijo_rfid ?? ''}`.trim()
                      : 'Paso 3'}
                </span>
              </li>
            </ol>

            <ul className="mv-effects">
              {esSalida ? (
                <>
                  <li>
                    Se descuentan <strong>{num(unidades)}</strong> {unidades === 1 ? 'unidad' : 'unidades'} del stock de{' '}
                    {selectedWarehouse?.nombre}.
                  </li>
                  {esParcial ? (
                    <li>
                      El tag {currentPallet.uid_tag} sigue activo como pucho con {num(totalUnits - unidades)} unidades.
                    </li>
                  ) : (
                    <li>El tag {currentPallet.uid_tag} queda libre para reutilizarse.</li>
                  )}
                  <li>No se crea ninguna paleta en otro almacén.</li>
                </>
              ) : (
                <>
                  <li>Se trasladan las {num(totalUnits)} unidades de la paleta.</li>
                  <li>El tag {currentPallet.uid_tag} queda libre y la paleta recibe un tag del almacén de destino.</li>
                </>
              )}
              <li>Queda registrado en el kardex.</li>
            </ul>
          </>
        )}

        <button type="submit" className={`button${esSalida ? ' danger' : ''} mv-submit`} disabled={!puedeEnviar}>
          {executing
            ? 'Registrando…'
            : esSalida
              ? esParcial
                ? `Registrar salida de ${num(unidades)} unidades`
                : 'Registrar salida'
              : 'Transferir paleta'}
        </button>
      </aside>
    </form>
  )
}
