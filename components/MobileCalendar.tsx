"use client"

import { useMemo, useRef, useState, type CSSProperties, type TouchEvent } from "react"
import Image from "next/image"
import { AgendaCard, AgendaDay, diaLocal, sumarDias, type AgendaEvent } from "./AgendaCard"
import { Icon } from "./Icons"

// Calendario del celular: mes en grande, tira de la semana con puntos de color
// y debajo la agenda desde el día elegido. Se desliza de lado para cambiar de
// semana; picando el mes se despliega el mes completo.

const DIAS = ["D", "L", "M", "M", "J", "V", "S"]
const DIAS_AGENDA = 30
const MAX_EVENTOS = 40

export function MobileCalendar({
  events,
  selected,
  onSelect,
  onOpen,
  onNew,
  onSearch,
  filtered,
}: {
  events: AgendaEvent[]
  selected: string
  onSelect: (dia: string) => void
  onOpen: (id: string) => void
  /** Sin permiso para crear no se muestra el "+" */
  onNew?: () => void
  onSearch: () => void
  /** Hay filtros activos: se marca el botón de buscar */
  filtered: boolean
}) {
  const [mesAbierto, setMesAbierto] = useState(false)
  const hoy = diaLocal(new Date())
  const base = new Date(`${selected}T00:00:00`)

  // Días con eventos: se calcula una vez y lo usan los puntos y la agenda
  const porDia = useMemo(() => {
    const mapa = new Map<string, AgendaEvent[]>()
    const agregar = (dia: string, ev: AgendaEvent) => {
      const lista = mapa.get(dia)
      if (lista) lista.push(ev)
      else mapa.set(dia, [ev])
    }
    for (const ev of events) {
      const ini = String(ev.start).slice(0, 10)
      if (!ev.end) { agregar(ini, ev); continue }
      // En los de día completo el final es exclusivo (como en FullCalendar)
      const finCrudo = String(ev.end).slice(0, 10)
      const fin = ev.allDay ? sumarDias(finCrudo, -1) : finCrudo
      let dia = ini
      for (let i = 0; i < 62 && dia <= fin; i++) {
        agregar(dia, ev)
        dia = sumarDias(dia, 1)
      }
      if (fin < ini) agregar(ini, ev)
    }
    for (const lista of mapa.values()) {
      lista.sort((a, b) => {
        if (!!a.allDay !== !!b.allDay) return a.allDay ? -1 : 1
        return String(a.start).localeCompare(String(b.start))
      })
    }
    return mapa
  }, [events])

  const semana = useMemo(() => {
    const domingo = sumarDias(selected, -new Date(`${selected}T00:00:00`).getDay())
    return Array.from({ length: 7 }, (_, i) => sumarDias(domingo, i))
  }, [selected])

  const semanasDelMes = useMemo(() => {
    const d = new Date(`${selected}T00:00:00`)
    const primero = new Date(d.getFullYear(), d.getMonth(), 1)
    const ultimo = new Date(d.getFullYear(), d.getMonth() + 1, 0)
    const inicio = sumarDias(diaLocal(primero), -primero.getDay())
    const total = Math.ceil((primero.getDay() + ultimo.getDate()) / 7)
    return Array.from({ length: total }, (_, w) => Array.from({ length: 7 }, (_, i) => sumarDias(inicio, w * 7 + i)))
  }, [selected])

  // Agenda: el día elegido siempre, y después los días que tengan algo. Lo que
  // dura varios días solo se repite en el día elegido.
  const agenda = useMemo(() => {
    const dias: { fecha: string; items: AgendaEvent[] }[] = [{ fecha: selected, items: porDia.get(selected) || [] }]
    let total = dias[0].items.length
    for (let i = 1; i <= DIAS_AGENDA && total < MAX_EVENTOS; i++) {
      const fecha = sumarDias(selected, i)
      const items = (porDia.get(fecha) || []).filter((ev) => String(ev.start).slice(0, 10) === fecha)
      if (items.length) { dias.push({ fecha, items }); total += items.length }
    }
    return dias
  }, [porDia, selected])

  function mover(dir: 1 | -1) {
    if (!mesAbierto) { onSelect(sumarDias(selected, dir * 7)); return }
    const destino = new Date(base.getFullYear(), base.getMonth() + dir, 1)
    const ultimoDia = new Date(destino.getFullYear(), destino.getMonth() + 1, 0).getDate()
    destino.setDate(Math.min(base.getDate(), ultimoDia))
    onSelect(diaLocal(destino))
  }

  const toque = useRef<{ x: number; y: number } | null>(null)
  function onTouchStart(e: TouchEvent) {
    toque.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }
  function onTouchEnd(e: TouchEvent) {
    if (!toque.current) return
    const dx = e.changedTouches[0].clientX - toque.current.x
    const dy = e.changedTouches[0].clientY - toque.current.y
    toque.current = null
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) mover(dx < 0 ? 1 : -1)
  }

  const mes = base.toLocaleDateString("es-MX", { month: "long" })

  function celda(dia: string) {
    const d = new Date(`${dia}T00:00:00`)
    const esHoy = dia === hoy
    const elegido = dia === selected
    const fuera = mesAbierto && d.getMonth() !== base.getMonth()
    const colores = [...new Set((porDia.get(dia) || []).map((ev) => ev.stripColor || "#0071E3"))].slice(0, 3)
    return (
      <button
        key={dia}
        type="button"
        onClick={() => onSelect(dia)}
        aria-label={d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" })}
        aria-pressed={elegido}
        style={celdaStyle}
      >
        <strong
          style={{
            ...numeroStyle,
            ...(fuera ? { color: "#A1A1A6" } : {}),
            ...(elegido && !esHoy ? { background: "#1D1D1F", color: "#FFFFFF", fontWeight: 600 } : {}),
            ...(esHoy ? { background: "#FF3B30", color: "#FFFFFF", fontWeight: 700 } : {}),
            ...(esHoy && !elegido ? { background: "transparent", color: "#FF3B30" } : {}),
          }}
        >
          {d.getDate()}
        </strong>
        <span style={puntosStyle}>
          {colores.map((c) => <i key={c} style={{ width: 5, height: 5, borderRadius: "50%", background: c }} />)}
        </span>
      </button>
    )
  }

  return (
    <div>
      <div style={navStyle}>
        <Image src="/logo-retro.png" alt="Retro" width={47} height={22} style={{ objectFit: "contain", filter: "brightness(0)" }} priority />
        <div style={{ flex: 1 }} />
        <button type="button" onClick={onSearch} aria-label="Buscar y filtrar" style={{ ...vidrioStyle, ...(filtered ? { color: "#0071E3" } : {}) }}>
          <Icon name="search" size={19} stroke={1.8} />
          {filtered && <span aria-hidden style={filtroActivoStyle} />}
        </button>
        {onNew && (
          <button type="button" onClick={onNew} aria-label="Nuevo evento" style={{ ...vidrioStyle, background: "#0071E3", color: "#FFFFFF", boxShadow: "0 4px 14px rgba(0,113,227,0.3)" }}>
            <Icon name="plus" size={19} stroke={2.1} />
          </button>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "flex-end", padding: "10px 20px 0" }}>
        <button type="button" onClick={() => setMesAbierto((v) => !v)} aria-expanded={mesAbierto} style={mesBotonStyle}>
          <h1 style={mesStyle}>
            {mes.charAt(0).toUpperCase() + mes.slice(1)} <span style={{ fontWeight: 400, color: "#6E6E73" }}>{base.getFullYear()}</span>
          </h1>
          <span aria-hidden style={{ color: "#A1A1A6", display: "inline-flex", transform: mesAbierto ? "rotate(180deg)" : "none", transition: "transform 0.2s ease" }}>
            <Icon name="down" size={18} stroke={2} />
          </span>
        </button>
        {selected !== hoy && (
          <button type="button" onClick={() => onSelect(hoy)} style={hoyStyle}>Hoy</button>
        )}
      </div>

      <div style={semanaStyle} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div style={filaStyle}>
          {DIAS.map((d, i) => <span key={i} style={diaLetraStyle}>{d}</span>)}
        </div>
        {(mesAbierto ? semanasDelMes : [semana]).map((sem) => (
          <div key={sem[0]} style={filaStyle}>{sem.map(celda)}</div>
        ))}
      </div>

      <div style={{ padding: "4px 16px 0" }}>
        {agenda.map(({ fecha, items }) => (
          <section key={fecha}>
            <AgendaDay fecha={fecha} hoy={hoy} />
            {items.length === 0 ? (
              <p style={{ margin: "0 4px 8px", fontSize: 15, color: "#86868B" }}>Sin eventos este día.</p>
            ) : (
              items.map((ev) => <AgendaCard key={ev.id} ev={ev} onOpen={() => onOpen(ev.id)} />)
            )}
          </section>
        ))}
      </div>
    </div>
  )
}

const navStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "6px 16px 0",
}

const vidrioStyle: CSSProperties = {
  position: "relative",
  width: 38,
  height: 38,
  borderRadius: 19,
  border: "none",
  display: "grid",
  placeItems: "center",
  background: "rgba(255,255,255,0.75)",
  color: "#1D1D1F",
  boxShadow: "0 0 0 0.5px rgba(0,0,0,0.1), 0 4px 14px rgba(0,0,0,0.08)",
  cursor: "pointer",
}

const filtroActivoStyle: CSSProperties = {
  position: "absolute",
  top: 1,
  right: 1,
  width: 9,
  height: 9,
  borderRadius: "50%",
  background: "#0071E3",
  boxShadow: "0 0 0 2px #FFFFFF",
}

const mesBotonStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 8,
  padding: 0,
  border: "none",
  background: "none",
  color: "#1D1D1F",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
}

const mesStyle: CSSProperties = {
  margin: 0,
  fontSize: 34,
  letterSpacing: "-0.025em",
  lineHeight: 1.1,
}

const hoyStyle: CSSProperties = {
  marginLeft: "auto",
  marginBottom: 4,
  padding: 0,
  border: "none",
  background: "none",
  color: "#FF3B30",
  fontSize: 17,
  fontWeight: 500,
  cursor: "pointer",
}

const semanaStyle: CSSProperties = {
  position: "sticky",
  top: 0,
  zIndex: 5,
  padding: "14px 10px 10px",
  borderBottom: "1px solid rgba(0,0,0,0.055)",
  background: "rgba(255,255,255,0.94)",
  touchAction: "pan-y",
}

const filaStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(7, 1fr)",
  textAlign: "center",
}

const diaLetraStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 500,
  color: "#6E6E73",
}

const celdaStyle: CSSProperties = {
  padding: "4px 0 0",
  border: "none",
  background: "none",
  color: "#1D1D1F",
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
}

const numeroStyle: CSSProperties = {
  display: "grid",
  placeItems: "center",
  width: 34,
  height: 34,
  margin: "0 auto",
  borderRadius: 17,
  fontSize: 17,
  fontWeight: 500,
}

const puntosStyle: CSSProperties = {
  display: "flex",
  justifyContent: "center",
  gap: 3,
  height: 5,
  marginTop: 4,
}
