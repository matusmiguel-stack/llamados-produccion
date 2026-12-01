"use client"

import { useEffect, type CSSProperties, type ReactNode } from "react"
import { createPortal } from "react-dom"

// Panel de detalle que flota a la derecha (como el inspector de las apps de
// Mac) sin perder el calendario de vista. Se cierra con Esc o picando fuera.
// En teléfono es una hoja que sube desde abajo. Estilos: .drawer-* en globals.css.

export function SideDrawer({
  onClose,
  label,
  width = 440,
  children,
}: {
  onClose: () => void
  label: string
  width?: number
  children: ReactNode
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  // Portal al body: así el velo cubre también la barra lateral, aunque el
  // panel se declare dentro de un contenedor con su propia capa.
  if (typeof document === "undefined") return null
  return createPortal(
    <div className="drawer-overlay" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="drawer-panel"
        style={{ width: `min(${width}px, 100vw)` }}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </aside>
    </div>,
    document.body,
  )
}

// ── Piezas comunes del panel ────────────────────────────────────────────────

export const drawerBarStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  padding: "12px 14px",
  flexShrink: 0,
}

export const drawerBodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  padding: "6px 24px 24px",
}

export const drawerTitleStyle: CSSProperties = {
  margin: "2px 0 0",
  fontSize: 22,
  fontWeight: 700,
  letterSpacing: "-0.02em",
  lineHeight: 1.15,
}

export const drawerDateStyle: CSSProperties = {
  margin: "5px 0 0",
  color: "#6E6E73",
}

export function DrawerSection({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section style={{ marginTop: 22 }}>
      <h3 style={{ margin: "0 0 8px", fontSize: 13, fontWeight: 600, display: "flex", alignItems: "baseline", gap: 6 }}>
        {title}
        {hint && <span style={{ color: "#A1A1A6", fontWeight: 400 }}>{hint}</span>}
      </h3>
      {children}
    </section>
  )
}

export function DrawerEmpty({ children }: { children: ReactNode }) {
  return <p style={{ margin: 0, color: "#86868B" }}>{children}</p>
}

export function CloseIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M7 7l10 10M17 7 7 17" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}

// Mapa de la locación. Es el mapa incrustado de Google (no necesita llave); no
// recibe clics: para moverlo está "Abrir en Maps".
export function LocationMap({ query }: { query: string }) {
  return (
    <div style={{ height: 124, overflow: "hidden", background: "#EFEDE6" }}>
      <iframe
        title="Mapa de la locación"
        src={`https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=15&hl=es&iwloc=&output=embed`}
        loading="lazy"
        tabIndex={-1}
        style={{ display: "block", width: "100%", height: 124, border: 0, pointerEvents: "none" }}
      />
    </div>
  )
}
