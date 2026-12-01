import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { Resend } from "resend"
import { createAdminClient } from "../../../../lib/supabase-admin"
import { htmlProyectoAprobado } from "../../../../lib/avisos-email"

const FROM = "Retro Casa Productora <news@retrocasaproductora.com>"

// Equipo que siempre recibe el aviso de proyecto aprobado.
const EQUIPO_EMAILS = [
  "miguel@retrocasaproductora.com",
  "rodrigo@retrocasaproductora.com",
  "ana@retrocasaproductora.com",
  "adriana@retrocasaproductora.com",
  "paulina@retrocasaproductora.com",
]

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://app.retrocasaproductora.com"

const EMPRESA_LABEL: Record<string, string> = {
  retro_studio: "Retro Studio",
  retro_films: "Retro Films",
}

function getResend() {
  return new Resend(process.env.RESEND_API_KEY)
}

function fmtMx(n: number) {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(n)
}

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get("Authorization")
    if (!authHeader) return NextResponse.json({ error: "No autorizado" }, { status: 401 })

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: { user }, error: userError } = await userClient.auth.getUser()
    if (userError || !user) return NextResponse.json({ error: "No autorizado" }, { status: 401 })

    const {
      projectId,
      projectCode,
      projectName,
      clientName,
      responsableNombre,
      empresa,
      costoSinIva,
    } = await req.json()

    const admin = createAdminClient()

    // Cliente: usar el que venga en el body o resolverlo desde el proyecto
    // (projects.client_id → clients.name), para que el correo aclare de qué
    // cliente es el proyecto aprobado.
    let cliente: string | null = clientName || null
    if (!cliente && projectId) {
      const { data: proj } = await admin
        .from("projects").select("client_id").eq("id", projectId).single()
      if (proj?.client_id) {
        const { data: cli } = await admin
          .from("clients").select("name").eq("id", proj.client_id).single()
        cliente = cli?.name ?? null
      }
    }

    // Email del responsable — buscar por nombre en employees (flexible: con y sin apellido materno)
    let responsableEmail: string | null = null
    if (responsableNombre) {
      const { data: empRows } = await admin
        .from("employees")
        .select("email, nombre, apellido_paterno, apellido_materno")
      const norm = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
      const target = norm(responsableNombre)
      const match = (empRows || []).find((e: any) => {
        const full3 = norm([e.nombre, e.apellido_paterno, e.apellido_materno].filter(Boolean).join(" "))
        const full2 = norm([e.nombre, e.apellido_paterno].filter(Boolean).join(" "))
        return full3 === target || full2 === target
      })
      responsableEmail = match?.email ?? null
    }

    // Destinatarios: equipo fijo + responsable (sin duplicados)
    const to = [...new Set([...EQUIPO_EMAILS, ...(responsableEmail ? [responsableEmail] : [])])]

    const costoNum = typeof costoSinIva === "number" ? costoSinIva : parseFloat(costoSinIva) || 0
    const empresaLabel = EMPRESA_LABEL[empresa] || empresa || "—"
    const projectUrl = projectId ? `${APP_URL}/proyectos/${projectId}` : APP_URL

    const html = htmlProyectoAprobado({
      codigo: projectCode || "—",
      nombre: projectName || "—",
      cliente: cliente || "—",
      responsable: responsableNombre || "—",
      empresaLabel,
      costo: fmtMx(costoNum),
      projectUrl,
    })

    const resend = getResend()
    const { error: sendErr } = await resend.emails.send({
      from: FROM,
      to,
      subject: `Proyecto aprobado ✓ — ${[projectCode, projectName].filter(Boolean).join(" ")}`,
      html,
    })
    if (sendErr) return NextResponse.json({ error: sendErr.message }, { status: 500 })

    return NextResponse.json({ ok: true, sentTo: to })
  } catch (err: any) {
    console.error("[notify-aprobado] error:", err?.message)
    return NextResponse.json({ error: err?.message || "Error" }, { status: 500 })
  }
}
