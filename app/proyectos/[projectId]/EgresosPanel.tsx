"use client"

import { useEffect, useRef, useState } from "react"
import { supabase } from "../../../lib/supabase"
import { uploadComprobante, mensajeDeRed } from "../../../lib/upload-comprobante"
import { ContactChip } from "../../../components/ContactChip"
import { esSubcodigo, gruposDeEgresos, type GrupoEgresos } from "../../../lib/codigo-egresos"
import { COMISION_COLS, etiquetaComision, montoComision, type Comision } from "../../../lib/comisiones"

// ─── Types ────────────────────────────────────────────────────────────────────

type Proveedor = { id: string; nombre: string; apellido: string; empresa: string | null; actividad: string }
type Employee  = { id: string; nombre: string; apellido_paterno: string; apellido_materno: string | null; puesto: string; nickname: string | null }

// Mostrar siempre el nickname de la gente interna de Retro
const empNick = (e: { nombre: string; nickname?: string | null }) => e.nickname?.trim() || e.nombre

// Formatea una fecha "YYYY-MM-DD" como "12 jun" sin desfase de zona horaria
function fechaCorta(d: string | null): string {
  if (!d) return ""
  const [y, m, day] = d.split("T")[0].split("-").map(Number)
  return new Date(y, m - 1, day).toLocaleDateString("es-MX", { day: "2-digit", month: "short" })
}

type EgresoItem = {
  id: string
  description: string
  qty: number; days: number; unit_price: number; real_expense: number
  actual_qty: number | null; actual_days: number | null; actual_unit_price: number | null
  actual_supplier_id: string | null; actual_employee_id: string | null
  supplierLabel: string; supplierType: "proveedor" | "empleado" | "none"
  section_id: string; section_name: string; quote_id: string; quote_name: string
  billing_sent_at: string | null
  pago_tipo: "anticipo" | "comprobacion" | "pago" | null
  pago_estado: "pagado" | "pendiente_cierre" | null
  monto_comprobado: number | null
  pago_modo: "anticipo" | "comprobacion" | null
  pago_fecha: string | null
}

type EditState = { description: string; qty: string; days: string; unit_price: string; contact: string; fecha_pago: string; section_id: string; pago_modo: string }

// Pago ya registrado (lo devuelve GET /api/egresos/pay); los archivos traen
// una liga temporal para abrirlos.
type ArchivoPago = { nombre: string | null; url: string | null }
type PagoDetalle = {
  facturaId: string
  tipo: "anticipo" | "comprobacion" | "pago"
  monto: number
  montoReal: number | null
  formaPago: string
  fechaPago: string
  concepto: string
  archivos: { xml: ArchivoPago | null; pdf: ArchivoPago | null; comprobante: ArchivoPago | null }
}
type ClaveArchivo = keyof PagoDetalle["archivos"]

// ─── Helpers ──────────────────────────────────────────────────────────────────

// El anticipo solo exige factura cuando el pago sale de una de las empresas.
// Pagado en efectivo (o por Konfio/Banregio) no requiere XML ni PDF.
const FORMAS_CON_FACTURA = ["Retro Studio", "Retro Films"]

function facturaRequerida(formaPago: string | null | undefined): boolean {
  return FORMAS_CON_FACTURA.includes((formaPago || "").trim())
}

// El comprobante de pago del banco solo aplica cuando el dinero salió de una
// cuenta bancaria (transferencia). En efectivo casi nunca hay ese respaldo.
function comprobanteRequerido(formaPago: string | null | undefined): boolean {
  const forma = (formaPago || "").trim()
  return !!forma && forma !== "Efectivo"
}

function fmt(n: number) {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(n)
}

function montoEgreso(item: EgresoItem): number {
  const hasActual = item.actual_qty != null || item.actual_days != null || item.actual_unit_price != null
  if (!hasActual) return 0
  const q = item.actual_qty        ?? Math.max(item.qty, 1)
  const d = item.actual_days       ?? Math.max(item.days, 1)
  const p = item.actual_unit_price ?? item.unit_price
  return q * d * p
}

function resolveLabel(proveedores: Proveedor[], employees: Employee[], contact: string): { label: string; type: "proveedor" | "empleado" | "none" } {
  if (contact.startsWith("prov:")) {
    const p = proveedores.find(x => x.id === contact.slice(5))
    if (p) return { label: p.empresa ? `${p.empresa} — ${p.nombre} ${p.apellido}` : `${p.nombre} ${p.apellido}`, type: "proveedor" }
  }
  if (contact.startsWith("emp:")) {
    const e = employees.find(x => x.id === contact.slice(4))
    if (e) {
      return { label: empNick(e), type: "empleado" }
    }
  }
  return { label: "Sin asignar", type: "none" }
}

// ─── Component ────────────────────────────────────────────────────────────────

export function EgresosPanel({
  projectId, isMobile, projectName, projectCode, empresa, projectResponsable,
  gastosInternos = false, egresosDirectos = false, readOnly = false, quoteIds, soloCodigoBase = false,
  puedeComisiones = false,
}: {
  projectId: string
  isMobile: boolean
  projectName: string
  projectCode: string | null
  empresa: "retro_studio" | "retro_films" | null
  projectResponsable: string | null
  gastosInternos?: boolean
  egresosDirectos?: boolean
  // Solo consulta (rol finanzas): sin pagar, editar, borrar, facturar ni sub-listas
  readOnly?: boolean
  // Alcance por código de aprobación (ver EgresosPorCodigo). Sin ninguno de
  // los dos se muestran todas las cotizaciones liberadas del proyecto.
  //   quoteIds:       solo estas cotizaciones (un sub-código, RS3007-1)
  //   soloCodigoBase: todas menos las de sub-códigos (el RS3007 del proyecto)
  quoteIds?: string[]
  soloCodigoBase?: boolean
  // Solo el admin captura comisiones (los demás con acceso solo las ven)
  puedeComisiones?: boolean
}) {
  // Modo de captura directa de egresos (sin cotización), con sub-listas.
  // Aplica a gastos internos (RS0000) y a proyectos marcados como iguala.
  const directEnabled = gastosInternos || egresosDirectos
  const [loading, setLoading]       = useState(true)
  const [items, setItems]           = useState<EgresoItem[]>([])
  const [proveedores, setProveedores] = useState<Proveedor[]>([])
  const [employees, setEmployees]   = useState<Employee[]>([])
  const [editingId, setEditingId]   = useState<string | null>(null)
  const [editState, setEditState]   = useState<EditState>({ description: "", qty: "", days: "", unit_price: "", contact: "", fecha_pago: "", section_id: "", pago_modo: "" })
  const [saving, setSaving]         = useState(false)
  // Sub-listas de egresos (secciones de la cotización contenedora) + alta de gasto
  const [subLists, setSubLists]           = useState<{ id: string; name: string; order_index: number }[]>([])
  const [containerQuoteId, setContainerQuoteId] = useState<string | null>(null)
  const [addSectionId, setAddSectionId]   = useState<string>("")
  // Pestaña de sub-lista activa (se navega entre ellas, no se ven todas juntas)
  const [activeSubListId, setActiveSubListId] = useState<string>("")
  // Modal para crear / renombrar sub-listas (mismo look que los demás modales)
  const [subListModal, setSubListModal] = useState<{ mode: "create" | "rename"; id?: string; value: string } | null>(null)
  const [addOpen, setAddOpen]       = useState(false)
  const [addDesc, setAddDesc]       = useState("")
  const [addContact, setAddContact] = useState("")
  const [addMonto, setAddMonto]     = useState("")
  // Modo de pago del gasto: "" = Pago a programación, o anticipo / comprobación
  const [addPagoModo, setAddPagoModo] = useState<string>("")
  const [adding, setAdding]         = useState(false)
  const [subBusy, setSubBusy]       = useState(false)
  const [sendingBilling, setSendingBilling] = useState<string | null>(null)
  const [sendingAll, setSendingAll]  = useState(false)

  // Filtro de estatus, orden de columnas, datos para reporte
  const [statusFilter, setStatusFilter] = useState<"todo" | "por_pagar" | "pagados" | "anticipos">("todo")
  const [sortKey, setSortKey] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc")
  const [facturas, setFacturas] = useState<any[]>([])

  // ── Comisiones (gasto del código, ligado a su cotización aprobada) ─────────
  const [comisiones, setComisiones] = useState<Comision[]>([])
  // Total antes de comisiones por cotización: subtotal de su ingreso (sin IVA)
  const [baseComision, setBaseComision] = useState<Record<string, number>>({})
  // Cotizaciones del código a las que se les puede colgar una comisión
  const [quotesComision, setQuotesComision] = useState<{ id: string; name: string }[]>([])
  const [comModal, setComModal] = useState(false)
  const [comForm, setComForm] = useState({ id: "", quoteId: "", beneficiario: "", concepto: "", tipo: "pct" as "pct" | "monto", valor: "" })
  const [comSaving, setComSaving] = useState(false)

  function toggleSort(key: string) {
    if (sortKey === key) setSortDir(d => (d === "asc" ? "desc" : "asc"))
    else { setSortKey(key); setSortDir("asc") }
  }

  // Hoy CDMX (YYYY-MM-DD) para detectar pagos vencidos
  const hoyMx = new Date().toLocaleDateString("sv", { timeZone: "America/Mexico_City" })

  // Estatus de pago de un egreso: { label, color, fecha? }
  function egresoStatus(item: EgresoItem): { label: string; color: string; fecha?: string } {
    const GRIS = "#6E6E73", NARANJA = "#C2410C", VERDE = "#248A3D", ROJO = "#D70015"
    if (item.pago_estado === "pagado") return { label: "Pagado", color: VERDE }
    const monto = montoEgreso(item)
    // Factura del proveedor vinculada (o por proveedor+monto)
    const fac =
      facturas.find(f => f.quote_item_id && f.quote_item_id === item.id) ||
      facturas.find(f => f.proveedor_id && f.proveedor_id === item.actual_supplier_id &&
        f.origen !== "anticipo" && f.origen !== "comprobacion" && f.origen !== "reembolso" &&
        Math.abs(Number(f.subtotal || 0) - monto) < 1.5)
    if (fac?.status === "pagada") return { label: "Pagado", color: VERDE }
    // Fecha programada: de la factura vinculada, o la copiada al egreso por el
    // trigger (visible aun para roles que no pueden leer facturas).
    const fechaProg = fac?.fecha_pago || item.pago_fecha
    if (fechaProg) {
      const f = String(fechaProg).split("T")[0]
      const vencida = f < hoyMx
      return vencida ? { label: "Vencido", color: ROJO, fecha: f } : { label: "Programado", color: NARANJA, fecha: f }
    }
    return { label: "Sin fecha", color: GRIS }
  }

  // ── Pagos (anticipo / comprobación) ───────────────────────────────────────
  const [payModal, setPayModal] = useState<{ item: EgresoItem; tipo: "anticipo" | "comprobacion" } | null>(null)
  const [payXml, setPayXml] = useState<File | null>(null)
  const [payPdf, setPayPdf] = useState<File | null>(null)
  const [payComprobante, setPayComprobante] = useState<File | null>(null)
  const [payMonto, setPayMonto] = useState("")
  const [payForma, setPayForma] = useState("")
  const [payFecha, setPayFecha] = useState("")
  const [paying, setPaying] = useState(false)

  // ── Corregir un pago ya registrado (archivo equivocado, monto, fecha, forma) ──
  const [editPago, setEditPago] = useState<{ item: EgresoItem; detalle: PagoDetalle | null; error: string | null } | null>(null)
  const [epForm, setEpForm] = useState({ monto: "", montoReal: "", forma: "", fecha: "" })
  const [epFiles, setEpFiles] = useState<Record<ClaveArchivo, File | null>>({ xml: null, pdf: null, comprobante: null })
  const [epQuitar, setEpQuitar] = useState<Record<ClaveArchivo, boolean>>({ xml: false, pdf: false, comprobante: false })
  const [epSaving, setEpSaving] = useState(false)

  async function load() {
      setLoading(true)

      // Catálogos para el selector + facturas (para el estatus de pago)
      const [{ data: provs }, { data: emps }, { data: facts }] = await Promise.all([
        supabase.from("proveedores").select("id,nombre,apellido,empresa,actividad").order("nombre"),
        supabase.from("employees").select("id,nombre,apellido_paterno,apellido_materno,puesto,nickname").order("nombre"),
        supabase.from("facturas").select("proveedor_id,quote_item_id,subtotal,status,origen,fecha_pago,codigo_proyecto").eq("project_id", projectId),
      ])
      setProveedores(provs || [])
      setEmployees(emps || [])
      // Con varios códigos de aprobación en el proyecto, cada uno solo ve sus
      // facturas (si no, una de RS3007-1 por $5,000 podría marcar como pagado
      // un egreso de RS3007 por el mismo monto).
      const factsEnAlcance = (quoteIds || soloCodigoBase)
        ? (facts || []).filter((f: { codigo_proyecto: string | null }) =>
            esSubcodigo(projectCode) ? f.codigo_proyecto === projectCode : !esSubcodigo(f.codigo_proyecto))
        : (facts || [])
      setFacturas(factsEnAlcance)

      // Solo la cotización liberada (y, si se pidió, solo las de este código)
      let quotesQuery = supabase
        .from("quotes").select("id,name,egresos_directos,codigo,status")
        .eq("project_id", projectId).eq("released", true)
      if (quoteIds) quotesQuery = quotesQuery.in("id", quoteIds.length ? quoteIds : ["00000000-0000-0000-0000-000000000000"])
      const { data: quotesRaw } = await quotesQuery.order("created_at", { ascending: true })
      const quotes = soloCodigoBase
        ? (quotesRaw || []).filter((q: { codigo: string | null }) => !esSubcodigo(q.codigo))
        : quotesRaw
      if (!quotes || quotes.length === 0) {
        // En modo directo el proyecto puede no tener cotización todavía: se deja
        // vacío para que el usuario cree su primera sub-lista.
        setItems([]); setSubLists([]); setContainerQuoteId(null)
        setComisiones([]); setQuotesComision([]); setBaseComision({})
        setLoading(false); return
      }

      // Cotización "contenedora" de egresos directos: sus secciones son las
      // sub-listas. En gastos internos, si aún no está marcada, se usa la 1ª.
      // La contenedora debe estar marcada explícitamente. Para gastos internos
      // heredados (RS0000) sin marcar, se usa la 1ª como respaldo; NO así en
      // iguala, donde una cotización real no debe confundirse con la contenedora.
      const container =
        (quotes as any[]).find((q) => q.egresos_directos) ||
        (gastosInternos ? quotes[0] : null)
      const containerId: string | null = container ? container.id : null
      setContainerQuoteId(containerId)

      const allItems: EgresoItem[] = []
      for (const quote of quotes) {
        const { data: sections } = await supabase
          .from("quote_sections").select("id,name,order_index")
          .eq("quote_id", quote.id).order("order_index", { ascending: true })
        if (!sections) continue

        // Las secciones de la contenedora son las sub-listas de egresos.
        if (containerId && quote.id === containerId) {
          setSubLists(sections.map((s: any) => ({ id: s.id, name: s.name, order_index: s.order_index })))
        }

        for (const section of sections) {
          const { data: raw } = await supabase
            .from("quote_items")
            .select("id,description,qty,days,unit_price,real_expense,actual_qty,actual_days,actual_unit_price,actual_supplier_id,actual_employee_id,billing_sent_at,pago_tipo,pago_estado,monto_comprobado,pago_modo,pago_fecha")
            .eq("section_id", section.id).order("order_index", { ascending: true })
          if (!raw) continue

          for (const row of raw as any[]) {
            const hasReal = row.actual_qty != null || row.actual_days != null || row.actual_unit_price != null
            if (!hasReal) continue
            const q = row.actual_qty        != null ? row.actual_qty        : Math.max(row.qty  || 0, 1)
            const d = row.actual_days       != null ? row.actual_days       : Math.max(row.days || 0, 1)
            const p = row.actual_unit_price != null ? row.actual_unit_price : row.unit_price
            if (q * d * p === 0) continue

            // Resolver label
            let supplierLabel = "Sin asignar"
            let supplierType: "proveedor" | "empleado" | "none" = "none"
            if (row.actual_supplier_id) {
              const prov = (provs || []).find((x: Proveedor) => x.id === row.actual_supplier_id)
              if (prov) {
                supplierLabel = prov.empresa ? `${prov.empresa} — ${prov.nombre} ${prov.apellido}` : `${prov.nombre} ${prov.apellido}`
                supplierType = "proveedor"
              }
            } else if (row.actual_employee_id) {
              const emp = (emps || []).find((x: Employee) => x.id === row.actual_employee_id)
              if (emp) {
                supplierLabel = empNick(emp)
                supplierType = "empleado"
              }
            }

            allItems.push({
              id: row.id, description: row.description,
              qty: row.qty, days: row.days, unit_price: row.unit_price, real_expense: row.real_expense,
              actual_qty: row.actual_qty, actual_days: row.actual_days, actual_unit_price: row.actual_unit_price,
              actual_supplier_id: row.actual_supplier_id, actual_employee_id: row.actual_employee_id,
              supplierLabel, supplierType,
              section_id: section.id, section_name: section.name, quote_id: quote.id, quote_name: quote.name,
              billing_sent_at: row.billing_sent_at ?? null,
              pago_tipo: row.pago_tipo ?? null,
              pago_estado: row.pago_estado ?? null,
              monto_comprobado: row.monto_comprobado ?? null,
              pago_modo: row.pago_modo ?? null,
              pago_fecha: row.pago_fecha ?? null,
            })
          }
        }
      }
      setItems(allItems)

      // Comisiones de las cotizaciones de este código y la base de cada una
      // (el subtotal de su línea en Ingresos). Quien no tiene permiso de
      // verlas recibe la lista vacía (RLS).
      const qids = (quotes as { id: string }[]).map((q) => q.id)
      const [{ data: coms }, { data: ings }] = await Promise.all([
        supabase.from("comisiones").select(COMISION_COLS).in("quote_id", qids).order("created_at"),
        supabase.from("ingresos").select("quote_id,subtotal").in("quote_id", qids),
      ])
      setComisiones((coms || []) as Comision[])
      const bases: Record<string, number> = {}
      for (const ing of (ings || []) as { quote_id: string; subtotal: number }[]) {
        bases[ing.quote_id] = (bases[ing.quote_id] || 0) + Number(ing.subtotal || 0)
      }
      setBaseComision(bases)
      // Destino de una comisión: la cotización con línea en Ingresos (la
      // aprobada); si aún no hay, las aprobadas; si tampoco, cualquiera real.
      const reales = (quotes as { id: string; name: string; status: string | null }[]).filter((q) => q.id !== containerId)
      const conIngreso = reales.filter((q) => bases[q.id] != null)
      const aprobadas = reales.filter((q) => q.status === "approved")
      setQuotesComision((conIngreso.length ? conIngreso : aprobadas.length ? aprobadas : reales).map((q) => ({ id: q.id, name: q.name })))
      setLoading(false)
  }

  function montoCom(c: Comision): number {
    const base = baseComision[c.quote_id]
    return base != null ? montoComision(c, base) : Number(c.monto) || 0
  }

  function abrirComisiones() {
    setComForm({ id: "", quoteId: quotesComision[0]?.id || "", beneficiario: "", concepto: "", tipo: "pct", valor: "" })
    setComModal(true)
  }

  function editarComision(c: Comision) {
    setComForm({
      id: c.id, quoteId: c.quote_id, beneficiario: c.beneficiario, concepto: c.concepto || "",
      tipo: c.porcentaje != null ? "pct" : "monto",
      valor: String(c.porcentaje != null ? c.porcentaje : c.monto),
    })
  }

  async function guardarComision() {
    const beneficiario = comForm.beneficiario.trim()
    const valor = parseFloat(comForm.valor)
    if (!comForm.quoteId) { alert("Este código no tiene una cotización aprobada a la cual ligar la comisión."); return }
    if (!beneficiario) { alert("Escribe a quién se le paga la comisión"); return }
    if (!valor || valor <= 0) { alert(comForm.tipo === "pct" ? "Escribe el porcentaje" : "Escribe el monto"); return }
    if (comForm.tipo === "pct" && valor > 100) { alert("El porcentaje no puede ser mayor a 100"); return }
    const base = baseComision[comForm.quoteId]
    if (comForm.tipo === "pct" && base == null) {
      alert("Esta cotización todavía no tiene su línea en Ingresos, así que no hay total sobre el cual calcular el porcentaje. Captúrala como monto fijo.")
      return
    }
    const porcentaje = comForm.tipo === "pct" ? valor : null
    const fila = {
      project_id: projectId,
      quote_id: comForm.quoteId,
      beneficiario,
      concepto: comForm.concepto.trim() || null,
      porcentaje,
      monto: porcentaje != null ? montoComision({ porcentaje, monto: 0 }, base!) : Math.round(valor * 100) / 100,
      updated_at: new Date().toISOString(),
    }
    setComSaving(true)
    const { error } = comForm.id
      ? await supabase.from("comisiones").update(fila).eq("id", comForm.id)
      : await supabase.from("comisiones").insert(fila)
    setComSaving(false)
    if (error) { alert("No se pudo guardar la comisión: " + error.message); return }
    const { data } = await supabase.from("comisiones").select(COMISION_COLS)
      .in("quote_id", quotesComision.map((q) => q.id).concat(comisiones.map((c) => c.quote_id))).order("created_at")
    setComisiones((data || []) as Comision[])
    setComForm((f) => ({ ...f, id: "", beneficiario: "", concepto: "", valor: "" }))
  }

  async function borrarComision(c: Comision) {
    if (!confirm(`¿Borrar la comisión de ${c.beneficiario}?`)) return
    const { error } = await supabase.from("comisiones").delete().eq("id", c.id)
    if (error) { alert("No se pudo borrar: " + error.message); return }
    setComisiones((prev) => prev.filter((x) => x.id !== c.id))
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  // Mantener seleccionada una sub-lista válida en el formulario de alta y en la
  // pestaña activa.
  useEffect(() => {
    if (subLists.length === 0) {
      if (addSectionId) setAddSectionId("")
      if (activeSubListId) setActiveSubListId("")
      return
    }
    if (!subLists.some((s) => s.id === addSectionId)) setAddSectionId(subLists[0].id)
    if (!subLists.some((s) => s.id === activeSubListId)) setActiveSubListId(subLists[0].id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subLists])

  // ── Sub-listas de egresos ───────────────────────────────────────────────────
  // Crea (si hace falta) la cotización contenedora que aloja las sub-listas.
  async function ensureContainerQuote(): Promise<string | null> {
    if (containerQuoteId) return containerQuoteId
    const { data, error } = await supabase
      .from("quotes")
      .insert({ project_id: projectId, name: "Egresos", status: "draft", released: true, egresos_directos: true })
      .select("id")
      .single()
    if (error) { alert("Error al preparar egresos: " + error.message); return null }
    setContainerQuoteId(data.id)
    return data.id
  }

  function openCreateSubList() { setSubListModal({ mode: "create", value: "" }) }
  function openRenameSubList(id: string, current: string) { setSubListModal({ mode: "rename", id, value: current }) }

  async function submitSubListModal() {
    if (!subListModal) return
    const nombre = subListModal.value.trim()
    if (!nombre) { alert("Escribe un nombre para la sub-lista"); return }
    setSubBusy(true)
    try {
      if (subListModal.mode === "create") {
        const quoteId = await ensureContainerQuote()
        if (!quoteId) return
        const maxOrder = Math.max(0, ...subLists.map((s) => s.order_index || 0))
        const { data, error } = await supabase
          .from("quote_sections")
          .insert({ quote_id: quoteId, name: nombre, order_index: maxOrder + 1 })
          .select("id,name,order_index")
          .single()
        if (error) throw error
        setSubLists((prev) => [...prev, { id: data.id, name: data.name, order_index: data.order_index }])
        setAddSectionId(data.id)
        setActiveSubListId(data.id)
      } else {
        const id = subListModal.id!
        const { error } = await supabase.from("quote_sections").update({ name: nombre }).eq("id", id)
        if (error) throw error
        setSubLists((prev) => prev.map((s) => (s.id === id ? { ...s, name: nombre } : s)))
        setItems((prev) => prev.map((it) => (it.section_id === id ? { ...it, section_name: nombre } : it)))
      }
      setSubListModal(null)
    } catch (err: any) {
      alert("Error al guardar la sub-lista: " + err.message)
    } finally {
      setSubBusy(false)
    }
  }

  async function deleteSubList(id: string, name: string) {
    const count = items.filter((it) => it.section_id === id).length
    if (count > 0) {
      alert(`"${name}" tiene ${count} gasto${count !== 1 ? "s" : ""}. Bórralos o muévelos antes de eliminar la sub-lista.`)
      return
    }
    if (!confirm(`¿Eliminar la sub-lista "${name}"?`)) return
    const { error } = await supabase.from("quote_sections").delete().eq("id", id)
    if (error) { alert("Error al eliminar: " + error.message); return }
    setSubLists((prev) => prev.filter((s) => s.id !== id))
  }

  function startEdit(item: EgresoItem) {
    const contact = item.actual_supplier_id
      ? `prov:${item.actual_supplier_id}`
      : item.actual_employee_id ? `emp:${item.actual_employee_id}` : ""
    setEditState({
      description: item.description,
      qty:        item.actual_qty        != null ? String(item.actual_qty)        : "",
      days:       item.actual_days       != null ? String(item.actual_days)       : "",
      unit_price: item.actual_unit_price != null ? String(item.actual_unit_price) : "",
      contact,
      fecha_pago: item.pago_fecha ? String(item.pago_fecha).split("T")[0] : "",
      section_id: item.section_id,
      pago_modo: item.pago_modo || "",
    })
    setEditingId(item.id)
  }

  function cancelEdit() { setEditingId(null) }

  // ── Gastos internos: alta y borrado directo (sin cotización) ────────────────
  async function addGastoInterno() {
    const desc = addDesc.trim()
    const monto = parseFloat(addMonto)
    if (!desc) { alert("Escribe la descripción del gasto"); return }
    if (!monto || monto <= 0) { alert("Indica el monto del gasto"); return }
    if (!addSectionId) { alert("Crea o selecciona una sub-lista para el gasto"); return }
    let actual_supplier_id: string | null = null
    let actual_employee_id: string | null = null
    if (addContact.startsWith("prov:")) actual_supplier_id = addContact.slice(5)
    else if (addContact.startsWith("emp:")) actual_employee_id = addContact.slice(4)

    setAdding(true)
    try {
      // Colocar al final de la sub-lista
      const { data: ord } = await supabase
        .from("quote_items").select("order_index").eq("section_id", addSectionId)
      const maxOrder = Math.max(0, ...((ord || []).map((r: any) => r.order_index || 0)))
      const { error } = await supabase.from("quote_items").insert({
        section_id: addSectionId,
        description: desc,
        qty: 1, days: 1, unit_price: 0,
        released_expense: 0, real_expense: 0,
        is_extra: true,
        order_index: maxOrder + 1,
        actual_qty: 1, actual_days: 1, actual_unit_price: monto,
        actual_supplier_id, actual_employee_id,
        pago_modo: addPagoModo || null,
      })
      if (error) throw error
      setAddDesc(""); setAddContact(""); setAddMonto(""); setAddPagoModo(""); setAddOpen(false)
      await load()
    } catch (err: any) {
      alert("Error al agregar el gasto: " + err.message)
    } finally {
      setAdding(false)
    }
  }

  async function deleteGasto(item: EgresoItem) {
    if (item.pago_estado === "pagado") { alert("Este gasto ya está pagado; no se puede borrar."); return }
    if (!confirm(`¿Borrar el gasto "${item.description}"?`)) return
    const { error } = await supabase.from("quote_items").delete().eq("id", item.id)
    if (error) { alert("Error al borrar: " + error.message); return }
    setItems(prev => prev.filter(it => it.id !== item.id))
  }

  async function saveEdit(itemId: string) {
    setSaving(true)
    try {
      const actual_qty        = editState.qty        !== "" ? parseFloat(editState.qty)        : null
      const actual_days       = editState.days       !== "" ? parseFloat(editState.days)       : null
      const actual_unit_price = editState.unit_price !== "" ? parseFloat(editState.unit_price) : null
      let actual_supplier_id: string | null = null
      let actual_employee_id: string | null = null
      if (editState.contact.startsWith("prov:")) actual_supplier_id = editState.contact.slice(5)
      else if (editState.contact.startsWith("emp:")) actual_employee_id = editState.contact.slice(4)

      const pago_fecha = editState.fecha_pago !== "" ? editState.fecha_pago : null
      const pago_modo = editState.pago_modo || null
      // Permite mover el gasto a otra sub-lista (sección de la contenedora).
      const section_id = editState.section_id || undefined
      const newSectionName = subLists.find((s) => s.id === section_id)?.name
      // La descripción solo se edita en gastos cargados directo (no en partidas de cotización).
      const item = items.find(it => it.id === itemId)
      const editableDesc = !!(item && containerQuoteId && item.quote_id === containerQuoteId)
      const description = editableDesc ? editState.description.trim() : undefined
      if (editableDesc && !description) { alert("Escribe la descripción del gasto"); return }

      const { error } = await supabase
        .from("quote_items")
        .update({ actual_qty, actual_days, actual_unit_price, actual_supplier_id, actual_employee_id, pago_fecha, pago_modo, ...(section_id ? { section_id } : {}), ...(description ? { description } : {}) })
        .eq("id", itemId)
      if (error) throw error

      // Actualizar estado local
      const { label: supplierLabel, type: supplierType } = resolveLabel(proveedores, employees, editState.contact)
      setItems(prev => prev.map(it => {
        if (it.id !== itemId) return it
        const updated = { ...it, actual_qty, actual_days, actual_unit_price, actual_supplier_id, actual_employee_id, supplierLabel, supplierType, pago_fecha, pago_modo, ...(description ? { description } : {}),
          ...(section_id ? { section_id, section_name: newSectionName ?? it.section_name } : {}) }
        // Recalcular monto — si queda en 0 lo quitamos
        const q2 = actual_qty        != null ? actual_qty        : Math.max(it.qty, 1)
        const d2 = actual_days       != null ? actual_days       : Math.max(it.days, 1)
        const p2 = actual_unit_price != null ? actual_unit_price : it.unit_price
        if (q2 * d2 * p2 === 0) return null as any  // marcar para eliminar
        return updated
      }).filter(Boolean))

      setEditingId(null)
    } catch (err: any) {
      alert("Error al guardar: " + err.message)
    } finally {
      setSaving(false)
    }
  }

  const fmt2 = (n: number) => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(n)
  const proyectoLabel = projectCode ? `${projectCode} ${projectName}` : projectName

  async function callBillingApi(proveedorId: string, billingItems: { monto: string; concepto: string }[]) {
    const { data: { session } } = await supabase.auth.getSession()
    const res = await fetch("/api/egresos/send-billing", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
      body: JSON.stringify({
        proveedorId,
        items: billingItems,
        proyectoLabel,
        empresa: empresa || "retro_studio",
        responsableNombre: projectResponsable,
      }),
    })
    const data = await res.json()
    if (!res.ok || data.error) throw new Error(data.error || "Error al enviar")
    return data
  }

  async function markBillingSent(itemIds: string[]) {
    const now = new Date().toISOString()
    await supabase.from("quote_items").update({ billing_sent_at: now }).in("id", itemIds)
    setItems(prev => prev.map(it => itemIds.includes(it.id) ? { ...it, billing_sent_at: now } : it))
  }

  async function sendBilling(item: EgresoItem, monto: number) {
    if (!item.actual_supplier_id) return
    setSendingBilling(item.id)
    try {
      const data = await callBillingApi(item.actual_supplier_id, [{ monto: fmt2(monto), concepto: item.description }])
      await markBillingSent([item.id])
      alert(`✓ Instrucciones enviadas a ${data.sentTo}${data.cc ? `\nCopia a: ${data.cc}` : ""}`)
    } catch (err: any) {
      alert("Error al enviar: " + err.message)
    } finally {
      setSendingBilling(null)
    }
  }

  async function sendAllBilling() {
    // Agrupar ítems de proveedores por actual_supplier_id
    const provItems: Record<string, { id: string; itemIds: string[]; billingItems: { monto: string; concepto: string }[] }> = {}
    for (const item of items) {
      if (item.supplierType !== "proveedor" || !item.actual_supplier_id) continue
      const monto = montoEgreso(item)
      if (monto === 0) continue
      if (!provItems[item.actual_supplier_id]) {
        provItems[item.actual_supplier_id] = { id: item.actual_supplier_id, itemIds: [], billingItems: [] }
      }
      provItems[item.actual_supplier_id].itemIds.push(item.id)
      provItems[item.actual_supplier_id].billingItems.push({ monto: fmt2(monto), concepto: item.description })
    }
    const provList = Object.values(provItems)
    if (provList.length === 0) { alert("No hay proveedores externos en este control de egresos."); return }
    if (!confirm(`¿Enviar instrucciones de facturación a ${provList.length} proveedor${provList.length !== 1 ? "es" : ""}?`)) return

    setSendingAll(true)
    const errors: string[] = []
    let sent = 0
    for (const prov of provList) {
      try {
        await callBillingApi(prov.id, prov.billingItems)
        await markBillingSent(prov.itemIds)
        sent++
      } catch (err: any) {
        errors.push(err.message)
      }
    }
    setSendingAll(false)
    if (errors.length) {
      alert(`Enviados: ${sent}/${provList.length}\nErrores:\n${errors.join("\n")}`)
    } else {
      alert(`✓ Instrucciones enviadas a ${sent} proveedor${sent !== 1 ? "es"  : ""}`)
    }
  }

  // ── Pagos ─────────────────────────────────────────────────────────────────
  function openPay(item: EgresoItem, tipo: "anticipo" | "comprobacion") {
    setPayModal({ item, tipo })
    setPayXml(null)
    setPayPdf(null)
    setPayComprobante(null)
    setPayForma("")
    setPayFecha(hoyMx)
    setPayMonto(String(montoEgreso(item)))
  }

  async function submitPay() {
    if (!payModal) return
    const { item, tipo } = payModal
    const original = montoEgreso(item)
    // Para anticipo el monto capturado es el pago. Para comprobación es el monto real.
    const capturado = parseFloat(payMonto)
    if (!capturado || capturado <= 0) { alert("Indica el monto"); return }
    if (!payForma) { alert("Selecciona de dónde salió el pago"); return }
    if (!payFecha) { alert("Indica la fecha en que se realizó el pago"); return }
    if (tipo === "anticipo" && facturaRequerida(payForma) && (!payXml || !payPdf)) {
      alert(`Para un anticipo pagado por ${payForma} debes subir el XML y el PDF de la factura`)
      return
    }
    if (comprobanteRequerido(payForma) && !payComprobante) {
      alert("Sube el comprobante de pago del banco (PDF o JPG)")
      return
    }
    setPaying(true)
    try {
      // Subida directa a Storage (los archivos grandes truenan si pasan por la API).
      // En efectivo el comprobante es opcional: si no lo adjuntaron, no hay nada que subir.
      const comprobantePath = payComprobante ? await uploadComprobante(payComprobante, projectCode || null) : ""
      const { data: { session } } = await supabase.auth.getSession()
      const fd = new FormData()
      fd.append("itemId", item.id)
      fd.append("tipo", tipo)
      // monto pagado: anticipo = capturado; comprobación = el original ya pagado
      fd.append("monto", String(tipo === "comprobacion" ? original : capturado))
      if (tipo === "comprobacion") fd.append("montoReal", String(capturado))
      fd.append("formaPago", payForma)
      fd.append("fechaPago", payFecha)
      fd.append("sectionId", item.section_id)
      fd.append("concepto", `${item.description} — ${item.supplierLabel}`)
      if (item.actual_supplier_id) fd.append("proveedorId", item.actual_supplier_id)
      fd.append("projectId", projectId)
      fd.append("codigo", projectCode || "")
      if (tipo === "anticipo" && payXml && payPdf) {
        fd.append("xml", payXml)
        fd.append("pdf", payPdf)
      }
      fd.append("comprobantePath", comprobantePath)
      let res: Response
      try {
        res = await fetch("/api/egresos/pay", {
          method: "POST",
          headers: { Authorization: `Bearer ${session?.access_token}` },
          body: fd,
        })
      } catch {
        // El comprobante ya se subió: hay que decirlo para que no lo cuenten
        // como perdido y sepan que solo falta el registro.
        throw new Error(mensajeDeRed("El comprobante sí se subió, pero no se pudo registrar el pago"))
      }
      // Si el servidor no responde JSON (p. ej. una página de error), sin este
      // catch el usuario veía un "Unexpected token '<'" imposible de accionar.
      const data = await res.json().catch(() => ({} as any))
      if (!res.ok || data.error) {
        throw new Error(data.error || `No se pudo registrar el pago (error ${res.status})`)
      }
      setPayModal(null)
      if (data.reembolso) {
        alert(`✓ Pago registrado.\nSe generó un reembolso de ${fmt(data.reembolso)} para ${item.supplierLabel}, visible en Finanzas como REEMBOLSO por pagar.`)
      }
      // Recargar para reflejar el nuevo estado y, si aplica, la línea de reembolso
      await load()
    } catch (err: any) {
      alert("Error: " + err.message)
    } finally {
      setPaying(false)
    }
  }

  // ── Corregir un pago registrado ───────────────────────────────────────────
  async function openEditPago(item: EgresoItem) {
    setEditPago({ item, detalle: null, error: null })
    setEpForm({ monto: "", montoReal: "", forma: "", fecha: "" })
    setEpFiles({ xml: null, pdf: null, comprobante: null })
    setEpQuitar({ xml: false, pdf: false, comprobante: false })
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch(`/api/egresos/pay?itemId=${encodeURIComponent(item.id)}`, {
        headers: { Authorization: `Bearer ${session?.access_token}` },
      })
      const data = await res.json().catch(() => ({} as any))
      if (!res.ok || data.error) throw new Error(data.error || `No se pudo cargar el pago (error ${res.status})`)
      const d: PagoDetalle = data.pago
      setEpForm({ monto: String(d.monto), montoReal: d.montoReal != null ? String(d.montoReal) : "", forma: d.formaPago, fecha: d.fechaPago })
      // Si mientras cargaba cerraron el modal o abrieron otro pago, no pisarlo.
      setEditPago(prev => (prev && prev.item.id === item.id ? { ...prev, detalle: d } : prev))
    } catch (err: any) {
      setEditPago(prev => (prev && prev.item.id === item.id ? { ...prev, error: err.message } : prev))
    }
  }

  // ¿Quedará archivo tras guardar? El nuevo, o el actual si no se quitó.
  function archivoFinal(clave: ClaveArchivo): boolean {
    if (epFiles[clave]) return true
    if (epQuitar[clave]) return false
    return !!editPago?.detalle?.archivos[clave]
  }

  async function submitEditPago() {
    if (!editPago?.detalle) return
    const { item, detalle } = editPago
    const monto = parseFloat(epForm.monto)
    if (!monto || monto <= 0) { alert("Indica el monto del pago"); return }
    const montoReal = parseFloat(epForm.montoReal)
    if (detalle.tipo === "comprobacion" && (!montoReal || montoReal <= 0)) { alert("Indica el monto real comprobado"); return }
    if (!epForm.forma) { alert("Selecciona de dónde salió el pago"); return }
    if (!epForm.fecha) { alert("Indica la fecha en que se realizó el pago"); return }
    // Mismas reglas que al registrar el pago.
    if (detalle.tipo === "anticipo" && facturaRequerida(epForm.forma) && (!archivoFinal("xml") || !archivoFinal("pdf"))) {
      alert(`Para un anticipo pagado por ${epForm.forma} debe quedar el XML y el PDF de la factura`)
      return
    }
    if (comprobanteRequerido(epForm.forma) && !archivoFinal("comprobante")) {
      alert("Sube el comprobante de pago del banco (PDF o JPG)")
      return
    }
    setEpSaving(true)
    try {
      // El comprobante se sube aparte (los archivos grandes truenan por la API).
      const comprobantePath = epFiles.comprobante ? await uploadComprobante(epFiles.comprobante, projectCode || null) : ""
      const { data: { session } } = await supabase.auth.getSession()
      const fd = new FormData()
      fd.append("itemId", item.id)
      fd.append("monto", String(monto))
      if (detalle.tipo === "comprobacion") fd.append("montoReal", String(montoReal))
      fd.append("formaPago", epForm.forma)
      fd.append("fechaPago", epForm.fecha)
      if (epFiles.xml) fd.append("xml", epFiles.xml)
      if (epFiles.pdf) fd.append("pdf", epFiles.pdf)
      if (comprobantePath) fd.append("comprobantePath", comprobantePath)
      if (epQuitar.xml) fd.append("quitarXml", "1")
      if (epQuitar.pdf) fd.append("quitarPdf", "1")
      if (epQuitar.comprobante) fd.append("quitarComprobante", "1")
      let res: Response
      try {
        res = await fetch("/api/egresos/pay", {
          method: "PATCH",
          headers: { Authorization: `Bearer ${session?.access_token}` },
          body: fd,
        })
      } catch {
        throw new Error(mensajeDeRed(comprobantePath ? "El comprobante sí se subió, pero no se pudieron guardar los cambios" : "No se pudieron guardar los cambios"))
      }
      const data = await res.json().catch(() => ({} as any))
      if (!res.ok || data.error) {
        throw new Error(data.error || `No se pudieron guardar los cambios (error ${res.status})`)
      }
      setEditPago(null)
      await load()
    } catch (err: any) {
      alert("Error: " + err.message)
    } finally {
      setEpSaving(false)
    }
  }

  // ── Filtro de estatus ──────────────────────────────────────────────────────
  function passesFilter(it: EgresoItem): boolean {
    switch (statusFilter) {
      case "pagados":   return it.pago_estado === "pagado"
      case "por_pagar": return it.pago_estado !== "pagado"
      case "anticipos": return it.pago_modo === "anticipo" || it.pago_modo === "comprobacion"
      default:          return true
    }
  }

  // ── Orden de columnas ──────────────────────────────────────────────────────
  function sortItems(list: EgresoItem[]): EgresoItem[] {
    if (!sortKey) return list
    const get = (it: EgresoItem): string | number => {
      switch (sortKey) {
        case "section":  return it.section_name
        case "desc":     return it.description
        case "supplier": return it.supplierLabel
        case "qty":      return it.actual_qty ?? Math.max(it.qty, 1)
        case "days":     return it.actual_days ?? Math.max(it.days, 1)
        case "price":    return it.actual_unit_price ?? it.unit_price
        case "monto":    return montoEgreso(it)
        case "status":   return egresoStatus(it).label
        default:         return ""
      }
    }
    const dir = sortDir === "asc" ? 1 : -1
    return [...list].sort((a, b) => {
      const va = get(a), vb = get(b)
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * dir
      return String(va).localeCompare(String(vb), "es", { numeric: true, sensitivity: "base" }) * dir
    })
  }

  // ── Agrupar por cotización ─────────────────────────────────────────────────
  // Los egresos de la cotización contenedora se agrupan por sub-lista (sección);
  // el resto (cotizaciones reales) se agrupa por cotización como siempre.
  const visibleItems = items.filter(passesFilter)
  const byQuote: Record<string, { quote_name: string; items: EgresoItem[] }> = {}
  for (const item of visibleItems) {
    if (containerQuoteId && item.quote_id === containerQuoteId) continue
    if (!byQuote[item.quote_id]) byQuote[item.quote_id] = { quote_name: item.quote_name, items: [] }
    byQuote[item.quote_id].items.push(item)
  }
  for (const k of Object.keys(byQuote)) byQuote[k].items = sortItems(byQuote[k].items)
  const totalComisionesCod = comisiones.reduce((s, c) => s + montoCom(c), 0)
  const totalGlobal = items.reduce((s, i) => s + montoEgreso(i), 0) + totalComisionesCod
  const quoteCount  = Object.keys(byQuote).length
  // Egresos directos visibles, por sub-lista
  const containerVisible = containerQuoteId ? visibleItems.filter((i) => i.quote_id === containerQuoteId) : []


  if (loading) return <p style={{ color: "#6E6E73", textAlign: "center", padding: "40px 0" }}>Cargando egresos…</p>

  // Navegación entre sub-listas: pestañas (se ve una a la vez, no todas juntas)
  const subListsUI = directEnabled ? (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      {subLists.map((s) => {
        const active = s.id === activeSubListId
        return (
          <button key={s.id} onClick={() => setActiveSubListId(s.id)}
            style={active ? subTabActiveStyle : subTabStyle}>
            {s.name}
          </button>
        )
      })}
      {!readOnly && (
        <button onClick={openCreateSubList} disabled={subBusy} style={subTabAddStyle}>
          + Nueva sub-lista
        </button>
      )}
      {!readOnly && subLists.length === 0 && (
        <span style={{ fontSize: 11, color: "#6E6E73" }}>
          Crea una sub-lista (ej. Recetas Julio, Salmón, Trends) para empezar a capturar gastos.
        </span>
      )}
    </div>
  ) : null

  // Formulario para dar de alta un gasto directo (gastos internos o iguala)
  const addGastoUI = directEnabled && !readOnly ? (
    <div style={{ border: "1px solid rgba(52,211,153,0.25)", borderRadius: 12, background: "rgba(52,211,153,0.04)", padding: addOpen ? 16 : 0 }}>
      {!addOpen ? (
        <button
          onClick={() => { if (subLists.length === 0) { openCreateSubList(); return } if (activeSubListId) setAddSectionId(activeSubListId); setAddOpen(true) }}
          style={{ width: "100%", padding: "12px 16px", borderRadius: 12, cursor: "pointer",
            background: "rgba(52,211,153,0.12)", border: "1px solid rgba(52,211,153,0.30)",
            color: "#248A3D", fontSize: 14, fontWeight: 700 }}
        >
          Agregar gasto
        </button>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: "#248A3D" }}>Nuevo gasto</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: 12, color: "#6E6E73", fontWeight: 600 }}>Sub-lista:</span>
            <select value={addSectionId} onChange={e => setAddSectionId(e.target.value)}
              style={{ ...addInputStyle, width: "auto", minWidth: 180, flex: "0 1 auto", padding: "8px 10px" }}>
              {subLists.length === 0 && <option value="">(crea una sub-lista)</option>}
              {subLists.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <button type="button" onClick={openCreateSubList} disabled={subBusy}
              style={{ padding: "7px 12px", borderRadius: 8, cursor: "pointer", background: "transparent", border: "1px dashed rgba(0,0,0,0.2)", color: "#3A3A3C", fontSize: 12, fontWeight: 600 }}>
              + Nueva
            </button>
          </div>
          <input
            value={addDesc}
            onChange={e => setAddDesc(e.target.value)}
            placeholder="Descripción del gasto (ej. Renta locación)"
            style={addInputStyle}
          />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
            <div style={{ flex: 2, minWidth: 200 }}>
              <SupplierCombobox
                value={addContact}
                onChange={setAddContact}
                proveedores={proveedores}
                employees={employees}
              />
            </div>
            <input
              type="number"
              value={addMonto}
              onChange={e => setAddMonto(e.target.value)}
              placeholder="Monto $"
              style={{ ...addInputStyle, flex: 1, minWidth: 120 }}
            />
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: 12, color: "#6E6E73", fontWeight: 600 }}>Tipo de pago:</span>
            <select value={addPagoModo} onChange={e => setAddPagoModo(e.target.value)}
              style={{ ...addInputStyle, width: "auto", minWidth: 200, flex: "0 1 auto", padding: "8px 10px" }}>
              <option value="">Pago a programación</option>
              <option value="anticipo">Anticipo</option>
              <option value="comprobacion">Comprobación</option>
            </select>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={addGastoInterno} disabled={adding}
              style={{ padding: "9px 18px", borderRadius: 8, cursor: adding ? "not-allowed" : "pointer",
                background: "rgba(52,211,153,0.18)", border: "1px solid rgba(52,211,153,0.4)", color: "#248A3D", fontSize: 13, fontWeight: 700, opacity: adding ? 0.6 : 1 }}>
              {adding ? "Guardando…" : "✓ Agregar"}
            </button>
            <button onClick={() => { setAddOpen(false); setAddDesc(""); setAddContact(""); setAddMonto(""); setAddPagoModo("") }}
              style={{ padding: "9px 16px", borderRadius: 8, cursor: "pointer", background: "transparent", border: "1px solid rgba(0,0,0,0.14)", color: "#6E6E73", fontSize: 13, fontWeight: 600 }}>
              Cancelar
            </button>
          </div>
          <p style={{ margin: 0, fontSize: 11, color: "#6E6E73" }}>
            Asigna un proveedor si quieres poder mandarle a facturar este gasto. El monto es el gasto real (sin IVA).
          </p>
        </div>
      )}
    </div>
  ) : null

  // Modal de crear/renombrar sub-lista. Se declara aquí para poder renderizarlo
  // tanto en el estado vacío como en el estado con gastos (antes solo estaba en
  // el return principal, así que en un proyecto iguala recién creado —sin gastos—
  // el botón "+ Nueva sub-lista" no mostraba nada).
  const subListModalUI = subListModal && (
    <div style={payOverlayStyle} onClick={() => !subBusy && setSubListModal(null)}>
      <div style={{ ...payPanelStyle, maxWidth: 380 }} onClick={(e) => e.stopPropagation()}>
        <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: "#3A3A3C" }}>
          {subListModal.mode === "create" ? "Nueva sub-lista" : "Renombrar sub-lista"}
        </p>
        <p style={{ margin: "6px 0 16px", fontSize: 12, color: "#6E6E73" }}>
          Ej. Recetas Julio, Salmón, Trends
        </p>
        <label style={payLabelStyle}>Nombre</label>
        <input
          autoFocus
          value={subListModal.value}
          onChange={(e) => setSubListModal((m) => (m ? { ...m, value: e.target.value } : m))}
          onKeyDown={(e) => { if (e.key === "Enter" && !subBusy) submitSubListModal() }}
          placeholder="Nombre de la sub-lista"
          style={payInputStyle}
        />
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 20 }}>
          <button onClick={() => setSubListModal(null)} disabled={subBusy} style={payCancelStyle}>Cancelar</button>
          <button onClick={submitSubListModal} disabled={subBusy}
            style={{ ...payConfirmStyle, borderColor: "rgba(0,0,0,0.2)", background: "rgba(0,0,0,0.05)", color: "#3A3A3C", opacity: subBusy ? 0.6 : 1 }}>
            {subBusy ? "Guardando…" : subListModal.mode === "create" ? "✓ Crear" : "✓ Guardar"}
          </button>
        </div>
      </div>
    </div>
  )

  // Modal para corregir un pago ya registrado: archivos, monto, fecha y forma.
  const editPagoUI = editPago && (() => {
    const { item, detalle, error } = editPago
    const tipo = detalle?.tipo || item.pago_tipo || "pago"
    const titulo = tipo === "anticipo" ? "Editar anticipo" : tipo === "comprobacion" ? "Editar comprobación" : "Editar pago"
    const color = tipo === "anticipo" ? "#248A3D" : tipo === "comprobacion" ? "#B25000" : "#0E7490"

    const archivoUI = (clave: ClaveArchivo, etiqueta: string, requerido: boolean, accept: string) => {
      const actual = detalle?.archivos[clave] || null
      const nuevo = epFiles[clave]
      const quitado = epQuitar[clave]
      return (
        <div style={{ marginTop: 14 }}>
          <label style={payLabelStyle}>{etiqueta} {requerido ? "*" : "(opcional)"}</label>
          {nuevo ? (
            <div style={epArchivoRowStyle}>
              <span style={{ ...epArchivoNombreStyle, color: "#248A3D" }} title={nuevo.name}>{nuevo.name}</span>
              <button type="button" onClick={() => setEpFiles(f => ({ ...f, [clave]: null }))} style={epLinkBtnStyle}>Cancelar</button>
            </div>
          ) : actual && !quitado ? (
            <div style={epArchivoRowStyle}>
              {actual.url ? (
                <a href={actual.url} target="_blank" rel="noreferrer" title="Abrir el archivo actual"
                  style={{ ...epArchivoNombreStyle, color: "#0066CC" }}>{actual.nombre}</a>
              ) : (
                <span style={{ ...epArchivoNombreStyle, color: "#6E6E73" }}>{actual.nombre}</span>
              )}
              {!requerido && (
                <button type="button" onClick={() => setEpQuitar(q => ({ ...q, [clave]: true }))} style={{ ...epLinkBtnStyle, color: "#D70015" }}>Quitar</button>
              )}
            </div>
          ) : (
            <div style={{ ...epArchivoRowStyle, color: "#6E6E73", fontStyle: "italic" }}>
              <span>{quitado ? "Se quitará al guardar" : "Sin archivo"}</span>
              {quitado && (
                <button type="button" onClick={() => setEpQuitar(q => ({ ...q, [clave]: false }))} style={epLinkBtnStyle}>Deshacer</button>
              )}
            </div>
          )}
          {!nuevo && (
            <input type="file" accept={accept}
              onChange={(e) => setEpFiles(f => ({ ...f, [clave]: e.target.files?.[0] || null }))}
              title={actual && !quitado ? "Elegir otro archivo (reemplaza el actual al guardar)" : "Subir archivo"}
              style={{ ...payFileStyle, marginTop: 6 }} />
          )}
        </div>
      )
    }

    return (
      <div style={payOverlayStyle}>
        <div style={{ ...payPanelStyle, maxHeight: "92vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
          <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color }}>{titulo}</p>
          <p style={{ margin: "6px 0 0", fontSize: 15, fontWeight: 700, color: "#1D1D1F" }}>{item.description}</p>
          <p style={{ margin: "2px 0 16px", fontSize: 12, color: "#6E6E73" }}>{item.supplierLabel}</p>

          {error ? (
            <p style={{ margin: 0, color: "#D70015", fontSize: 13 }}>{error}</p>
          ) : !detalle ? (
            <p style={{ margin: 0, color: "#6E6E73", fontSize: 13 }}>Cargando el pago…</p>
          ) : (
            <>
              <label style={payLabelStyle}>{tipo === "comprobacion" ? "Monto pagado" : "Monto del pago"}</label>
              <input type="number" value={epForm.monto} onChange={(e) => setEpForm(f => ({ ...f, monto: e.target.value }))} style={payInputStyle} />
              {tipo === "comprobacion" && (() => {
                const pagado = parseFloat(epForm.monto) || 0
                const real = parseFloat(epForm.montoReal) || 0
                return (
                  <>
                    <label style={{ ...payLabelStyle, marginTop: 14 }}>Monto real comprobado</label>
                    <input type="number" value={epForm.montoReal} onChange={(e) => setEpForm(f => ({ ...f, montoReal: e.target.value }))} style={payInputStyle} />
                    {real > pagado + 0.009 && (
                      <p style={{ margin: "6px 0 0", fontSize: 11, color: "#B25000" }}>
                        Diferencia de {fmt(real - pagado)}. Al editar no se genera ni se ajusta la línea de reembolso; si cambió, corrígela a mano en el control de egresos.
                      </p>
                    )}
                  </>
                )
              })()}

              <label style={{ ...payLabelStyle, marginTop: 14 }}>Fecha en que se realizó el pago *</label>
              <input type="date" value={epForm.fecha} max={hoyMx} onChange={(e) => setEpForm(f => ({ ...f, fecha: e.target.value }))} style={payInputStyle} />

              <label style={{ ...payLabelStyle, marginTop: 14 }}>¿De dónde salió el pago? *</label>
              <select value={epForm.forma} onChange={(e) => setEpForm(f => ({ ...f, forma: e.target.value }))} style={payInputStyle}>
                <option value="">Selecciona…</option>
                <option value="Retro Studio">Retro Studio</option>
                <option value="Retro Films">Retro Films</option>
                <option value="Konfio">Konfio</option>
                <option value="Banregio">Banregio</option>
                <option value="Efectivo">Efectivo</option>
              </select>

              {tipo !== "comprobacion" && (
                <>
                  {archivoUI("xml", "Factura XML (CFDI)", tipo === "anticipo" && facturaRequerida(epForm.forma), ".xml,text/xml")}
                  {archivoUI("pdf", "Factura PDF", tipo === "anticipo" && facturaRequerida(epForm.forma), ".pdf,application/pdf")}
                </>
              )}
              {archivoUI("comprobante", "Comprobante de pago del banco", comprobanteRequerido(epForm.forma), ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png")}
              <p style={{ margin: "10px 0 0", fontSize: 11, color: "#6E6E73" }}>
                Abre el archivo actual para revisarlo; si está mal, elige otro y se reemplaza al guardar. Los cambios quedan en el historial.
              </p>
            </>
          )}

          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 20 }}>
            <button onClick={() => setEditPago(null)} disabled={epSaving} style={payCancelStyle}>Cancelar</button>
            {detalle && !error && (
              <button onClick={submitEditPago} disabled={epSaving} style={{ ...payConfirmStyle, opacity: epSaving ? 0.6 : 1 }}>
                {epSaving ? "Guardando…" : "✓ Guardar cambios"}
              </button>
            )}
          </div>
        </div>
      </div>
    )
  })()

  // ── Comisiones: botón (solo admin), lista y modal ──────────────────────────
  const comBtnUI = puedeComisiones && !readOnly && (
    <button
      onClick={abrirComisiones}
      title="Comisiones de este código: suben el gasto y salen desglosadas en Ingresos"
      style={{
        display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
        padding: "10px 18px", borderRadius: 10, cursor: "pointer",
        background: "rgba(175,82,222,0.10)", border: "1px solid rgba(175,82,222,0.30)", color: "#8944AB",
        fontSize: 13, fontWeight: 600, whiteSpace: "nowrap",
      }}
    >
      Comisiones{comisiones.length > 0 ? ` (${comisiones.length})` : ""}
    </button>
  )

  const comisionesUI = comisiones.length > 0 && (
    <div>
      <div style={quoteHeaderStyle}>
        <span style={quoteLabelStyle}>Comisiones</span>
        <span style={quoteTotalStyle}>{fmt(totalComisionesCod)}</span>
      </div>
      <div style={tableWrapStyle}>
        <table style={tableStyle}>
          <tbody>
            {comisiones.map((c) => (
              <tr key={c.id} style={{ borderTop: "1px solid rgba(0,0,0,0.06)" }}>
                <td style={{ ...tdStyle, fontWeight: 600, color: "#1D1D1F" }}>
                  {c.beneficiario}
                  {c.concepto && <span style={{ fontWeight: 400, color: "#6E6E73" }}> · {c.concepto}</span>}
                </td>
                <td style={{ ...tdStyle, color: "#8944AB", fontWeight: 700, whiteSpace: "nowrap", width: 1 }}>{etiquetaComision(c)}</td>
                <td style={{ ...tdStyle, textAlign: "right", fontWeight: 700, color: "#D70015", fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", width: 1 }}>
                  {fmt(montoCom(c))}
                </td>
                {puedeComisiones && !readOnly && (
                  <td style={{ ...tdStyle, whiteSpace: "nowrap", width: 1, textAlign: "right" }}>
                    <button onClick={() => { editarComision(c); setComModal(true) }} title="Editar" aria-label={`Editar la comisión de ${c.beneficiario}`}
                      style={{ background: "none", border: "none", color: "#6E6E73", cursor: "pointer", fontSize: 13, padding: "2px 5px" }}>✎</button>
                    <button onClick={() => borrarComision(c)} title="Borrar" aria-label={`Borrar la comisión de ${c.beneficiario}`}
                      style={{ background: "none", border: "none", color: "#D70015", cursor: "pointer", fontSize: 13, padding: "2px 5px" }}>✕</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )

  const comModalUI = comModal && (() => {
    const base = baseComision[comForm.quoteId]
    const valor = parseFloat(comForm.valor) || 0
    const preview = comForm.tipo === "pct" ? (base != null ? montoComision({ porcentaje: valor, monto: 0 }, base) : null) : valor
    const delDestino = comisiones.filter((c) => c.quote_id === comForm.quoteId)
    const totalDestino = delDestino.reduce((s, c) => s + montoCom(c), 0)
    const segBtn = (on: boolean): React.CSSProperties => ({
      flex: 1, padding: "8px 10px", borderRadius: 8, cursor: "pointer", fontSize: 12.5, fontWeight: 600,
      border: on ? "1px solid rgba(175,82,222,0.45)" : "1px solid rgba(0,0,0,0.13)",
      background: on ? "rgba(175,82,222,0.10)" : "#FFFFFF", color: on ? "#8944AB" : "#6E6E73",
    })
    return (
      <div style={payOverlayStyle} onClick={() => !comSaving && setComModal(false)}>
        <div style={{ ...payPanelStyle, maxWidth: 520, maxHeight: "92vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
          <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: "#8944AB" }}>Comisiones · {projectCode || projectName}</p>
          <p style={{ margin: "6px 0 14px", fontSize: 12, color: "#6E6E73" }}>
            Suben el gasto del proyecto. La venta y el ingreso no cambian: en Ingresos sale el desglose para saber cuánto sale y a quién.
          </p>

          {quotesComision.length > 1 && (
            <>
              <label style={payLabelStyle}>Cotización</label>
              <select value={comForm.quoteId} onChange={(e) => setComForm((f) => ({ ...f, quoteId: e.target.value }))} style={payInputStyle}>
                {quotesComision.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
              </select>
            </>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#3A3A3C", margin: "10px 0 4px" }}>
            <span>Total antes de comisiones</span>
            <span style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}>{base != null ? fmt(base) : "Sin línea en Ingresos"}</span>
          </div>
          {delDestino.map((c) => (
            <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, padding: "5px 0", borderTop: "1px solid rgba(0,0,0,0.06)" }}>
              <span style={{ flex: 1, minWidth: 0, color: "#1D1D1F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.concepto || undefined}>
                {c.beneficiario}{c.concepto ? <span style={{ color: "#6E6E73" }}> · {c.concepto}</span> : null}
              </span>
              <span style={{ color: "#8944AB", fontWeight: 700 }}>{etiquetaComision(c)}</span>
              <span style={{ fontFamily: "var(--font-mono)", color: "#D70015", fontWeight: 600, minWidth: 96, textAlign: "right" }}>−{fmt(montoCom(c))}</span>
              <button onClick={() => editarComision(c)} title="Editar" style={{ background: "none", border: "none", color: "#6E6E73", cursor: "pointer", fontSize: 13 }}>✎</button>
              <button onClick={() => borrarComision(c)} title="Borrar" style={{ background: "none", border: "none", color: "#D70015", cursor: "pointer", fontSize: 13 }}>✕</button>
            </div>
          ))}
          {base != null && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 700, color: "#1D1D1F", padding: "6px 0 0", borderTop: "1px solid rgba(0,0,0,0.12)" }}>
              <span>Total después de comisiones</span>
              <span style={{ fontFamily: "var(--font-mono)" }}>{fmt(base - totalDestino)}</span>
            </div>
          )}

          <p style={{ margin: "18px 0 8px", fontSize: 11, fontWeight: 700, color: "#3A3A3C" }}>{comForm.id ? "Editar comisión" : "Nueva comisión"}</p>
          <label style={payLabelStyle}>A quién se le paga *</label>
          <input value={comForm.beneficiario} onChange={(e) => setComForm((f) => ({ ...f, beneficiario: e.target.value }))} placeholder="Nombre o empresa" style={payInputStyle} />
          <label style={{ ...payLabelStyle, marginTop: 10, display: "block" }}>Concepto (opcional)</label>
          <input value={comForm.concepto} onChange={(e) => setComForm((f) => ({ ...f, concepto: e.target.value }))} placeholder="Ej. Comisión por venta" style={payInputStyle} />
          <div style={{ display: "flex", gap: 8, margin: "12px 0 8px" }}>
            <button type="button" onClick={() => setComForm((f) => ({ ...f, tipo: "pct" }))} style={segBtn(comForm.tipo === "pct")}>Porcentaje</button>
            <button type="button" onClick={() => setComForm((f) => ({ ...f, tipo: "monto" }))} style={segBtn(comForm.tipo === "monto")}>Monto fijo</button>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <input
              type="number" min="0" step={comForm.tipo === "pct" ? "0.5" : "100"}
              value={comForm.valor}
              onChange={(e) => setComForm((f) => ({ ...f, valor: e.target.value }))}
              onKeyDown={(e) => { if (e.key === "Enter" && !comSaving) guardarComision() }}
              placeholder={comForm.tipo === "pct" ? "%" : "$"}
              style={{ ...payInputStyle, flex: 1 }}
            />
            <span style={{ fontSize: 12, color: "#6E6E73", whiteSpace: "nowrap" }}>
              {preview != null && valor > 0 ? `= ${fmt(preview)}` : ""}
            </span>
          </div>
          {comForm.tipo === "pct" && (
            <p style={{ margin: "6px 0 0", fontSize: 11, color: "#86868B" }}>Se recalcula solo si cambia el total antes de comisiones (sin IVA).</p>
          )}

          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 20 }}>
            {comForm.id && (
              <button onClick={() => setComForm((f) => ({ ...f, id: "", beneficiario: "", concepto: "", valor: "" }))} disabled={comSaving} style={payCancelStyle}>Cancelar edición</button>
            )}
            <button onClick={() => setComModal(false)} disabled={comSaving} style={payCancelStyle}>Cerrar</button>
            <button onClick={guardarComision} disabled={comSaving}
              style={{ ...payConfirmStyle, borderColor: "rgba(175,82,222,0.35)", background: "rgba(175,82,222,0.10)", color: "#8944AB", opacity: comSaving ? 0.6 : 1 }}>
              {comSaving ? "Guardando…" : comForm.id ? "✓ Guardar" : "+ Agregar"}
            </button>
          </div>
        </div>
      </div>
    )
  })()

  if (items.length === 0) return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {subListsUI}
      {addGastoUI}
      {comBtnUI && <div style={{ display: "flex", justifyContent: "flex-end" }}>{comBtnUI}</div>}
      {comisionesUI}
      {comModalUI}
      <div style={{ textAlign: "center", padding: "36px 0", color: "#86868B" }}>
        <p style={{ fontSize: 15, marginBottom: 8 }}>No hay {directEnabled ? "gastos" : "egresos"} registrados en este proyecto.</p>
        {!readOnly && (
          <p style={{ fontSize: 12, color: "#86868B" }}>
            {directEnabled ? "Crea una sub-lista y usa “Agregar gasto” para capturar el primero." : "Captura costos reales en la página de liberación."}
          </p>
        )}
      </div>
      {subListModalUI}
    </div>
  )

  // Tabla de egresos reutilizable (una por cotización real o por sub-lista).
  function renderEgresoTable(qItems: EgresoItem[]) {
    const quoteTotal = qItems.reduce((s, i) => s + montoEgreso(i), 0)
    return (
      <div style={tableWrapStyle}>
        <table className="egresos-table" style={{ ...tableStyle, width: isMobile ? "100%" : "auto" }}>
          <thead>
            <tr>
              {([
                ["Sección", "section", "left", undefined],
                ["Rubro / Concepto", "desc", "left", 170],
                ["Proveedor / Empleado", "supplier", "left", 150],
                ["P. Unitario", "price", "right", undefined],
                ["Monto", "monto", "right", undefined],
                ["Status", "status", "left", undefined],
                ["", null, "left", undefined],
              ] as [string, string | null, "left" | "right", number | undefined][]).map(([h, key, align, maxW], i) => (
                <th
                  key={i}
                  onClick={key ? () => toggleSort(key) : undefined}
                  style={{
                    ...thStyle,
                    textAlign: align,
                    cursor: key ? "pointer" : "default",
                    userSelect: "none",
                    color: key && sortKey === key ? "#1D1D1F" : thStyle.color,
                    whiteSpace: "nowrap",
                    ...(maxW ? { maxWidth: maxW } : {}),
                  }}
                >
                  {h}{key && sortKey === key ? (sortDir === "asc" ? " ▲" : " ▼") : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {qItems.map((item, idx) => {
              const isEditing = editingId === item.id
              const monto = montoEgreso(item)
              const qty   = item.actual_qty        != null ? item.actual_qty        : Math.max(item.qty, 1)
              const days  = item.actual_days       != null ? item.actual_days       : Math.max(item.days, 1)
              const price = item.actual_unit_price != null ? item.actual_unit_price : item.unit_price

              if (isEditing) {
                const pq = editState.qty        !== "" ? parseFloat(editState.qty)        : qty
                const pd = editState.days       !== "" ? parseFloat(editState.days)       : days
                const pp = editState.unit_price !== "" ? parseFloat(editState.unit_price) : price
                const previewMonto = (!isNaN(pq) && !isNaN(pd) && !isNaN(pp)) ? pq * pd * pp : 0

                return (
                  <tr key={item.id} style={{ background: "rgba(0,0,0,0.05)", borderBottom: "1px solid rgba(0,0,0,0.12)" }}>
                    <td style={{ ...tdStyle, fontSize: 12 }}>
                      {directEnabled && containerQuoteId && item.quote_id === containerQuoteId ? (
                        <select
                          value={editState.section_id}
                          onChange={e => setEditState(s => ({ ...s, section_id: e.target.value }))}
                          title="Mover a otra sub-lista"
                          style={{ ...editInputStyle, textAlign: "left", width: "100%", maxWidth: 140 }}
                        >
                          {subLists.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                      ) : (
                        <span style={{ color: "#6E6E73" }}>{item.section_name}</span>
                      )}
                    </td>
                    <td style={{ ...tdStyle, color: "#1D1D1F", wordBreak: "break-word" }}>
                      {containerQuoteId && item.quote_id === containerQuoteId ? (
                        <input
                          type="text"
                          value={editState.description}
                          onChange={e => setEditState(s => ({ ...s, description: e.target.value }))}
                          onKeyDown={e => { if (e.key === "Enter") saveEdit(item.id) }}
                          title="Descripción del gasto"
                          style={{ ...editInputStyle, textAlign: "left", width: "100%", minWidth: 140 }}
                        />
                      ) : (
                        <span title="Viene de la cotización; se cambia desde la cotización">{item.description}</span>
                      )}
                    </td>
                    <td style={tdStyle}>
                      <SupplierCombobox
                        value={editState.contact}
                        onChange={val => setEditState(s => ({ ...s, contact: val }))}
                        proveedores={proveedores}
                        employees={employees}
                      />
                    </td>
                    <td style={tdStyle}>
                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <input type="number" value={editState.qty}
                          onChange={e => setEditState(s => ({ ...s, qty: e.target.value }))}
                          placeholder={String(qty)} title="Cantidad" style={{ ...editInputStyle, width: 38 }} />
                        <span style={{ color: "#86868B", fontSize: 11 }}>×</span>
                        <input type="number" value={editState.days}
                          onChange={e => setEditState(s => ({ ...s, days: e.target.value }))}
                          placeholder={String(days)} title="Días" style={{ ...editInputStyle, width: 38 }} />
                        <span style={{ color: "#86868B", fontSize: 11 }}>×</span>
                        <input type="number" value={editState.unit_price}
                          onChange={e => setEditState(s => ({ ...s, unit_price: e.target.value }))}
                          placeholder={String(price)} title="Precio unitario" style={{ ...editInputStyle, width: 70 }} />
                      </div>
                    </td>
                    <td style={{ ...tdStyle, textAlign: "right", fontWeight: 700, color: "#D70015", fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>
                      {fmt(previewMonto)}
                    </td>
                    <td style={tdStyle}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <select
                          value={editState.pago_modo}
                          onChange={e => setEditState(s => ({ ...s, pago_modo: e.target.value }))}
                          title="Tipo de pago"
                          style={{ ...editInputStyle, textAlign: "left", width: 150 }}
                        >
                          <option value="">Pago a programación</option>
                          <option value="anticipo">Anticipo</option>
                          <option value="comprobacion">Comprobación</option>
                        </select>
                        {(editState.pago_modo === "anticipo" || editState.pago_modo === "comprobacion") && (
                          <input
                            type="date"
                            value={editState.fecha_pago}
                            onChange={e => setEditState(s => ({ ...s, fecha_pago: e.target.value }))}
                            title="Fecha de pago"
                            style={{ ...editInputStyle, width: 150 }}
                          />
                        )}
                      </div>
                    </td>
                    <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>
                      <button onClick={() => saveEdit(item.id)} disabled={saving} style={saveBtnStyle}>
                        {saving ? "…" : "✓"}
                      </button>
                      <button onClick={cancelEdit} style={cancelBtnStyle}>✕</button>
                    </td>
                  </tr>
                )
              }

              return (
                <tr key={item.id} style={{
                  background: idx % 2 === 0 ? "transparent" : "#FFFFFF",
                  borderBottom: "1px solid rgba(0,0,0,0.06)",
                }}>
                  <td style={{ ...tdStyle, color: "#6E6E73", fontSize: 12 }}>{item.section_name}</td>
                  <td style={{ ...tdStyle, color: "#1D1D1F", maxWidth: 170, wordBreak: "break-word", whiteSpace: "normal" }}>
                    {item.description}
                  </td>
                  <td style={{ ...tdStyle, maxWidth: 190, whiteSpace: "normal" }}>
                    {item.supplierType === "none" ? (
                      <span style={{ color: "#86868B", fontSize: 12, fontStyle: "italic" }}>Sin asignar</span>
                    ) : (
                      <ContactChip
                        label={item.supplierLabel}
                        icon={item.supplierType === "empleado" ? "" : ""}
                        color={item.supplierType === "empleado" ? "#248A3D" : "#48484A"}
                      />
                    )}
                  </td>
                  <td style={{ ...tdStyle, textAlign: "right", color: "#6E6E73", fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums", fontSize: 12 }}>{fmt(price)}</td>
                  <td style={{ ...tdStyle, textAlign: "right", color: "#D70015", fontWeight: 600, fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>{fmt(monto)}</td>
                  <td style={tdStyle}>
                    {(() => {
                      const st = egresoStatus(item)
                      return (
                        <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
                          <span style={{
                            display: "inline-flex", alignItems: "center", gap: 5,
                            padding: "3px 9px", borderRadius: 999, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap",
                            color: st.color, background: `${st.color}1f`, border: `1px solid ${st.color}55`,
                          }}>
                            <span style={{ width: 6, height: 6, borderRadius: "50%", background: st.color, display: "inline-block" }} />
                            {st.label}
                          </span>
                          {st.fecha && (
                            <span style={{ fontSize: 10, color: "#6E6E73", whiteSpace: "nowrap" }}>{fechaCorta(st.fecha)}</span>
                          )}
                        </span>
                      )
                    })()}
                  </td>
                  <td style={tdStyle}>
                    <div style={actionGridStyle}>
                      <div style={actionColStyle}>
                        {item.pago_estado === "pagado" ? (
                          <>
                          <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
                            <span style={paidBadgeStyle} title={item.pago_fecha ? `Pago realizado el ${fechaCorta(item.pago_fecha)}` : item.pago_tipo === "anticipo" ? "Pagado por anticipo" : "Comprobación pagada"}>
                              ✓ Pagado{item.pago_tipo === "anticipo" ? " (Ant.)" : item.pago_tipo === "comprobacion" ? " (Comp.)" : ""}
                            </span>
                            {item.pago_fecha && (
                              <span style={{ fontSize: 10, color: "#6E6E73", whiteSpace: "nowrap" }}>{fechaCorta(item.pago_fecha)}</span>
                            )}
                          </span>
                          {/* Solo pagos registrados desde la app (anticipo, comprobación o pago
                              directo). Los marcados por Finanzas desde la factura del proveedor no. */}
                          {item.pago_tipo && !readOnly && (
                            <button onClick={() => openEditPago(item)} style={editPagoBtnStyle}
                              title="Corregir el monto, la fecha, de dónde salió o los archivos de este pago">
                              ✎ Editar pago
                            </button>
                          )}
                          </>
                        ) : item.pago_modo === "anticipo" && item.supplierType !== "none" ? (
                          readOnly ? null : <button onClick={() => openPay(item, "anticipo")} style={payAnticipoBtnStyle}>Pagar Anticipo</button>
                        ) : item.pago_modo === "comprobacion" && item.supplierType !== "none" ? (
                          <>
                            <span style={pendienteBadgeStyle}>Pendiente Cierre</span>
                            {!readOnly && <button onClick={() => openPay(item, "comprobacion")} style={payCompBtnStyle}>Pagar Comprob.</button>}
                          </>
                        ) : null}
                      </div>

                      {!readOnly && <div style={actionColStyle}>
                        {item.supplierType === "proveedor" && (
                          <button
                            onClick={() => sendBilling(item, monto)}
                            disabled={sendingBilling === item.id}
                            title={item.billing_sent_at ? "Volver a enviar instrucciones de facturación" : "Enviar instrucciones de facturación"}
                            style={{
                              ...editBtnStyle,
                              background: sendingBilling === item.id ? "rgba(6,182,212,0.08)" : "rgba(6,182,212,0.10)",
                              border: "1px solid rgba(6,182,212,0.25)",
                              color: "#0E7490",
                              opacity: sendingBilling === item.id ? 0.6 : 1,
                            }}
                          >
                            {sendingBilling === item.id ? "…" : item.billing_sent_at ? "Reenviar" : "Facturar"}
                          </button>
                        )}
                        <button onClick={() => startEdit(item)} style={editBtnStyle}>✎ Editar</button>
                        {directEnabled && item.pago_estado !== "pagado" && (
                          <button onClick={() => deleteGasto(item)} style={{ ...editBtnStyle, border: "1px solid rgba(248,113,113,0.25)", color: "#D70015", background: "rgba(248,113,113,0.08)" }} title="Borrar gasto">Borrar</button>
                        )}
                      </div>}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr style={{ borderTop: "1px solid rgba(0,0,0,0.1)" }}>
              <td colSpan={4} style={{ ...tdStyle, color: "#6E6E73", fontSize: 12, paddingTop: 10 }}>
                {qItems.length} rubro{qItems.length !== 1 ? "s" : ""}
              </td>
              <td style={{ ...tdStyle, textAlign: "right", fontWeight: 700, color: "#D70015", fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums", paddingTop: 10 }}>
                {fmt(quoteTotal)}
              </td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>
    )
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>

      {subListsUI}
      {addGastoUI}

      {/* Summary cards + Facturar todos */}
      <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", alignItems: isMobile ? "stretch" : "center", gap: 12 }}>
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(3, 1fr)", gap: 12, flex: 1 }}>
          <SummaryCard label="Total egresos"  value={fmt(totalGlobal)}     color="#D70015" />
          <SummaryCard label="Ítems"          value={String(items.length)} color="#6E6E73" />
          {directEnabled
            ? <SummaryCard label="Sub-listas"    value={String(subLists.length)} color="#6E6E73" />
            : <SummaryCard label="Cotizaciones"  value={String(quoteCount)}      color="#6E6E73" />}
        </div>
        {!readOnly && <div style={{ display: "flex", flexDirection: isMobile ? "row" : "column", gap: 8, flexShrink: 0 }}>
          {comBtnUI}
          <button
            onClick={sendAllBilling}
            disabled={sendingAll}
            style={{
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
              padding: "10px 18px", borderRadius: 10, cursor: sendingAll ? "not-allowed" : "pointer",
              background: sendingAll ? "rgba(6,182,212,0.06)" : "rgba(6,182,212,0.12)",
              border: "1px solid rgba(6,182,212,0.30)", color: "#0E7490",
              fontSize: 13, fontWeight: 600, whiteSpace: "nowrap",
              opacity: sendingAll ? 0.6 : 1,
            }}
          >
            {sendingAll ? "Enviando..." : "Facturar todos"}
          </button>
        </div>}
      </div>

      {/* Filtros de estatus */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {([
          ["todo", "Todo"],
          ["por_pagar", "Por Pagar"],
          ["pagados", "Pagados"],
          ["anticipos", "Anticipos"],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setStatusFilter(key)}
            style={{
              padding: "7px 16px", borderRadius: 999, fontSize: 12, fontWeight: 600,
              cursor: "pointer",
              border: statusFilter === key ? "1px solid rgba(0,0,0,0.2)" : "1px solid rgba(0,0,0,0.13)",
              background: statusFilter === key ? "rgba(0,0,0,0.05)" : "transparent",
              color: statusFilter === key ? "#3A3A3C" : "#6E6E73",
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Egresos directos: solo la sub-lista activa (se navega con las pestañas) */}
      {directEnabled && subLists.length > 0 && (() => {
        const active = subLists.find((s) => s.id === activeSubListId) || subLists[0]
        const sItems = sortItems(containerVisible.filter((i) => i.section_id === active.id))
        const sTotal = sItems.reduce((acc, i) => acc + montoEgreso(i), 0)
        return (
          <div>
            <div style={quoteHeaderStyle}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <span style={quoteLabelStyle}>{active.name}</span>
                {!readOnly && (
                  <>
                    <button onClick={() => openRenameSubList(active.id, active.name)} title="Renombrar sub-lista"
                      style={{ background: "none", border: "none", color: "#6E6E73", cursor: "pointer", fontSize: 13, padding: "0 2px" }}>✎</button>
                    <button onClick={() => deleteSubList(active.id, active.name)} title="Eliminar sub-lista"
                      style={{ background: "none", border: "none", color: "#D70015", cursor: "pointer", fontSize: 13, padding: "0 2px", display: "inline-flex" }} aria-label="Borrar"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
                  </>
                )}
              </span>
              <span style={quoteTotalStyle}>{fmt(sTotal)}</span>
            </div>
            {sItems.length > 0 ? renderEgresoTable(sItems) : (
              <div style={{ padding: 16, textAlign: "center", color: "#86868B", fontSize: 12, border: "1px solid rgba(0,0,0,0.08)", borderTop: "none", borderRadius: "0 0 10px 10px" }}>
                Sin gastos en esta sub-lista todavía.
              </div>
            )}
          </div>
        )
      })()}

      {/* Egresos provenientes de cotizaciones reales */}
      {Object.entries(byQuote).map(([quoteId, { quote_name, items: qItems }]) => {
        const quoteTotal = qItems.reduce((s, i) => s + montoEgreso(i), 0)
        return (
          <div key={quoteId}>
            <div style={quoteHeaderStyle}>
              <span style={quoteLabelStyle}>{quote_name}</span>
              <span style={quoteTotalStyle}>{fmt(quoteTotal)}</span>
            </div>
            {renderEgresoTable(qItems)}
          </div>
        )
      })}

      {comisionesUI}
      {comModalUI}

      {/* Modal para crear / renombrar sub-lista */}
      {subListModalUI}

      {/* Modal de pago (anticipo / comprobación) */}
      {payModal && (
        <div style={payOverlayStyle}>
          <div style={payPanelStyle} onClick={(e) => e.stopPropagation()}>
            <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: payModal.tipo === "anticipo" ? "#248A3D" : "#B25000" }}>
              {payModal.tipo === "anticipo" ? "Pagar anticipo" : "Pagar comprobación"}
            </p>
            <p style={{ margin: "6px 0 0", fontSize: 15, fontWeight: 700, color: "#1D1D1F" }}>{payModal.item.description}</p>
            <p style={{ margin: "2px 0 16px", fontSize: 12, color: "#6E6E73" }}>{payModal.item.supplierLabel}</p>

            <label style={payLabelStyle}>
              {payModal.tipo === "comprobacion" ? "Monto real comprobado" : "Monto del pago"}
            </label>
            <input type="number" value={payMonto} onChange={(e) => setPayMonto(e.target.value)} style={payInputStyle} />
            {payModal.tipo === "comprobacion" && (() => {
              const original = montoEgreso(payModal.item)
              const real = parseFloat(payMonto) || 0
              const reembolso = real - original
              return (
                <>
                  <p style={{ margin: "6px 0 0", fontSize: 11, color: "#6E6E73" }}>
                    Monto registrado originalmente: {fmt(original)}
                  </p>
                  {reembolso > 0 && (
                    <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 8, background: "rgba(96,165,250,0.10)", border: "1px solid rgba(96,165,250,0.3)" }}>
                      <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: "#0066CC",}}>Monto a reembolsar</p>
                      <p style={{ margin: "3px 0 0", fontSize: 16, fontWeight: 700, color: "#0066CC", fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>{fmt(reembolso)}</p>
                      <p style={{ margin: "4px 0 0", fontSize: 11, color: "#6E6E73" }}>
                        El pago original de {fmt(original)} queda registrado. Se generará una línea de reembolso por la diferencia con {payModal.item.supplierLabel}.
                      </p>
                    </div>
                  )}
                </>
              )
            })()}

            <label style={{ ...payLabelStyle, marginTop: 14 }}>Fecha en que se realizó el pago *</label>
            <input
              type="date"
              value={payFecha}
              max={hoyMx}
              onChange={(e) => setPayFecha(e.target.value)}
              style={payInputStyle}
            />
            <p style={{ margin: "4px 0 0", fontSize: 11, color: "#6E6E73" }}>
              El día real del pago (puede ser antes de hoy), no la fecha en que lo registras.
            </p>

            <label style={{ ...payLabelStyle, marginTop: 14 }}>¿De dónde salió el pago? *</label>
            <select value={payForma} onChange={(e) => setPayForma(e.target.value)} style={payInputStyle}>
              <option value="">Selecciona…</option>
              <option value="Retro Studio">Retro Studio</option>
              <option value="Retro Films">Retro Films</option>
              <option value="Konfio">Konfio</option>
              <option value="Banregio">Banregio</option>
              <option value="Efectivo">Efectivo</option>
            </select>

            {payModal.tipo === "anticipo" && (
              <>
                <label style={{ ...payLabelStyle, marginTop: 14 }}>
                  Factura XML (CFDI) {facturaRequerida(payForma) ? "*" : "(opcional)"}
                </label>
                <input type="file" accept=".xml,text/xml" onChange={(e) => setPayXml(e.target.files?.[0] || null)} style={payFileStyle} />
                <label style={{ ...payLabelStyle, marginTop: 12 }}>
                  Factura PDF {facturaRequerida(payForma) ? "*" : "(opcional)"}
                </label>
                <input type="file" accept=".pdf,application/pdf" onChange={(e) => setPayPdf(e.target.files?.[0] || null)} style={payFileStyle} />
                {!facturaRequerida(payForma) && (
                  <p style={{ margin: "6px 0 0", fontSize: 11, color: "#6E6E73" }}>
                    {payForma
                      ? `Pagado por ${payForma}: la factura no es obligatoria, pero puedes adjuntarla.`
                      : "Solo es obligatoria si el pago sale de Retro Studio o Retro Films."}
                  </p>
                )}
              </>
            )}

            <label style={{ ...payLabelStyle, marginTop: 14 }}>
              Comprobante de pago del banco {comprobanteRequerido(payForma) ? "*" : "(opcional)"}
            </label>
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              onChange={(e) => setPayComprobante(e.target.files?.[0] || null)}
              style={payFileStyle}
            />
            {!comprobanteRequerido(payForma) && (
              <p style={{ margin: "6px 0 0", fontSize: 11, color: "#6E6E73" }}>
                Pagado en efectivo: el comprobante no es obligatorio, pero puedes adjuntarlo si lo tienes.
              </p>
            )}
            <p style={{ margin: "4px 0 0", fontSize: 11, color: "#6E6E73" }}>
              PDF o JPG. Queda guardado y vinculado a esta transacción.
            </p>

            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 20 }}>
              <button onClick={() => setPayModal(null)} disabled={paying} style={payCancelStyle}>Cancelar</button>
              <button onClick={submitPay} disabled={paying} style={{ ...payConfirmStyle, opacity: paying ? 0.6 : 1 }}>
                {paying ? "Procesando…" : "✓ Registrar pago"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal para corregir un pago registrado */}
      {editPagoUI}
    </div>
  )
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function SummaryCard({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div style={{ padding: "14px 18px", borderRadius: 12, background: "#FFFFFF", border: "1px solid rgba(0,0,0,0.08)", boxShadow: `0 0 0 1px ${color}22` }}>
      <p style={{ margin: 0, color: "#6E6E73", fontSize: 11, fontWeight: 600,}}>{label}</p>
      <p style={{ margin: "6px 0 0", color, fontSize: 20, fontWeight: 700, fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>{value}</p>
    </div>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const quoteHeaderStyle: React.CSSProperties = {
  display: "flex", justifyContent: "space-between", alignItems: "center",
  padding: "10px 14px", borderRadius: "10px 10px 0 0",
  background: "#FFFFFF", border: "1px solid rgba(0,0,0,0.09)", borderBottom: "none",
}
const quoteLabelStyle: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: "#1D1D1F" }

// Pestañas de sub-listas
const subTabStyle: React.CSSProperties = {
  padding: "7px 14px", borderRadius: 999, cursor: "pointer",
  border: "1px solid rgba(0,0,0,0.14)", background: "#FFFFFF",
  color: "#6E6E73", fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap",
  maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis",
}
const subTabActiveStyle: React.CSSProperties = {
  ...subTabStyle,
  border: "1px solid rgba(0,0,0,0.2)", background: "rgba(0,0,0,0.05)", color: "#3A3A3C", cursor: "default",
}
const subTabAddStyle: React.CSSProperties = {
  ...subTabStyle,
  border: "1px dashed rgba(52,211,153,0.40)", background: "rgba(52,211,153,0.06)", color: "#248A3D",
}
const quoteTotalStyle: React.CSSProperties = { fontSize: 14, fontWeight: 700, color: "#D70015", fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }
const tableWrapStyle: React.CSSProperties  = { overflowX: "auto", borderRadius: "0 0 10px 10px", border: "1px solid rgba(0,0,0,0.08)" }
const tableStyle: React.CSSProperties      = { width: "100%", borderCollapse: "collapse", fontSize: 13, color: "#3A3A3C" }

const thStyle: React.CSSProperties = {
  padding: "9px 12px", textAlign: "left", fontSize: 11, fontWeight: 700,
  color: "#86868B",
  borderBottom: "1px solid rgba(0,0,0,0.09)", background: "#FFFFFF",
}
const tdStyle: React.CSSProperties = { padding: "9px 12px", fontSize: 13, color: "#3A3A3C", verticalAlign: "middle" }

const editInputStyle: React.CSSProperties = {
  width: "100%", maxWidth: 90, boxSizing: "border-box", padding: "4px 6px", borderRadius: 6,
  border: "1px solid rgba(0,0,0,0.2)", background: "rgba(0,0,0,0.05)",
  color: "#1D1D1F", fontSize: 12, outline: "none", textAlign: "right",
}
const saveBtnStyle: React.CSSProperties = {
  padding: "4px 10px", borderRadius: 999, border: "none",
  background: "rgba(52,211,153,0.18)", color: "#248A3D",
  cursor: "pointer", fontSize: 13, fontWeight: 700, marginRight: 4,
}
const cancelBtnStyle: React.CSSProperties = {
  padding: "4px 8px", borderRadius: 999,
  border: "1px solid rgba(0,0,0,0.13)", background: "transparent",
  color: "#6E6E73", cursor: "pointer", fontSize: 12,
}
const editBtnStyle: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", textAlign: "center",
  padding: "4px 10px", borderRadius: 999,
  border: "1px solid transparent", background: "rgba(118,118,128,0.1)",
  color: "#6E6E73", cursor: "pointer", fontSize: 11, fontWeight: 600, whiteSpace: "nowrap",
}

const editPagoBtnStyle: React.CSSProperties = {
  ...editBtnStyle,
  border: "1px solid rgba(52,211,153,0.22)", background: "rgba(52,211,153,0.06)", color: "#248A3D",
}
// Renglón de archivo en el modal de corrección de pago
const epArchivoRowStyle: React.CSSProperties = {
  display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, minWidth: 0,
  padding: "6px 10px", borderRadius: 8, background: "#FFFFFF",
  border: "1px solid rgba(0,0,0,0.1)", fontSize: 12,
}
const epArchivoNombreStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textDecoration: "none",
}
const epLinkBtnStyle: React.CSSProperties = {
  background: "none", border: "none", color: "#6E6E73", cursor: "pointer",
  fontSize: 11, fontWeight: 600, padding: 0, flexShrink: 0,
}

const actionStackStyle: React.CSSProperties = {
  display: "flex", flexDirection: "column", alignItems: "stretch", gap: 5,
  width: "100%", maxWidth: 160, margin: "0 auto",
}

const addInputStyle: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "9px 12px", borderRadius: 8,
  border: "1px solid rgba(0,0,0,0.17)", background: "#FFFFFF",
  color: "#1D1D1F", fontSize: 14, outline: "none",
}
const actionGridStyle: React.CSSProperties = {
  display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, alignItems: "start",
  minWidth: 280,
}
const actionColStyle: React.CSSProperties = {
  display: "flex", flexDirection: "column", gap: 5,
}

const sentBadgeStyle: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", textAlign: "center",
  padding: "4px 10px", borderRadius: 6,
  border: "1px solid rgba(52,211,153,0.24)", background: "rgba(52,211,153,0.10)",
  color: "#248A3D", fontSize: 11, fontWeight: 600, whiteSpace: "nowrap",
  cursor: "default",
}

const payBtnBase: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", textAlign: "center",
  padding: "4px 10px", borderRadius: 999, cursor: "pointer",
  fontSize: 11, fontWeight: 600, whiteSpace: "nowrap",
}
const payAnticipoBtnStyle: React.CSSProperties = {
  ...payBtnBase,
  border: "1px solid rgba(52,211,153,0.3)", background: "rgba(52,211,153,0.12)", color: "#248A3D",
}
const payCompBtnStyle: React.CSSProperties = {
  ...payBtnBase,
  border: "1px solid rgba(251,191,36,0.3)", background: "rgba(251,191,36,0.12)", color: "#B25000",
}
const pendienteBadgeStyle: React.CSSProperties = {
  ...payBtnBase,
  cursor: "default",
  border: "1px solid rgba(248,113,113,0.35)", background: "rgba(248,113,113,0.12)", color: "#D70015",
}
const paidBadgeStyle: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", textAlign: "center",
  padding: "4px 10px", borderRadius: 6,
  border: "1px solid rgba(52,211,153,0.35)", background: "rgba(52,211,153,0.16)",
  color: "#248A3D", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", cursor: "default",
}

const payOverlayStyle: React.CSSProperties = {
  position: "fixed", inset: 0, zIndex: 1000010,
  background: "rgba(17,17,17,0.32)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16,
}
const payPanelStyle: React.CSSProperties = {
  width: "100%", maxWidth: 400,
  background: "#FFFFFF",
  border: "1px solid rgba(0,0,0,0.12)", borderRadius: 16,
  padding: "22px 22px 18px", boxShadow: "0 24px 64px rgba(0,0,0,0.13)",
}
const payLabelStyle: React.CSSProperties = {
  display: "block", fontSize: 11, fontWeight: 600, color: "#6E6E73", marginBottom: 6,
}
const payInputStyle: React.CSSProperties = {
  width: "100%", padding: "10px 12px", background: "#FFFFFF",
  border: "1px solid rgba(0,0,0,0.15)", borderRadius: 10, color: "#1D1D1F",
  fontSize: 14, boxSizing: "border-box", outline: "none",
}
const payFileStyle: React.CSSProperties = {
  width: "100%", padding: "8px 10px", background: "#FFFFFF",
  border: "1px dashed rgba(0,0,0,0.2)", borderRadius: 10, color: "#6E6E73",
  fontSize: 12, boxSizing: "border-box",
}
const payCancelStyle: React.CSSProperties = {
  padding: "9px 16px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.15)",
  background: "transparent", color: "#6E6E73", fontSize: 13, fontWeight: 600, cursor: "pointer",
}
const payConfirmStyle: React.CSSProperties = {
  padding: "9px 16px", borderRadius: 10, border: "1px solid rgba(52,211,153,0.4)",
  background: "rgba(52,211,153,0.16)", color: "#248A3D", fontSize: 13, fontWeight: 700, cursor: "pointer",
}

// ─── SupplierCombobox ─────────────────────────────────────────────────────────

function SupplierCombobox({
  value,
  onChange,
  proveedores,
  employees,
}: {
  value: string
  onChange: (val: string) => void
  proveedores: Proveedor[]
  employees: Employee[]
}) {
  const [query, setQuery] = useState("")
  const [open, setOpen]   = useState(false)
  const ref               = useRef<HTMLDivElement>(null)

  let displayText = ""
  if (value.startsWith("prov:")) {
    const p = proveedores.find(x => x.id === value.slice(5))
    if (p) displayText = p.empresa ? `${p.empresa} — ${p.nombre} ${p.apellido}` : `${p.nombre} ${p.apellido} · ${p.actividad}`
  } else if (value.startsWith("emp:")) {
    const e = employees.find(x => x.id === value.slice(4))
    if (e) {
      displayText = `${empNick(e)} · ${e.puesto}`
    }
  }

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false); setQuery("")
      }
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [])

  const q             = query.toLowerCase()
  const filteredEmps  = employees.filter(e => {
    if (!q) return true
    const ap = e.apellido_materno ? `${e.apellido_paterno} ${e.apellido_materno}` : e.apellido_paterno
    return `${e.nombre} ${ap} ${e.nickname ?? ""} ${e.puesto}`.toLowerCase().includes(q)
  })
  const filteredProvs = proveedores.filter(p => {
    if (!q) return true
    return `${p.nombre} ${p.apellido} ${p.empresa ?? ""} ${p.actividad}`.toLowerCase().includes(q)
  })
  const hasResults = filteredEmps.length > 0 || filteredProvs.length > 0

  return (
    <div ref={ref} style={{ position: "relative", width: "100%" }}>
      <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
        <input
          type="text"
          value={open ? query : displayText}
          placeholder="Buscar por nombre, empresa…"
          onFocus={() => { setOpen(true); setQuery("") }}
          onChange={e => { setQuery(e.target.value); setOpen(true) }}
          onKeyDown={e => {
            // ENTER selecciona cuando queda una sola coincidencia
            if (e.key !== "Enter" || filteredEmps.length + filteredProvs.length !== 1) return
            e.preventDefault()
            onChange(filteredEmps.length === 1 ? `emp:${filteredEmps[0].id}` : `prov:${filteredProvs[0].id}`)
            setOpen(false); setQuery("")
          }}
          style={{
            width: "100%", padding: "4px 24px 4px 8px", borderRadius: 6,
            border: "1px solid rgba(0,0,0,0.2)", background: "rgba(0,0,0,0.05)",
            color: open ? "#1D1D1F" : (value ? "#1D1D1F" : "#86868B"),
            fontSize: 12, outline: "none", boxSizing: "border-box" as const,
          }}
        />
        {value && !open && (
          <button type="button"
            onMouseDown={e => { e.preventDefault(); onChange(""); setQuery("") }}
            style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: "#86868B", cursor: "pointer", fontSize: 11, padding: "0 2px", lineHeight: 1 }}
          >✕</button>
        )}
        {!value && !open && (
          <span style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", color: "#86868B", fontSize: 10, pointerEvents: "none" as const }}>▾</span>
        )}
      </div>

      {open && (
        <div style={{
          position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, zIndex: 9999,
          background: "#FFFFFF", border: "1px solid rgba(0,0,0,0.14)",
          borderRadius: 10, boxShadow: "0 16px 48px rgba(0,0,0,0.12)",
          maxHeight: 260, overflowY: "auto" as const, padding: "4px 0",
        }}>
          {!hasResults && q && (
            <div style={{ padding: 12, color: "#86868B", fontSize: 12, textAlign: "center" as const }}>Sin resultados para "{query}"</div>
          )}
          {filteredEmps.length > 0 && (
            <>
              <div style={{ padding: "8px 12px 4px", fontSize: 10, fontWeight: 700, color: "#86868B",}}>Empleados RETRO</div>
              {filteredEmps.map(e => {
                return (
                  <div key={e.id}
                    onMouseDown={() => { onChange(`emp:${e.id}`); setOpen(false); setQuery("") }}
                    style={{ padding: "7px 12px", cursor: "pointer" }}>
                    <div style={{ color: "#1D1D1F", fontSize: 12, fontWeight: 500 }}>{empNick(e)}</div>
                    <div style={{ color: "#6E6E73", fontSize: 11 }}>{e.puesto}</div>
                  </div>
                )
              })}
            </>
          )}
          {filteredProvs.length > 0 && (
            <>
              <div style={{ padding: "8px 12px 4px", fontSize: 10, fontWeight: 700, color: "#86868B", borderTop: "1px solid rgba(0,0,0,0.07)", marginTop: 2 }}>Proveedores</div>
              {filteredProvs.map(p => {
                const lbl = p.empresa ? `${p.empresa} — ${p.nombre} ${p.apellido}` : `${p.nombre} ${p.apellido}`
                const sub = p.empresa ? `${p.nombre} ${p.apellido} · ${p.actividad}` : p.actividad
                return (
                  <div key={p.id}
                    onMouseDown={() => { onChange(`prov:${p.id}`); setOpen(false); setQuery("") }}
                    style={{ padding: "7px 12px", cursor: "pointer" }}>
                    <div style={{ color: "#1D1D1F", fontSize: 12, fontWeight: 500 }}>{lbl}</div>
                    <div style={{ color: "#6E6E73", fontSize: 11 }}>{sub}</div>
                  </div>
                )
              })}
            </>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Control de egresos por código de aprobación ─────────────────────────────
// Si el proyecto tiene cotizaciones aprobadas aparte (RS3007-1, RS3007-2…),
// cada código se lleva por separado: pestañas arriba y el panel de abajo solo
// con los gastos, pagos e instrucciones de facturación de ese código, con su
// empresa y responsable. Sin sub-códigos se ve exactamente como antes.

type EgresosPanelProps = Parameters<typeof EgresosPanel>[0]

export function EgresosPorCodigo(props: Omit<EgresosPanelProps, "quoteIds" | "soloCodigoBase">) {
  const { projectId, projectCode, projectName, empresa, projectResponsable } = props
  const [grupos, setGrupos] = useState<GrupoEgresos[] | null>(null)
  const [activo, setActivo] = useState(0)

  useEffect(() => {
    let cancel = false
    gruposDeEgresos(projectId, { code: projectCode, name: projectName, empresa, responsable: projectResponsable })
      .then((g) => { if (!cancel) setGrupos(g) })
      .catch(() => { if (!cancel) setGrupos([]) })
    return () => { cancel = true }
  }, [projectId, projectCode, projectName, empresa, projectResponsable])

  if (grupos === null) {
    return <p style={{ color: "#6E6E73", fontSize: 13, padding: "24px 0", textAlign: "center" }}>Cargando…</p>
  }

  // Un solo código (lo normal): el panel de siempre, sin pestañas.
  if (grupos.length <= 1) return <EgresosPanel {...props} />

  const g = grupos[Math.min(activo, grupos.length - 1)]
  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 18 }}>
        {grupos.map((gr, i) => {
          const on = i === activo
          return (
            <button
              key={gr.codigo || i}
              onClick={() => setActivo(i)}
              style={{
                padding: "8px 14px", borderRadius: 10, cursor: "pointer", fontSize: 13, fontWeight: 600,
                border: on ? "1px solid rgba(0,0,0,0.2)" : "1px solid rgba(0,0,0,0.13)",
                background: on ? "rgba(0,0,0,0.05)" : "#FFFFFF",
                color: on ? "#1D1D1F" : "#6E6E73",
              }}
            >
              <span style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}>{gr.codigo || "Sin código"}</span>
              <span style={{ marginLeft: 8, fontWeight: 500 }}>{gr.nombre}</span>
            </button>
          )
        })}
      </div>
      <EgresosPanel
        key={g.codigo || "base"}
        {...props}
        quoteIds={g.adicional ? g.quoteIds : undefined}
        soloCodigoBase={!g.adicional}
        projectCode={g.codigo}
        projectName={g.nombre}
        empresa={g.empresa}
        projectResponsable={g.responsable}
        // Las sub-listas de egresos directos viven en el código del proyecto.
        gastosInternos={g.adicional ? false : props.gastosInternos}
        egresosDirectos={g.adicional ? false : props.egresosDirectos}
      />
    </div>
  )
}
