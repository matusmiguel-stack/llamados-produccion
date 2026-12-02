import { DESTINO, LIMITES, replyKind, type Kind } from "@/lib/contacto"

/* Manda por correo lo que se escribe en Contacto: los proyectos a Paulina y las
   solicitudes para el equipo a Adriana. Usa Resend con el dominio que ya está
   verificado para la app de Llamados. Sin RESEND_API_KEY responde 503 y la
   página cae al método anterior (abrir el correo de quien escribe). */

const FROM = "Sitio web Retro <news@retrocasaproductora.com>"

// Freno sencillo contra envíos en ráfaga (por instancia del servidor)
const RECIENTES = new Map<string, number[]>()
function muchos(ip: string) {
  const now = Date.now()
  const lista = (RECIENTES.get(ip) ?? []).filter((t) => now - t < 10 * 60_000)
  lista.push(now)
  RECIENTES.set(ip, lista)
  if (RECIENTES.size > 5000) RECIENTES.clear()
  return lista.length > 5
}

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "")
const html = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\n/g, "<br>")

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } })
}

export async function POST(req: Request) {
  // Solo desde el propio sitio
  const origin = req.headers.get("origin")
  try {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host")
    if (!origin || new URL(origin).host !== host) return json({ error: "origen" }, 403)
  } catch {
    return json({ error: "origen" }, 403)
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return json({ error: "formato" }, 400)
  }

  // Trampas para robots: un campo escondido que una persona no llena y un
  // formulario que se mandó demasiado rápido. Se les responde "ok" sin mandar nada.
  if (texto(body.website, 200) || !(Number(body.t) >= 2500)) return json({ ok: true })

  const kind: Kind = body.kind === "equipo" ? "equipo" : "proyecto"
  const nombre = texto(body.nombre, LIMITES.nombre).replace(/[\r\n]+/g, " ")
  const responder = texto(body.responder, LIMITES.responder).replace(/[\r\n]+/g, " ")
  const reel = kind === "equipo" ? texto(body.reel, LIMITES.reel).replace(/[\r\n]+/g, " ") : ""
  const mensaje = texto(body.mensaje, LIMITES.mensaje)
  const via = replyKind(responder)
  if (!nombre || !via || (kind === "equipo" && !reel) || (kind === "proyecto" && !mensaje)) {
    return json({ error: "incompleto" }, 422)
  }

  const key = process.env.RESEND_API_KEY
  if (!key) return json({ error: "sin-configurar" }, 503)

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "?"
  if (muchos(ip)) return json({ error: "muchos" }, 429)

  const titulo = kind === "equipo" ? "Quiero formar parte del equipo" : "Proyecto"
  const filas: [string, string][] = [
    ["Nombre", nombre],
    [via, responder],
    ...(reel ? [["Reel / CV", reel] as [string, string]] : []),
  ]
  const text = [
    `${titulo} — desde el sitio web`,
    "",
    ...filas.map(([k, v]) => `${k}: ${v}`),
    ...(mensaje ? ["", mensaje] : []),
  ].join("\n")
  const htmlBody = `<div style="font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.45;color:#111">
<p style="margin:0 0 14px;color:#666">${html(titulo)} — desde el sitio web</p>
${filas.map(([k, v]) => `<p style="margin:0 0 4px"><b>${html(k)}:</b> ${html(v)}</p>`).join("\n")}
${mensaje ? `<p style="margin:16px 0 0">${html(mensaje)}</p>` : ""}
</div>`

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: FROM,
      to: [DESTINO[kind]],
      ...(via === "Correo" ? { reply_to: responder } : {}),
      subject: `${titulo} — ${nombre}`,
      text,
      html: htmlBody,
    }),
  }).catch(() => null)

  if (!res?.ok) {
    console.error("[contacto] Resend respondió", res?.status, await res?.text().catch(() => ""))
    return json({ error: "envio" }, 502)
  }
  return json({ ok: true })
}
