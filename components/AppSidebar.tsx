"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import Link from "next/link"
import Image from "next/image"
import { usePathname } from "next/navigation"
import { GlobalSearch } from "./GlobalSearch"
import { Icon, type IconName } from "./Icons"
import { supabase } from "../lib/supabase"
import { esAprobadorVacaciones } from "../lib/vacaciones"

function getLocalToday() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

type AppSidebarProps = {
  profile: any
  user: any
  isAdmin: boolean
  isMobile: boolean
  menuOpen: boolean
  onMenuToggle: () => void
  onMenuClose: () => void
  onLogout: () => void
  /**
   * Escritorio (pestañas): en vez de cambiar de página, el menú lleva la
   * pestaña activa a la sección. `rutaActiva` es la ruta de esa pestaña.
   */
  navegar?: (href: string) => void
  rutaActiva?: string
}

type NavIconType = "calendar" | "dashboard" | "inventory" | "quotes" | "projects" | "suppliers" | "ingresos" | "finanzas" | "flujo" | "employees" | "users" | "postpro" | "diseno" | "tasks" | "workspace" | "referencias" | "history" | "vacaciones"

const ROLE_LABELS: Record<string, string> = {
  admin:     "Admin",
  editor:    "Editor",
  productor: "Editor Post",
  viewer:    "Viewer",
}
const roleLabel = (r: string) => ROLE_LABELS[r] ?? r

// roles: null/undefined = visible para todos; array = visible solo para esos roles
// aprobadorVacaciones: se muestra solo a quienes resuelven solicitudes (por correo)
// group: sección del menú lateral (sin grupo = arriba, antes de las secciones)
export const navItems: { href: string; label: string; icon: NavIconType; roles?: string[]; aprobadorVacaciones?: boolean; group?: string }[] = [
  { href: "/",            label: "Calendario",   icon: "calendar"   },
  { href: "/workspace",   label: "Escritorio",   icon: "workspace"  },
  { href: "/tasks",       label: "Mis tareas",   icon: "tasks" },
  { href: "/proyectos",   label: "Proyectos",    icon: "projects",   group: "Producción", roles: ["admin", "editor", "editor_premium", "productor", "finanzas"] },
  { href: "/postproduccion", label: "Post producción", icon: "postpro", group: "Producción", roles: ["admin", "editor", "editor_premium", "productor", "viewer"] },
  { href: "/diseno",      label: "Diseño",       icon: "diseno",     group: "Producción", roles: ["admin", "editor", "editor_premium", "productor", "viewer"] },
  { href: "/resources",   label: "Inventario",   icon: "inventory",  group: "Producción", roles: ["admin", "editor", "editor_premium", "viewer"] },
  { href: "/referencias", label: "Referencias",  icon: "referencias", group: "Producción" },
  { href: "/cotizaciones",label: "Cotizaciones", icon: "quotes",     group: "Comercial", roles: ["admin", "editor", "editor_premium"] },
  { href: "/proveedores", label: "Proveedores",  icon: "suppliers",  group: "Comercial", roles: ["admin", "editor", "editor_premium", "finanzas"] },
  { href: "/ingresos",    label: "Ingresos",     icon: "ingresos",   group: "Finanzas", roles: ["admin", "finanzas"] },
  { href: "/finanzas",    label: "Finanzas",     icon: "finanzas",   group: "Finanzas", roles: ["admin", "finanzas"] },
  { href: "/flujo",       label: "Flujo de caja", icon: "flujo",     group: "Finanzas", roles: ["admin", "finanzas"] },
  { href: "/dashboard",   label: "Dashboard crew", icon: "dashboard", group: "Equipo", roles: ["admin", "editor", "editor_premium", "productor", "viewer", "finanzas"] },
  { href: "/empleados",   label: "Empleados",    icon: "employees",  group: "Equipo", roles: ["admin", "editor_premium"] },
  { href: "/solicitudes-vacaciones", label: "Vacaciones", icon: "vacaciones", group: "Equipo", aprobadorVacaciones: true },
  { href: "/users",       label: "Usuarios",     icon: "users",      group: "Equipo", roles: ["admin", "editor_premium"] },
  { href: "/actividad",   label: "Historial",    icon: "history",    group: "Equipo", roles: ["admin"] },
]

// Pestañas fijas del celular; lo demás vive en "Más"
const TAB_HREFS = ["/", "/proyectos", "/tasks", "/workspace"]
const TAB_LABELS: Record<string, string> = {
  "/tasks": "Tareas",
  "/postproduccion": "Post",
}

export function AppSidebar({
  profile,
  user,
  isAdmin,
  isMobile,
  menuOpen,
  onMenuToggle,
  onMenuClose,
  onLogout,
  navegar,
  rutaActiva,
}: AppSidebarProps) {
  const rutaPagina = usePathname()
  const pathname = rutaActiva ?? rutaPagina
  const enEscritorio = !!navegar
  // Dentro del Escritorio (pestañas) cada vista se carga en un iframe; ahí el
  // sidebar se oculta para que el contenido ocupe todo el ancho (el Escritorio
  // ya provee su propia navegación).
  const [embedded, setEmbedded] = useState(false)
  useEffect(() => {
    try { setEmbedded(window.self !== window.top) } catch { setEmbedded(true) }
  }, [])

  // Tareas vencidas del usuario (propias + compartidas, vía RLS) → alarma roja
  // junto a "Mis Tareas". Se recalcula al montar y al cambiar de ruta.
  const [overdueTasks, setOverdueTasks] = useState(0)
  useEffect(() => {
    let cancel = false
    ;(async () => {
      const today = getLocalToday()
      const { data } = await supabase
        .from("user_tasks")
        .select("due_date, due_time, completed")
        .eq("completed", false)
        .lte("due_date", today)
      if (cancel) return
      const now = new Date()
      const count = (data || []).filter((t: any) => {
        if (t.due_date < today) return true
        if (t.due_date === today && t.due_time) {
          const [h, m] = String(t.due_time).split(":").map(Number)
          return now.getHours() > h || (now.getHours() === h && now.getMinutes() >= m)
        }
        return false
      }).length
      setOverdueTasks(count)
    })()
    return () => { cancel = true }
  }, [pathname])

  // Solicitudes de vacaciones sin resolver → alarma junto al módulo.
  // Solo los aprobadores reciben filas por RLS, así que el conteo sale 0 al resto.
  const [pendingVacaciones, setPendingVacaciones] = useState(0)
  useEffect(() => {
    let cancel = false
    ;(async () => {
      if (!esAprobadorVacaciones(profile?.email || user?.email)) return
      const { count } = await supabase
        .from("vacation_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "pendiente")
      if (!cancel) setPendingVacaciones(count || 0)
    })()
    return () => { cancel = true }
  }, [pathname, profile?.email, user?.email])

  const email = profile?.email || user?.email || "..."
  const displayName = profile?.full_name || email.split("@")[0] || "Usuario"
  const role = profile?.role || "viewer"
  const initials = displayName
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p: string) => p.charAt(0).toUpperCase())
    .join("")
  const mustChangePassword = !!profile?.must_change_password
  const puedeAprobarVacaciones = esAprobadorVacaciones(email)
  const visibleNavItems = mustChangePassword
    ? []
    : navItems.filter((item) => {
        if (enEscritorio && item.href === "/workspace") return false
        if (item.aprobadorVacaciones) return puedeAprobarVacaciones
        return !item.roles || item.roles.includes(role)
      })

  const navGroups: { group?: string; items: typeof visibleNavItems }[] = []
  for (const item of visibleNavItems) {
    const last = navGroups[navGroups.length - 1]
    if (last && last.group === item.group) last.items.push(item)
    else navGroups.push({ group: item.group, items: [item] })
  }

  function isActive(href: string) {
    if (href === "/") return pathname === "/"
    return pathname.startsWith(href)
  }

  if (embedded) return null

  // En el Escritorio los vínculos no cambian de página: mueven la pestaña activa
  const ir = (href: string, onGo?: () => void) => (e: React.MouseEvent) => {
    if (navegar) { e.preventDefault(); navegar(href) }
    onGo?.()
  }

  // Para salir del Escritorio a la vista de una sola página
  const vistaNormal = (onGo?: () => void) => enEscritorio && (
    <Link href="/" onClick={onGo} className="side-item" style={{ flexShrink: 0 }}>
      <Icon name="left" size={17} />
      <span>Vista normal, sin pestañas</span>
    </Link>
  )

  function navLink(item: (typeof visibleNavItems)[number], onGo?: () => void) {
    const count =
      item.href === "/tasks" ? overdueTasks :
      item.href === "/solicitudes-vacaciones" ? pendingVacaciones : 0
    const countTitle =
      item.href === "/tasks"
        ? `${count} tarea${count !== 1 ? "s" : ""} vencida${count !== 1 ? "s" : ""}`
        : `${count} solicitud${count !== 1 ? "es" : ""} de vacaciones sin responder`
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={ir(item.href, onGo)}
        aria-current={isActive(item.href) ? "page" : undefined}
        className="side-item"
      >
        <NavIcon type={item.icon} />
        <span>{item.label}</span>
        {count > 0 && (
          <span
            style={item.href === "/tasks" ? badgeRojoStyle : conteoStyle}
            title={countTitle}
            aria-label={countTitle}
          >
            {count}
          </span>
        )}
      </Link>
    )
  }

  const perfil = (
    <div style={footerStyle}>
      <Link href="/perfil" onClick={ir("/perfil", () => isMobile && onMenuClose())} aria-label="Mi perfil" style={profileLinkStyle}>
        <span className="in-mono">{initials}</span>
        <span style={{ minWidth: 0 }}>
          <span style={profileNameStyle}>{displayName}</span>
          <span style={profileRoleStyle}>{roleLabel(role)}</span>
        </span>
      </Link>
      <button onClick={onLogout} style={logoutButtonStyle} aria-label="Cerrar sesión" title="Cerrar sesión">
        <Icon name="out" />
      </button>
    </div>
  )

  // ── Celular: barra de pestañas abajo; "Más" abre el resto del menú ──
  if (isMobile) {
    if (mustChangePassword) return null
    const tabs = TAB_HREFS
      .map((href) => visibleNavItems.find((item) => item.href === href))
      .filter((item): item is (typeof visibleNavItems)[number] => !!item)
    // Quien no ve Proyectos (viewer) tiene Post producción en ese lugar
    if (!tabs.some((t) => t.href === "/proyectos")) {
      const alterna = visibleNavItems.find((item) => item.href === "/postproduccion")
      if (alterna) tabs.splice(1, 0, alterna)
    }
    const enTabs = tabs.some((t) => isActive(t.href))

    return (
      <>
        <nav className="tabbar" aria-label="Secciones">
          {tabs.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={ir(item.href, onMenuClose)}
              aria-current={isActive(item.href) ? "page" : undefined}
            >
              <NavIcon type={item.icon} size={23} />
              {TAB_LABELS[item.href] ?? item.label}
              {item.href === "/tasks" && overdueTasks > 0 && <span style={tabBadgeStyle}>{overdueTasks}</span>}
            </Link>
          ))}
          <button
            type="button"
            onClick={onMenuToggle}
            aria-expanded={menuOpen}
            data-on={menuOpen || !enTabs}
            aria-label="Más secciones"
          >
            <Icon name="more" size={23} />
            Más
            {pendingVacaciones > 0 && <span style={tabBadgeStyle}>{pendingVacaciones}</span>}
          </button>
        </nav>

        {menuOpen && typeof document !== "undefined" && createPortal(
          <div className="mac-sheet-veil" onClick={onMenuClose}>
            <div className="mac-sheet mac-sheet-menu" role="dialog" aria-modal="true" aria-label="Menú" onClick={(e) => e.stopPropagation()}>
              <div style={{ marginBottom: 10 }}><GlobalSearch onNavigate={onMenuClose} onResultHref={navegar && ((href) => { navegar(href); onMenuClose() })} /></div>
              {navGroups.map(({ group, items }) => (
                <div key={group || "_top"}>
                  {group && <p style={navGroupHeadStyle}>{group}</p>}
                  {items.map((item) => navLink(item, onMenuClose))}
                </div>
              ))}
              {vistaNormal(onMenuClose)}
              {perfil}
            </div>
          </div>,
          document.body,
        )}
      </>
    )
  }

  return (
    <aside className="app-sidebar" style={sidebarStyle}>
      <div style={{ padding: "0 10px 16px", flexShrink: 0 }}>
        <Link href="/" onClick={ir("/")} aria-label="Ir al calendario general" style={{ display: "flex", width: 64 }}>
          <Image
            src="/logo-retro.png"
            alt="Retro"
            width={64}
            height={30}
            style={{ objectFit: "contain", filter: "brightness(0)" }}
            priority
          />
        </Link>
      </div>

      {!mustChangePassword && (
        <div style={{ margin: "0 2px 12px", flexShrink: 0 }}>
          <GlobalSearch onResultHref={navegar} />
        </div>
      )}

      <nav style={navStyle}>
        {navGroups.map(({ group, items }) => (
          <div key={group || "_top"}>
            {group && <p style={navGroupHeadStyle}>{group}</p>}
            {items.map((item) => navLink(item))}
          </div>
        ))}
      </nav>

      {vistaNormal()}
      {perfil}
    </aside>
  )
}

const NAV_ICONS: Record<NavIconType, IconName> = {
  calendar: "cal",
  workspace: "desk",
  tasks: "check",
  projects: "folder",
  postpro: "film",
  diseno: "pen",
  inventory: "box",
  referencias: "mark",
  quotes: "doc",
  suppliers: "truck",
  ingresos: "in",
  finanzas: "bars",
  flujo: "flow",
  dashboard: "grid",
  employees: "people",
  vacaciones: "sun",
  users: "user",
  history: "history",
}

export function NavIcon({ type, size = 17 }: { type: NavIconType; size?: number }) {
  return <Icon name={NAV_ICONS[type]} size={size} />
}

// ── Barra lateral ─────────────────────────────────────────────────────────
// Clara y flotante, con esquinas redondas. Los renglones (.side-item), la barra
// de pestañas (.tabbar) y las hojas (.mac-sheet) están en globals.css.

const sidebarStyle: React.CSSProperties = {
  position: "sticky",
  top: 8,
  zIndex: 90,
  flexShrink: 0,
  width: 232,
  height: "calc(100vh - 16px)",
  margin: "8px 0 8px 8px",
  padding: "18px 10px 10px",
  borderRadius: 16,
  display: "flex",
  flexDirection: "column",
  background: "#F1F1F4",
  boxShadow: "0 0 0 0.5px rgba(0,0,0,0.07), 0 6px 24px rgba(0,0,0,0.05)",
  color: "#1D1D1F",
}

const navStyle: React.CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  display: "flex",
  flexDirection: "column",
}

const navGroupHeadStyle: React.CSSProperties = {
  margin: 0,
  padding: "12px 10px 3px",
  fontSize: 11,
  lineHeight: 1.36,
  fontWeight: 600,
  color: "#86868B",
}

const badgeRojoStyle: React.CSSProperties = {
  minWidth: 18,
  height: 18,
  padding: "0 5px",
  borderRadius: 9,
  background: "#FF3B30",
  color: "#FFFFFF",
  fontSize: 11,
  fontWeight: 600,
  display: "grid",
  placeItems: "center",
  fontVariantNumeric: "tabular-nums",
}

const conteoStyle: React.CSSProperties = {
  color: "#6E6E73",
  fontSize: 12,
  fontVariantNumeric: "tabular-nums",
}

const footerStyle: React.CSSProperties = {
  flexShrink: 0,
  padding: "10px 0 2px",
  display: "flex",
  alignItems: "center",
  gap: 2,
}

const profileLinkStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: "flex",
  alignItems: "center",
  gap: 9,
  padding: "4px 6px",
  borderRadius: 8,
  textDecoration: "none",
  color: "inherit",
}

const profileNameStyle: React.CSSProperties = {
  display: "block",
  fontSize: 13,
  fontWeight: 600,
  lineHeight: 1.2,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
}

const profileRoleStyle: React.CSSProperties = {
  display: "block",
  fontSize: 11.5,
  color: "#6E6E73",
}

const logoutButtonStyle: React.CSSProperties = {
  width: 28,
  height: 28,
  flexShrink: 0,
  display: "grid",
  placeItems: "center",
  border: "none",
  borderRadius: 7,
  background: "transparent",
  color: "#6E6E73",
  cursor: "pointer",
}

const tabBadgeStyle: React.CSSProperties = {
  ...badgeRojoStyle,
  position: "absolute",
  top: 4,
  left: "calc(50% + 5px)",
}
