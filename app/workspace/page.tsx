"use client"

import { useEffect, useRef, useState } from "react"
import { supabase } from "../../lib/supabase"
import { requireSessionProfile } from "../../lib/session-profile"
import { nombreDeTitulo } from "../../lib/titulo"
import { AppSidebar, navItems } from "../../components/AppSidebar"
import { Icon } from "../../components/Icons"

// Una pestaña: `src` es la URL con la que se monta el iframe (NO se vuelve a
// tocar para no recargarlo); `title` y `path` siguen a la página que muestra.
type Tab = { id: string; src: string; title: string; path: string }

// Secciones que no están en el menú
const OTRAS: Record<string, string> = { "/perfil": "Mi perfil", "/facturas": "Facturas", "/login": "Acceso" }

const rutaDe = (url: string) => {
  try { return new URL(url, window.location.origin).pathname } catch { return url }
}

// Nombre de la sección según la ruta, con los mismos nombres del menú. Se usa
// mientras la página no ponga uno propio (el proyecto, el proveedor…).
function labelFor(url: string): string {
  const path = rutaDe(url)
  if (path === "/") return "Calendario"
  const seccion = [...navItems.map((it) => [it.href, it.label] as const), ...Object.entries(OTRAS)]
    .filter(([href]) => href !== "/" && (path === href || path.startsWith(href + "/")))
    .sort((a, b) => b[0].length - a[0].length)[0]
  return seccion?.[1] ?? "Retro"
}

const uid = () => Math.random().toString(36).slice(2, 9)
const homeTab = (): Tab => ({ id: uid(), src: "/", title: "Calendario", path: "/" })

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
  const vigiaRef = useRef<Record<string, MutationObserver>>({}) // sigue el título de cada página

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
              .map((t: any) => ({ id: uid(), src: t.src, title: labelFor(t.src), path: rutaDe(t.src) }))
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
    const t: Tab = { id: uid(), src, title: labelFor(src), path: rutaDe(src) }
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
    vigiaRef.current[id]?.disconnect()
    delete vigiaRef.current[id]
  }

  // La pestaña lleva el nombre que puso la página (document.title) o, si no
  // puso ninguno, el de la sección. Muchas páginas lo ponen al terminar de
  // cargar sus datos, así que se vigila el <head> y no solo el evento load.
  function leerPagina(id: string) {
    const win = iframeRefs.current[id]?.contentWindow
    if (!win) return
    try {
      const path = win.location.pathname
      locRef.current[id] = path + win.location.search
      const title = nombreDeTitulo(win.document.title) || labelFor(path)
      setTabs((prev) => prev.map((t) => (t.id === id && (t.title !== title || t.path !== path) ? { ...t, title, path } : t)))
    } catch { /* cross-origin no debería pasar (mismo origen) */ }
  }

  function onIframeLoad(id: string) {
    leerPagina(id)
    vigiaRef.current[id]?.disconnect()
    try {
      const doc = iframeRefs.current[id]?.contentDocument
      if (!doc?.head) return
      const vigia = new MutationObserver(() => leerPagina(id))
      vigia.observe(doc.head, { childList: true, subtree: true, characterData: true })
      vigiaRef.current[id] = vigia
    } catch { /* ignore */ }
  }

  useEffect(() => () => { Object.values(vigiaRef.current).forEach((v) => v.disconnect()) }, [])

  async function logout() {
    await supabase.auth.signOut()
    window.location.href = "/login"
  }

  if (!ready) return <div style={{ minHeight: "100vh", background: "#FFFFFF" }} />

  const role = profile?.role || "viewer"
  const activeTab = tabs.find((t) => t.id === activeId)

  return (
    <div style={{ display: "flex", height: "100dvh", overflow: "hidden", background: "#FFFFFF" }}>
      {/* ── Barra lateral: la misma de la vista normal, pero mueve la pestaña activa ── */}
      <AppSidebar
        profile={profile}
        user={null}
        isAdmin={role === "admin"}
        isMobile={isMobile}
        menuOpen={menuOpen}
        onMenuToggle={() => setMenuOpen(!menuOpen)}
        onMenuClose={() => setMenuOpen(false)}
        onLogout={logout}
        navegar={navigateActiveTab}
        rutaActiva={activeTab?.path ?? "/"}
      />

      {/* ── Main: barra de pestañas + iframes ── */}
      <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <div style={tabBarStyle}>
          {tabs.map((t) => {
            const active = t.id === activeId
            return (
              <div
                key={t.id}
                onClick={() => setActiveId(t.id)}
                title={t.title}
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
