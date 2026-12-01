"use client"

import type { CSSProperties } from "react"
import { Icon } from "./Icons"

// Tarjeta de un evento en la lista del celular y en "Próximos llamados":
// orilla del color del tipo, hora, cliente, título y lugar.

export type AgendaEvent = {
  id: string
  title: string
  start: string
  end?: string | null
  allDay?: boolean
  stripColor?: string
  backgroundColor?: string
  /** Renglón gris de arriba: cliente, tipo de junta… */
  sup?: string
  lugar?: string
  enLinea?: boolean
  estatus?: string | null
}

export const ESTATUS_LOOK: Record<string, { texto: string; color: string; fondo: string }> = {
  confirmed: { texto: "Confirmado", color: "#1C7634", fondo: "#E1F5E6" },
  tentative: { texto: "Tentativo", color: "#A65800", fondo: "#FFF0DB" },
  cancelled: { texto: "Cancelado", color: "#D70015", fondo: "#FFE5E3" },
  wrap: { texto: "Wrap", color: "#6E6E73", fondo: "rgba(118,118,128,0.12)" },
}

export function diaLocal(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export function sumarDias(fecha: string, dias: number) {
  const d = new Date(`${fecha}T00:00:00`)
  d.setDate(d.getDate() + dias)
  return diaLocal(d)
}

// "Hoy jueves 26", "Mañana viernes 27", "Sábado 28 de noviembre"
export function etiquetaDia(fecha: string, hoy: string): { titulo: string; detalle: string } {
  const d = new Date(`${fecha}T00:00:00`)
  const semana = d.toLocaleDateString("es-MX", { weekday: "long" })
  if (fecha === hoy) return { titulo: "Hoy", detalle: `${semana} ${d.getDate()}` }
  if (fecha === sumarDias(hoy, 1)) return { titulo: "Mañana", detalle: `${semana} ${d.getDate()}` }
  return {
    titulo: `${semana.charAt(0).toUpperCase()}${semana.slice(1)} ${d.getDate()}`,
    detalle: `de ${d.toLocaleDateString("es-MX", { month: "long" })}`,
  }
}

export function AgendaDay({ fecha, hoy }: { fecha: string; hoy: string }) {
  const { titulo, detalle } = etiquetaDia(fecha, hoy)
  return (
    <p style={diaStyle}>
      <b style={{ fontWeight: 700, letterSpacing: "-0.01em" }}>{titulo}</b>
      <span style={{ fontSize: "0.88em", color: "#6E6E73" }}>{detalle}</span>
    </p>
  )
}

export function AgendaCard({ ev, onOpen, compact = false }: { ev: AgendaEvent; onOpen: () => void; compact?: boolean }) {
  const color = ev.stripColor || ev.backgroundColor || "#0071E3"
  const inicio = ev.allDay || String(ev.start).length < 16 ? "" : String(ev.start).slice(11, 16)
  const fin = ev.allDay || !ev.end || String(ev.end).length < 16 ? "" : String(ev.end).slice(11, 16)
  const look = ev.estatus ? ESTATUS_LOOK[ev.estatus] : undefined
  const cancelado = ev.estatus === "cancelled"
  const t = compact ? { hora: 15, fin: 12, sup: 12, titulo: 13.5 } : { hora: 17, fin: 13, sup: 13, titulo: 16 }

  return (
    <button type="button" onClick={onOpen} style={{ ...tarjetaStyle, gridTemplateColumns: `4px ${compact ? 46 : 56}px minmax(0, 1fr)` }}>
      <span
        aria-hidden
        style={{
          borderRadius: 2,
          background: ev.estatus === "tentative"
            ? `repeating-linear-gradient(180deg, ${color} 0 4px, transparent 4px 7px)`
            : color,
        }}
      />
      <span>
        {inicio ? (
          <>
            <b style={{ display: "block", fontSize: t.hora, fontWeight: 600, letterSpacing: "-0.01em" }}>{inicio}</b>
            {fin && <span style={{ fontSize: t.fin, color: "#6E6E73" }}>{fin}</span>}
          </>
        ) : (
          <span style={{ fontSize: t.fin, color: "#6E6E73", lineHeight: 1.2 }}>Todo el día</span>
        )}
      </span>
      <span style={{ display: "block", minWidth: 0 }}>
        {(ev.sup || look) && (
          <span style={{ ...supStyle, fontSize: t.sup }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{ev.sup}</span>
            {look && (
              <span className="in-tag" style={{ marginLeft: "auto", height: 20, fontSize: 11, color: look.color, background: look.fondo }}>
                {look.texto}
              </span>
            )}
          </span>
        )}
        <span style={{ ...tituloStyle, fontSize: t.titulo, textDecoration: cancelado ? "line-through" : undefined }}>{ev.title}</span>
        {ev.lugar && (
          <span style={{ ...lugarStyle, fontSize: t.sup }}>
            <Icon name={ev.enLinea ? "video" : "pin"} size={13} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{ev.lugar}</span>
          </span>
        )}
      </span>
    </button>
  )
}

const diaStyle: CSSProperties = {
  display: "flex",
  alignItems: "baseline",
  gap: 7,
  margin: "18px 4px 8px",
  fontSize: 17,
  color: "#1D1D1F",
}

const tarjetaStyle: CSSProperties = {
  display: "grid",
  gap: "0 12px",
  width: "100%",
  padding: "12px 14px 12px 12px",
  marginBottom: 8,
  border: "none",
  borderRadius: 16,
  background: "#F5F5F7",
  color: "#1D1D1F",
  font: "inherit",
  textAlign: "left",
  fontVariantNumeric: "tabular-nums",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
}

const supStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  minWidth: 0,
  color: "#6E6E73",
}

const tituloStyle: CSSProperties = {
  display: "block",
  marginTop: 1,
  fontWeight: 600,
  letterSpacing: "-0.01em",
  lineHeight: 1.25,
}

const lugarStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 4,
  marginTop: 3,
  color: "#6E6E73",
  whiteSpace: "nowrap",
  overflow: "hidden",
}
