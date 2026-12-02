"use client"

import { useEffect } from "react"

// Título de la ventana y de la pestaña del Escritorio. Cada pantalla pone el
// nombre de lo que muestra (el proyecto, el proveedor, la carpeta) y el
// Escritorio lo lee de la página para nombrar su pestaña.

export const TITULO_APP = "Llamados Retro"
const SUFIJO = " · Retro"

export function useTitulo(nombre: string | null | undefined) {
  useEffect(() => {
    const limpio = (nombre || "").trim()
    if (!limpio) return
    document.title = `${limpio}${SUFIJO}`
    return () => { document.title = TITULO_APP }
  }, [nombre])
}

/** El nombre que puso la página, sin el sufijo de la app; "" si no puso ninguno. */
export function nombreDeTitulo(titulo: string): string {
  const t = titulo.trim()
  if (!t || t === TITULO_APP) return ""
  return t.endsWith(SUFIJO) ? t.slice(0, -SUFIJO.length) : t
}
