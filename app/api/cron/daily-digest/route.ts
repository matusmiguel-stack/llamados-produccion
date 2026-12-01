import { NextResponse } from "next/server"
import { createAdminClient } from "../../../../lib/supabase-admin"
import { createClient } from "@supabase/supabase-js"
import { Resend } from "resend"
import { buildDigestHtml, formatFecha } from "../../../../lib/digest-email"

// Da margen suficiente para el envío (aunque con batch es un solo request rápido).
export const maxDuration = 60
export const dynamic = "force-dynamic"

// ── Auth: acepta cron de Vercel O sesión de admin ─────────────────────────────

async function isAuthorized(req: Request): Promise<boolean> {
  const authHeader = req.headers.get("authorization")

  // 1. Vercel cron — envía Bearer <CRON_SECRET> automáticamente
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) return true

  // 2. Fallback legacy secret
  if (authHeader === "Bearer retro-cron-secret") return true

  // 3. Supabase admin session desde browser
  if (!authHeader) return false
  const userClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { headers: { Authorization: authHeader } } }
  )
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return false
  const admin = createAdminClient()
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).single()
  return profile?.role === "admin"
}

// ── Resend lazy init ──────────────────────────────────────────────────────────

let _resend: Resend | null = null
function getResend() {
  if (!_resend) _resend = new Resend(process.env.RESEND_API_KEY)
  return _resend
}

const FROM = "Retro <news@retrocasaproductora.com>"

// Gente interna de Retro siempre con su nickname
const dispName = (e: any) => (e?.nickname?.trim() || e?.nombre || "")

// ── Modo prueba: solo se manda a este mail ────────────────────────────────────
const TEST_MODE = false
const TEST_EMAIL = "miguel@retrocasaproductora.com" // unused in production

const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"]

// ── Main handler ──────────────────────────────────────────────────────────────

export async function GET(req: Request) {
  if (!await isAuthorized(req)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 })
  }

  const admin = createAdminClient()

  // Fecha hoy en Mexico City
  const todayMx = new Date().toLocaleDateString("sv", { timeZone: "America/Mexico_City" })

  // ── Deduplicación: solo mandar una vez por día ────────────────────────────
  const digestRefId = `digest-${todayMx}`
  const { data: alreadySent } = await admin
    .from("notification_log")
    .select("id")
    .eq("type", "daily_digest")
    .eq("ref_id", digestRefId)
    .limit(1)
    .maybeSingle()
  if (alreadySent) {
    return NextResponse.json({ ok: true, skipped: true, reason: "Ya enviado hoy", date: todayMx })
  }

  // ── Cargar datos del día ───────────────────────────────────────────────────
  const [
    { data: shoots },
    { data: juntas },
    { data: ensayos },
    { data: entregas },
    { data: shootEmployees },
    { data: juntaAttendees },
    { data: employees },
    { data: vacations },
    { data: vacationEmployees },
  ] = await Promise.all([
    // Todos los llamados ACTIVOS hoy: empezaron antes del fin del día y terminan DESPUÉS del inicio del día
    // Usamos gt (estricto) porque FullCalendar guarda all-day end_time como el día siguiente a las 00:00
    // Ej: lunes-martes todo el día → end_time = miércoles 00:00. Con gte miércoles aparecería mal.
    admin.from("shoots").select("id,title,start_time,end_time,all_day,location,color,status").lte("start_time", todayMx + "T23:59:59").gt("end_time", todayMx + "T00:00:00"),
    admin.from("juntas").select("id,tipo,titulo,fecha,hora_inicio,hora_fin,notas,link").eq("fecha", todayMx),
    admin.from("ensayos").select("id,titulo,fecha,hora_inicio,hora_fin,all_day").eq("fecha", todayMx),
    admin.from("entregas").select("id,titulo,tipo,fecha,hora,proyecto,cliente,editor,editores,area").eq("fecha", todayMx),
    admin.from("shoot_employees").select("shoot_id,employee_id"),
    admin.from("junta_attendees").select("junta_id,employee_id"),
    admin.from("employees").select("id,nombre,apellido_paterno,nickname,email,puesto,cumpleanos,fecha_ingreso"),
    admin.from("vacations").select("id,start_date,end_date").lte("start_date", todayMx).gte("end_date", todayMx),
    admin.from("vacation_employees").select("vacation_id,employee_id"),
  ])

  const vacationIds = new Set((vacations || []).map((v: any) => v.id))
  const vacationEmployeeIds = new Set(
    (vacationEmployees || [])
      .filter((ve: any) => vacationIds.has(ve.vacation_id))
      .map((ve: any) => ve.employee_id)
  )

  const html = buildDigestHtml({
    fecha: todayMx,
    shoots: (shoots || []).filter((s: any) => s.status !== "cancelled"),
    juntas: juntas || [],
    ensayos: ensayos || [],
    entregas: entregas || [],
    shootEmployees: shootEmployees || [],
    juntaAttendees: juntaAttendees || [],
    employees: employees || [],
    vacationEmployeeIds,
  })

  // ── Destinatarios ─────────────────────────────────────────────────────────
  let recipients: string[]
  if (TEST_MODE) {
    recipients = [TEST_EMAIL]
  } else {
    recipients = (employees || [])
      .map((e: any) => e.email)
      .filter((email: string) => email && email.includes("@"))
  }

  if (!recipients.length) {
    return NextResponse.json({ ok: true, sent: 0, note: "No recipients" })
  }

  const total = (shoots || []).filter((s: any) => s.status !== "cancelled").length
    + (juntas || []).length
    + (entregas || []).length

  const [y, m, d] = todayMx.split("-")
  const subject = `Retro · ${parseInt(d)} ${MESES[parseInt(m)-1]} ${y} — ${total > 0 ? `${total} evento${total !== 1 ? "s" : ""} hoy` : "Sin actividad hoy"}`

  // Versión texto plano (reduce spam score)
  const textLines: string[] = [`RETRO · Resumen del día — ${formatFecha(todayMx)}`, ""]
  const shootsFiltered = (shoots || []).filter((s: any) => s.status !== "cancelled")
  if (shootsFiltered.length > 0) {
    textLines.push("── LLAMADOS ──")
    for (const s of shootsFiltered) {
      const hora = s.all_day ? "Todo el día" : `${s.start_time?.slice(11,16) || ""} – ${s.end_time?.slice(11,16) || ""}`
      textLines.push(`• ${s.title || "Sin título"} · ${hora}${s.location ? ` · ${s.location}` : ""}`)
    }
    textLines.push("")
  }
  if ((juntas || []).length > 0) {
    textLines.push("── JUNTAS ──")
    for (const j of (juntas || [])) {
      textLines.push(`• ${j.titulo || j.tipo} · ${j.hora_inicio}${j.hora_fin ? ` – ${j.hora_fin}` : ""} hrs`)
      if (j.link) textLines.push(`  → ${j.link}`)
    }
    textLines.push("")
  }
  if ((entregas || []).length > 0) {
    textLines.push("── POST PRODUCCIÓN ──")
    for (const e of (entregas || [])) {
      textLines.push(`• ${e.titulo}${e.tipo ? ` [${e.tipo}]` : ""}${e.hora ? ` · ${e.hora} hrs` : ""}`)
    }
    textLines.push("")
  }
  // Vacaciones en texto plano
  const onVacationPlain = (employees || []).filter((e: any) => vacationEmployeeIds.has(e.id))
  if (onVacationPlain.length > 0) {
    textLines.push("── DE VACACIONES ──")
    for (const e of onVacationPlain) textLines.push(`${dispName(e)}`)
    textLines.push("")
  }

  // Cumpleaños y aniversarios en texto plano
  const birthdaysPlain = (employees || []).filter((e: any) => {
    if (!e.cumpleanos) return false
    const [, em, ed] = (e.cumpleanos as string).split("-")
    return em === todayMx.split("-")[1] && ed === todayMx.split("-")[2]
  })
  const anniversariesPlain = (employees || []).filter((e: any) => {
    if (!e.fecha_ingreso) return false
    const [ey, em, ed] = (e.fecha_ingreso as string).split("-")
    if (ey === todayMx.split("-")[0]) return false
    return em === todayMx.split("-")[1] && ed === todayMx.split("-")[2]
  })
  if (birthdaysPlain.length > 0) {
    textLines.push("── CUMPLEAÑOS ──")
    for (const e of birthdaysPlain) textLines.push(`${dispName(e)}`)
    textLines.push("")
  }
  if (anniversariesPlain.length > 0) {
    textLines.push("── ANIVERSARIOS ──")
    for (const e of anniversariesPlain) {
      const years = parseInt(todayMx.split("-")[0]) - parseInt(e.fecha_ingreso.split("-")[0])
      textLines.push(`${dispName(e)} · ${years} año${years !== 1 ? "s" : ""} en Retro`)
    }
    textLines.push("")
  }
  if (total === 0 && birthdaysPlain.length === 0 && anniversariesPlain.length === 0 && onVacationPlain.length === 0) textLines.push("Sin actividad registrada para hoy.")
  textLines.push("--\nRetro Casa Productora · Sistema de Producción")
  const text = textLines.join("\n")

  // Envío por lotes (Resend batch): un solo request manda hasta 100 correos.
  // Antes se enviaba uno por uno con await, lo que chocaba con el rate-limit de
  // Resend (~2/seg) y hacía que a algunos destinatarios les llegara un 429 y NO
  // recibieran el correo. Con batch todos salen juntos, a la misma hora.
  const headers = {
    "List-Unsubscribe": `<mailto:news@retrocasaproductora.com?subject=unsubscribe>`,
    "Precedence": "bulk",
  }
  let sent = 0
  const errors: string[] = []
  for (let i = 0; i < recipients.length; i += 100) {
    const chunk = recipients.slice(i, i + 100)
    try {
      const result = await getResend().batch.send(
        chunk.map((email) => ({ from: FROM, to: email, subject, html, text, headers }))
      )
      if ((result as any).error) {
        errors.push(`batch ${i}: ${JSON.stringify((result as any).error)}`)
      } else {
        sent += chunk.length
      }
    } catch (e: any) {
      errors.push(`batch ${i}: ${e.message}`)
    }
  }

  // ── Registrar que ya se envió hoy (para evitar duplicados) ───────────────
  if (sent > 0) {
    // Usar el ID del primer admin como user_id requerido por notification_log
    const { data: firstAdmin } = await admin
      .from("profiles")
      .select("id")
      .eq("role", "admin")
      .limit(1)
      .maybeSingle()
    if (firstAdmin) {
      await admin
        .from("notification_log")
        .insert({ type: "daily_digest", ref_id: digestRefId, user_id: firstAdmin.id })
    }
  }

  return NextResponse.json({ ok: true, sent, errors, date: todayMx, testMode: TEST_MODE })
}
