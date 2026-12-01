"use client"

import { useState, type ReactNode } from "react"
import { Icon } from "./Icons"
import {
  CloseIcon,
  SideDrawer,
  drawerBarStyle,
  drawerBodyStyle,
  drawerDateStyle,
  drawerTitleStyle,
} from "./SideDrawer"

// Panel de detalle de cualquier evento del calendario (llamado, junta, ensayo,
// vacaciones…): misma barra, mismas etiquetas, mismo título. Cada tipo pone su
// color y su contenido.

export type TipoLook = { label: string; color: string; fondo: string; tinta: string }

type MenuItem = { label: string; onClick: () => void; danger?: boolean }

export function EventDrawer({
  onClose,
  label,
  tipo,
  tags,
  overline,
  title,
  date,
  actions,
  onEdit,
  menu = [],
  children,
}: {
  onClose: () => void
  label: string
  tipo: TipoLook
  tags?: ReactNode
  overline?: string
  title: string
  date?: string
  /** Cápsulas antes de "Editar" */
  actions?: ReactNode
  onEdit?: () => void
  /** Lo que va en el botón "···" */
  menu?: MenuItem[]
  children?: ReactNode
}) {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <SideDrawer onClose={onClose} label={label}>
      <div style={{ ...drawerBarStyle, position: "relative", zIndex: 2 }}>
        <button type="button" onClick={onClose} className="mac-cap mac-cap-round" aria-label="Cerrar">
          <CloseIcon />
        </button>
        <div style={{ flex: 1 }} />
        {actions}
        {onEdit && (
          <button type="button" onClick={onEdit} className="mac-cap mac-cap-blue">Editar</button>
        )}
        {menu.length > 0 && (
          <div style={{ position: "relative" }}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="mac-cap mac-cap-round"
              aria-label="Más opciones"
              aria-expanded={menuOpen}
            >
              <Icon name="more" size={15} />
            </button>
            {menuOpen && (
              <>
                <div style={{ position: "fixed", inset: 0 }} onClick={() => setMenuOpen(false)} />
                <div className="mac-menu" style={{ minWidth: 180 }}>
                  {menu.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => { setMenuOpen(false); item.onClick() }}
                      style={item.danger ? { color: "#D70015" } : undefined}
                    >
                      {item.danger && <Icon name="trash" size={15} />}
                      {item.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <div style={drawerBodyStyle}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <span className="in-tag" style={{ background: tipo.fondo, color: tipo.tinta }}>
            <i style={{ background: tipo.color }} />
            {tipo.label}
          </span>
          {tags}
        </div>
        {overline && <p style={{ margin: "14px 0 0", color: "#6E6E73", fontWeight: 500 }}>{overline}</p>}
        <h2 style={{ ...drawerTitleStyle, marginTop: overline ? 2 : 14 }}>{title}</h2>
        {date && <p style={drawerDateStyle}>{date}</p>}
        {children}
      </div>
    </SideDrawer>
  )
}

// La hora que manda, en grande y en el color del tipo; a la derecha hasta dos más
export function HeroTimes({
  label,
  value,
  color,
  rows = [],
}: {
  label: string
  value: string
  color: string
  rows?: { label: string; value: string }[]
}) {
  return (
    <div className="in-hero">
      <div className="main-t">
        <div className="lab">{label}</div>
        <div className="big" style={{ color, fontSize: value.length > 5 ? 28 : undefined }}>{value}</div>
      </div>
      {rows.slice(0, 2).map((row) => (
        <div key={row.label} className="row">
          <span className="lab">{row.label}</span>
          <b>{row.value}</b>
        </div>
      ))}
    </div>
  )
}

// Lista de personas: muestra las primeras y deja ver el resto
export function PeopleList({
  people,
  visible = 4,
}: {
  people: { id: string; name: string; detail?: string; initials?: string; icon?: ReactNode }[]
  visible?: number
}) {
  const [todas, setTodas] = useState(false)
  // Con una sola escondida no vale la pena el botón
  const corta = !todas && people.length > visible + 1
  const lista = corta ? people.slice(0, visible) : people
  return (
    <ul className="in-list">
      {lista.map((p) => (
        <li key={p.id}>
          <span className="in-mono">{p.icon ?? p.initials}</span>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: "block", fontWeight: 500, lineHeight: 1.25, overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</span>
            {p.detail && <span style={{ display: "block", color: "#6E6E73", fontSize: 12 }}>{p.detail}</span>}
          </span>
        </li>
      ))}
      {corta && (
        <li style={{ padding: 0 }}>
          <button
            type="button"
            onClick={() => setTodas(true)}
            style={{ width: "100%", padding: "9px 14px", border: "none", background: "none", color: "#0071E3", fontSize: 13, textAlign: "left", cursor: "pointer" }}
          >
            Ver a las {people.length} personas
          </button>
        </li>
      )}
    </ul>
  )
}
