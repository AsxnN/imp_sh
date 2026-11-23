import type React from 'react'
import { useEscape } from '../../../lib/useEscape'

interface AddProductModalProps {
  isOpen: boolean
  onClose: () => void
  newProductName: string
  setNewProductName: (val: string) => void
  newProductStock: number
  setNewProductStock: (val: number) => void
  isAdding: boolean
  onAdd: (e: React.FormEvent) => Promise<void> | void
}

export function AddProductModal(props: AddProductModalProps) {
  if (!props.isOpen) return null
  return <AddProductForm {...props} />
}

function AddProductForm({
  onClose,
  newProductName,
  setNewProductName,
  newProductStock,
  setNewProductStock,
  isAdding,
  onAdd
}: AddProductModalProps) {
  useEscape(() => !isAdding && onClose())

  return (
    <div className="modal-overlay" onClick={() => !isAdding && onClose()}>
      <div
        className="modal-window pf-window loc-modal pm-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-prod-title"
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="add-prod-title" className="pf-title">
              Agregar producto a la proyección
            </h2>
            <p className="loc-modal-sub">Aparece como una fila nueva de la matriz, con sus meses en 0.</p>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose} disabled={isAdding}>
            Cerrar
          </button>
        </header>

        <form className="mc-form pf-section" onSubmit={(e) => void onAdd(e)}>
          <label>
            Nombre del producto o suministro
            <input
              required
              value={newProductName}
              onChange={(e) => setNewProductName(e.target.value)}
              placeholder="Cinta de embalaje 3 pulgadas"
              autoFocus
            />
          </label>
          <label>
            Stock disponible hoy
            <input
              type="number"
              min="0"
              step="1"
              value={newProductStock}
              onChange={(e) => setNewProductStock(Math.max(0, Number(e.target.value) || 0))}
            />
            <span className="us-help">Las unidades que ya hay en almacén para este producto.</span>
          </label>
          <div className="mc-form-actions">
            <button type="button" className="button secondary" onClick={onClose} disabled={isAdding}>
              Cancelar
            </button>
            <button type="submit" className="button" disabled={isAdding || !newProductName.trim()}>
              {isAdding ? 'Agregando…' : 'Agregar producto'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
