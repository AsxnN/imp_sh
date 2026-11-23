import { type FormEvent, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { ThemeToggle } from '../lib/ThemeToggle'
import { isSupabaseConfigured } from '../lib/supabase'

export function LoginPage() {
  const { signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSending(true)
    setError(null)
    setError(await signIn(email, password))
    setSending(false)
  }

  return (
    <main className="login-page">
      {/* Panel de marca: rojo corporativo con nervaduras de contenedor */}
      <section className="login-brand" aria-label="Importaciones Shalom">
        <svg className="login-brand-ribs" aria-hidden="true" focusable="false">
          <defs>
            <pattern id="login-ribs" width="28" height="10" patternUnits="userSpaceOnUse">
              <rect x="0" y="0" width="1" height="10" />
              <rect x="14" y="0" width="1" height="10" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#login-ribs)" />
        </svg>

        <div className="login-brand-top">
          <span className="login-brand-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
              <path d="m3.3 7 8.7 5 8.7-5" />
              <path d="M12 22V12" />
            </svg>
          </span>
          <span className="login-brand-name">Importaciones Shalom</span>
        </div>

        <div className="login-brand-body">
          <p className="login-brand-display">
            Del contenedor
            <br />
            al rack,
            <br />
            sin perder una caja.
          </p>
          <p className="login-brand-copy">
            Recepciones, inventario, movimientos y órdenes de importación en un solo sistema.
          </p>
        </div>

        <p className="login-brand-foot">Centro de operaciones de almacén</p>
      </section>

      {/* Formulario de acceso */}
      <section className="login-panel">
        <div className="login-panel-bar">
          <ThemeToggle />
        </div>

        <form className="login-form" onSubmit={submit}>
          <h1>Ingresa a tu cuenta</h1>
          <p className="login-subtitle">Usa el correo que te asignó el administrador.</p>

          {!isSupabaseConfigured && (
            <p className="login-alert login-alert-warning" role="status">
              El sistema no está conectado a la base de datos. Revisa las variables del archivo <code>.env</code>.
            </p>
          )}

          <label className="login-field">
            <span>Correo</span>
            <input
              type="email"
              autoComplete="email"
              placeholder="nombre@shalom.pe"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>

          <label className="login-field">
            <span>Contraseña</span>
            <div className="login-password">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                className="login-reveal"
                onClick={() => setShowPassword((v) => !v)}
                aria-pressed={showPassword}
              >
                {showPassword ? 'Ocultar' : 'Mostrar'}
              </button>
            </div>
          </label>

          {error && (
            <p className="login-alert login-alert-danger" role="alert">
              {error}
            </p>
          )}

          <button className="button login-submit" disabled={sending || !isSupabaseConfigured}>
            {sending ? 'Verificando…' : 'Iniciar sesión'}
          </button>
        </form>
      </section>
    </main>
  )
}
