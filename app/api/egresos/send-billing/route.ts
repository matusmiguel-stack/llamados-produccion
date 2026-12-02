import { NextResponse } from "next/server"
import { Resend } from "resend"
import { createAdminClient } from "../../../../lib/supabase-admin"
import { htmlDatosFacturacion } from "../../../../lib/proveedores-email"
import { createClient } from "@supabase/supabase-js"

const FROM = "Retro Casa Productora <news@retrocasaproductora.com>"

function getResend() {
  return new Resend(process.env.RESEND_API_KEY)
}

const EMPRESA_INFO: Record<string, { name: string; rfc: string; direccion: string }> = {
  retro_studio: {
    name: "Retro Studio",
    rfc: "RST070309F47",
    direccion: "Benjamin Franklin 233 mz, col. Hipódromo Condesa, Cuauhtémoc, CP 06170, Ciudad de México, México",
  },
  retro_films: {
    name: "Retro Films",
    rfc: "RFI1303229I4",
    direccion: "Benjamin Franklin 233 mz, col. Hipódromo Condesa, Cuauhtémoc, CP 06170, Ciudad de México, México",
  },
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

    const { proveedorId, items, proyectoLabel, empresa, responsableNombre } = await req.json()
    // items: [{ monto: string }]  — monto ya formateado, sin IVA

    if (!proveedorId || !items?.length) {
      return NextResponse.json({ error: "Faltan datos requeridos" }, { status: 400 })
    }

    const admin = createAdminClient()

    // Datos del proveedor (incluye actividad)
    const { data: prov, error: provErr } = await admin
      .from("proveedores")
      .select("nombre, apellido, empresa, actividad, email")
      .eq("id", proveedorId)
      .single()
    if (provErr || !prov) return NextResponse.json({ error: "Proveedor no encontrado" }, { status: 404 })
    if (!prov.email) return NextResponse.json({ error: "El proveedor no tiene email registrado" }, { status: 400 })

    // CC al responsable — buscar email por nombre (flexible: con y sin apellido materno)
    let ccEmail: string | null = null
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
      ccEmail = match?.email ?? null
    }

    const nombreLabel = prov.empresa
      ? `${prov.empresa} — ${prov.nombre} ${prov.apellido}`
      : `${prov.nombre} ${prov.apellido}`
    const saludoNombre = prov.empresa || `${prov.nombre} ${prov.apellido}`
    const actividad = prov.actividad || "Servicios"
    // Concepto = lo capturado como Rubro/Concepto en el control de egresos
    // (description de cada ítem). Fallback a la actividad del proveedor si no llega.
    const conceptos = (items as any[]).map((it) => it.concepto).filter((c) => c && String(c).trim())
    const proveedorConcepto = conceptos.length > 0 ? conceptos.join(" + ") : `${actividad} — ${nombreLabel}`
    const montoStr = items.map((it: any) => it.monto).join(" + ")

    // Separar código del nombre del proyecto para mostrarlos en dos líneas
    // proyectoLabel puede ser "RS3000 Kueski Junio", "RS3007-1 Resizing"
    // (aprobación adicional del proyecto) o sólo "Kueski Junio"
    const codeMatch = proyectoLabel.match(/^(RS\d+(?:-\d+)?)\s+(.+)$/)
    const proyectoCodigo = codeMatch ? codeMatch[1] : "—"
    const proyectoNombre = codeMatch ? codeMatch[2] : proyectoLabel

    const empresaInfo = EMPRESA_INFO[empresa] || EMPRESA_INFO.retro_studio

    const html = htmlDatosFacturacion({
      proveedorNombre: saludoNombre,
      proveedorConcepto,
      montoStr,
      proyectoLabel: proyectoNombre,
      proyectoCodigo,
      empresaLabel: empresaInfo.name,
      empresaRfc: empresaInfo.rfc,
      empresaDireccion: empresaInfo.direccion,
    })

    const resend = getResend()
    const { error: sendErr } = await resend.emails.send({
      from: FROM,
      to: prov.email,
      ...(ccEmail ? { cc: ccEmail } : {}),
      subject: `Datos de facturación — ${proyectoLabel}`,
      html,
    })

    if (sendErr) return NextResponse.json({ error: sendErr.message }, { status: 500 })

    return NextResponse.json({ ok: true, sentTo: prov.email, cc: ccEmail })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
