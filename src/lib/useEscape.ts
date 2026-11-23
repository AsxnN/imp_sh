import { useEffect, useRef } from 'react'

/** Llama a `onEscape` al presionar Escape mientras `activo` sea verdadero. */
export function useEscape(onEscape: () => void, activo = true) {
  const ref = useRef(onEscape)
  useEffect(() => {
    ref.current = onEscape
  })
  useEffect(() => {
    if (!activo) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') ref.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activo])
}
