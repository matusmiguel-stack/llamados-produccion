"use client"

import { useMemo, useState } from "react"
import { Icon } from "./Icons"

export type CalendarSearchItem = {
  id: string
  title: string
  subtitle?: string
  date: string // YYYY-MM-DD
}

const normalizar = (s: string) =>
  (s || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")

function formatearFecha(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`)
  if (Number.isNaN(d.getTime())) return dateStr
  return d.toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
}

// Buscador genérico para los calendarios (producción, postproducción, diseño):
// recibe la lista completa de eventos ya aplanados y, al elegir uno, avisa la
// fecha para que la página lo lleve ahí. No filtra por lo que esté visible en
// pantalla — busca en todo, sea cual sea el mes o los filtros activos.
export function CalendarSearch({
  items,
  onSelect,
  placeholder = "Buscar",
  large = false,
}: {
  items: CalendarSearchItem[]
  onSelect: (item: CalendarSearchItem) => void
  placeholder?: string
  /** Campo alto y de ancho completo, para la hoja del celular */
  large?: boolean
}) {
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)

  const results = useMemo(() => {
    const q = normalizar(query)
    if (!q) return []
    return items
      .filter((it) => normalizar(it.title).includes(q) || normalizar(it.subtitle || "").includes(q))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 30)
  }, [items, query])

  return (
    <div className="mac-search" style={large ? { width: "100%", height: 42 } : undefined}>
      <Icon name="search" size={14} />
      <input
        type="text"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder}
        aria-label="Buscar en el calendario"
        style={large ? { height: 42, fontSize: 16 } : undefined}
      />
      {open && query.trim() && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            right: 0,
            width: large ? "100%" : 300,
            zIndex: 60,
            maxHeight: 340,
            overflowY: "auto",
            padding: 5,
            background: "#FFFFFF",
            borderRadius: 12,
            boxShadow: "0 0 0 0.5px rgba(0,0,0,0.12), 0 12px 40px rgba(0,0,0,0.16)",
          }}
        >
          {results.length === 0 ? (
            <div style={{ padding: "10px 12px", color: "#86868B", fontSize: 12 }}>Sin resultados</div>
          ) : (
            results.map((it) => (
              <button
                key={it.id}
                // onMouseDown antes que el blur del input, si no el dropdown se
                // cierra antes de que el click llegue a registrarse
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { onSelect(it); setQuery(""); setOpen(false) }}
                style={{
                  display: "block",
                  width: "100%",
                  textAlign: "left",
                  padding: "8px 12px",
                  background: "transparent",
                  border: "none",
                  borderRadius: 7,
                  cursor: "pointer",
                }}
              >
                <div style={{ color: "#1D1D1F", fontSize: 13, fontWeight: 600 }}>{it.title}</div>
                <div style={{ color: "#6E6E73", fontSize: 11, marginTop: 2 }}>
                  {formatearFecha(it.date)}
                  {it.subtitle ? `, ${it.subtitle}` : ""}
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
