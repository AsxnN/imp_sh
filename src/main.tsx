import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from './auth/AuthProvider.tsx'
import { ThemeProvider } from './lib/theme.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <AuthProvider>
        <App />
        {import.meta.env.MODE === 'pruebas' && (
          <div className="env-pruebas" role="status">
            Base de pruebas: los datos no son reales
          </div>
        )}
      </AuthProvider>
    </ThemeProvider>
  </StrictMode>,
)
