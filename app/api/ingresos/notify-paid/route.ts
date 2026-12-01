import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { Resend } from "resend"
import { createAdminClient } from "../../../../lib/supabase-admin"
import { htmlIngresoPagado } from "../../../../lib/avisos-email"

const FROM = "Retro Casa Productora <news@retrocasaproductora.com>"

// Equipo que recibe el aviso cuando se marca un ingreso como pagado.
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

function fmtMx(n: number) {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(n)
}

function fmtFecha(iso: string | null): string {
  if (!iso) return "—"
  const [y, m, d] = iso.split("T")[0].split("-").map(Number)
  if (!y || !m || !d) return iso
  return new Date(y, m - 1, d).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" })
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

    const { ingresoId } = await req.json()
    if (!ingresoId) return NextResponse.json({ error: "Falta ingresoId" }, { status: 400 })

    const admin = createAdminClient()

    // Fuente de verdad: releer el ingreso desde la BD
    const { data: ing, error: ingErr } = await admin
      .from("ingresos")
      .select("id, empresa, estatus, cliente_agencia, proyecto, numero_factura, subtotal, iva, fecha_pago, project_id")
      .eq("id", ingresoId)
      .single()
    if (ingErr || !ing) return NextResponse.json({ error: "Ingreso no encontrado" }, { status: 404 })
    if (ing.estatus !== "pagado") {
      return NextResponse.json({ error: "El ingreso no está marcado como pagado" }, { status: 400 })
    }

    // Etiquetas de proyecto/cliente: si está vinculado, tomar código/nombre y
    // cliente de la carpeta del proyecto (igual que la vista de ingresos).
    let proyecto = ing.proyecto || "—"
    let cliente = ing.cliente_agencia || "—"
    if (ing.project_id) {
      const { data: proj } = await admin
        .from("projects").select("name, code, client_id").eq("id", ing.project_id).single()
      if (proj) {
        // Las líneas de una aprobación adicional (RS3007-1 Resizing) conservan
        // su propio código y nombre.
        const subcodigo = /^RS\d+-\d+\s/i.test((ing.proyecto || "").trim())
        if (!subcodigo) proyecto = proj.code ? `${proj.code} ${proj.name}` : proj.name
        if (proj.client_id) {
          const { data: cli } = await admin
            .from("clients").select("name").eq("id", proj.client_id).single()
          if (cli?.name) cliente = cli.name
        }
      }
    }

    // Nombre de quien marcó el pago
    const { data: profile } = await admin
      .from("profiles").select("full_name, email").eq("id", user.id).single()
    const marcadoPor = profile?.full_name || profile?.email || user.email || "—"

    const subtotal = Number(ing.subtotal || 0)
    const iva = Number(ing.iva || 0)

    const html = htmlIngresoPagado({
      proyecto,
      cliente,
      empresaLabel: EMPRESA_LABEL[ing.empresa] || ing.empresa || "—",
      factura: ing.numero_factura || "—",
      subtotal: fmtMx(subtotal),
      totalConIva: fmtMx(subtotal + iva),
      fechaPago: fmtFecha(ing.fecha_pago),
      marcadoPor,
      ingresosUrl: `${APP_URL}/ingresos`,
    })

    const resend = new Resend(process.env.RESEND_API_KEY)
    const { error: sendErr } = await resend.emails.send({
      from: FROM,
      to: EQUIPO_EMAILS,
      subject: `Ingreso pagado ✓ — ${proyecto}`,
      html,
    })
    if (sendErr) return NextResponse.json({ error: sendErr.message }, { status: 500 })

    return NextResponse.json({ ok: true, sentTo: EQUIPO_EMAILS })
  } catch (err: any) {
    console.error("[ingresos/notify-paid] error:", err?.message)
    return NextResponse.json({ error: err?.message || "Error" }, { status: 500 })
  }
}
