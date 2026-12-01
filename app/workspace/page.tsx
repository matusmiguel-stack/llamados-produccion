"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { supabase } from "../../lib/supabase"
import { requireSessionProfile } from "../../lib/session-profile"
import { AppSidebar, navItems, NavIcon } from "../../components/AppSidebar"
import { Icon } from "../../components/Icons"
import { GlobalSearch } from "../../components/GlobalSearch"

// Una pestaña: `src` es la URL con la que se monta el iframe (NO se vuelve a
// tocar para no recargarlo); `title` se recalcula al navegar dentro del iframe.
type Tab = { id: string; src: string; title: string }

const LABELS: { test: (p: string) => boolean; label: string }[] = [
  { test: (p) => p === "/", label: "Calendario" },
  { test: (p) => p.startsWith("/cotizaciones"), label: "Cotización" },
  { test: (p) => p.startsWith("/proyectos"), label: "Proyecto" },
  { test: (p) => p.startsWith("/dashboard"), label: "Dashboard" },
  { test: (p) => p.startsWith("/ingresos"), label: "Ingresos" },
  { test: (p) => p.startsWith("/finanzas"), label: "Finanzas" },
  { test: (p) => p.startsWith("/proveedores"), label: "Proveedores" },
  { test: (p) => p.startsWith("/resources"), label: "Inventario" },
  { test: (p) => p.startsWith("/postproduccion"), label: "Post Producción" },
  { test: (p) => p.startsWith("/empleados"), label: "Empleados" },
  { test: (p) => p.startsWith("/users"), label: "Usuarios" },
  { test: (p) => p.startsWith("/tasks"), label: "Mis Tareas" },
  { test: (p) => p.startsWith("/perfil"), label: "Mi perfil" },
  { test: (p) => p.startsWith("/login"), label: "Acceso" },
]

function labelFor(url: string): string {
  let path = url
  try { path = new URL(url, window.location.origin).pathname } catch {}
  return LABELS.find((l) => l.test(path))?.label ?? "Vista"
}

const uid = () => Math.random().toString(36).slice(2, 9)
const homeTab = (): Tab => ({ id: uid(), src: "/", title: "Calendario" })

export default function WorkspacePage() {
  const [profile, setProfile] = useState<any>(null)
  const [ready, setReady] = useState(false)
  const [isMobile, setIsMobile] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768)
    check()
    window.addEventListener("resize", check)
    return () => window.removeEventListener("resize", check)
  }, [])
  const [tabs, setTabs] = useState<Tab[]>([])
  const [activeId, setActiveId] = useState<string>("")
  const iframeRefs = useRef<Record<string, HTMLIFrameElement | null>>({})
  const locRef = useRef<Record<string, string>>({}) // ubicación actual real de cada iframe (para persistir)

  // ── Auth + restaurar pestañas ──────────────────────────────────────────────
  useEffect(() => {
    let mounted = true
    requireSessionProfile().then((auth) => {
      if (!mounted) return
      if (!auth) { window.location.href = "/login"; return }
      setProfile(auth.profile)

      let restored: Tab[] = []
      let restoredActive = ""
      try {
        const raw = localStorage.getItem("workspace_tabs")
        if (raw) {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed.tabs) && parsed.tabs.length) {
            restored = parsed.tabs
              .filter((t: any) => t && typeof t.src === "string")
              .map((t: any) => ({ id: uid(), src: t.src, title: labelFor(t.src) }))
            restoredActive = restored[0]?.id || ""
          }
        }
      } catch { /* ignore */ }

      if (!restored.length) { const t = homeTab(); restored = [t]; restoredActive = t.id }
      setTabs(restored)
      setActiveId(restoredActive)
      setReady(true)
    })
    return () => { mounted = false }
  }, [])

  // ── Persistir (guarda la ubicación REAL de cada iframe, no la inicial) ──────
  useEffect(() => {
    if (!ready) return
    try {
      const toSave = tabs.map((t) => ({ src: locRef.current[t.id] || t.src }))
      localStorage.setItem("workspace_tabs", JSON.stringify({ tabs: toSave }))
    } catch { /* ignore */ }
  }, [tabs, activeId, ready])

  function openTab(src: string) {
    const t: Tab = { id: uid(), src, title: labelFor(src) }
    setTabs((prev) => [...prev, t])
    setActiveId(t.id)
  }

  // Navega la pestaña ACTIVA a otra sección (mismo iframe, sin abrir pestañas).
  // Solo el botón "+" abre pestañas nuevas.
  function navigateActiveTab(href: string) {
    const iframe = iframeRefs.current[activeId]
    const win = iframe?.contentWindow
    if (win) {
      try {
        win.location.href = href
        return
      } catch { /* si el iframe no responde, caer a abrir pestaña */ }
    }
    openTab(href)
  }

  function closeTab(id: string) {
    setTabs((prev) => {
      const idx = prev.findIndex((t) => t.id === id)
      const next = prev.filter((t) => t.id !== id)
      if (next.length === 0) {
        const t = homeTab()
        setActiveId(t.id)
        return [t]
      }
      if (id === activeId) setActiveId(next[Math.max(0, idx - 1)].id)
      return next
    })
    delete iframeRefs.current[id]
    delete locRef.current[id]
  }

  function onIframeLoad(id: string) {
    const iframe = iframeRefs.current[id]
    if (!iframe) return
    try {
      const win = iframe.contentWindow
      if (!win) return
      const path = win.location.pathname
      locRef.current[id] = path + win.location.search
      const title = labelFor(path)
      setTabs((prev) => prev.map((t) => (t.id === id && t.title !== title ? { ...t, title } : t)))
    } catch { /* cross-origin no debería pasar (mismo origen) */ }
  }

  async function logout() {
    await supabase.auth.signOut()
    window.location.href = "/login"
  }

  if (!ready) return <div style={{ minHeight: "100vh", background: "#FFFFFF" }} />

  const role = profile?.role || "viewer"
  const wsNav = navItems.filter((it) => it.href !== "/workspace" && (!it.roles || it.roles.includes(role)))

  return (
    <div style={{ display: "flex", height: "100dvh", overflow: "hidden", background: "#FFFFFF" }}>
      {/* ── Sidebar (compartido) ── */}
      {isMobile ? (
        <AppSidebar
          profile={profile}
          user={null}
          isAdmin={role === "admin"}
          isMobile
          menuOpen={menuOpen}
          onMenuToggle={() => setMenuOpen(!menuOpen)}
          onMenuClose={() => setMenuOpen(false)}
          onLogout={logout}
        />
      ) : (
      <aside style={sidebarStyle}>
        <div style={{ padding: "0 10px 16px", flexShrink: 0 }}>
          <Image src="/logo-retro.png" alt="Retro" width={64} height={30} style={{ objectFit: "contain", filter: "brightness(0)" }} priority />
        </div>

        <div style={{ margin: "0 2px 12px", flexShrink: 0 }}>
          <GlobalSearch onResultHref={navigateActiveTab} />
        </div>

        <nav style={{ display: "flex", flexDirection: "column", overflowY: "auto", flex: 1, minHeight: 0 }}>
          {wsNav.map((it) => (
            <button key={it.href} onClick={() => navigateActiveTab(it.href)} className="side-item" style={navBtnStyle} title={`Ir a ${it.label} en la pestaña actual`}>
              <NavIcon type={it.icon} />
              <span>{it.label}</span>
            </button>
          ))}
        </nav>

        <div style={{ paddingTop: 8, display: "flex", flexDirection: "column", flexShrink: 0 }}>
          <button onClick={() => navigateActiveTab("/perfil")} className="side-item" style={navBtnStyle}>
            <Icon name="user" size={17} />
            <span>Mi perfil</span>
          </button>
          <button onClick={logout} className="side-item" style={navBtnStyle}>
            <Icon name="out" size={17} />
            <span>Cerrar sesión</span>
          </button>
          <Link href="/" className="side-item">
            <Icon name="left" size={17} />
            <span>Vista normal, sin pestañas</span>
          </Link>
        </div>
      </aside>
      )}

      {/* ── Main: barra de pestañas + iframes ── */}
      <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <div style={tabBarStyle}>
          {tabs.map((t) => {
            const active = t.id === activeId
            return (
              <div
                key={t.id}
                onClick={() => setActiveId(t.id)}
                style={{
                  display: "flex", alignItems: "center", gap: 8, height: 30, padding: "0 6px 0 12px",
                  borderRadius: 9, cursor: "pointer", whiteSpace: "nowrap",
                  maxWidth: 220, flexShrink: 0,
                  background: active ? "rgba(118,118,128,0.14)" : "transparent",
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", color: active ? "#1D1D1F" : "#6E6E73", fontSize: 13, fontWeight: active ? 600 : 400 }}>
                  {t.title}
                </span>
                <span
                  onClick={(e) => { e.stopPropagation(); closeTab(t.id) }}
                  title="Cerrar pestaña"
                  style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 18, height: 18, borderRadius: 5, color: "#6E6E73", fontSize: 14, lineHeight: 1 }}
                >×</span>
              </div>
            )
          })}
          <button onClick={() => openTab("/")} title="Nueva pestaña" style={newTabBtnStyle}><Icon name="plus" /></button>
          {isMobile && (
            <span className="mac-popup" style={{ marginLeft: "auto", paddingLeft: 8 }}>
              <select aria-label="Ir a otra sección en esta pestaña" value="" onChange={(e) => e.target.value && navigateActiveTab(e.target.value)}>
                <option value="">Ir a…</option>
                {wsNav.map((it) => <option key={it.href} value={it.href}>{it.label}</option>)}
              </select>
              <Icon name="updown" size={11} stroke={1.9} />
            </span>
          )}
        </div>

        <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
          {tabs.map((t) => (
            <iframe
              key={t.id}
              ref={(el) => { iframeRefs.current[t.id] = el }}
              src={t.src}
              onLoad={() => onIframeLoad(t.id)}
              title={t.title}
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: "none", background: "#FFFFFF", display: t.id === activeId ? "block" : "none" }}
            />
          ))}
        </div>
      </main>
    </div>
  )
}

const sidebarStyle: React.CSSProperties = {
  width: 232, flexShrink: 0, margin: 8, marginRight: 0, padding: "18px 10px 10px",
  borderRadius: 16, background: "#F1F1F4", position: "relative", zIndex: 90,
  boxShadow: "0 0 0 0.5px rgba(0,0,0,0.07), 0 6px 24px rgba(0,0,0,0.05)",
  display: "flex", flexDirection: "column",
}

const navBtnStyle: React.CSSProperties = {
  width: "100%", border: "none", background: "none", cursor: "pointer", textAlign: "left",
}

const tabBarStyle: React.CSSProperties = {
  display: "flex", alignItems: "center", gap: 4, padding: "8px 12px",
  background: "#FFFFFF", borderBottom: "1px solid rgba(0,0,0,0.085)",
  overflowX: "auto", flexShrink: 0,
}

const newTabBtnStyle: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  width: 28, height: 28, flexShrink: 0, borderRadius: 14,
  border: "none", background: "transparent", color: "#6E6E73", cursor: "pointer",
}
