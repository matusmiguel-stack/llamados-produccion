"use client"
import { PageLoader } from "../../components/PageLoader"

import Link from "next/link"
import { Fragment, useEffect, useState, useCallback, useRef } from "react"
import { supabase } from "../../lib/supabase"
import { esSubcodigo } from "../../lib/codigo-egresos"
import { requireSessionProfile } from "../../lib/session-profile"
import { AppSidebar } from "../../components/AppSidebar"
import { downloadIngresosTemplate, parseIngresosExcel } from "../../lib/ingresos-import"
import { parseNumeroFactura } from "../../lib/cfdi"
import { nombreLiquidacion } from "../../lib/liquidacion"
import { FORMAS_PAGO } from "../../lib/sat-catalogos"
import { MotivoCancelacionFields } from "../../components/facturacion/MotivoCancelacionFields"
import { TimbrarPanel, type TimbrarResultado } from "../../components/facturacion/TimbrarPanel"
import { DatosFiscalesModal } from "../../components/facturacion/DatosFiscalesModal"
import { FacturasIndependientesModal } from "../../components/facturacion/FacturasIndependientesModal"
import { ComplementosPagoModal } from "../../components/facturacion/ComplementosPagoModal"
import { COMISION_COLS, etiquetaComision, montoComision, type Comision } from "../../lib/comisiones"
import { ComisionesModal } from "../../components/ComisionesModal"

// ─── Types ────────────────────────────────────────────────────────────────────

type ComplementoIngreso = {
  id: string
  ingreso_id: string | null
  factura_uuid: string
  numero: string | null
  pdf_path: string | null
  xml_path: string | null
  monto: number
  origen: "auto" | "manual"
}

type Empresa = "retro_studio" | "retro_films"
type Estatus =
  | "en_produccion"
  | "facturado"
  | "por_cobrar"
  | "factorado"
  | "pagado"

type Ingreso = {
  id: string
  empresa: Empresa
  odc: string | null
  estatus: Estatus
  cliente_agencia: string
  responsable: string | null
  proyecto: string
  numero_factura: string | null
  subtotal: number
  iva: number
  fecha_aprox_pago: string | null
  fecha_pago: string | null
  mes_cierre: string | null
  notas: string | null
  created_at: string
  project_id: string | null
  quote_id: string | null
  // Proyecto de origen de una línea "… - Liquidación": solo para el hipervínculo,
  // la línea sigue siendo un ingreso manual (editable por finanzas).
  liquidacion_project_id: string | null
  // Factura timbrada desde la app (Facturapi); null si vino de Orderly
  facturapi_id: string | null
  receptor_fiscal_id: string | null
  factura_uuid: string | null
  factura_xml_path: string | null
  factura_pdf_path: string | null
  factura_metodo_pago: string | null   // PUE | PPD (PPD lleva complemento al cobrar)
}

type IngresoForm = {
  empresa: Empresa
  odc: string
  estatus: Estatus
  cliente_agencia: string
  responsable: string
  proyecto: string
  numero_factura: string
  subtotal: string
  iva: string
  fecha_aprox_pago: string
  fecha_pago: string
  mes_cierre: string
  notas: string
}

const emptyForm: IngresoForm = {
  empresa: "retro_studio",
  odc: "",
  estatus: "en_produccion",
  cliente_agencia: "",
  responsable: "",
  proyecto: "",
  numero_factura: "",
  subtotal: "",
  iva: "",
  fecha_aprox_pago: "",
  fecha_pago: "",
  mes_cierre: "",
  notas: "",
}

// ─── Status config ────────────────────────────────────────────────────────────

const ESTATUS: Record<Estatus, { label: string; color: string; bg: string; border: string }> = {
  en_produccion:    { label: "En Producción",       color: "#B25000", bg: "rgba(245,158,11,0.15)", border: "rgba(251,191,36,0.25)" },
  facturado:        { label: "Facturado",            color: "#1D1D1F", bg: "rgba(0,0,0,0.05)", border: "rgba(0,0,0,0.12)" },
  por_cobrar:       { label: "Por Cobrar",           color: "#C2410C", bg: "rgba(249,115,22,0.15)", border: "rgba(251,146,60,0.25)" },
  factorado:        { label: "Factorado",            color: "#C93F5D", bg: "rgba(236,72,153,0.12)", border: "rgba(244,114,182,0.25)" },
  pagado:           { label: "Pagado",               color: "#248A3D", bg: "rgba(16,185,129,0.15)", border: "rgba(74,222,128,0.25)" },
}

// Día desde el que la app emite complementos de pago (antes se hacían en Orderly)
const COMPLEMENTOS_DESDE = "2026-10-27"

const MESES = [
  "Enero","Febrero","Marzo","Abril","Mayo","Junio",
  "Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre",
]

type Empleado = { id: string; nombre: string; apellido_paterno: string | null; apellido_materno: string | null; nickname: string | null }
const empFullName = (e: Empleado) => [e.nombre, e.apellido_paterno, e.apellido_materno].filter(Boolean).join(" ")
const empNick = (e: Empleado) => e.nickname?.trim() || e.nombre

type ProjectOption = {
  id: string
  name: string
  code: string | null
  responsable: string | null
  clientName: string
}

function fmt(n: number) {
  return n.toLocaleString("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 2 })
}

function fmtDateField(s: string | null): string {
  if (!s) return "—"
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return new Date(s + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" })
  }
  return s
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function IngresosPage() {
  const [profile, setProfile]     = useState<any>(null)
  const [user, setUser]           = useState<any>(null)
  const [isMobile, setIsMobile]   = useState(false)
  const [menuOpen, setMenuOpen]   = useState(false)
  const [ingresos, setIngresos]   = useState<Ingreso[]>([])
  // Comisiones por cotización (las captura el admin en Control de egresos)
  const [comisionesPorQuote, setComisionesPorQuote] = useState<Record<string, Comision[]>>({})
  // Comisiones que el admin está editando desde aquí (de la línea de un ingreso)
  const [comEdit, setComEdit] = useState<{ row: Ingreso; editar: Comision | null } | null>(null)
  const [empleados, setEmpleados] = useState<Empleado[]>([])
  const [loading, setLoading]     = useState(true)

  // Mostrar el nickname del responsable a partir del valor guardado (nombre completo o ya nickname)
  function responsableLabel(value: string | null): string {
    if (!value) return "—"
    const match = empleados.find(e => empFullName(e) === value)
    return match ? empNick(match) : value
  }

  const [activeEmpresa, setActiveEmpresa] = useState<Empresa>("retro_studio")
  const [filtroEstatus, setFiltroEstatus] = useState<Estatus | "todos">("todos")
  const [sortKey, setSortKey] = useState<string | null>("cliente")
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc")

  // Columnas ordenables: key + cómo extraer el valor de cada fila
  const SORT_ACCESSORS: Record<string, (r: Ingreso) => string | number | null> = {
    estatus:    r => r.estatus,
    odc:        r => r.odc,
    cliente:    r => r.cliente_agencia,
    responsable:r => r.responsable,
    proyecto:   r => r.proyecto,
    factura:    r => r.numero_factura,
    subtotal:   r => r.subtotal,
    iva:        r => r.iva,
    total:      r => r.subtotal + r.iva,
    fecha:      r => r.fecha_pago || r.fecha_aprox_pago,
    mes:        r => r.mes_cierre,
  }

  function toggleSort(key: string) {
    if (sortKey === key) {
      setSortDir(d => (d === "asc" ? "desc" : "asc"))
    } else {
      setSortKey(key)
      setSortDir("asc")
    }
  }

  const [projects, setProjects]     = useState<ProjectOption[]>([])

  const [showModal, setShowModal]   = useState(false)
  const [editingId, setEditingId]   = useState<string | null>(null)
  const [form, setForm]             = useState<IngresoForm>(emptyForm)
  const [saving, setSaving]         = useState(false)
  const [importing, setImporting]   = useState(false)
  const fileInputRef                = useRef<HTMLInputElement>(null)
  const [payModal, setPayModal]     = useState<{ row: Ingreso; label: string; fecha: string } | null>(null)
  const [paying, setPaying]         = useState(false)
  // Pago parcial: crea una línea "… - Liquidación" con lo que falta por cobrar.
  // Monto (sin IVA) y porcentaje van sincronizados, igual que en facturación.
  const [payParcial, setPayParcial] = useState(false)
  const [payMonto, setPayMonto]     = useState("")
  const [payPct, setPayPct]         = useState("")
  // Pago en efectivo sin factura: la parte pagada se registra con IVA 0.
  const [paySinIva, setPaySinIva]   = useState(false)
  const [facturarModal, setFacturarModal] = useState<{ id: string; label: string; subtotal: number; row: Ingreso; refacturar?: { uuid: string; numero: string | null; enApp: boolean } } | null>(null)
  // "timbrar" = generar el CFDI desde la app; "subir" = XML/PDF hechos fuera
  const [facModo, setFacModo]       = useState<"timbrar" | "subir">("timbrar")
  const [facAmbiente, setFacAmbiente] = useState<Record<string, "pruebas" | "real" | null>>({})
  const [datosFiscalesOpen, setDatosFiscalesOpen] = useState(false)
  const [independientesOpen, setIndependientesOpen] = useState(false)
  const [cancelModal, setCancelModal] = useState<{ row: Ingreso; label: string; motivo: string; sustituidaPor: string } | null>(null)
  const [cancelando, setCancelando] = useState(false)
  // Complementos de pago VIGENTES (facturas PPD): los automáticos van ligados a
  // su línea (ingreso_id); los hechos a mano, solo a la factura (factura_uuid).
  const [complementos, setComplementos] = useState<ComplementoIngreso[]>([])
  const [complementosOpen, setComplementosOpen] = useState(false)
  const [payComplemento, setPayComplemento] = useState(true)
  const [payForma, setPayForma] = useState("03")
  const [complementoModal, setComplementoModal] = useState<{ row: Ingreso; label: string; forma: string } | null>(null)
  const [emitiendo, setEmitiendo] = useState(false)
  const [facXml, setFacXml]         = useState<File | null>(null)
  const [facPdf, setFacPdf]         = useState<File | null>(null)
  const [facNumero, setFacNumero]   = useState("")
  const [facNumeroAuto, setFacNumeroAuto] = useState(false)
  // Facturación parcial: monto (sin IVA) y porcentaje van sincronizados
  const [facParcial, setFacParcial] = useState(false)
  const [facMonto, setFacMonto]     = useState("")
  const [facPct, setFacPct]         = useState("")
  const [facturando, setFacturando] = useState(false)

  // ── Mobile detection ────────────────────────────────────────────────────────
  useEffect(() => {
    function check() { setIsMobile(window.innerWidth < 768) }
    check()
    window.addEventListener("resize", check)
    return () => window.removeEventListener("resize", check)
  }, [])

  // ── Load ────────────────────────────────────────────────────────────────────
  const loadPage = useCallback(async () => {
    const auth = await requireSessionProfile()
    if (!auth) return
    if (!["admin", "finanzas"].includes(auth.profile.role)) { window.location.href = "/"; return }
    setProfile(auth.profile)
    setUser(auth.session.user)

    const [{ data }, { data: projs }, { data: emps }, { data: comps }, { data: coms }] = await Promise.all([
      supabase.from("ingresos").select("*").order("created_at", { ascending: false }),
      supabase.from("projects").select("id, name, code, responsable, clients(name)").order("name"),
      supabase.from("employees").select("id, nombre, apellido_paterno, apellido_materno, nickname").order("nombre"),
      supabase.from("complementos_pago")
        .select("id, ingreso_id, factura_uuid, numero, pdf_path, xml_path, monto, origen")
        .eq("estatus", "vigente").order("parcialidad"),
      supabase.from("comisiones").select(COMISION_COLS).order("created_at"),
    ])
    const porQuote: Record<string, Comision[]> = {}
    for (const c of (coms || []) as Comision[]) (porQuote[c.quote_id] ||= []).push(c)
    setComisionesPorQuote(porQuote)
    setComplementos(((comps || []) as any[]).map(c => ({ ...c, monto: Number(c.monto) })))
    setEmpleados(emps || [])
    setIngresos((data || []) as Ingreso[])
    setProjects((projs || []).map((p: any) => ({
      id: p.id,
      name: p.name,
      code: p.code || null,
      responsable: p.responsable || null,
      clientName: (p.clients as any)?.name || "",
    })))
    setLoading(false)
  }, [])

  useEffect(() => { loadPage() }, [loadPage])

  // Abre el PDF/XML de una factura (o complemento) guardado en storage.
  // La pestaña se abre antes del fetch para que Safari no la bloquee.
  async function abrirArchivo(path: string) {
    const w = window.open("", "_blank")
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch("/api/facturas/admin", {
        method: "POST",
        headers: { Authorization: `Bearer ${session?.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "download", path }),
      })
      const d = await res.json()
      if (!res.ok || d.error) throw new Error(d.error || `Error ${res.status}`)
      if (w) w.location.href = d.url
      else window.open(d.url, "_blank")
    } catch (e: any) {
      w?.close()
      alert("No se pudo abrir el archivo: " + e.message)
    }
  }

  // Folio de la factura: abre el PDF; al lado, el XML y el complemento de pago si hay.
  function facturaLinks(r: Ingreso) {
    if (!r.numero_factura) return "—"
    const comps = complementosDe(r)
    const link = (path: string, label: string, title: string, key?: string) => (
      <button key={key} onClick={() => abrirArchivo(path)} style={archivoLinkStyle} title={title}>{label}</button>
    )
    return (
      <span style={{ display: "inline-flex", gap: 6, alignItems: "baseline", flexWrap: "wrap" }}>
        {r.factura_pdf_path ? link(r.factura_pdf_path, r.numero_factura, "Abrir el PDF de la factura") : r.numero_factura}
        {r.factura_xml_path && link(r.factura_xml_path, "XML", "Descargar el XML de la factura")}
        {comps.flatMap(c => {
          const nombre = `Complemento de pago${c.numero ? " " + c.numero : ""} por ${fmt(c.monto)}${c.origen === "manual" ? " (hecho a mano)" : ""}`
          return [
            c.pdf_path && link(c.pdf_path, comps.length > 1 && c.numero ? `Compl. ${c.numero}` : "Compl.", `${nombre} (PDF)`, `${c.id}-pdf`),
            c.xml_path && link(c.xml_path, "XML", `${nombre} (XML)`, `${c.id}-xml`),
          ]
        })}
      </span>
    )
  }

  // ¿Qué empresas ya tienen Facturapi conectado (y en qué ambiente)?
  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      const res = await fetch("/api/facturacion/estado", { headers: { Authorization: `Bearer ${session.access_token}` } })
      if (res.ok) setFacAmbiente(await res.json())
    })()
  }, [])

  // Facturas de Orderly subidas sin leer su método de pago (PUE/PPD): se
  // clasifican una vez para que las PPD pidan su complemento al cobrarse.
  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      try {
        const res = await fetch("/api/facturacion/complementos", {
          method: "POST",
          headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "sincronizar" }),
        })
        const d = await res.json()
        if (res.ok && d.actualizados > 0) loadPage()
      } catch { /* no bloquea la página */ }
    })()
  }, [loadPage])

  // ── Auto-calculate IVA ──────────────────────────────────────────────────────
  function handleSubtotalChange(val: string) {
    const n = parseFloat(val.replace(/,/g, ""))
    const iva = isNaN(n) ? "" : (n * 0.16).toFixed(2)
    setForm(f => ({ ...f, subtotal: val, iva }))
  }

  // ── Open modal ──────────────────────────────────────────────────────────────
  function openCreate() {
    setEditingId(null)
    setForm({ ...emptyForm, empresa: activeEmpresa })
    setShowModal(true)
  }

  // ── Importar desde Excel ──────────────────────────────────────────────────
  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = "" // permitir re-subir el mismo archivo
    if (!file) return
    setImporting(true)
    try {
      const rows = await parseIngresosExcel(file)
      if (!confirm(`Se importarán ${rows.length} ingreso${rows.length !== 1 ? "s" : ""}. ¿Continuar?`)) {
        setImporting(false)
        return
      }
      const payload = rows.map(r => ({ ...r, updated_at: new Date().toISOString() }))
      const { error } = await supabase.from("ingresos").insert(payload)
      if (error) throw error
      alert(`✓ ${rows.length} ingreso${rows.length !== 1 ? "s" : ""} importado${rows.length !== 1 ? "s" : ""} correctamente.`)
      loadPage()
    } catch (err: any) {
      alert("Error al importar: " + err.message)
    } finally {
      setImporting(false)
    }
  }

  function openEdit(r: Ingreso) {
    setEditingId(r.id)
    setForm({
      empresa:          r.empresa,
      odc:              r.odc || "",
      estatus:          r.estatus,
      cliente_agencia:  r.cliente_agencia,
      responsable:      r.responsable || "",
      proyecto:         proyectoLabel(r),
      numero_factura:   r.numero_factura || "",
      subtotal:         String(r.subtotal),
      iva:              String(r.iva),
      fecha_aprox_pago: r.fecha_aprox_pago || "",
      fecha_pago:       r.fecha_pago || "",
      mes_cierre:       r.mes_cierre || "",
      notas:            r.notas || "",
    })
    setShowModal(true)
  }

  // Nombre del proyecto a mostrar: para ingresos vinculados se toma SIEMPRE del
  // proyecto (código + nombre), así coincide con la sección de Proyectos y no
  // depende de un texto que pueda quedar desactualizado.
  // Excepción: las líneas de una aprobación adicional (RS3007-1 Resizing) llevan
  // su propio código y nombre, que no son los del proyecto.
  function proyectoLabel(r: Ingreso): string {
    if (esSubcodigo((r.proyecto || "").trim().split(/\s+/)[0])) return r.proyecto
    if (r.project_id) {
      const p = projects.find(x => x.id === r.project_id)
      if (p) return p.code ? `${p.code} ${p.name}` : p.name
    }
    return r.proyecto
  }

  // Cliente a mostrar: para ingresos vinculados se toma SIEMPRE de la carpeta
  // del cliente en Proyectos (un trigger en la BD también lo mantiene escrito
  // en cliente_agencia, pero así se refleja al instante sin recargar).
  function clienteLabel(r: Ingreso): string {
    if (r.project_id) {
      const p = projects.find(x => x.id === r.project_id)
      if (p?.clientName) return p.clientName
    }
    return r.cliente_agencia
  }

  // ── Save ────────────────────────────────────────────────────────────────────
  async function handleSave() {
    if (!form.cliente_agencia.trim() || !form.proyecto.trim()) {
      alert("Cliente/Agencia y Proyecto son obligatorios.")
      return
    }
    setSaving(true)
    // Para ingresos vinculados, el nombre del proyecto se toma SIEMPRE del proyecto
    // (código + nombre), nunca del texto editado — así no se puede cambiar el código.
    const linkedForSave = editingId ? ingresos.find(r => r.id === editingId) : null
    const linkedSave = !!linkedForSave?.project_id
    const proyectoFinal = linkedSave ? proyectoLabel(linkedForSave!) : form.proyecto.trim()
    // Campos comunes editables por admin (ligado o no). El cliente NO va aquí:
    // en ingresos ligados lo dicta la carpeta del cliente (trigger en la BD).
    const comun = {
      empresa:          form.empresa,
      odc:              form.odc.trim() || null,
      estatus:          form.estatus,
      numero_factura:   form.numero_factura.trim() || null,
      fecha_aprox_pago: form.fecha_aprox_pago.trim() || null,
      fecha_pago:       form.fecha_pago.trim() || null,
      mes_cierre:       form.mes_cierre || null,
      notas:            form.notas.trim() || null,
      updated_at:       new Date().toISOString(),
    }
    // Solo campos operativos (estatus, ODC, factura, fechas, notas) — es lo
    // único editable en ingresos LIGADOS, cuyos montos/nombres dicta la
    // cotización aprobada.
    const operativos = {
      odc:              form.odc.trim() || null,
      estatus:          form.estatus,
      numero_factura:   form.numero_factura.trim() || null,
      fecha_aprox_pago: form.fecha_aprox_pago.trim() || null,
      fecha_pago:       form.fecha_pago.trim() || null,
      mes_cierre:       form.mes_cierre || null,
      notas:            form.notas.trim() || null,
      updated_at:       new Date().toISOString(),
    }
    // Ligado: admin puede tocar empresa (se sincroniza al proyecto), finanzas
    // solo lo operativo. Manual (sin proyecto): admin y finanzas capturan todo.
    const payload = linkedSave
      ? (isAdmin ? comun : operativos)
      : {
          ...comun,
          cliente_agencia: form.cliente_agencia.trim(),
          responsable: form.responsable.trim() || null,
          proyecto:    proyectoFinal,
          subtotal:    parseFloat(form.subtotal) || 0,
          iva:         parseFloat(form.iva) || 0,
        }
    // Si el estatus pasa a "pagado" desde este formulario, también hay que
    // avisar por correo (igual que el botón "Marcar como pagado"). Solo cuando
    // hay transición real a pagado, para no reenviar al editar uno ya pagado.
    let paidIngresoId: string | null = null
    if (editingId) {
      const prevEstatus = ingresos.find(r => r.id === editingId)?.estatus
      const { error } = await supabase.from("ingresos").update(payload as any).eq("id", editingId)
      if (error) { alert(error.message); setSaving(false); return }
      if (form.estatus === "pagado" && prevEstatus !== "pagado") paidIngresoId = editingId
      // Mantener sincronizada la empresa con el proyecto vinculado: la información
      // general del evento lee project.empresa, así que sin esto el cambio de
      // empresa aquí no se reflejaba en el proyecto. (Solo admin cambia empresa.)
      const linkedProjectId = ingresos.find(r => r.id === editingId)?.project_id
      if (isAdmin && linkedProjectId) {
        await supabase.from("projects").update({ empresa: form.empresa }).eq("id", linkedProjectId)
      }
    } else {
      const { data, error } = await supabase.from("ingresos").insert(payload as any).select("id").single()
      if (error) { alert(error.message); setSaving(false); return }
      if (form.estatus === "pagado" && data?.id) paidIngresoId = data.id
    }
    setSaving(false)
    setShowModal(false)
    if (paidIngresoId) await notifyIngresoPaid(paidIngresoId)
    loadPage()
  }

  // ── Delete ──────────────────────────────────────────────────────────────────
  async function handleDelete(id: string) {
    if (!confirm("¿Eliminar este ingreso?")) return
    await supabase.from("ingresos").delete().eq("id", id)
    loadPage()
  }

  // ── Marcar facturado (exige XML + PDF; el número sale del CFDI) ──────────────
  function openFacturarModal(r: Ingreso) {
    setFacturarModal({ id: r.id, label: proyectoLabel(r), subtotal: Number(r.subtotal ?? 0), row: r })
    setFacModo(facAmbiente[r.empresa] ? "timbrar" : "subir")
    setFacXml(null)
    setFacPdf(null)
    setFacNumero("")
    setFacNumeroAuto(false)
    setFacParcial(false)
    setFacMonto("")
    setFacPct("")
  }

  // Monto y porcentaje sincronizados sobre el subtotal original (sin IVA)
  function onFacMonto(v: string) {
    setFacMonto(v)
    const n = parseFloat(v)
    const st = facturarModal?.subtotal || 0
    setFacPct(Number.isFinite(n) && st > 0 ? String(Math.round((n / st) * 10000) / 100) : "")
  }
  function onFacPct(v: string) {
    setFacPct(v)
    const n = parseFloat(v)
    const st = facturarModal?.subtotal || 0
    setFacMonto(Number.isFinite(n) && st > 0 ? String(Math.round(st * n) / 100) : "")
  }

  // Al elegir el XML se lee el número (Serie + Folio) y se llena el campo. No
  // todos los CFDI traen Serie/Folio, por eso el campo queda editable.
  async function onPickFacXml(file: File | null) {
    setFacXml(file)
    if (!file) return
    try {
      const numero = parseNumeroFactura(await file.text())
      if (numero) {
        setFacNumero(numero)
        setFacNumeroAuto(true)
      } else {
        setFacNumeroAuto(false)
      }
    } catch {
      setFacNumeroAuto(false)
    }
  }

  async function confirmarFacturado() {
    if (!facturarModal) return
    if (!facXml || !facPdf) {
      alert("Sube el XML y el PDF de la factura")
      return
    }
    if (!facNumero.trim()) {
      alert("Falta el número de factura")
      return
    }
    const montoParcial = facParcial ? parseFloat(facMonto) : null
    if (facParcial) {
      if (!montoParcial || !Number.isFinite(montoParcial) || montoParcial <= 0) {
        alert("Indica el monto (sin IVA) o el porcentaje a facturar")
        return
      }
      if (montoParcial >= facturarModal.subtotal) {
        alert("El monto parcial debe ser menor al subtotal. Para facturar todo, desmarca la parcialidad.")
        return
      }
    }
    setFacturando(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const fd = new FormData()
      fd.append("ingresoId", facturarModal.id)
      fd.append("xml", facXml)
      fd.append("pdf", facPdf)
      fd.append("numeroFactura", facNumero.trim())
      fd.append("label", facturarModal.label)
      if (facParcial && montoParcial) fd.append("parcialSubtotal", String(montoParcial))
      const res = await fetch("/api/ingresos/facturar", {
        method: "POST",
        headers: { Authorization: `Bearer ${session?.access_token}` },
        body: fd,
      })
      const data = await res.json()
      if (!res.ok || data.error) {
        alert(data.error || `Error ${res.status}`)
        return
      }
      setFacturarModal(null)
      loadPage()
    } catch (err: any) {
      alert("Error al facturar: " + err.message)
    } finally {
      setFacturando(false)
    }
  }

  // ── Refacturar: timbrar una factura nueva que sustituye a la actual (04) y
  // cancelar la anterior con motivo 01 (la API lo hace si se timbró en la app)
  function openRefacturar(r: Ingreso) {
    if (!r.factura_uuid) return
    openFacturarModal(r)
    setFacturarModal({
      id: r.id, label: proyectoLabel(r), subtotal: Number(r.subtotal ?? 0), row: r,
      refacturar: { uuid: r.factura_uuid.toUpperCase(), numero: r.numero_factura, enApp: !!r.facturapi_id },
    })
    setFacModo("timbrar")
  }

  // Receptor de la factura más reciente del mismo cliente (para prellenar)
  function receptorSugerido(r: Ingreso): string | null {
    const cliente = clienteLabel(r)
    return ingresos
      .filter(x => x.receptor_fiscal_id && clienteLabel(x) === cliente)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.receptor_fiscal_id ?? null
  }

  function onTimbrado(d: TimbrarResultado) {
    const partes = [`Factura ${d.numeroFactura} timbrada por ${fmt(d.total)}${d.pruebas ? " (modo pruebas)" : ""}.`]
    if (d.correo) partes.push(`Se envió a ${d.correo}.`)
    if (d.correoFallo) partes.push("No se pudo enviar el correo; descárgala y mándala a mano.")
    if (d.remanente) partes.push(`Se creó "${d.remanente.proyecto}" por ${fmt(d.remanente.subtotal)}.`)
    if (d.sustitucion) partes.push(d.sustitucion.mensaje)
    alert(partes.join("\n"))
    setFacturarModal(null)
    loadPage()
  }

  // ── Cancelar una factura timbrada desde la app ───────────────────────────────
  async function confirmarCancelacion() {
    if (!cancelModal) return
    setCancelando(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch("/api/ingresos/cancelar-factura", {
        method: "POST",
        headers: { Authorization: `Bearer ${session?.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ingresoId: cancelModal.row.id, motivo: cancelModal.motivo, sustituidaPor: cancelModal.sustituidaPor }),
      })
      const d = await res.json()
      if (!res.ok || d.error) throw new Error(d.error || `Error ${res.status}`)
      alert(d.pendiente ? d.mensaje : `Factura ${d.cancelada} cancelada. El ingreso regresó a "En Producción".`)
      setCancelModal(null)
      loadPage()
    } catch (e: any) {
      alert("No se pudo cancelar: " + e.message)
    } finally {
      setCancelando(false)
    }
  }

  // ── Marcar pago (cambia estatus a pagado + fecha de pago) ────────────────────
  function openPayModal(r: Ingreso) {
    setPayModal({ row: r, label: proyectoLabel(r), fecha: new Date().toLocaleDateString("sv") })
    setPayParcial(false)
    setPayMonto("")
    setPayPct("")
    setPaySinIva(false)
    // Si ya se le hizo un complemento a mano a esta factura, quizá ya ampara
    // este cobro: no se emite otro salvo que lo marquen.
    setPayComplemento(manualesDeFactura(r).length === 0)
    setPayForma("03")
  }

  // ¿Esta línea cobrada necesita complemento de pago? (factura PPD con XML)
  const esPPD = (r: Ingreso) => r.factura_metodo_pago === "PPD" && !!r.factura_xml_path
  const mismaFactura = (a: string | null, b: string | null) => !!a && !!b && a.toUpperCase() === b.toUpperCase()
  // Complementos de la línea: el suyo (automático) y los hechos a mano a su factura
  const complementosDe = (r: Ingreso) =>
    complementos.filter(c => c.ingreso_id === r.id || (!c.ingreso_id && mismaFactura(c.factura_uuid, r.factura_uuid)))
  const manualesDeFactura = (r: Ingreso) => complementos.filter(c => c.origen === "manual" && mismaFactura(c.factura_uuid, r.factura_uuid))
  // Saldo de la factura: lo que suman sus líneas menos lo ya amparado por complementos
  const saldoFactura = (r: Ingreso) => {
    if (!r.factura_uuid) return 0
    const total = ingresos.filter(i => mismaFactura(i.factura_uuid, r.factura_uuid)).reduce((s, i) => s + Number(i.subtotal) + Number(i.iva), 0)
    const pagado = complementos.filter(c => mismaFactura(c.factura_uuid, r.factura_uuid)).reduce((s, c) => s + c.monto, 0)
    return Math.round((total - pagado) * 100) / 100
  }
  // Solo pagos desde que la app emite complementos: los anteriores se hicieron en Orderly
  const faltaComplemento = (r: Ingreso) =>
    r.estatus === "pagado" && esPPD(r) && !complementos.some(c => c.ingreso_id === r.id) &&
    (r.fecha_pago || "") >= COMPLEMENTOS_DESDE && saldoFactura(r) > 0.01

  // Emite el complemento de pago de un ingreso ya pagado. Devuelve el mensaje
  // para el usuario (no lanza: el pago ya quedó guardado).
  async function emitirComplemento(ingresoId: string, formaPago: string): Promise<{ ok: boolean; msg: string }> {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch("/api/ingresos/complemento-pago", {
        method: "POST",
        headers: { Authorization: `Bearer ${session?.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ingresoId, formaPago }),
      })
      const d = await res.json()
      if (!res.ok || d.error) return { ok: false, msg: d.error || `Error ${res.status}` }
      return {
        ok: true,
        msg: `Complemento de pago ${d.numero} emitido${d.pruebas ? " (modo pruebas)" : ""}: parcialidad ${d.parcialidad}, pagado ${fmt(d.monto)}, saldo pendiente de la factura ${fmt(d.saldoInsoluto)}.`,
      }
    } catch (e: any) {
      return { ok: false, msg: e.message }
    }
  }

  async function confirmarComplemento() {
    if (!complementoModal) return
    setEmitiendo(true)
    const r = await emitirComplemento(complementoModal.row.id, complementoModal.forma)
    setEmitiendo(false)
    alert(r.ok ? r.msg : "No se pudo emitir el complemento: " + r.msg)
    if (r.ok) { setComplementoModal(null); loadPage() }
  }

  function onPayMonto(v: string) {
    setPayMonto(v)
    const n = parseFloat(v)
    const st = payModal?.row.subtotal || 0
    setPayPct(Number.isFinite(n) && st > 0 ? String(Math.round((n / st) * 10000) / 100) : "")
  }

  function onPayPct(v: string) {
    setPayPct(v)
    const n = parseFloat(v)
    const st = payModal?.row.subtotal || 0
    setPayMonto(Number.isFinite(n) && st > 0 ? String(Math.round(st * (n / 100) * 100) / 100) : "")
  }

  // Avisa por correo al equipo que un ingreso se marcó como pagado.
  // No bloquea la UX, pero SÍ avisa si el correo falla (antes se tragaba el
  // error en silencio y no había forma de saber que no se envió).
  async function notifyIngresoPaid(ingresoId: string) {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch("/api/ingresos/notify-paid", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ ingresoId }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        console.error("[notify-paid] no se envió:", res.status, data?.error)
        alert("El pago se guardó, pero el correo de aviso no se pudo enviar: " + (data?.error || `error ${res.status}`))
      }
    } catch (err: any) {
      console.error("[notify-paid] error de red:", err?.message)
      alert("El pago se guardó, pero no se pudo contactar al servicio de correo.")
    }
  }

  async function confirmarPago() {
    if (!payModal) return
    if (!payModal.fecha) { alert("Selecciona la fecha de pago."); return }

    const r = payModal.row
    const subtotalOriginal = Number(r.subtotal) || 0
    const ivaOriginal = Number(r.iva) || 0

    // Monto pagado (sin IVA): el capturado si es parcial, o todo el subtotal.
    let parcial: number | null = null
    if (payParcial) {
      parcial = parseFloat(payMonto)
      if (!Number.isFinite(parcial) || parcial <= 0) {
        alert("Indica el monto pagado (sin IVA).")
        return
      }
      if (parcial >= subtotalOriginal) {
        alert("El monto parcial debe ser menor al subtotal. Para registrar el pago completo, desmarca la parcialidad.")
        return
      }
    }

    // IVA de la parte pagada: 0 si fue en efectivo sin factura; si no, la
    // proporción que le toca. El remanente SIEMPRE conserva su IVA proporcional.
    const montoPagado = parcial ?? subtotalOriginal
    const ivaProporcional = subtotalOriginal > 0
      ? Math.round(ivaOriginal * (montoPagado / subtotalOriginal) * 100) / 100
      : 0
    const ivaPagado = paySinIva ? 0 : ivaProporcional

    setPaying(true)
    const { data: guardado, error } = await supabase
      .from("ingresos")
      .update({
        estatus: "pagado",
        fecha_pago: payModal.fecha,
        ...(parcial != null ? { subtotal: parcial } : {}),
        // Solo tocamos el IVA si cambió (parcial o pago sin factura)
        ...(parcial != null || paySinIva ? { iva: ivaPagado } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", payModal.row.id)
      .select("subtotal, iva")
      .single()
    if (error) { setPaying(false); alert(error.message); return }

    // Seguro: la base puede revertir el monto en silencio (así pasó con el
    // candado de finanzas en ingresos ligados). Si el monto guardado no es el
    // esperado, se deshace el pago antes de crear el remanente, para no dejar
    // la línea "pagada" con el monto completo y un remanente aparte.
    const subtotalEsperado = parcial ?? subtotalOriginal
    const ivaEsperado = (parcial != null || paySinIva) ? ivaPagado : ivaOriginal
    if (Math.abs(Number(guardado?.subtotal) - subtotalEsperado) > 0.009 || Math.abs(Number(guardado?.iva) - ivaEsperado) > 0.009) {
      await supabase.from("ingresos")
        .update({ estatus: r.estatus, fecha_pago: r.fecha_pago, updated_at: new Date().toISOString() })
        .eq("id", payModal.row.id)
      setPaying(false)
      alert("No se registró el pago: la base no aceptó el cambio de monto de la línea (quedó como estaba). Avísale a Miguel.")
      return
    }

    // Línea del remanente ("… - Liquidación"), con el mismo hipervínculo al
    // proyecto. Va DESVINCULADA (liquidacion_project_id, no project_id), así no
    // afecta al proyecto, la cotización ni los egresos.
    if (parcial != null) {
      const nombreRem = nombreLiquidacion(payModal.label)
      const subtotalRem = Math.round((subtotalOriginal - parcial) * 100) / 100
      const ivaRem = Math.round((ivaOriginal - ivaProporcional) * 100) / 100
      // Un segundo antes que el original: la lista ordena por fecha descendente,
      // así el remanente aparece justo ABAJO de la línea pagada.
      const createdRem = new Date(new Date(r.created_at).getTime() - 1000).toISOString()
      const { error: insErr } = await supabase.from("ingresos").insert({
        empresa: r.empresa,
        cliente_agencia: r.cliente_agencia,
        responsable: r.responsable,
        proyecto: nombreRem,
        liquidacion_project_id: r.project_id ?? r.liquidacion_project_id ?? null,
        subtotal: subtotalRem,
        iva: ivaRem,
        // Conserva el estatus que traía: si ya estaba facturado, lo que falta
        // sigue facturado y pendiente de cobro.
        estatus: r.estatus,
        // Si ya estaba facturado, lo que falta sigue amparado por la misma
        // factura (para su complemento de pago cuando se cobre).
        ...(r.factura_uuid ? {
          numero_factura: r.numero_factura,
          factura_uuid: r.factura_uuid,
          factura_xml_path: r.factura_xml_path,
          factura_pdf_path: r.factura_pdf_path,
          facturapi_id: r.facturapi_id,
          factura_metodo_pago: r.factura_metodo_pago,
          receptor_fiscal_id: r.receptor_fiscal_id,
        } : {}),
        mes_cierre: r.mes_cierre,
        fecha_aprox_pago: r.fecha_aprox_pago,
        notas: `Remanente del pago del ${payModal.fecha}`,
        created_at: createdRem,
        updated_at: new Date().toISOString(),
      })
      if (insErr) {
        setPaying(false)
        alert(`El pago se guardó, pero no se pudo crear la línea de liquidación: ${insErr.message}`)
        setPayModal(null)
        loadPage()
        return
      }
    }

    setPaying(false)
    await notifyIngresoPaid(payModal.row.id)

    // Factura PPD: complemento de pago por lo cobrado
    if (esPPD(r) && payComplemento && !paySinIva) {
      const c = await emitirComplemento(r.id, payForma)
      alert(c.ok ? c.msg : `El pago se guardó, pero no se pudo emitir el complemento de pago: ${c.msg}\n\nPuedes reintentarlo con el botón Complemento de la línea.`)
    }

    setPayModal(null)
    loadPage()
  }

  // ── Filtered rows ───────────────────────────────────────────────────────────
  const filteredRows = ingresos.filter(r =>
    r.empresa === activeEmpresa &&
    (filtroEstatus === "todos" || r.estatus === filtroEstatus)
  )

  const rows = (() => {
    // Orden por defecto (columna Cliente): compuesto en 3 niveles —
    // 1) Cliente/Agencia alfabético, 2) Status (pagado → por cobrar → vencido),
    // 3) Proyecto alfabético (RS de menor a mayor, comparación numérica).
    if (sortKey === "cliente") {
      const todayISO = new Date().toISOString().split("T")[0]
      const statusRank = (r: Ingreso) => {
        if (r.estatus === "pagado") return 0                 // pagado primero
        const fechaRef = r.fecha_pago || r.fecha_aprox_pago
        const overdue = !!fechaRef && fechaRef < todayISO
        return overdue ? 2 : 1                               // vencido al final, por cobrar en medio
      }
      const dir = sortDir === "asc" ? 1 : -1
      const cmp = (x: string | null, y: string | null) =>
        String(x ?? "").localeCompare(String(y ?? ""), "es", { numeric: true, sensitivity: "base" })
      return [...filteredRows].sort((a, b) => {
        const c = cmp(a.cliente_agencia, b.cliente_agencia)
        if (c !== 0) return c * dir
        const s = statusRank(a) - statusRank(b)
        if (s !== 0) return s
        return cmp(a.proyecto, b.proyecto)
      })
    }

    if (!sortKey) return filteredRows
    const accessor = SORT_ACCESSORS[sortKey]
    if (!accessor) return filteredRows
    const dir = sortDir === "asc" ? 1 : -1
    return [...filteredRows].sort((a, b) => {
      const va = accessor(a)
      const vb = accessor(b)
      // Vacíos siempre al final, sin importar la dirección
      const aEmpty = va === null || va === undefined || va === ""
      const bEmpty = vb === null || vb === undefined || vb === ""
      if (aEmpty && bEmpty) return 0
      if (aEmpty) return 1
      if (bEmpty) return -1
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * dir
      return String(va).localeCompare(String(vb), "es", { numeric: true, sensitivity: "base" }) * dir
    })
  })()

  // ── Totals ──────────────────────────────────────────────────────────────────
  const empresaRows = ingresos.filter(r => r.empresa === activeEmpresa)
  const totalVendido      = empresaRows.reduce((s, r) => s + r.subtotal, 0)
  const totalVendidoConIva= empresaRows.reduce((s, r) => s + r.subtotal + r.iva, 0)
  const totalCobrado      = empresaRows.filter(r => r.estatus === "pagado").reduce((s, r) => s + r.subtotal, 0)
  const totalCobradoConIva= empresaRows.filter(r => r.estatus === "pagado").reduce((s, r) => s + r.subtotal + r.iva, 0)
  const totalPendiente    = totalVendido - totalCobrado
  const totalPendienteConIva = totalVendidoConIva - totalCobradoConIva

  // Global totals (both empresas)
  const globalVendido      = ingresos.reduce((s, r) => s + r.subtotal, 0)
  const globalVendidoConIva= ingresos.reduce((s, r) => s + r.subtotal + r.iva, 0)
  const globalCobrado      = ingresos.filter(r => r.estatus === "pagado").reduce((s, r) => s + r.subtotal, 0)
  const globalCobradoConIva= ingresos.filter(r => r.estatus === "pagado").reduce((s, r) => s + r.subtotal + r.iva, 0)
  const globalPendiente    = globalVendido - globalCobrado
  const globalPendienteConIva = globalVendidoConIva - globalCobradoConIva

  // Overdue: any date field set + not paid + date is in the past
  const today = new Date().toISOString().split("T")[0]
  const overdueRows = empresaRows.filter(r => {
    if (r.estatus === "pagado") return false
    const ref = r.fecha_pago || r.fecha_aprox_pago
    return !!ref && ref < today
  })
  const totalVencido = overdueRows.reduce((s, r) => s + r.subtotal + r.iva, 0)
  const globalOverdue = ingresos.filter(r => {
    if (r.estatus === "pagado") return false
    const ref = r.fecha_pago || r.fecha_aprox_pago
    return !!ref && ref < today
  }).reduce((s, r) => s + r.subtotal + r.iva, 0)

  if (!profile) return null

  if (!profile) return <PageLoader />

  // ¿El ingreso que se está editando está vinculado a un proyecto? Si lo está,
  // el nombre/código del proyecto es de solo lectura para no romper el vínculo.
  const editingIngreso = editingId ? ingresos.find(r => r.id === editingId) : null
  const editingLinked = !!editingIngreso?.project_id

  // La página solo la abren admin y finanzas. Ambos pueden capturar y editar
  // ingresos MANUALES (sin proyecto). Los ligados a un proyecto tienen sus
  // montos/nombres dictados por la cotización aprobada → solo lectura aquí.
  const isAdmin = profile?.role === "admin"
  // Campos financieros/nombres: de solo lectura únicamente en ingresos ligados
  // a un proyecto; en los manuales se editan desde aquí.
  const roQuoteFields = editingLinked

  return (
    <div style={layoutStyle}>
      {comEdit && comEdit.row.quote_id && comEdit.row.project_id && (
        <ComisionesModal
          projectId={comEdit.row.project_id}
          quoteId={comEdit.row.quote_id}
          base={comEdit.row.subtotal}
          titulo={proyectoLabel(comEdit.row)}
          comisiones={comisionesPorQuote[comEdit.row.quote_id] || []}
          editar={comEdit.editar}
          onCambio={(lista) => {
            const q = comEdit.row.quote_id!
            setComisionesPorQuote((prev) => ({ ...prev, [q]: lista }))
          }}
          onCerrar={() => setComEdit(null)}
        />
      )}
      <AppSidebar
        profile={profile}
        user={user}
        isAdmin={profile?.role === "admin"}
        isMobile={isMobile}
        menuOpen={menuOpen}
        onMenuToggle={() => setMenuOpen(v => !v)}
        onMenuClose={() => setMenuOpen(false)}
        onLogout={async () => { await supabase.auth.signOut(); window.location.href = "/login" }}
      />

      <main style={mainStyle(isMobile)}>
        {/* ── Header ── */}
        <div style={headerStyle}>
          <div>
            <h1 style={pageTitleStyle}>Control de Ingresos</h1>
            <p style={pageSubStyle}>Proyectos aprobados · seguimiento financiero</p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {isAdmin && (
              <>
                <button onClick={() => downloadIngresosTemplate()} style={secondaryBtnStyle} title="Descargar plantilla de Excel">
                  Plantilla
                </button>
                <button onClick={() => fileInputRef.current?.click()} disabled={importing} style={secondaryBtnStyle} title="Importar ingresos desde Excel">
                  {importing ? "Importando…" : "Importar Excel"}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={handleImportFile}
                  style={{ display: "none" }}
                />
              </>
            )}
            <button onClick={() => setDatosFiscalesOpen(true)} style={secondaryBtnStyle} title="Datos fiscales de clientes y de Retro Studio / Films">
              Datos fiscales
            </button>
            <button onClick={() => setIndependientesOpen(true)} style={secondaryBtnStyle} title="Facturas que no van al control de ingresos (préstamos entre empresas, etc.)">
              Facturas independientes
            </button>
            <button onClick={() => setComplementosOpen(true)} style={secondaryBtnStyle} title="Complementos de pago de facturas PPD: los automáticos y los que se hacen a mano">
              Complementos de pago
            </button>
            {/* Admin y finanzas pueden capturar ingresos manuales (sin proyecto) */}
            <button onClick={openCreate} style={newBtnStyle}>+ Nuevo ingreso</button>
          </div>
        </div>

        {/* ── Global summary ── */}
        <div style={summaryRowStyle}>
          <SummaryCard label="Total vendido"  value={globalVendido}   color="#1D1D1F" valueWithIva={globalVendidoConIva} />
          <SummaryCard label="Cobrado"         value={globalCobrado}   color="#248A3D" valueWithIva={globalCobradoConIva} />
          <SummaryCard label="Por cobrar"      value={globalPendiente} color="#C2410C" valueWithIva={globalPendienteConIva} />
          {globalOverdue > 0 && (
            <SummaryCard label="Pagos vencidos" value={globalOverdue} color="#D70015" />
          )}
        </div>

        {/* ── Empresa tabs ── */}
        <div style={tabBarStyle}>
          {(["retro_studio", "retro_films"] as Empresa[]).map(e => (
            <button
              key={e}
              onClick={() => { setActiveEmpresa(e); setFiltroEstatus("todos") }}
              style={{ ...tabStyle, ...(activeEmpresa === e ? tabActiveStyle : {}) }}
            >
              {e === "retro_studio" ? "Retro Studio" : "Retro Films"}
            </button>
          ))}
        </div>

        {/* ── Empresa summary ── */}
        <div style={empresaSummaryStyle}>
          <span style={empresaSumItemStyle}>
            <span style={{ color: "#6E6E73" }}>Vendido:</span>{" "}
            <span style={{ color: "#1D1D1F", fontWeight: 600 }}>{fmt(totalVendido)}</span>
            <span style={{ color: "#6E6E73", fontSize: 11 }}>{" "}· c/IVA {fmt(totalVendidoConIva)}</span>
          </span>
          <span style={empresaSumItemStyle}>
            <span style={{ color: "#6E6E73" }}>Cobrado:</span>{" "}
            <span style={{ color: "#248A3D", fontWeight: 600 }}>{fmt(totalCobrado)}</span>
            <span style={{ color: "#6E6E73", fontSize: 11 }}>{" "}· c/IVA {fmt(totalCobradoConIva)}</span>
          </span>
          <span style={empresaSumItemStyle}>
            <span style={{ color: "#6E6E73" }}>Pendiente:</span>{" "}
            <span style={{ color: "#C2410C", fontWeight: 600 }}>{fmt(totalPendiente)}</span>
            <span style={{ color: "#6E6E73", fontSize: 11 }}>{" "}· c/IVA {fmt(totalPendienteConIva)}</span>
          </span>
        </div>

        {/* ── Status filter ── */}
        <div style={statusFilterStyle}>
          <button
            onClick={() => setFiltroEstatus("todos")}
            style={{ ...statusPillStyle, ...(filtroEstatus === "todos" ? statusPillActiveStyle : {}) }}
          >
            Todos ({empresaRows.length})
          </button>
          {(Object.entries(ESTATUS) as [Estatus, typeof ESTATUS[Estatus]][]).map(([key, cfg]) => {
            const count = empresaRows.filter(r => r.estatus === key).length
            if (count === 0) return null
            return (
              <button
                key={key}
                onClick={() => setFiltroEstatus(key)}
                style={{
                  ...statusPillStyle,
                  ...(filtroEstatus === key ? { background: cfg.bg, color: cfg.color, border: `1px solid ${cfg.border}` } : {}),
                }}
              >
                {cfg.label} ({count})
              </button>
            )
          })}
        </div>

        {/* ── Table ── */}
        {loading ? (
          <p style={{ color: "#6E6E73", padding: "32px 0", textAlign: "center" }}>Cargando…</p>
        ) : rows.length === 0 ? (
          <div style={emptyStyle}>
            <p style={{ color: "#86868B", fontSize: 14 }}>
              No hay ingresos registrados{filtroEstatus !== "todos" ? " con este estatus" : ""}.
            </p>
            <button onClick={openCreate} style={{ ...newBtnStyle, marginTop: 12 }}>+ Agregar primero</button>
          </div>
        ) : isMobile ? (
          // En teléfono la tabla (12 columnas) obligaba a arrastrar de lado para
          // llegar a los botones: cada ingreso se muestra como tarjeta.
          <div style={{ display: "grid", gap: 10 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ color: "#6E6E73", fontSize: 12, flexShrink: 0 }}>Ordenar por</span>
              <select
                value={sortKey || "cliente"}
                onChange={(e) => { setSortKey(e.target.value); setSortDir("asc") }}
                style={mobileSortSelectStyle}
              >
                <option value="cliente">Cliente</option>
                <option value="estatus">Estatus</option>
                <option value="proyecto">Proyecto</option>
                <option value="subtotal">Subtotal</option>
                <option value="fecha">Fecha de pago</option>
                <option value="responsable">Responsable</option>
                <option value="mes">Mes de cierre</option>
              </select>
              <button
                onClick={() => setSortDir(sortDir === "asc" ? "desc" : "asc")}
                style={mobileSortDirStyle}
                aria-label="Cambiar dirección del orden"
              >
                {sortDir === "asc" ? "▲" : "▼"}
              </button>
            </div>

            {rows.map((r, i) => {
              const cfg = ESTATUS[r.estatus]
              const fechaRef = r.fecha_pago || r.fecha_aprox_pago
              const isPaid = r.estatus === "pagado"
              const isOverdue = !isPaid && !!fechaRef && fechaRef < today
              return (
                <div
                  key={r.id}
                  style={{
                    ...mobileCardStyle,
                    background: fondoRenglon(isPaid, i),
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span style={estatusBadgeStyle(cfg)}>
                      <span style={{ width: 6, height: 6, borderRadius: "50%", background: cfg.color, display: "inline-block", marginRight: 5, flexShrink: 0 }} />
                      {cfg.label}
                    </span>
                    {isOverdue && <span style={overdueBadgeStyle}>Vencido</span>}
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <p style={{ margin: 0, color: "#1D1D1F", fontWeight: 600, fontSize: 14, overflowWrap: "anywhere" }}>{clienteLabel(r)}</p>
                    <p style={{ margin: "2px 0 0", fontSize: 13, color: "#6E6E73", overflowWrap: "anywhere" }}>
                      {(r.project_id || r.liquidacion_project_id) ? (
                        <Link href={`/proyectos/${r.project_id || r.liquidacion_project_id}`} style={{ color: "#1D1D1F", textDecoration: "none" }}>
                          {proyectoLabel(r)}
                        </Link>
                      ) : (
                        proyectoLabel(r)
                      )}
                    </p>
                  </div>

                  <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ color: "#1D1D1F", fontSize: 18, fontWeight: 700, fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>{fmt(r.subtotal)}</span>
                    <span style={{ color: "#1D1D1F", fontSize: 12, fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>c/IVA {fmt(r.subtotal + r.iva)}</span>
                  </div>

                  {r.quote_id && comisionesPorQuote[r.quote_id]?.length > 0 && (
                    <ResumenComisiones comisiones={comisionesPorQuote[r.quote_id]} base={r.subtotal}
                      onEditar={isAdmin && r.project_id ? (c) => setComEdit({ row: r, editar: c }) : undefined} />
                  )}

                  <div style={mobileMetaGridStyle}>
                    <MobileMeta label="Fecha pago" value={fmtDateField(r.fecha_pago || r.fecha_aprox_pago || null)} color={r.fecha_pago ? "#248A3D" : isOverdue ? "#D70015" : undefined} />
                    <MobileMeta label="Mes cierre" value={r.mes_cierre || "—"} />
                    <MobileMeta label="Factura" value={facturaLinks(r)} />
                    <MobileMeta label="ODC" value={r.odc || "—"} />
                    <MobileMeta label="Responsable" value={responsableLabel(r.responsable)} />
                    <MobileMeta label="IVA" value={fmt(r.iva)} />
                  </div>

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    {r.estatus !== "facturado" && r.estatus !== "pagado" && (
                      <button onClick={() => openFacturarModal(r)} style={{ ...facturarBtnStyle, ...mobileActionStyle }}>✓ Facturar</button>
                    )}
                    {r.estatus !== "pagado" && (
                      <button onClick={() => openPayModal(r)} style={{ ...marcarPagoBtnStyle, ...mobileActionStyle }}>✓ Marcar Pago</button>
                    )}
                    {r.estatus === "facturado" && r.factura_uuid && facAmbiente[r.empresa] && (
                      <button onClick={() => openRefacturar(r)} style={{ ...cancelarCfdiBtnStyle, color: "#3A3A3C", borderColor: "rgba(0,0,0,0.2)", background: "rgba(0,0,0,0.05)", ...mobileActionStyle }}>Refacturar</button>
                    )}
                    {r.facturapi_id && r.estatus !== "pagado" && (
                      <button onClick={() => setCancelModal({ row: r, label: proyectoLabel(r), motivo: "02", sustituidaPor: "" })} style={{ ...cancelarCfdiBtnStyle, ...mobileActionStyle }}>⊘ Cancelar factura</button>
                    )}
                    {faltaComplemento(r) && (
                      <button onClick={() => setComplementoModal({ row: r, label: proyectoLabel(r), forma: "03" })} style={{ ...complementoBtnStyle, ...mobileActionStyle }}>Complemento</button>
                    )}
                    <button onClick={() => openEdit(r)} style={{ ...actionBtnStyle, ...mobileActionStyle, marginLeft: "auto", minWidth: 36 }} aria-label="Editar">✎</button>
                    {(isAdmin || !r.project_id) && (
                      <button onClick={() => handleDelete(r.id)} style={{ ...actionBtnStyle, ...mobileActionStyle, color: "#D70015", minWidth: 36 }} aria-label="Borrar">✕</button>
                    )}
                  </div>
                </div>
              )
            })}

            <div style={{ ...mobileCardStyle, background: "#FFFFFF" }}>
              <span style={{ color: "#6E6E73", fontSize: 12 }}>{rows.length} registro{rows.length !== 1 ? "s" : ""}</span>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span style={{ color: "#1D1D1F", fontSize: 16, fontWeight: 700, fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>{fmt(rows.reduce((s, r) => s + r.subtotal, 0))}</span>
                <span style={{ color: "#1D1D1F", fontSize: 12, fontWeight: 700, fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>c/IVA {fmt(rows.reduce((s, r) => s + r.subtotal + r.iva, 0))}</span>
              </div>
            </div>
          </div>
        ) : (
          <div style={tableWrapStyle}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  {([
                    ["Estatus","estatus"],["Cliente / Agencia","cliente"],["Proyecto","proyecto"],
                    ["Subtotal","subtotal"],["IVA","iva"],["Total c/IVA","total"],
                    ["Fecha Pago","fecha"],["Factura","factura"],["ODC","odc"],
                    ["Resp.","responsable"],["Mes Cierre","mes"],["",null],
                  ] as [string, string | null][]).map(([h, key], idx) => (
                    <th
                      key={h || "acciones"}
                      style={{
                        ...thStyle,
                        cursor: key ? "pointer" : "default",
                        userSelect: "none",
                        color: key && sortKey === key ? "#1D1D1F" : thStyle.color,
                        ...(idx <= 2 ? stickyStyle(idx, STICKY_HEADER_BG, true, isMobile) : {}),
                      }}
                      onClick={key ? () => toggleSort(key) : undefined}
                      title={key ? "Ordenar" : undefined}
                    >
                      {h}
                      {key && sortKey === key && (
                        <span style={{ marginLeft: 4 }}>{sortDir === "asc" ? "▲" : "▼"}</span>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const cfg = ESTATUS[r.estatus]
                  const fechaRef = r.fecha_pago || r.fecha_aprox_pago
                  const isPaid = r.estatus === "pagado"
                  const isOverdue = !isPaid && !!fechaRef && fechaRef < today
                  const rowBg = fondoRenglon(isPaid, i)
                  const coms = r.quote_id ? comisionesPorQuote[r.quote_id] : undefined
                  return (
                    <Fragment key={r.id}>
                    <tr style={{ ...trStyle, background: rowBg }}>
                      <td style={{ ...tdStyle, ...stickyStyle(0, rowBg, false, isMobile) }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          <span style={estatusBadgeStyle(cfg)}>
                            <span style={{ width: 6, height: 6, borderRadius: "50%", background: cfg.color, display: "inline-block", marginRight: 5, flexShrink: 0 }} />
                            {cfg.label}
                          </span>
                          {isOverdue && (
                            <span style={overdueBadgeStyle}>Vencido</span>
                          )}
                        </div>
                      </td>
                      <td style={{ ...tdStyle, ...stickyStyle(1, rowBg, false, isMobile), fontWeight: 600, color: "#1D1D1F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={clienteLabel(r)}>{clienteLabel(r)}</td>
                      <td style={{ ...tdStyle, ...stickyStyle(2, rowBg, false, isMobile), overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {(r.project_id || r.liquidacion_project_id) ? (
                          <Link
                            href={`/proyectos/${r.project_id || r.liquidacion_project_id}`}
                            style={{ color: "#1D1D1F", textDecoration: "none" }}
                            title={proyectoLabel(r)}
                          >
                            {proyectoLabel(r)}
                          </Link>
                        ) : (
                          proyectoLabel(r)
                        )}
                      </td>
                      <td style={{ ...tdStyle, textAlign: "right", fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums", color: "#1D1D1F", whiteSpace: "nowrap" }}>
                        {fmt(r.subtotal)}
                      </td>
                      <td style={{ ...tdStyle, textAlign: "right", fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums", color: "#6E6E73", whiteSpace: "nowrap" }}>
                        {fmt(r.iva)}
                      </td>
                      <td style={{ ...tdStyle, textAlign: "right", fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums", color: "#1D1D1F", fontWeight: 600, whiteSpace: "nowrap" }}>
                        {fmt(r.subtotal + r.iva)}
                      </td>
                      <td style={{ ...tdStyle, color: r.fecha_pago ? "#248A3D" : isOverdue ? "#D70015" : "#86868B", whiteSpace: "nowrap", fontWeight: isOverdue ? 600 : undefined }}>
                        {fmtDateField(r.fecha_pago || r.fecha_aprox_pago || null)}
                      </td>
                      <td style={{ ...tdStyle, color: "#6E6E73", fontSize: 11, fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>{facturaLinks(r)}</td>
                      <td style={{ ...tdStyle, color: "#6E6E73", fontSize: 11 }}>{r.odc || "—"}</td>
                      <td style={{ ...tdStyle, color: "#6E6E73", fontSize: 12, whiteSpace: "nowrap" }}>{responsableLabel(r.responsable)}</td>
                      <td style={{ ...tdStyle, color: "#6E6E73", whiteSpace: "nowrap" }}>{r.mes_cierre || "—"}</td>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap", textAlign: "right" }}>
                        {/* Facturar pide el XML y el PDF, y saca el número del CFDI */}
                        {r.estatus !== "facturado" && r.estatus !== "pagado" && (
                          <button onClick={() => openFacturarModal(r)} style={facturarBtnStyle} title="Marcar como facturado">
                            ✓ Facturar
                          </button>
                        )}
                        {r.estatus !== "pagado" && (
                          <button onClick={() => openPayModal(r)} style={marcarPagoBtnStyle} title="Marcar como pagado">
                            ✓ Marcar Pago
                          </button>
                        )}
                        {r.estatus === "facturado" && r.factura_uuid && facAmbiente[r.empresa] && (
                          <button onClick={() => openRefacturar(r)} style={{ ...cancelarCfdiBtnStyle, color: "#3A3A3C", borderColor: "rgba(0,0,0,0.2)", background: "rgba(0,0,0,0.05)" }} title="Refacturar: timbrar una factura nueva que sustituye a esta (relación 04) y cancelar esta con motivo 01">

                          </button>
                        )}
                        {r.facturapi_id && r.estatus !== "pagado" && (
                          <button onClick={() => setCancelModal({ row: r, label: proyectoLabel(r), motivo: "02", sustituidaPor: "" })} style={cancelarCfdiBtnStyle} title="Cancelar la factura ante el SAT">
                            ⊘
                          </button>
                        )}
                        {faltaComplemento(r) && (
                          <button onClick={() => setComplementoModal({ row: r, label: proyectoLabel(r), forma: "03" })} style={complementoBtnStyle} title="Factura PPD cobrada sin complemento de pago">
                            Complemento
                          </button>
                        )}
                        <button onClick={() => openEdit(r)} style={actionBtnStyle}>✎</button>
                        {/* Borrar: admin cualquiera; finanzas solo ingresos manuales (sin proyecto) */}
                        {(isAdmin || !r.project_id) && (
                          <button onClick={() => handleDelete(r.id)} style={{ ...actionBtnStyle, color: "#D70015" }}>✕</button>
                        )}
                      </td>
                    </tr>
                    {coms && coms.length > 0 && (
                      <tr style={{ background: rowBg }}>
                        <td colSpan={12} style={{ padding: "0 12px 8px" }}>
                          <div style={{ position: "sticky", left: 12, display: "inline-block" }}>
                            <ResumenComisiones comisiones={coms} base={r.subtotal}
                              onEditar={isAdmin && r.project_id ? (c) => setComEdit({ row: r, editar: c }) : undefined} />
                          </div>
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  )
                })}
              </tbody>
              <tfoot>
                <tr style={{ borderTop: "1px solid rgba(0,0,0,0.1)" }}>
                  <td colSpan={3} style={{ ...tdStyle, color: "#6E6E73", fontSize: 12, paddingTop: 10 }}>
                    {rows.length} registro{rows.length !== 1 ? "s" : ""}
                  </td>
                  <td style={{ ...tdStyle, textAlign: "right", fontWeight: 700, color: "#1D1D1F", paddingTop: 10, fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>
                    {fmt(rows.reduce((s, r) => s + r.subtotal, 0))}
                  </td>
                  <td style={{ ...tdStyle, textAlign: "right", color: "#6E6E73", paddingTop: 10, fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>
                    {fmt(rows.reduce((s, r) => s + r.iva, 0))}
                  </td>
                  <td style={{ ...tdStyle, textAlign: "right", fontWeight: 700, color: "#1D1D1F", paddingTop: 10, fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>
                    {fmt(rows.reduce((s, r) => s + r.subtotal + r.iva, 0))}
                  </td>
                  <td colSpan={6} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </main>

      {datosFiscalesOpen && <DatosFiscalesModal onClose={() => setDatosFiscalesOpen(false)} />}

      {independientesOpen && (
        <FacturasIndependientesModal
          empresaInicial={activeEmpresa}
          ambiente={facAmbiente}
          onClose={() => setIndependientesOpen(false)}
        />
      )}

      {complementosOpen && (
        <ComplementosPagoModal
          ambiente={facAmbiente}
          onChanged={loadPage}
          onClose={() => setComplementosOpen(false)}
        />
      )}

      {/* ── Complemento de pago pendiente ── */}
      {complementoModal && (
        <div style={overlayStyle}>
          <div style={{ ...modalStyle(isMobile), maxWidth: 420 }} onClick={e => e.stopPropagation()}>
            <div style={modalHeaderStyle}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#1D1D1F" }}>Complemento de pago</h2>
              <button onClick={() => setComplementoModal(null)} style={closeBtnStyle}>✕</button>
            </div>
            <div style={modalBodyStyle}>
              <p style={{ margin: 0, fontSize: 13, color: "#6E6E73", lineHeight: 1.5 }}>
                {complementoModal.label} · factura {complementoModal.row.numero_factura} (PPD)<br />
                Pagado el {fmtDateField(complementoModal.row.fecha_pago)} por {fmt(complementoModal.row.subtotal + complementoModal.row.iva)} con IVA
              </p>
              <FormField label="¿Cómo se recibió el pago?">
                <select value={complementoModal.forma} onChange={e => setComplementoModal(m => m && { ...m, forma: e.target.value })} style={inputStyle}>
                  {FORMAS_PAGO.filter(f => f.clave !== "99").map(f => <option key={f.clave} value={f.clave}>{f.clave} · {f.nombre}</option>)}
                </select>
              </FormField>
              <div style={{ display: "flex", gap: 10 }}>
                <button onClick={() => setComplementoModal(null)} disabled={emitiendo} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: "1px solid rgba(0,0,0,0.1)", background: "transparent", color: "#6E6E73", fontSize: 13, cursor: "pointer" }}>
                  Cancelar
                </button>
                <button onClick={confirmarComplemento} disabled={emitiendo} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: "1px solid rgba(56,189,248,0.4)", background: "rgba(56,189,248,0.12)", color: "#0066CC", fontSize: 13, fontWeight: 700, cursor: emitiendo ? "not-allowed" : "pointer", opacity: emitiendo ? 0.6 : 1 }}>
                  {emitiendo ? "Emitiendo…" : "Emitir complemento"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Cancelar factura timbrada ── */}
      {cancelModal && (
        <div style={overlayStyle}>
          <div style={{ ...modalStyle(isMobile), maxWidth: 420 }} onClick={e => e.stopPropagation()}>
            <div style={modalHeaderStyle}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#1D1D1F" }}>Cancelar factura {cancelModal.row.numero_factura}</h2>
              <button onClick={() => setCancelModal(null)} style={closeBtnStyle}>✕</button>
            </div>
            <div style={modalBodyStyle}>
              <p style={{ margin: 0, fontSize: 13, color: "#6E6E73", lineHeight: 1.5 }}>{cancelModal.label}</p>
              <FormField label="Motivo">
                <MotivoCancelacionFields
                  motivo={cancelModal.motivo}
                  sustituidaPor={cancelModal.sustituidaPor}
                  onChange={v => setCancelModal(m => m && { ...m, ...v })}
                  selectStyle={inputStyle}
                />
              </FormField>
              <p style={{ margin: 0, fontSize: 11, color: "#86868B", lineHeight: 1.5 }}>
                Se cancela ante el SAT y el ingreso regresa a “En Producción” para volver a facturarlo. Si fue una factura parcial, la línea de Liquidación se queda como está.
                {" "}Para cambiar la factura por otra nueva usa mejor Refacturar: timbra la nueva y cancela esta con motivo 01 en un solo paso.
              </p>
              <div style={{ display: "flex", gap: 10 }}>
                <button onClick={() => setCancelModal(null)} disabled={cancelando} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: "1px solid rgba(0,0,0,0.1)", background: "transparent", color: "#6E6E73", fontSize: 13, cursor: "pointer" }}>
                  No cancelar
                </button>
                <button onClick={confirmarCancelacion} disabled={cancelando} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: "1px solid rgba(248,113,113,0.4)", background: "rgba(248,113,113,0.12)", color: "#D70015", fontSize: 13, fontWeight: 700, cursor: cancelando ? "not-allowed" : "pointer", opacity: cancelando ? 0.6 : 1 }}>
                  {cancelando ? "Cancelando…" : "⊘ Cancelar factura"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Marcar facturado modal ── */}
      {facturarModal && (
        <div style={overlayStyle}>
          <div style={{ ...modalStyle(isMobile), maxWidth: facModo === "timbrar" ? 540 : 420 }} onClick={e => e.stopPropagation()}>
            <div style={modalHeaderStyle}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#1D1D1F" }}>{facturarModal.refacturar ? `Refacturar ${facturarModal.refacturar.numero || ""}`.trim() : "Facturar"}</h2>
              <button onClick={() => setFacturarModal(null)} style={closeBtnStyle}>✕</button>
            </div>
            <div style={modalBodyStyle}>
              <p style={{ margin: "0 0 14px", fontSize: 13, color: "#6E6E73", lineHeight: 1.5 }}>
                {facturarModal.label}
              </p>
              {/* Timbrar en la app (Facturapi) o subir el XML/PDF hechos fuera */}
              <div style={{ display: facturarModal.refacturar ? "none" : "flex", gap: 6, marginBottom: 14 }}>
                {([["timbrar", "Timbrar en la app"], ["subir", "Subir XML y PDF"]] as const).map(([k, t]) => (
                  <button key={k} onClick={() => setFacModo(k)} style={{
                    ...secondaryBtnStyle, flex: 1, padding: "8px 10px", fontSize: 12,
                    ...(facModo === k ? { background: "rgba(0,0,0,0.05)", borderColor: "rgba(0,0,0,0.2)", color: "#3A3A3C" } : {}),
                  }}>{t}</button>
                ))}
              </div>
              {facModo === "timbrar" ? (
                <TimbrarPanel
                  ingreso={{
                    id: facturarModal.id,
                    empresa: facturarModal.row.empresa,
                    label: facturarModal.label,
                    subtotal: facturarModal.subtotal,
                    iva: Number(facturarModal.row.iva ?? 0),
                    receptorSugeridoId: facturarModal.row.receptor_fiscal_id || receptorSugerido(facturarModal.row),
                    projectId: facturarModal.row.project_id,
                  }}
                  monto={(() => {
                    const m = parseFloat(facMonto)
                    return facParcial && Number.isFinite(m) && m > 0 ? m : facturarModal.subtotal
                  })()}
                  parcialSubtotal={!facturarModal.refacturar && facParcial && facMonto ? facMonto : null}
                  refacturar={facturarModal.refacturar || null}
                  parcialSlot={facturarModal.refacturar ? null : 
                  <>
                  {/* ── Facturación parcial ── */}
                  <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 16, cursor: "pointer", fontSize: 13, color: "#1D1D1F", fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={facParcial}
                      onChange={e => setFacParcial(e.target.checked)}
                      style={{ accentColor: "#0071E3", width: 15, height: 15 }}
                    />
                    Facturar parcialmente
                  </label>
                  {facParcial && (
                    <div style={{ marginTop: 10, padding: "12px 14px", borderRadius: 10, background: "rgba(0,0,0,0.05)", border: "1px solid rgba(0,0,0,0.12)" }}>
                      <p style={{ margin: "0 0 10px", fontSize: 11, color: "#6E6E73" }}>
                        Subtotal original (sin IVA): <span style={{ color: "#1D1D1F", fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{fmt(facturarModal.subtotal)}</span>
                      </p>
                      <div style={{ display: "flex", gap: 10 }}>
                        <div style={{ flex: 1 }}>
                          <FormField label="Cantidad (sin IVA)">
                            <input type="number" min="0" step="0.01" value={facMonto} onChange={e => onFacMonto(e.target.value)} placeholder="0.00" style={inputStyle} />
                          </FormField>
                        </div>
                        <div style={{ flex: 1 }}>
                          <FormField label="Porcentaje %">
                            <input type="number" min="0" max="100" step="0.01" value={facPct} onChange={e => onFacPct(e.target.value)} placeholder="50" style={inputStyle} />
                          </FormField>
                        </div>
                      </div>
                      {(() => {
                        const m = parseFloat(facMonto)
                        if (!Number.isFinite(m) || m <= 0 || m >= facturarModal.subtotal) return null
                        const rem = Math.round((facturarModal.subtotal - m) * 100) / 100
                        return (
                          <p style={{ margin: "10px 0 0", fontSize: 11, color: "#1D1D1F", lineHeight: 1.6 }}>
                            Se factura {fmt(m)} y se creará{" "}
                            <span style={{ color: "#1D1D1F", fontWeight: 600 }}>{nombreLiquidacion(facturarModal.label)}</span>{" "}
                            por {fmt(rem)} (sin IVA), justo abajo en la lista.
                          </p>
                        )
                      })()}
                    </div>
                  )}
                  </>
                  }
                  ambiente={facAmbiente[facturarModal.row.empresa] ?? null}
                  onDone={onTimbrado}
                  onCancel={() => setFacturarModal(null)}
                />
              ) : (
                <>
                <FormField label="Factura XML (CFDI) *">
                  <input
                    type="file"
                    accept=".xml,text/xml"
                    onChange={e => onPickFacXml(e.target.files?.[0] || null)}
                    style={inputStyle}
                  />
                </FormField>
                <div style={{ marginTop: 12 }}>
                  <FormField label="Factura PDF *">
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      onChange={e => setFacPdf(e.target.files?.[0] || null)}
                      style={inputStyle}
                    />
                  </FormField>
                </div>
                <div style={{ marginTop: 12 }}>
                  <FormField label="Número de factura *">
                    <input
                      type="text"
                      value={facNumero}
                      onChange={e => { setFacNumero(e.target.value); setFacNumeroAuto(false) }}
                      placeholder="F3777"
                      style={inputStyle}
                    />
                  </FormField>
                </div>
                <p style={{ margin: "8px 0 0", fontSize: 11, color: facNumeroAuto ? "#248A3D" : "#86868B", lineHeight: 1.5 }}>
                  {facNumeroAuto
                    ? "✓ Leído del XML — se guarda en la lista de ingresos."
                    : facXml
                      ? "El XML no trae Serie/Folio: escribe el número a mano."
                      : "Al elegir el XML se llena solo con el número de la factura."}
                </p>
                {/* ── Facturación parcial ── */}
                <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 16, cursor: "pointer", fontSize: 13, color: "#1D1D1F", fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={facParcial}
                    onChange={e => setFacParcial(e.target.checked)}
                    style={{ accentColor: "#0071E3", width: 15, height: 15 }}
                  />
                  Facturar parcialmente
                </label>
                {facParcial && (
                  <div style={{ marginTop: 10, padding: "12px 14px", borderRadius: 10, background: "rgba(0,0,0,0.05)", border: "1px solid rgba(0,0,0,0.12)" }}>
                    <p style={{ margin: "0 0 10px", fontSize: 11, color: "#6E6E73" }}>
                      Subtotal original (sin IVA): <span style={{ color: "#1D1D1F", fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{fmt(facturarModal.subtotal)}</span>
                    </p>
                    <div style={{ display: "flex", gap: 10 }}>
                      <div style={{ flex: 1 }}>
                        <FormField label="Cantidad (sin IVA)">
                          <input type="number" min="0" step="0.01" value={facMonto} onChange={e => onFacMonto(e.target.value)} placeholder="0.00" style={inputStyle} />
                        </FormField>
                      </div>
                      <div style={{ flex: 1 }}>
                        <FormField label="Porcentaje %">
                          <input type="number" min="0" max="100" step="0.01" value={facPct} onChange={e => onFacPct(e.target.value)} placeholder="50" style={inputStyle} />
                        </FormField>
                      </div>
                    </div>
                    {(() => {
                      const m = parseFloat(facMonto)
                      if (!Number.isFinite(m) || m <= 0 || m >= facturarModal.subtotal) return null
                      const rem = Math.round((facturarModal.subtotal - m) * 100) / 100
                      return (
                        <p style={{ margin: "10px 0 0", fontSize: 11, color: "#1D1D1F", lineHeight: 1.6 }}>
                          Se factura {fmt(m)} y se creará{" "}
                          <span style={{ color: "#1D1D1F", fontWeight: 600 }}>{nombreLiquidacion(facturarModal.label)}</span>{" "}
                          por {fmt(rem)} (sin IVA), justo abajo en la lista.
                        </p>
                      )
                    })()}
                  </div>
                )}
                <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
                  <button onClick={() => setFacturarModal(null)} disabled={facturando} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: "1px solid rgba(0,0,0,0.1)", background: "transparent", color: "#6E6E73", fontSize: 13, cursor: "pointer" }}>
                    Cancelar
                  </button>
                  <button onClick={confirmarFacturado} disabled={facturando} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: "1px solid rgba(0,0,0,0.2)", background: "rgba(0,0,0,0.05)", color: "#1D1D1F", fontSize: 13, fontWeight: 700, cursor: facturando ? "not-allowed" : "pointer", opacity: facturando ? 0.6 : 1 }}>
                    {facturando ? "Guardando…" : "✓ Facturar"}
                  </button>
                </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Marcar pago modal ── */}
      {payModal && (
        <div style={overlayStyle}>
          <div style={{ ...modalStyle(isMobile), maxWidth: 400 }} onClick={e => e.stopPropagation()}>
            <div style={modalHeaderStyle}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#1D1D1F" }}>Marcar como pagado</h2>
              <button onClick={() => setPayModal(null)} style={closeBtnStyle}>✕</button>
            </div>
            <div style={modalBodyStyle}>
              <p style={{ margin: "0 0 14px", fontSize: 13, color: "#6E6E73", lineHeight: 1.5 }}>
                {payModal.label}
              </p>
              <FormField label="Fecha de pago">
                <input
                  type="date"
                  value={payModal.fecha}
                  onChange={e => setPayModal(m => m ? { ...m, fecha: e.target.value } : m)}
                  style={{ ...inputStyle, colorScheme: "dark" }}
                  autoFocus
                />
              </FormField>

              {/* ── Pago sin IVA (efectivo, sin factura) ── */}
              <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 16, cursor: "pointer", fontSize: 13, color: "#1D1D1F", fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={paySinIva}
                  onChange={e => setPaySinIva(e.target.checked)}
                  style={{ accentColor: "#248A3D", width: 15, height: 15 }}
                />
                Pago sin IVA (efectivo, sin factura)
              </label>
              {paySinIva && (
                <p style={{ margin: "6px 0 0", fontSize: 11, color: "#248A3D", lineHeight: 1.6 }}>
                  Lo pagado se registra con IVA $0. Si es parcial, el remanente conserva su IVA proporcional.
                </p>
              )}

              {/* ── Pago parcial ── */}
              <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 14, cursor: "pointer", fontSize: 13, color: "#1D1D1F", fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={payParcial}
                  onChange={e => setPayParcial(e.target.checked)}
                  style={{ accentColor: "#0071E3", width: 15, height: 15 }}
                />
                Pagar parcialmente
              </label>
              {payParcial && (
                <div style={{ marginTop: 10, padding: "12px 14px", borderRadius: 10, background: "rgba(0,0,0,0.05)", border: "1px solid rgba(0,0,0,0.12)" }}>
                  <p style={{ margin: "0 0 10px", fontSize: 11, color: "#6E6E73" }}>
                    Subtotal pendiente (sin IVA): <span style={{ color: "#1D1D1F", fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{fmt(payModal.row.subtotal)}</span>
                  </p>
                  <div style={{ display: "flex", gap: 10 }}>
                    <div style={{ flex: 1 }}>
                      <FormField label="Pagado (sin IVA)">
                        <input type="number" min="0" step="0.01" value={payMonto} onChange={e => onPayMonto(e.target.value)} placeholder="0.00" style={inputStyle} />
                      </FormField>
                    </div>
                    <div style={{ flex: 1 }}>
                      <FormField label="Porcentaje %">
                        <input type="number" min="0" max="100" step="0.01" value={payPct} onChange={e => onPayPct(e.target.value)} placeholder="50" style={inputStyle} />
                      </FormField>
                    </div>
                  </div>
                  {(() => {
                    const m = parseFloat(payMonto)
                    if (!Number.isFinite(m) || m <= 0 || m >= payModal.row.subtotal) return null
                    const rem = Math.round((payModal.row.subtotal - m) * 100) / 100
                    return (
                      <p style={{ margin: "10px 0 0", fontSize: 11, color: "#1D1D1F", lineHeight: 1.6 }}>
                        Se registra el pago de {fmt(m)} y se creará{" "}
                        <span style={{ color: "#1D1D1F", fontWeight: 600 }}>{nombreLiquidacion(payModal.label)}</span>{" "}
                        por {fmt(rem)} (sin IVA), justo abajo en la lista.
                      </p>
                    )
                  })()}
                </div>
              )}

              {/* ── Complemento de pago (factura PPD) ── */}
              {esPPD(payModal.row) && !paySinIva && (
                <div style={{ marginTop: 14, padding: "12px 14px", borderRadius: 10, background: "rgba(56,189,248,0.06)", border: "1px solid rgba(56,189,248,0.22)", display: "grid", gap: 10 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13, color: "#1D1D1F", fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={payComplemento}
                      onChange={e => setPayComplemento(e.target.checked)}
                      style={{ accentColor: "#0066CC", width: 15, height: 15 }}
                    />
                    Emitir complemento de pago (factura {payModal.row.numero_factura} es PPD)
                  </label>
                  {manualesDeFactura(payModal.row).length > 0 && (
                    <p style={{ margin: 0, fontSize: 12, color: "#B25000", lineHeight: 1.5 }}>
                      Esta factura ya tiene complemento hecho a mano ({manualesDeFactura(payModal.row).map(c => `${c.numero || "sin folio"} por ${fmt(c.monto)}`).join(", ")}).
                      Saldo pendiente de la factura: {fmt(Math.max(saldoFactura(payModal.row), 0))}. Si ese complemento ya ampara este cobro, deja la casilla sin marcar.
                    </p>
                  )}
                  {payComplemento && (
                    <FormField label="¿Cómo se recibió el pago?">
                      <select value={payForma} onChange={e => setPayForma(e.target.value)} style={inputStyle}>
                        {FORMAS_PAGO.filter(f => f.clave !== "99").map(f => <option key={f.clave} value={f.clave}>{f.clave} · {f.nombre}</option>)}
                      </select>
                    </FormField>
                  )}
                </div>
              )}

              <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
                <button onClick={() => setPayModal(null)} disabled={paying} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: "1px solid rgba(0,0,0,0.1)", background: "transparent", color: "#6E6E73", fontSize: 13, cursor: "pointer" }}>
                  Cancelar
                </button>
                <button onClick={confirmarPago} disabled={paying} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: "1px solid rgba(52,211,153,0.4)", background: "rgba(16,185,129,0.15)", color: "#248A3D", fontSize: 13, fontWeight: 700, cursor: paying ? "not-allowed" : "pointer", opacity: paying ? 0.6 : 1 }}>
                  {paying ? "Guardando…" : "✓ Confirmar pago"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal ── */}
      {showModal && (
        <div style={overlayStyle}>
          <div style={modalStyle(isMobile)} onClick={e => e.stopPropagation()}>
            {/* header */}
            <div style={modalHeaderStyle}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#1D1D1F" }}>
                {editingId ? "Editar ingreso" : "Nuevo ingreso"}
              </h2>
              <button onClick={() => setShowModal(false)} style={closeBtnStyle}>✕</button>
            </div>

            <div style={modalBodyStyle}>
              {/* Row 1: Empresa + Estatus */}
              <div style={rowStyle}>
                <FormField label="Empresa">
                  <select value={form.empresa} onChange={e => setForm(f => ({ ...f, empresa: e.target.value as Empresa }))} disabled={editingLinked && !isAdmin} style={editingLinked && !isAdmin ? readOnlyInputStyle : inputStyle}>
                    <option value="retro_studio">Retro Studio</option>
                    <option value="retro_films">Retro Films</option>
                  </select>
                </FormField>
                <FormField label="Estatus">
                  <select value={form.estatus} onChange={e => setForm(f => ({ ...f, estatus: e.target.value as Estatus }))} style={inputStyle}>
                    {(Object.entries(ESTATUS) as [Estatus, typeof ESTATUS[Estatus]][]).map(([k, cfg]) => (
                      // "Facturado" solo se pone con el botón de la lista, que exige el
                      // XML y el PDF. Se deja elegible si el ingreso ya está facturado,
                      // para poder sacarlo de ese estatus.
                      <option key={k} value={k} disabled={k === "facturado" && form.estatus !== "facturado"}>
                        {cfg.label}
                        {k === "facturado" && form.estatus !== "facturado" ? " — usa ✓ Facturar" : ""}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>

              {/* Row 2: Cliente + Responsable */}
              <div style={rowStyle}>
                <FormField label="Cliente / Agencia *">
                  <input
                    value={form.cliente_agencia}
                    onChange={e => setForm(f => ({ ...f, cliente_agencia: e.target.value }))}
                    readOnly={editingLinked}
                    disabled={editingLinked}
                    style={editingLinked ? readOnlyInputStyle : inputStyle}
                    placeholder="ej. Compartamos Banco"
                    title={editingLinked ? "Vinculado a la carpeta del cliente en Proyectos" : undefined}
                  />
                  {editingLinked && (
                    <p style={{ margin: "4px 0 0", fontSize: 11, color: "#6E6E73" }}>
                      Vinculado a la carpeta del cliente — se renombra desde Proyectos.
                    </p>
                  )}
                </FormField>
                <FormField label="Responsable">
                  <select value={form.responsable} onChange={e => setForm(f => ({ ...f, responsable: e.target.value }))} disabled={roQuoteFields} style={roQuoteFields ? readOnlyInputStyle : inputStyle}>
                    <option value="">— Sin asignar —</option>
                    {/* Incluir el responsable actual aunque no esté en la lista de empleados */}
                    {form.responsable && !empleados.some(e => empFullName(e) === form.responsable) && (
                      <option value={form.responsable}>{responsableLabel(form.responsable)}</option>
                    )}
                    {empleados.map(e => <option key={e.id} value={empFullName(e)}>{empNick(e)}</option>)}
                  </select>
                </FormField>
              </div>

              {editingLinked ? (
                /* Nombre/código de solo lectura (proyecto vinculado) */
                <FormField label="Proyecto (vinculado)">
                  <input
                    value={form.proyecto}
                    readOnly
                    disabled
                    style={readOnlyInputStyle}
                  />
                  {editingLinked && (
                    <>
                      <p style={{ margin: "6px 0 0", fontSize: 11, color: "#6E6E73", lineHeight: 1.5 }}>
                        El nombre, monto (subtotal/IVA) y responsable los dicta la cotización aprobada.
                        Para editarlos a fondo, ve a la página del proyecto.
                      </p>
                      {isAdmin && editingIngreso?.project_id && (
                        <a
                          href={`/proyectos/${editingIngreso.project_id}`}
                          style={{
                            display: "inline-block", marginTop: 10, padding: "8px 14px", borderRadius: 9,
                            border: "1px solid rgba(0,0,0,0.2)", background: "rgba(0,0,0,0.05)",
                            color: "#3A3A3C", fontSize: 12, fontWeight: 600, textDecoration: "none",
                          }}
                        >
                          Ir al proyecto →
                        </a>
                      )}
                    </>
                  )}
                </FormField>
              ) : (
                <>
                  {/* Row 3: Proyecto vinculado (auto-fill responsable) */}
                  <FormField label="Vincular a proyecto (opcional — auto-rellena responsable)">
                    <select
                      style={inputStyle}
                      value=""
                      onChange={e => {
                        const proj = projects.find(p => p.id === e.target.value)
                        if (!proj) return
                        const projLabel = proj.code ? `${proj.code} ${proj.name}` : proj.name
                        setForm(f => ({
                          ...f,
                          proyecto:        f.proyecto || projLabel,
                          cliente_agencia: f.cliente_agencia || proj.clientName,
                          responsable:     proj.responsable || f.responsable,
                        }))
                      }}
                    >
                      <option value="">— Seleccionar proyecto —</option>
                      {projects.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.code ? `${p.code} ` : ""}{p.name}{p.clientName ? ` · ${p.clientName}` : ""}
                        </option>
                      ))}
                    </select>
                  </FormField>

                  {/* Row 3b: Nombre del proyecto (texto libre) */}
                  <FormField label="Proyecto *">
                    <input value={form.proyecto} onChange={e => setForm(f => ({ ...f, proyecto: e.target.value }))} style={inputStyle} placeholder="ej. RS1126 - Hazle Caso a tu Negocio" />
                  </FormField>
                </>
              )}

              {/* Row 4: ODC + Factura */}
              <div style={rowStyle}>
                <FormField label="ODC">
                  <input value={form.odc} onChange={e => setForm(f => ({ ...f, odc: e.target.value }))} style={inputStyle} placeholder="ej. 4500122805" />
                </FormField>
                <FormField label="Número de Factura">
                  <input value={form.numero_factura} onChange={e => setForm(f => ({ ...f, numero_factura: e.target.value }))} style={inputStyle} placeholder="ej. F3711" />
                </FormField>
              </div>

              {/* Row 5: Subtotal + IVA */}
              <div style={rowStyle}>
                <FormField label="Subtotal (sin IVA)">
                  <input
                    type="number"
                    value={form.subtotal}
                    onChange={e => handleSubtotalChange(e.target.value)}
                    readOnly={roQuoteFields}
                    disabled={roQuoteFields}
                    style={roQuoteFields ? readOnlyInputStyle : inputStyle}
                    placeholder="0.00"
                    min={0}
                  />
                </FormField>
                <FormField label="IVA (16% auto)">
                  <input
                    type="number"
                    value={form.iva}
                    onChange={e => setForm(f => ({ ...f, iva: e.target.value }))}
                    readOnly={roQuoteFields}
                    disabled={roQuoteFields}
                    style={roQuoteFields ? readOnlyInputStyle : inputStyle}
                    placeholder="0.00"
                    min={0}
                  />
                </FormField>
              </div>

              {/* Row 6: Fechas */}
              <div style={rowStyle}>
                <FormField label="Fecha aprox. de pago">
                  <input
                    type="date"
                    value={form.fecha_aprox_pago}
                    onChange={e => setForm(f => ({ ...f, fecha_aprox_pago: e.target.value }))}
                    style={{ ...inputStyle, colorScheme: "dark" }}
                  />
                </FormField>
                <FormField label="Fecha de pago real">
                  <input
                    type="date"
                    value={form.fecha_pago}
                    onChange={e => setForm(f => ({ ...f, fecha_pago: e.target.value }))}
                    style={{ ...inputStyle, colorScheme: "dark" }}
                  />
                </FormField>
              </div>

              {/* Row 7: Mes cierre */}
              <FormField label="Mes de cierre del proyecto">
                <select value={form.mes_cierre} onChange={e => setForm(f => ({ ...f, mes_cierre: e.target.value }))} style={inputStyle}>
                  <option value="">— Sin mes —</option>
                  {MESES.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              </FormField>

              {/* Row 8: Notas */}
              <FormField label="Notas">
                <textarea value={form.notas} onChange={e => setForm(f => ({ ...f, notas: e.target.value }))} style={{ ...inputStyle, minHeight: 64, resize: "vertical" }} placeholder="Observaciones opcionales…" />
              </FormField>

              {/* Preview total */}
              {(parseFloat(form.subtotal) > 0) && (
                <div style={totalPreviewStyle}>
                  <span style={{ color: "#6E6E73", fontSize: 12 }}>Total con IVA:</span>
                  <span style={{ color: "#1D1D1F", fontWeight: 700, fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums", fontSize: 15 }}>
                    {fmt((parseFloat(form.subtotal) || 0) + (parseFloat(form.iva) || 0))}
                  </span>
                </div>
              )}
            </div>

            {/* footer */}
            <div style={modalFooterStyle}>
              <button onClick={() => setShowModal(false)} style={cancelBtnStyle}>Cancelar</button>
              <button onClick={handleSave} disabled={saving} style={saveBtnStyle}>
                {saving ? "Guardando…" : editingId ? "Guardar cambios" : "Crear ingreso"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Sub-components ───────────────────────────────────────────────────────────

// Desglose chiquito bajo la línea: total antes de comisiones → cada comisión
// (a quién, %, monto) → total después. Informativo: la venta de Retro sigue
// siendo el subtotal (antes de comisiones).
function ResumenComisiones({ comisiones, base, onEditar }: {
  comisiones: Comision[]
  base: number
  /** Solo admin: abre la edición (con una comisión, ya en ella; sin, la lista) */
  onEditar?: (c: Comision | null) => void
}) {
  const montos = comisiones.map((c) => montoComision(c, base))
  const total = montos.reduce((s, m) => s + m, 0)
  const num: React.CSSProperties = { fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }
  return (
    <div style={{
      display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 12, rowGap: 2,
      fontSize: 11, color: "#6E6E73", padding: "5px 10px", borderRadius: 8,
      background: "rgba(175,82,222,0.06)", border: "1px solid rgba(175,82,222,0.16)",
    }}>
      <span style={{ fontWeight: 700, color: "#8944AB" }}>Comisiones</span>
      <span>Total antes de comisiones <strong style={{ ...num, color: "#1D1D1F" }}>{fmt(base)}</strong></span>
      {comisiones.map((c, i) => (
        <span key={c.id} title={c.concepto || undefined}>
          {onEditar ? (
            <button type="button" onClick={() => onEditar(c)} title={`Editar la comisión de ${c.beneficiario}`}
              style={{ background: "none", border: "none", padding: 0, font: "inherit", color: "inherit", cursor: "pointer", textDecoration: "underline dotted", textUnderlineOffset: 2 }}>
              {c.beneficiario}
            </button>
          ) : c.beneficiario}{" "}
          <strong style={{ color: "#8944AB" }}>{etiquetaComision(c)}</strong>{" "}
          <span style={{ ...num, color: "#D70015" }}>−{fmt(montos[i])}</span>
        </span>
      ))}
      <span>Total después de comisiones <strong style={{ ...num, color: "#1D1D1F" }}>{fmt(base - total)}</strong></span>
      {onEditar && (
        <button type="button" onClick={() => onEditar(null)}
          style={{ background: "none", border: "none", padding: 0, fontSize: 11, fontWeight: 700, color: "#8944AB", cursor: "pointer" }}>
          ✎ Editar
        </button>
      )}
    </div>
  )
}

function SummaryCard({ label, value, color, valueWithIva }:{ label: string; value: number; color: string; valueWithIva?: number }) {
  return (
    <div style={summaryCardStyle(color)}>
      <p style={{ margin: 0, color: "#6E6E73", fontSize: 11, fontWeight: 600,}}>{label}</p>
      <p style={{ margin: "6px 0 2px", color, fontSize: 20, fontWeight: 700, fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>
        {value.toLocaleString("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 })}
      </p>
      {valueWithIva !== undefined && (
        <p style={{ margin: 0, color: "#6E6E73", fontSize: 11, fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>
          c/IVA {valueWithIva.toLocaleString("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 })}
        </p>
      )}
    </div>
  )
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "grid", gap: 5, flex: 1 }}>
      <label style={labelStyle}>{label}</label>
      {children}
    </div>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const layoutStyle: React.CSSProperties = {
  display: "flex",
  minHeight: "100vh",
  background: "#FFFFFF",
  color: "#1D1D1F",
}

const mainStyle = (isMobile: boolean): React.CSSProperties => ({
  flex: 1,
  // En móvil el botón de menú flota arriba a la izquierda: se deja libre esa franja.
  padding: isMobile ? "calc(20px + env(safe-area-inset-top)) 16px 40px" : "30px 24px 48px",
  overflowX: "hidden",
  minWidth: 0,
})

const headerStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  marginBottom: 24,
  flexWrap: "wrap",
  gap: 12,
}

const pageTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 22,
  fontWeight: 700,
  color: "#1D1D1F",
}

const pageSubStyle: React.CSSProperties = {
  margin: "4px 0 0",
  color: "#86868B",
  fontSize: 13,
}

const newBtnStyle: React.CSSProperties = {
  padding: "9px 18px",
  borderRadius: 999,
  background: "#0071E3",
  border: "1px solid rgba(0,0,0,0.2)",
  color: "#FFFFFF",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  whiteSpace: "nowrap",
}

const secondaryBtnStyle: React.CSSProperties = {
  padding: "9px 14px",
  borderRadius: 999,
  background: "rgba(118,118,128,0.1)",
  border: "1px solid transparent",
  color: "#3A3A3C",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  whiteSpace: "nowrap",
}

const summaryRowStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
  gap: 14,
  marginBottom: 24,
}

const summaryCardStyle = (color: string): React.CSSProperties => ({
  padding: "16px 20px",
  borderRadius: 14,
  background: "#FFFFFF",
  border: `1px solid rgba(0,0,0,0.08)`,
  boxShadow: `0 0 0 1px ${color}22`,
})

const tabBarStyle: React.CSSProperties = {
  display: "flex",
  gap: 6,
  marginBottom: 16,
}

const tabStyle: React.CSSProperties = {
  padding: "7px 18px",
  borderRadius: 9,
  border: "1px solid rgba(0,0,0,0.09)",
  background: "transparent",
  color: "#6E6E73",
  fontSize: 13,
  fontWeight: 500,
  cursor: "pointer",
}

const tabActiveStyle: React.CSSProperties = {
  background: "rgba(0,0,0,0.05)",
  border: "1px solid rgba(0,0,0,0.12)",
  color: "#1D1D1F",
}

const empresaSummaryStyle: React.CSSProperties = {
  display: "flex",
  gap: 20,
  marginBottom: 14,
  padding: "10px 16px",
  borderRadius: 10,
  background: "#FFFFFF",
  border: "1px solid rgba(0,0,0,0.07)",
  flexWrap: "wrap",
}

const empresaSumItemStyle: React.CSSProperties = {
  fontSize: 13,
  display: "flex",
  gap: 6,
}

const statusFilterStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 6,
  marginBottom: 18,
}

const statusPillStyle: React.CSSProperties = {
  padding: "4px 12px",
  borderRadius: 999,
  border: "1px solid rgba(0,0,0,0.1)",
  background: "transparent",
  color: "#6E6E73",
  fontSize: 12,
  cursor: "pointer",
}

const statusPillActiveStyle: React.CSSProperties = {
  background: "rgba(0,0,0,0.05)",
  color: "#1D1D1F",
  border: "1px solid rgba(0,0,0,0.15)",
}

function MobileMeta({ label, value, color }: { label: string; value: React.ReactNode; color?: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <p style={{ margin: 0, color: "#86868B", fontSize: 10, fontWeight: 700,}}>{label}</p>
      <p style={{ margin: "1px 0 0", color: color || "#3A3A3C", fontSize: 12, overflowWrap: "anywhere" }}>{value}</p>
    </div>
  )
}

const archivoLinkStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  padding: 0,
  color: "#1D1D1F",
  fontSize: 11,
  fontFamily: "var(--font-mono)",
  textDecoration: "underline",
  textUnderlineOffset: 2,
  cursor: "pointer",
}

const mobileCardStyle: React.CSSProperties = {
  display: "grid",
  gap: 10,
  padding: "12px 14px",
  borderRadius: 12,
  border: "1px solid rgba(0,0,0,0.09)",
  minWidth: 0,
}

const mobileMetaGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
  gap: "8px 12px",
  paddingTop: 8,
  borderTop: "1px solid rgba(0,0,0,0.07)",
}

// Botones con alto cómodo para el dedo (≥ 36px).
const mobileActionStyle: React.CSSProperties = {
  minHeight: 36,
  padding: "8px 12px",
  fontSize: 13,
}

const mobileSortSelectStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  padding: "8px 10px",
  borderRadius: 8,
  border: "1px solid rgba(0,0,0,0.12)",
  background: "#FFFFFF",
  color: "#1D1D1F",
  fontSize: 13,
}

const mobileSortDirStyle: React.CSSProperties = {
  width: 38,
  height: 36,
  borderRadius: 8,
  border: "1px solid rgba(0,0,0,0.12)",
  background: "transparent",
  color: "#1D1D1F",
  cursor: "pointer",
  flexShrink: 0,
}

const tableWrapStyle: React.CSSProperties = {
  overflowX: "auto",
  borderRadius: 14,
  border: "1px solid rgba(0,0,0,0.08)",
}

// Columnas fijas (Estatus, Cliente, Proyecto) al hacer scroll horizontal.
const STICKY_W = [150, 160, 220]
const STICKY_LEFT = [0, 150, 310]
const STICKY_HEADER_BG = "#FFFFFF"
function stickyStyle(idx: number, bg: string, header = false, isMobile = false): React.CSSProperties {
  // En móvil NO anclamos las primeras columnas: dejarlas fijas impide navegar
  // bien la tabla horizontalmente. Se conservan los anchos, pero sin sticky.
  if (isMobile) {
    return {
      width: STICKY_W[idx],
      minWidth: STICKY_W[idx],
      maxWidth: STICKY_W[idx],
    }
  }
  return {
    position: "sticky",
    left: STICKY_LEFT[idx],
    width: STICKY_W[idx],
    minWidth: STICKY_W[idx],
    maxWidth: STICKY_W[idx],
    background: bg,
    zIndex: header ? 5 : 2,
    ...(idx === 2 ? { boxShadow: "1px 0 0 rgba(0,0,0,0.06)" } : {}),
  }
}

const tableStyle: React.CSSProperties = {
  width: "100%",
  minWidth: 1080,
  borderCollapse: "separate",
  borderSpacing: 0,
  fontSize: 13,
  color: "#3A3A3C",
}

const thStyle: React.CSSProperties = {
  padding: "10px 12px",
  textAlign: "left",
  fontSize: 11,
  fontWeight: 700,
  color: "#86868B",
  borderBottom: "1px solid rgba(0,0,0,0.09)",
  background: "#FFFFFF",
  whiteSpace: "nowrap",
}

// Renglones alternados para leer la tabla de corrido: blanco y gris claro, y
// los ingresos ya pagados en dos verdes claros.
function fondoRenglon(pagado: boolean, i: number): string {
  if (pagado) return i % 2 === 0 ? "#EFF9F1" : "#E1F3E6"
  return i % 2 === 0 ? "#FFFFFF" : "#F5F5F7"
}

const trStyle: React.CSSProperties = {
  borderBottom: "1px solid rgba(0,0,0,0.06)",
}

const tdStyle: React.CSSProperties = {
  padding: "9px 12px",
  fontSize: 13,
  color: "#3A3A3C",
  verticalAlign: "middle",
}

const estatusBadgeStyle = (cfg: typeof ESTATUS[Estatus]): React.CSSProperties => ({
  display: "inline-flex",
  alignItems: "center",
  padding: "3px 9px",
  borderRadius: 999,
  fontSize: 11,
  fontWeight: 600,
  color: cfg.color,
  background: cfg.bg,
  border: `1px solid ${cfg.border}`,
  whiteSpace: "nowrap",
})

const actionBtnStyle: React.CSSProperties = {
  padding: "3px 4px",
  border: "none",
  background: "none",
  color: "#86868B",
  cursor: "pointer",
  fontSize: 13,
}

const complementoBtnStyle: React.CSSProperties = {
  padding: "4px 10px",
  marginRight: 8,
  borderRadius: 999,
  border: "1px solid rgba(56,189,248,0.35)",
  background: "rgba(56,189,248,0.10)",
  color: "#0066CC",
  fontSize: 11,
  fontWeight: 700,
  cursor: "pointer",
  whiteSpace: "nowrap",
}

const cancelarCfdiBtnStyle: React.CSSProperties = {
  padding: "4px 8px",
  marginRight: 8,
  borderRadius: 999,
  border: "1px solid rgba(248,113,113,0.30)",
  background: "rgba(248,113,113,0.08)",
  color: "#D70015",
  fontSize: 11,
  fontWeight: 700,
  cursor: "pointer",
  whiteSpace: "nowrap",
}

const facturarBtnStyle: React.CSSProperties = {
  padding: "4px 10px",
  marginRight: 8,
  borderRadius: 999,
  border: "1px solid transparent",
  background: "rgba(118,118,128,0.1)",
  color: "#1D1D1F",
  fontSize: 11,
  fontWeight: 700,
  cursor: "pointer",
  whiteSpace: "nowrap",
}

const marcarPagoBtnStyle: React.CSSProperties = {
  padding: "4px 10px",
  marginRight: 8,
  borderRadius: 999,
  border: "1px solid rgba(52,211,153,0.35)",
  background: "rgba(16,185,129,0.12)",
  color: "#248A3D",
  fontSize: 11,
  fontWeight: 700,
  cursor: "pointer",
  whiteSpace: "nowrap",
}

const emptyStyle: React.CSSProperties = {
  textAlign: "center",
  padding: "60px 20px",
  borderRadius: 14,
  border: "1px dashed rgba(0,0,0,0.1)",
}

// ── Modal styles ──

const overlayStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(17,17,17,0.32)",
  backdropFilter: "blur(6px)",
  zIndex: 99999,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 16,
}

const modalStyle = (isMobile: boolean): React.CSSProperties => ({
  background: "#FFFFFF",
  border: "1px solid rgba(0,0,0,0.1)",
  borderRadius: 18,
  boxShadow: "0 32px 80px rgba(0,0,0,0.13)",
  width: "100%",
  maxWidth: isMobile ? "100%" : 640,
  maxHeight: "90vh",
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
})

const modalHeaderStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "18px 24px 14px",
  borderBottom: "1px solid rgba(0,0,0,0.08)",
}

const modalBodyStyle: React.CSSProperties = {
  padding: "20px 24px",
  overflowY: "auto",
  display: "grid",
  gap: 14,
  flex: 1,
}

const modalFooterStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "flex-end",
  gap: 10,
  padding: "14px 24px 20px",
  borderTop: "1px solid rgba(0,0,0,0.08)",
}

const rowStyle: React.CSSProperties = {
  display: "flex",
  gap: 14,
}

const labelStyle: React.CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  color: "#6E6E73",
}

const inputStyle: React.CSSProperties = {
  padding: "8px 11px",
  borderRadius: 8,
  border: "1px solid rgba(0,0,0,0.1)",
  background: "#FFFFFF",
  color: "#1D1D1F",
  fontSize: 13,
  outline: "none",
  width: "100%",
  boxSizing: "border-box",
}

const readOnlyInputStyle: React.CSSProperties = {
  ...inputStyle,
  opacity: 0.6,
  cursor: "not-allowed",
}

const totalPreviewStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "10px 14px",
  borderRadius: 10,
  background: "rgba(0,0,0,0.05)",
  border: "1px solid rgba(0,0,0,0.12)",
}

const saveBtnStyle: React.CSSProperties = {
  padding: "9px 22px",
  borderRadius: 999,
  background: "#0071E3",
  border: "1px solid rgba(0,0,0,0.12)",
  color: "#FFFFFF",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
}

const cancelBtnStyle: React.CSSProperties = {
  padding: "9px 18px",
  borderRadius: 999,
  background: "transparent",
  border: "1px solid rgba(0,0,0,0.1)",
  color: "#6E6E73",
  fontSize: 13,
  cursor: "pointer",
}

const closeBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "#6E6E73",
  fontSize: 16,
  cursor: "pointer",
  padding: "2px 6px",
}

const overdueBadgeStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  padding: "2px 8px",
  borderRadius: 999,
  fontSize: 10,
  fontWeight: 700,
  color: "#D70015",
  background: "rgba(239,68,68,0.20)",
  border: "1px solid rgba(239,68,68,0.38)",
  whiteSpace: "nowrap",
}
