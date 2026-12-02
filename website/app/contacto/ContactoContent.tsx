"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import PageTransition from "@/components/PageTransition"
import { isMenuOpen } from "@/components/stage/bus"
import { useGooIn } from "@/components/useGooIn"
import { DESTINO, LIMITES, replyKind, type Kind } from "@/lib/contacto"
import styles from "./contacto.module.css"

const EXIT_COOLDOWN_MS = 700

const EMAIL = DESTINO.proyecto
const PHONE_DISPLAY = "55 5277 6158"
const PHONE_HREF = "+525552776158"
const ADDRESS = "Benjamín Franklin 233, Col. Hipódromo Condesa, CDMX"
const MAPS = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("Benjamín Franklin 233, Hipódromo Condesa, Ciudad de México")}`
const BG_VIMEO_ID = "1229379326"
const BG_VIMEO_HASH = "aeb1e744f0"

const LINKS = [
  { label: "Instagram", detail: "@retrocasaproductora", href: "https://www.instagram.com/retrocasaproductora/", external: true },
  { label: "Vimeo", detail: "/retrocasaproductora", href: "https://vimeo.com/retrocasaproductora", external: true },
  { label: "Correo", detail: EMAIL, href: `mailto:${EMAIL}`, external: false },
  { label: "Teléfono", detail: PHONE_DISPLAY, href: `tel:${PHONE_HREF}`, external: false },
]

const KINDS: { id: Kind; label: string; placeholder: string }[] = [
  { id: "proyecto", label: "Tengo un proyecto", placeholder: "Cuéntanos de tu proyecto" },
  { id: "equipo", label: "Quiero formar parte del equipo", placeholder: "Cuéntanos de ti" },
]

type Field = "nombre" | "responder" | "reel" | "mensaje"
type Values = Record<Field, string>
const EMPTY: Values = { nombre: "", responder: "", reel: "", mensaje: "" }

function firstError(v: Values, kind: Kind): { field: Field; text: string } | null {
  if (!v.nombre.trim()) return { field: "nombre", text: "Falta tu nombre." }
  if (!replyKind(v.responder)) return { field: "responder", text: "Escribe un correo o un teléfono de 10 dígitos para responderte." }
  if (kind === "equipo" && !v.reel.trim()) return { field: "reel", text: "Falta el link a tu reel o CV." }
  if (kind === "proyecto" && !v.mensaje.trim()) return { field: "mensaje", text: "Cuéntanos un poco de tu proyecto." }
  return null
}

/* Hora de la Ciudad de México; se calcula ya en el navegador */
function useClock() {
  const [time, setTime] = useState("")
  useEffect(() => {
    const fmt = new Intl.DateTimeFormat("es-MX", {
      timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    })
    const tick = () => setTime(fmt.format(new Date()))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [])
  return time
}

export default function ContactoContent() {
  const router = useRouter()
  const scroll = useRef<HTMLDivElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const [shown, setShown] = useState(false)
  const [kind, setKind] = useState<Kind>("proyecto")
  const [values, setValues] = useState<Values>(EMPTY)
  const [error, setError] = useState<{ field: Field; text: string } | null>(null)
  // idle → sending → sent; "error" si el envío falló y "mailto" si se abrió el correo
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error" | "mailto">("idle")
  const shownAt = useRef(0)
  useEffect(() => { shownAt.current = Date.now() }, [])
  const time = useClock()

  useGooIn(scroll, { stagger: 0.06, onStart: () => setShown(true) })

  // Contacto es el último de la secuencia: hacia arriba regresa a Proyectos, pero
  // solo si ya se está arriba del todo y no hay nada a medio escribir.
  const busy = useRef(false)
  useEffect(() => { busy.current = Object.values(values).some((v) => v.trim() !== "") }, [values])
  useEffect(() => {
    const el = scroll.current
    if (!el) return
    const mountedAt = performance.now()
    let navigating = false
    // Un gesto que empezó desplazando la página o con el menú abierto no cuenta, ni
    // su inercia. Se guarda la posición anterior porque cuando llega la rueda el
    // navegador ya la desplazó.
    let lastTop = el.scrollTop
    let blockedAt = -Infinity

    function tryExit() {
      if (navigating || isMenuOpen() || busy.current || el!.scrollTop > 4) return
      if (performance.now() - mountedAt < EXIT_COOLDOWN_MS) return
      if (form.current?.contains(document.activeElement)) return
      navigating = true
      router.push("/proyectos", { transitionTypes: ["nav-back"] })
    }
    function onScroll() {
      if (Math.max(lastTop, el!.scrollTop) > 4) blockedAt = performance.now()
      lastTop = el!.scrollTop
    }
    function onWheel(e: WheelEvent) {
      if (e.ctrlKey) return
      const now = performance.now()
      if (isMenuOpen() || lastTop > 4 || el!.scrollTop > 4 || now - blockedAt < 220) {
        blockedAt = now
        return
      }
      if (e.deltaY < -60) tryExit()
    }
    let start: { x: number; y: number; top: number } | null = null
    function onTouchStart(e: TouchEvent) {
      const p = e.touches[0]
      start = e.touches.length === 1 ? { x: p.clientX, y: p.clientY, top: el!.scrollTop } : null
    }
    function onTouchEnd(e: TouchEvent) {
      const s = start
      start = null
      if (!s || s.top > 4) return
      const dx = e.changedTouches[0].clientX - s.x
      const dy = e.changedTouches[0].clientY - s.y
      if (dy > 60 && dy > 1.5 * Math.abs(dx)) tryExit()
    }

    window.addEventListener("wheel", onWheel, { passive: true })
    el.addEventListener("scroll", onScroll, { passive: true })
    el.addEventListener("touchstart", onTouchStart, { passive: true })
    el.addEventListener("touchend", onTouchEnd, { passive: true })
    return () => {
      window.removeEventListener("wheel", onWheel)
      el.removeEventListener("scroll", onScroll)
      el.removeEventListener("touchstart", onTouchStart)
      el.removeEventListener("touchend", onTouchEnd)
    }
  }, [router])

  // El foco va al campo con problema ya con el aviso pintado
  useEffect(() => {
    if (error) form.current?.querySelector<HTMLElement>(`[name="${error.field}"]`)?.focus()
  }, [error])

  function change(field: Field, value: string) {
    setValues((v) => ({ ...v, [field]: value }))
    if (status !== "sending") setStatus("idle")
    if (error?.field === field) setError(null)
  }

  function changeKind(next: Kind) {
    setKind(next)
    setError(null)
    if (status !== "sending") setStatus("idle")
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (status === "sending") return
    const bad = firstError(values, kind)
    setError(bad)
    if (bad) return
    const v = values
    setStatus("sending")
    try {
      const res = await fetch("/api/contacto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind, ...v,
          website: form.current?.querySelector<HTMLInputElement>('[name="website"]')?.value ?? "",
          t: Date.now() - shownAt.current,
        }),
      })
      if (res.ok) {
        setValues(EMPTY)
        setStatus("sent")
        return
      }
      // Si el envío directo todavía no está configurado, se usa el correo de quien escribe
      if (res.status === 503) return openMail(v)
    } catch {}
    setStatus("error")
  }

  function openMail(v: Values) {
    const subject = kind === "equipo"
      ? `Quiero formar parte del equipo — ${v.nombre.trim()}`
      : `Proyecto — ${v.nombre.trim()}`
    const body = [
      v.mensaje.trim(),
      kind === "equipo" ? `Reel / CV: ${v.reel.trim()}` : "",
      `${v.nombre.trim()}\n${v.responder.trim()}`,
    ].filter(Boolean).join("\n\n").replace(/\n/g, "\r\n")
    window.location.href = `mailto:${DESTINO[kind]}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    setStatus("mailto")
  }

  const current = KINDS.find((k) => k.id === kind)!
  const via = replyKind(values.responder)
  const alert = error && <p id="contacto-aviso" role="alert" className={styles.alert}>{error.text}</p>
  const invalid = (f: Field) => (error?.field === f ? { "aria-invalid": true, "aria-describedby": "contacto-aviso" } : {})

  return (
    <PageTransition>
      <main className={styles.main} data-shown={shown || undefined}>
        <div className={styles.videoBg} aria-hidden>
          <iframe
            className={styles.videoIframe}
            src={`https://player.vimeo.com/video/${BG_VIMEO_ID}?h=${BG_VIMEO_HASH}&background=1&autoplay=1&muted=1&loop=1&controls=0&byline=0&title=0&portrait=0&dnt=1`}
            allow="autoplay"
            tabIndex={-1}
            title="Video de fondo"
          />
          <div className={styles.videoOverlay} />
        </div>

        <div ref={scroll} className={styles.scroll}>
          <div className={styles.inner}>
            <div className={`${styles.meta} ${styles.fade}`}>
              <span>Ciudad de México</span>
              <span className={styles.clock}><i aria-hidden />{time}</span>
            </div>

            <h1 className={styles.title}><span data-goo data-goo-max="12.8">Contacto</span></h1>

            <ul className={styles.links}>
              {LINKS.map(({ label, detail, href, external }) => (
                <li key={label}>
                  <a className={styles.link} href={href} {...(external ? { target: "_blank", rel: "noopener" } : {})}>
                    <span className={styles.linkLabel} data-goo>{label}</span>
                    <span className={`${styles.linkDetail} ${styles.fade}`}>{detail}</span>
                  </a>
                </li>
              ))}
            </ul>

            <form ref={form} className={styles.form} onSubmit={submit} noValidate>
              {/* Trampa para robots: una persona no lo ve ni lo llena */}
              <input className={styles.trap} name="website" tabIndex={-1} autoComplete="off" aria-hidden />
              <div className={styles.kinds} role="group" aria-label="¿De qué se trata?">
                {KINDS.map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    className={styles.kind}
                    data-goo
                    aria-pressed={k.id === kind}
                    onClick={() => changeKind(k.id)}
                  >
                    {k.label}
                  </button>
                ))}
              </div>

              {error?.field !== "mensaje" && alert}

              <div className={`${styles.fields} ${styles.fade}`}>
                <input
                  className={styles.line}
                  name="nombre"
                  placeholder="Nombre"
                  aria-label="Nombre"
                  autoComplete="name"
                  value={values.nombre}
                  onChange={(e) => change("nombre", e.target.value)}
                  {...invalid("nombre")}
                />
                <label className={styles.reply} data-wrong={error?.field === "responder" || undefined}>
                  <span className={styles.replyLead}>Responder a</span>
                  <input
                    name="responder"
                    type="text"
                    inputMode="email"
                    autoComplete="email"
                    autoCapitalize="off"
                    spellCheck={false}
                    placeholder="tu correo o teléfono"
                    value={values.responder}
                    onChange={(e) => change("responder", e.target.value)}
                    {...invalid("responder")}
                  />
                  <span className={styles.replyKind} data-on={via ? true : undefined} aria-hidden>{via}</span>
                </label>
                {kind === "equipo" && (
                  <input
                    className={`${styles.line} ${styles.wide}`}
                    name="reel"
                    type="url"
                    placeholder="Link a tu reel o CV"
                    aria-label="Link a tu reel o CV"
                    autoCapitalize="off"
                    spellCheck={false}
                    value={values.reel}
                    onChange={(e) => change("reel", e.target.value)}
                    {...invalid("reel")}
                  />
                )}
              </div>

              {error?.field === "mensaje" && alert}

              <label className={`${styles.box} ${styles.fade}`} data-wrong={error?.field === "mensaje" || undefined}>
                <textarea
                  name="mensaje"
                  maxLength={LIMITES.mensaje}
                  placeholder={current.placeholder}
                  aria-label={current.placeholder}
                  value={values.mensaje}
                  onChange={(e) => change("mensaje", e.target.value)}
                  {...invalid("mensaje")}
                />
                <span className={styles.frame} aria-hidden><i /><i /><i /><i /></span>
              </label>

              <div className={styles.fade}>
                <button type="submit" className={styles.send} disabled={status === "sending"} aria-busy={status === "sending"}>
                {status === "sending" ? "Enviando…" : "Enviar"}
              </button>
                <p className={styles.hint} data-state={status} aria-live="polite">
                  {status === "sent" ? "¡Listo! Tu mensaje llegó, te respondemos pronto."
                    : status === "mailto" ? `Se abrió tu correo con el mensaje listo. Si no pasó nada, escríbenos a ${DESTINO[kind]}.`
                    : status === "error" ? <>No se pudo enviar. Intenta otra vez o escríbenos a <a href={`mailto:${DESTINO[kind]}`}>{DESTINO[kind]}</a>.</>
                    : "Te respondemos lo antes posible."}
                </p>
              </div>
            </form>

            <div className={`${styles.legal} ${styles.fade}`}>
              <span>© 2026 Retro Casa Productora</span>
              <a href={MAPS} target="_blank" rel="noopener">{ADDRESS}</a>
            </div>
          </div>
        </div>
      </main>
    </PageTransition>
  )
}
