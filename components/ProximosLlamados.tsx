"use client"

import { AgendaCard, AgendaDay, diaLocal, sumarDias, type AgendaEvent } from "./AgendaCard"

// Columna "Próximos llamados" junto al calendario (solo escritorio): los
// siguientes llamados, agrupados por día. Se abre con el botón de la barra.

const DIAS_VENTANA = 21
const MAX_LLAMADOS = 8

export function ProximosLlamados({
  events,
  onOpen,
  onClose,
}: {
  /** Solo llamados */
  events: AgendaEvent[]
  onOpen: (id: string) => void
  onClose: () => void
}) {
  const hoy = diaLocal(new Date())
  const limite = sumarDias(hoy, DIAS_VENTANA)
  const proximos = events
    .filter((ev) => {
      const fecha = String(ev.start).slice(0, 10)
      return ev.estatus !== "cancelled" && fecha >= hoy && fecha <= limite
    })
    .sort((a, b) => String(a.start).localeCompare(String(b.start)))
    .slice(0, MAX_LLAMADOS)

  const porDia: { fecha: string; items: AgendaEvent[] }[] = []
  for (const ev of proximos) {
    const fecha = String(ev.start).slice(0, 10)
    const ultimo = porDia[porDia.length - 1]
    if (ultimo && ultimo.fecha === fecha) ultimo.items.push(ev)
    else porDia.push({ fecha, items: [ev] })
  }

  return (
    <aside
      aria-label="Próximos llamados"
      style={{ width: 300, flexShrink: 0, padding: "0 20px 20px 16px", borderLeft: "1px solid rgba(0,0,0,0.055)" }}
    >
      <div style={{ display: "flex", alignItems: "center", height: 28 }}>
        <h2 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>Próximos llamados</h2>
        <button type="button" onClick={onClose} className="mac-cap mac-cap-round" aria-label="Ocultar próximos llamados" style={{ marginLeft: "auto" }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path d="M7 7l10 10M17 7 7 17" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {porDia.length === 0 && (
        <p style={{ margin: "12px 4px 0", fontSize: 13, color: "#86868B" }}>No hay llamados en las próximas tres semanas.</p>
      )}

      {porDia.map(({ fecha, items }) => (
        <section key={fecha} style={{ fontSize: 13 }}>
          <AgendaDay fecha={fecha} hoy={hoy} />
          {items.map((ev) => (
            <AgendaCard key={ev.id} ev={ev} onOpen={() => onOpen(ev.id)} compact />
          ))}
        </section>
      ))}
    </aside>
  )
}
