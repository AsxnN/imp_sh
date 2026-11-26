import { useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { esCodigoClr, leerCodigos, MAX_RANGO } from './codigos'

type Props = {
  id: string
  codigos: string[]
  onChange: (codigos: string[]) => void
}

/**
 * Cuadro para ingresar muchos códigos rápido: escanear uno tras otro (cada lectura termina en Enter),
 * pegar una lista de Excel o WhatsApp, escribir solo el número o un rango (100-150).
 */
export function CodigosInput({ id, codigos, onChange }: Props) {
  const [texto, setTexto] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)

  function agregar(entrada: string) {
    const { codigos: leidos, otros, errores } = leerCodigos(entrada)
    const actuales = new Set(codigos)
    const nuevos: string[] = []
    let repetidos = 0
    for (const c of leidos) {
      if (actuales.has(c)) repetidos++
      else {
        actuales.add(c)
        nuevos.push(c)
      }
    }
    if (nuevos.length > 0) onChange([...codigos, ...nuevos])
    const partes: string[] = []
    if (nuevos.length > 1) partes.push(`Se agregaron ${nuevos.length} códigos.`)
    if (repetidos > 0) partes.push(`${repetidos} ${repetidos === 1 ? 'ya estaba' : 'ya estaban'} en la lista.`)
    if (otros.length > 0) partes.push(`${otros.join(', ')} no tiene el formato CLR-000000; se agregó tal cual.`)
    partes.push(...errores)
    setAviso(partes.length > 0 ? partes.join(' ') : null)
    setTexto('')
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === 'Tab' || e.key === ',') {
      if (texto.trim()) {
        e.preventDefault()
        agregar(texto)
      } else if (e.key === 'Enter') {
        e.preventDefault()
      }
    } else if (e.key === 'Backspace' && !texto && codigos.length > 0) {
      onChange(codigos.slice(0, -1))
    }
  }

  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const pegado = e.clipboardData.getData('text')
    if (/[\s,;]/.test(pegado.trim())) {
      e.preventDefault()
      agregar(`${texto} ${pegado}`)
    }
  }

  const otros = codigos.filter((c) => !esCodigoClr(c)).length

  return (
    <div className="clr-codes">
      <div className="clr-codes-entry">
        <input
          id={id}
          type="text"
          className="mp-search clr-codes-input"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onBlur={() => texto.trim() && agregar(texto)}
          placeholder="Escanea la placa o escribe 123, 100-150"
          autoComplete="off"
          spellCheck={false}
          inputMode="text"
          aria-describedby={`${id}-help`}
        />
        <button type="button" className="button secondary" onClick={() => texto.trim() && agregar(texto)} disabled={!texto.trim()}>
          Agregar
        </button>
      </div>
      <p id={`${id}-help`} className="us-help">
        Con la pistola, escanea una placa tras otra. También puedes pegar una lista, escribir solo el número (123 queda
        CLR-000123) o un rango (100-150, hasta {MAX_RANGO}).
      </p>
      {aviso && (
        <p className="mi-alert is-warning clr-codes-aviso" role="status">
          {aviso}
        </p>
      )}

      <div className="clr-codes-head">
        <strong>
          {codigos.length} {codigos.length === 1 ? 'cooler' : 'coolers'}
        </strong>
        {otros > 0 && <span className="ct-warn">{otros} con otro formato</span>}
        {codigos.length > 0 && (
          <button type="button" className="btn-detail" onClick={() => onChange([])}>
            Quitar todos
          </button>
        )}
      </div>
      {codigos.length === 0 ? (
        <p className="clr-codes-empty">Aún no hay códigos en la lista.</p>
      ) : (
        <ul className="clr-chips" aria-label="Códigos agregados">
          {[...codigos].reverse().map((c) => (
            <li key={c} className={`clr-chip${esCodigoClr(c) ? '' : ' is-other'}`}>
              <span>{c}</span>
              <button
                type="button"
                className="clr-chip-x"
                onClick={() => onChange(codigos.filter((x) => x !== c))}
                aria-label={`Quitar ${c}`}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
