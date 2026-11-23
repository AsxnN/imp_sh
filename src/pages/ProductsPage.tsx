import { useEffect, useState } from 'react'
import { logCatalogChange } from '../lib/audit'
import { ProductDetailModal } from './products/ProductDetailModal'
import { categoriaRepository } from './products/repositories/CategoryRepository'
import { productoRepository } from './products/repositories/ProductRepository'
import { CategoriesSubView } from './products/subviews/CategoriesSubView'
import { DataImportSubView } from './products/subviews/DataImportSubView'
import { ProductsSubView } from './products/subviews/ProductsSubView'
import { SuppliersSubView } from './products/subviews/SuppliersSubView'
import { AgenciesSubView } from './products/subviews/AgenciesSubView'
import type { Category, Product, ViewTab } from './products/types'

export function ProductsPage({ initialTab }: { onBack?: () => void; initialTab?: ViewTab }) {
  const [activeTab, setActiveTab] = useState<ViewTab>(initialTab ?? 'productos')
  const [categories, setCategories] = useState<Category[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [loadingCategories, setLoadingCategories] = useState(true)
  const [loadingProducts, setLoadingProducts] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [feedbackNotice, setFeedbackNotice] = useState<{ type: 'success' | 'warning'; text: string } | null>(null)

  // Ficha técnica modal seleccionada para visualización detallada consolidada
  const [viewingProduct, setViewingProduct] = useState<Product | null>(null)

  // Estado para confirmación de eliminación de producto
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  async function handleConfirmDelete() {
    if (!deletingProduct) return
    setIsDeleting(true)
    setError(null)
    setFeedbackNotice(null)

    try {
      const res = await productoRepository.eliminar(deletingProduct.id_producto)
      await logCatalogChange({
        tabla: 'producto',
        operacion: 'DELETE',
        id_registro: Number(deletingProduct.id_producto),
        datos_anteriores: deletingProduct
      })

      if (res.softDeleted) {
        setFeedbackNotice({ type: 'warning', text: res.message })
      } else {
        setFeedbackNotice({
          type: 'success',
          text: `Producto ${deletingProduct.sku} (${deletingProduct.nombre ?? deletingProduct.descripcion}) eliminado permanentemente del catálogo.`
        })
      }

      setDeletingProduct(null)
      await loadProducts()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error inesperado al eliminar el producto.'
      setError(msg)
    } finally {
      setIsDeleting(false)
    }
  }

  async function loadCategories() {
    setLoadingCategories(true)
    try {
      const data = await categoriaRepository.obtenerTodas()
      setCategories(data)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al cargar categorías.'
      setError(msg)
    } finally {
      setLoadingCategories(false)
    }
  }

  async function loadProducts() {
    setLoadingProducts(true)
    try {
      const data = await productoRepository.obtenerTodos()
      setProducts(data)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al cargar productos.'
      setError(msg)
    } finally {
      setLoadingProducts(false)
    }
  }

  useEffect(() => {
    void loadCategories()
    void loadProducts()
  }, [])

  const refreshAll = () => {
    setError(null)
    void loadCategories()
    void loadProducts()
  }

  const tabs: { id: ViewTab; label: string; count?: number }[] = [
    { id: 'productos', label: 'Productos', count: products.length },
    { id: 'categorias', label: 'Categorías', count: categories.length },
    { id: 'proveedores', label: 'Proveedores' },
    { id: 'agencias', label: 'Agencias' },
    { id: 'importacion', label: 'Importar CSV' }
  ]

  return (
    <section className="products-page">
      {/* Encabezado del módulo */}
      <header className="page-head">
        <div>
          <h1 className="page-title">Maestros y empaque</h1>
          <p className="page-lead">Catálogo de productos y las reglas con que se empacan, se paletizan y se guardan.</p>
        </div>
        <button className="button secondary" type="button" onClick={refreshAll}>
          Actualizar
        </button>
      </header>

      <nav className="module-tabs" aria-label="Secciones de maestros y empaque">
        {tabs.map((t) => (
          <button
            key={t.id}
            className={activeTab === t.id ? 'active' : ''}
            type="button"
            aria-current={activeTab === t.id ? 'page' : undefined}
            onClick={() => setActiveTab(t.id)}
          >
            {t.label}
            {t.count !== undefined && <span className="tab-count">{t.count}</span>}
          </button>
        ))}
      </nav>

      {error && (
        <div className="notice-bar is-danger" role="alert">
          <span>{error}</span>
          <button type="button" className="notice-bar-close" onClick={() => setError(null)}>
            Cerrar
          </button>
        </div>
      )}

      {feedbackNotice && (
        <div className={`notice-bar ${feedbackNotice.type === 'success' ? 'is-success' : 'is-warning'}`} role="status">
          <span>{feedbackNotice.text}</span>
          <button type="button" className="notice-bar-close" onClick={() => setFeedbackNotice(null)}>
            Cerrar
          </button>
        </div>
      )}

      {/* 1. Módulo Unificado: Productos y Empaque */}
      {activeTab === 'productos' && (
        <ProductsSubView
          products={products}
          categories={categories}
          loading={loadingProducts}
          onRefresh={() => void loadProducts()}
          onError={setError}
          onViewDetail={(p) => setViewingProduct(p)}
          onDeleteProduct={(p) => setDeletingProduct(p)}
        />
      )}

      {/* 2. Subvista Categorías */}
      {activeTab === 'categorias' && (
        <CategoriesSubView
          categories={categories}
          products={products}
          loading={loadingCategories}
          onRefresh={() => void loadCategories()}
          onError={setError}
        />
      )}

      {/* 3. Subvista Proveedores */}
      {activeTab === 'proveedores' && (
        <SuppliersSubView onError={setError} />
      )}

      {/* 4. Subvista Agencias (destinos de los despachos de construcción) */}
      {activeTab === 'agencias' && (
        <AgenciesSubView onError={setError} onNotice={(text) => setFeedbackNotice({ type: 'success', text })} />
      )}

      {/* 5. Subvista Importación CSV */}
      {activeTab === 'importacion' && (
        <DataImportSubView
          onRefreshAll={refreshAll}
          onError={setError}
        />
      )}

      {/* Modal / Ficha Técnica Consolidada */}
      <ProductDetailModal
        key={viewingProduct?.id_producto ?? 'none'}
        product={viewingProduct}
        onClose={() => setViewingProduct(null)}
        onPackagingUpdated={async () => {
          await loadProducts()
          if (viewingProduct) {
            const updated = await productoRepository.obtenerPorId(viewingProduct.id_producto)
            if (updated) setViewingProduct(updated)
          }
        }}
        onDeleteProduct={(p) => setDeletingProduct(p)}
      />

      {/* Modal de Confirmación de Eliminación de Producto */}
      {deletingProduct && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="delete-product-title">
          <div className="modal-window confirm-dialog">
            <h2 id="delete-product-title" className="confirm-title">
              ¿Eliminar {deletingProduct.nombre ?? deletingProduct.descripcion}?
            </h2>
            <p className="confirm-text">
              <span className="sku-badge">{deletingProduct.sku}</span>
            </p>
            <ul className="confirm-list">
              <li>Si nunca tuvo movimientos, se borra junto con su regla de empaque. No se puede deshacer.</li>
              <li>Si ya tiene kardex, órdenes o tags RFID, se desactiva para conservar el historial.</li>
            </ul>
            <div className="confirm-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => setDeletingProduct(null)}
                disabled={isDeleting}
              >
                Cancelar
              </button>
              <button type="button" className="button danger" onClick={handleConfirmDelete} disabled={isDeleting}>
                {isDeleting ? 'Eliminando…' : 'Eliminar producto'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
