import { Resend } from "resend"
import { createAdminClient } from "./supabase-admin"
import { boton, correo, esc, escLineas, pastilla, AZUL, GRIS, GRUPO, LINEA, TINTA, TIPO_COLOR } from "./email-estilo"

let _resend: Resend | null = null
function getResend() {
  if (!_resend) _resend = new Resend(process.env.RESEND_API_KEY)
  return _resend
}

const FROM = "Retro <news@retrocasaproductora.com>"

// ── ICS generator ─────────────────────────────────────────────────────────────

function generateICS(junta: {
  id: string
  tipo: string
  titulo?: string | null
  fecha: string
  hora_inicio: string
  hora_fin?: string | null
  notas?: string | null
  link?: string | null
  direccion?: string | null
  maps_link?: string | null
}): string {
  const stamp = new Date().toISOString().replace(/[-:.]/g, "").slice(0, 15) + "Z"

  const dtDate = junta.fecha.replace(/-/g, "")
  const dtStart = junta.hora_inicio
    ? `DTSTART;TZID=America/Mexico_City:${dtDate}T${junta.hora_inicio.replace(":", "")}00`
    : `DTSTART;VALUE=DATE:${dtDate}`

  const endTime = junta.hora_fin || junta.hora_inicio
  const dtEnd = junta.hora_inicio
    ? `DTEND;TZID=America/Mexico_City:${dtDate}T${endTime.replace(":", "")}00`
    : `DTEND;VALUE=DATE:${dtDate}`

  // LOCATION: dirección física si existe, si no la liga de reunión
  const location = junta.direccion || junta.maps_link || junta.link
  const escapeIcs = (s: string) => s.replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;")

  const descParts: string[] = []
  if (junta.notas) descParts.push(junta.notas)
  if (junta.maps_link) descParts.push(`Ubicación (Google Maps): ${junta.maps_link}`)
  if (junta.link) descParts.push(`Liga de reunión: ${junta.link}`)
  const description = descParts.join("\n")

  const icsLines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Retro Casa Productora//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:junta-${junta.id}@retrocasa.com`,
    `DTSTAMP:${stamp}`,
    dtStart,
    dtEnd,
    `SUMMARY:${junta.titulo ? `${junta.tipo}: ${junta.titulo}` : junta.tipo} — Retro Casa Productora`,
    location ? `LOCATION:${escapeIcs(location)}` : null,
    description ? `DESCRIPTION:${escapeIcs(description)}` : null,
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
    .join("\r\n")

  return icsLines
}

// ── Email HTML builder ────────────────────────────────────────────────────────

function buildEmailHtml(junta: {
  tipo: string
  titulo?: string | null
  fecha: string
  hora_inicio: string
  hora_fin?: string | null
  notas?: string | null
  link?: string | null
  direccion?: string | null
  maps_link?: string | null
}): string {
  const headline = junta.titulo || junta.tipo

  const [year, month, day] = junta.fecha.split("-")
  const meses = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"]
  const diaSemana = new Date(`${junta.fecha}T12:00:00`).toLocaleDateString("es-MX", { weekday: "long" })
  const fechaLabel = `${diaSemana.charAt(0).toUpperCase() + diaSemana.slice(1)}, ${parseInt(day)} de ${meses[parseInt(month) - 1]} de ${year}`

  const horaLabel = junta.hora_fin
    ? `${junta.hora_inicio} – ${junta.hora_fin}`
    : `${junta.hora_inicio} hrs`

  const dato = (etiqueta: string, contenido: string, ultimo = false) => `
              <tr>
                <td style="padding:13px 16px;${ultimo ? "" : `border-bottom:1px solid ${LINEA};`}">
                  <p style="margin:0;color:${GRIS};font-size:13px;">${etiqueta}</p>
                  ${contenido}
                </td>
              </tr>`
  const valor = (html: string) => `<p style="margin:2px 0 0;color:${TINTA};font-size:15px;line-height:1.5;">${html}</p>`
  const mapa = junta.maps_link
    ? `<p style="margin:6px 0 0;"><a href="${esc(junta.maps_link)}" style="color:${AZUL};text-decoration:none;font-size:14px;font-weight:600;">Ver en Google Maps</a></p>`
    : ""

  const datos: [string, string][] = []
  if (junta.direccion) datos.push(["Dirección", valor(escLineas(junta.direccion)) + mapa])
  else if (mapa) datos.push(["Ubicación", mapa])
  if (junta.notas) datos.push(["Notas", valor(escLineas(junta.notas))])

  return correo({
    titulo: headline,
    encabezado: `
      <h1 style="margin:0;color:${TINTA};font-size:26px;font-weight:700;letter-spacing:-0.4px;line-height:1.2;">${esc(headline)}</h1>
      ${junta.titulo ? `<p style="margin:10px 0 0;">${pastilla(esc(junta.tipo), TIPO_COLOR.junta, "#E3F3F1")}</p>` : ""}`,
    cuerpo: `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${GRUPO};border-radius:14px;">
        <tr>
          <td style="padding:18px 16px;text-align:center;">
            <p style="margin:0;color:${TIPO_COLOR.junta};font-size:30px;font-weight:700;letter-spacing:-0.6px;line-height:1.15;">${esc(horaLabel)}</p>
            <p style="margin:5px 0 0;color:${GRIS};font-size:15px;">${fechaLabel}</p>
          </td>
        </tr>
      </table>
      ${junta.link ? `<p style="margin:18px 0 0;text-align:center;">${boton(junta.link, "Unirse a la reunión")}</p>` : ""}
      ${datos.length > 0 ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px;background:${GRUPO};border-radius:14px;">
        ${datos.map(([etiqueta, html], i) => dato(etiqueta, html, i === datos.length - 1)).join("")}
      </table>` : ""}`,
    pie: "Invitación enviada desde el sistema de Retro Casa Productora.<br>El archivo adjunto (.ics) la agrega a tu calendario.",
  })
}

// ── Main send function ────────────────────────────────────────────────────────

export async function sendJuntaInvites(params: {
  junta: {
    id: string
    tipo: string
    titulo?: string | null
    fecha: string
    hora_inicio: string
    hora_fin?: string | null
    notas?: string | null
    link?: string | null
    direccion?: string | null
    maps_link?: string | null
    external_emails?: string[] | null
  }
  attendeeEmployeeIds: string[]
}) {
  const { junta, attendeeEmployeeIds } = params
  const admin = createAdminClient()

  // 1. Collect employee emails
  const employeeEmails: string[] = []
  if (attendeeEmployeeIds.length > 0) {
    const { data: emps, error: empsError } = await admin
      .from("employees")
      .select("email")
      .in("id", attendeeEmployeeIds)
    for (const e of emps || []) {
      if (e.email) employeeEmails.push(e.email)
    }
  }

  // 2. External emails
  const externalEmails = (junta.external_emails || []).filter((e) => e.includes("@"))

  // Guardar contactos externos para autocompletar en futuras juntas
  if (externalEmails.length > 0) {
    try {
      const normalized = [...new Set(externalEmails.map((e) => e.trim().toLowerCase()))]
      const { data: existing } = await admin
        .from("external_contacts")
        .select("id,email,invite_count")
        .in("email", normalized)
      const existingByEmail = new Map((existing || []).map((c) => [c.email, c]))
      const now = new Date().toISOString()
      for (const email of normalized) {
        const found = existingByEmail.get(email)
        if (found) {
          await admin
            .from("external_contacts")
            .update({ invite_count: found.invite_count + 1, last_used_at: now })
            .eq("id", found.id)
        } else {
          await admin.from("external_contacts").insert({ email })
        }
      }
    } catch {
      // La memoria de contactos nunca debe bloquear el envío de invitaciones
    }
  }

  const allRecipients = [...new Set([...employeeEmails, ...externalEmails])]
  if (!allRecipients.length) {
    const debug = `employeeEmails=${JSON.stringify(employeeEmails)} externalEmails=${JSON.stringify(externalEmails)} ids=${JSON.stringify(attendeeEmployeeIds)}`
    return { sent: 0, debug }
  }

  // 3. Build ICS + HTML
  const icsContent = generateICS(junta)
  const html       = buildEmailHtml(junta)

  const [year, month, day] = junta.fecha.split("-")
  const meses = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"]
  const subjectLabel = junta.titulo || junta.tipo
  const subject = `${subjectLabel} · ${parseInt(day)} ${meses[parseInt(month)-1]} ${year} — Retro Casa`

  // 4. Send one email per recipient (Resend free tier doesn't support BCC well)
  let sent = 0
  let lastError = ""
  for (const email of allRecipients) {
    try {
      const result = await getResend().emails.send({
        from: FROM,
        to: email,
        subject,
        html,
        attachments: [
          {
            filename: `junta-${junta.tipo.toLowerCase().replace(/ /g, "-")}.ics`,
            content: Buffer.from(icsContent).toString("base64"),
          },
        ],
      })
      if ((result as any).error) {
        lastError = JSON.stringify((result as any).error)
      } else {
        sent++
      }
    } catch (e: any) {
      lastError = e.message
    }
  }

  return { sent, debug: lastError || undefined }
}
