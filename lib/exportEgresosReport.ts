import { dibujarLogos } from "./pdf-estilo"

type ReportItem = {
  id: string
  seccion: string
  concepto: string
  proveedor: string
  monto: number
  pagado: boolean
  tipoPago: "proveedor" | "anticipo" | "comprobacion" | "reembolso"
  proveedorId: string | null
}

type ReportFactura = {
  proveedor_id: string | null
  quote_item_id: string | null
  subtotal: number | null
  status: string
  origen: string | null
  fecha_pago: string | null
  paid_at: string | null
  concepto: string | null
}

export type EgresosReportData = {
  projectName: string
  projectCode: string | null
  empresa: "retro_studio" | "retro_films" | null
  cliente: string | null
  responsable: string | null
  cobrado: number
  items: ReportItem[]
  facturas: ReportFactura[]
}

const fmt = (n: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(n)

function fechaLarga(iso: string | null): string {
  if (!iso) return ""
  const [y, m, d] = iso.split("T")[0].split("-").map(Number)
  return new Date(y, m - 1, d).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" })
}

export async function exportEgresosReport(data: EgresosReportData): Promise<void> {
  const { jsPDF } = await import("jspdf")
  const autoTable = (await import("jspdf-autotable")).default

  const doc = new jsPDF({ format: "letter", unit: "mm" })
  const pageW = 215.9
  const mL = 15
  const mR = 15
  const contentW = pageW - mL - mR

  const empresaLabel = data.empresa === "retro_films" ? "Retro Films" : data.empresa === "retro_studio" ? "Retro Studio" : "—"
  const proyectoLabel = data.projectCode ? `${data.projectCode} ${data.projectName}` : data.projectName

  // ── Encabezado: logos a los lados y el proyecto al centro ────────────────────
  const headerH = 32
  await dibujarLogos(doc, mL, headerH / 2 + 1)
  doc.setTextColor(29, 29, 31)
  doc.setFont("helvetica", "bold")
  // El nombre se achica hasta caber entre los dos logos
  const anchoTitulo = pageW - 2 * (mL + 41 + 4)
  let tamTitulo = 16
  doc.setFontSize(tamTitulo)
  while (tamTitulo > 9 && doc.getTextWidth(proyectoLabel) > anchoTitulo) doc.setFontSize(--tamTitulo)
  doc.text(proyectoLabel, pageW / 2, headerH / 2, { align: "center", baseline: "middle" })
  doc.setFontSize(8.5)
  doc.setFont("helvetica", "normal")
  doc.setTextColor(110, 110, 115)
  doc.text("REPORTE FINANCIERO", pageW / 2, headerH / 2 + 6.5, { align: "center", baseline: "middle" })
  doc.setDrawColor(229, 229, 234)
  doc.setLineWidth(0.3)
  doc.line(mL, headerH, pageW - mR, headerH)

  let y = headerH + 8

  // ── Información del proyecto ──────────────────────────────────────────────────
  autoTable(doc, {
    startY: y,
    margin: { left: mL, right: mR },
    theme: "plain",
    body: [
      ["Cliente", data.cliente || "—", "Responsable", data.responsable || "—"],
      ["Proyecto", proyectoLabel, "Empresa", empresaLabel],
    ],
    styles: { fontSize: 9.5, cellPadding: 1.5 },
    columnStyles: {
      0: { fontStyle: "bold", textColor: [110, 110, 115], cellWidth: 28 },
      1: { textColor: [29, 29, 31], cellWidth: contentW / 2 - 28 },
      2: { fontStyle: "bold", textColor: [110, 110, 115], cellWidth: 28 },
      3: { textColor: [29, 29, 31] },
    },
  })
  // @ts-ignore
  y = doc.lastAutoTable.finalY + 10

  // ── Resumen financiero ───────────────────────────────────────────────────────
  const totalGastos = data.items.reduce((s, i) => s + i.monto, 0)
  const utilidad = data.cobrado - totalGastos
  const margen = data.cobrado > 0 ? (utilidad / data.cobrado) * 100 : 0

  doc.setTextColor(29, 29, 31)
  doc.setFontSize(12)
  doc.setFont("helvetica", "bold")
  doc.text("Resumen financiero", mL, y)
  y += 4
  const sumStartY = y

  autoTable(doc, {
    startY: y,
    margin: { left: mL, right: 80 },
    theme: "grid",
    head: [["Concepto", "Monto"]],
    body: [
      ["Cobrado (precio de venta)", fmt(data.cobrado)],
      ["Total de gastos", fmt(totalGastos)],
      [`Utilidad (margen ${margen.toFixed(1)}%)`, fmt(utilidad)],
    ],
    headStyles: { fillColor: [245, 245, 247], textColor: [110, 110, 115], fontStyle: "bold", fontSize: 9 },
    bodyStyles: { fontSize: 10 },
    columnStyles: { 1: { halign: "right", cellWidth: 42 } },
    didParseCell: (h: any) => {
      if (h.section === "body" && h.row.index === 2) {
        h.cell.styles.fontStyle = "bold"
        h.cell.styles.textColor = utilidad >= 0 ? [36, 138, 61] : [215, 0, 21]
      }
    },
  })
  // @ts-ignore
  const sumEndY = doc.lastAutoTable.finalY

  // ── Gráfica de pie (utilidad azul vs gastos rojo) ────────────────────────────
  if (data.cobrado > 0) {
    const AZUL: [number, number, number] = [0, 113, 227]
    const ROJO: [number, number, number] = [255, 59, 48]
    const cx = pageW - mR - 24
    const cy = (sumStartY + sumEndY) / 2
    const r = Math.min(20, (sumEndY - sumStartY) / 2 + 6)

    function slice(start: number, end: number, color: [number, number, number]) {
      doc.setFillColor(...color)
      const step = 2 * Math.PI / 180 // 2°
      for (let a = start; a < end; a += step) {
        const a2 = Math.min(a + step, end)
        doc.triangle(
          cx, cy,
          cx + r * Math.cos(a),  cy + r * Math.sin(a),
          cx + r * Math.cos(a2), cy + r * Math.sin(a2),
          "F"
        )
      }
    }

    const gastosFrac = Math.min(totalGastos / data.cobrado, 1)
    const start = -Math.PI / 2 // arriba
    if (utilidad >= 0) {
      const gastosEnd = start + gastosFrac * 2 * Math.PI
      slice(start, gastosEnd, ROJO)
      slice(gastosEnd, start + 2 * Math.PI, AZUL)
    } else {
      slice(start, start + 2 * Math.PI, ROJO) // gastos superan lo cobrado
    }

    // Leyenda de la gráfica
    const ly = cy + r + 5
    doc.setFontSize(7.5)
    doc.setFont("helvetica", "normal")
    doc.setFillColor(...ROJO); doc.rect(cx - 22, ly - 2, 2.5, 2.5, "F")
    doc.setTextColor(72, 72, 74); doc.text("Gastos", cx - 18, ly)
    doc.setFillColor(...AZUL); doc.rect(cx + 2, ly - 2, 2.5, 2.5, "F")
    doc.text("Utilidad", cx + 6, ly)
  }

  y = Math.max(sumEndY, data.cobrado > 0 ? (sumStartY + sumEndY) / 2 + 28 : sumEndY) + 12

  // Facturas que NO son de pagos internos (anticipo/comprobacion/reembolso)
  const facturasProveedor = (data.facturas || []).filter(
    f => f.origen !== "anticipo" && f.origen !== "comprobacion" && f.origen !== "reembolso"
  )

  // ── Colores por estado de pago ───────────────────────────────────────────────
  // gris = sin fecha · naranja = programado · verde = pagado · rojo = vencido
  type Estado = "sin_fecha" | "programado" | "pagado" | "vencido"
  const COLOR: Record<Estado, [number, number, number]> = {
    sin_fecha:  [110, 110, 115],
    programado: [178, 80, 0],
    pagado:     [36, 138, 61],
    vencido:    [215, 0, 21],
  }
  const hoy = new Date().toLocaleDateString("sv", { timeZone: "America/Mexico_City" }) // YYYY-MM-DD
  const vencida = (fecha: string | null) => !!fecha && fecha.split("T")[0] < hoy

  function estadoDeFactura(fac: ReportFactura | undefined, sinFechaTexto: string): { texto: string; estado: Estado } {
    if (fac?.status === "pagada" && fac.paid_at) return { texto: `Pagado ${fechaLarga(fac.paid_at)}`, estado: "pagado" }
    if (fac?.fecha_pago) {
      const venc = vencida(fac.fecha_pago)
      return { texto: `${venc ? "Vencido · " : "Programado: "}${fechaLarga(fac.fecha_pago)}`, estado: venc ? "vencido" : "programado" }
    }
    return { texto: sinFechaTexto, estado: "sin_fecha" }
  }

  // ── Helper: estatus de pago de un egreso por pagar (factura de proveedor) ────
  const montoCoincide = (f: ReportFactura, monto: number) => Math.abs(Number(f.subtotal || 0) - monto) < 1.5
  function estatusPorPagar(item: ReportItem): { texto: string; estado: Estado } {
    const mismoProv = facturasProveedor.filter(f => f.proveedor_id && f.proveedor_id === item.proveedorId)
    const fac =
      facturasProveedor.find(f => f.quote_item_id && f.quote_item_id === item.id) ||
      mismoProv.find(f => montoCoincide(f, item.monto)) ||
      mismoProv.find(f => f.fecha_pago) ||
      facturasProveedor.find(f => montoCoincide(f, item.monto) && (f.fecha_pago || f.status === "pagada"))
    return estadoDeFactura(fac, "No se ha programado pago")
  }

  // ── Helper: estatus de un reembolso (factura origen reembolso) ───────────────
  function estatusReembolso(item: ReportItem): { texto: string; estado: Estado } {
    const fac = (data.facturas || []).find(
      f => f.origen === "reembolso" && f.proveedor_id === item.proveedorId &&
           Math.abs(Number(f.subtotal || 0) - item.monto) < 1.5
    ) || (data.facturas || []).find(f => f.origen === "reembolso" && f.proveedor_id === item.proveedorId)
    return estadoDeFactura(fac, "Por pagar")
  }

  // Estado unificado de cualquier egreso (para los totales)
  function estadoItem(item: ReportItem): Estado {
    if (item.tipoPago === "proveedor") return estatusPorPagar(item).estado
    if (item.tipoPago === "reembolso") return estatusReembolso(item).estado
    return item.pagado ? "pagado" : "sin_fecha" // anticipo / comprobación
  }

  // ── 1. Por pagar (gastos vía factura de proveedor) ───────────────────────────
  const porPagar = data.items.filter(i => i.tipoPago === "proveedor")
  if (porPagar.length > 0) {
    const estados = porPagar.map(estatusPorPagar)
    doc.setTextColor(29, 29, 31)
    doc.setFontSize(12)
    doc.setFont("helvetica", "bold")
    doc.text("Por pagar — facturas de proveedor", mL, y)
    y += 4
    autoTable(doc, {
      startY: y,
      margin: { left: mL, right: mR },
      theme: "striped",
      alternateRowStyles: { fillColor: [250, 250, 252] },
      head: [["Sección", "Concepto", "Proveedor", "Monto", "Estatus de pago"]],
      body: porPagar.map((i, idx) => [i.seccion, i.concepto, i.proveedor, fmt(i.monto), estados[idx].texto]),
      headStyles: { fillColor: [255, 235, 234], textColor: [215, 0, 21], fontStyle: "bold", fontSize: 8 },
      bodyStyles: { fontSize: 8.5 },
      columnStyles: { 3: { halign: "right", cellWidth: 26 }, 4: { cellWidth: 42 } },
      didParseCell: (h: any) => {
        if (h.section === "body" && h.column.index === 4) {
          h.cell.styles.textColor = COLOR[estados[h.row.index].estado]
          h.cell.styles.fontStyle = "bold"
        }
      },
    })
    // @ts-ignore
    y = doc.lastAutoTable.finalY + 12
  }

  // ── 2. Anticipos, comprobaciones y reembolsos ────────────────────────────────
  const anticipos = data.items.filter(i =>
    i.tipoPago === "anticipo" || i.tipoPago === "comprobacion" || i.tipoPago === "reembolso"
  )
  if (anticipos.length > 0) {
    const estados: { texto: string; estado: Estado }[] = anticipos.map(i =>
      i.tipoPago === "reembolso"
        ? estatusReembolso(i)
        : (i.pagado ? { texto: "Pagado", estado: "pagado" } : { texto: "Por pagar", estado: "sin_fecha" })
    )
    if (y > 230) { doc.addPage(); y = 20 }
    doc.setTextColor(29, 29, 31)
    doc.setFontSize(12)
    doc.setFont("helvetica", "bold")
    doc.text("Anticipos, comprobaciones y reembolsos", mL, y)
    y += 4
    autoTable(doc, {
      startY: y,
      margin: { left: mL, right: mR },
      theme: "striped",
      alternateRowStyles: { fillColor: [250, 250, 252] },
      head: [["Sección", "Concepto", "Proveedor", "Tipo", "Monto", "Estatus"]],
      body: anticipos.map((i, idx) => [
        i.seccion, i.concepto, i.proveedor,
        i.tipoPago === "anticipo" ? "Anticipo" : i.tipoPago === "comprobacion" ? "Comprobación" : "Reembolso",
        fmt(i.monto),
        estados[idx].texto,
      ]),
      headStyles: { fillColor: [230, 246, 234], textColor: [36, 138, 61], fontStyle: "bold", fontSize: 8 },
      bodyStyles: { fontSize: 8.5 },
      columnStyles: { 4: { halign: "right", cellWidth: 26 }, 5: { cellWidth: 36 } },
      didParseCell: (h: any) => {
        if (h.section === "body" && h.column.index === 5) {
          h.cell.styles.textColor = COLOR[estados[h.row.index].estado]
          h.cell.styles.fontStyle = "bold"
        }
      },
    })
    // @ts-ignore
    y = doc.lastAutoTable.finalY + 12
  }

  // ── Leyenda de colores ───────────────────────────────────────────────────────
  if (y > 250) { doc.addPage(); y = 20 }
  doc.setFontSize(8)
  doc.setFont("helvetica", "normal")
  const leyenda: [string, Estado][] = [
    ["Sin fecha de pago", "sin_fecha"],
    ["Pago programado", "programado"],
    ["Pagado", "pagado"],
    ["Vencido", "vencido"],
  ]
  let lx = mL
  for (const [txt, est] of leyenda) {
    doc.setFillColor(...COLOR[est])
    doc.circle(lx + 1, y - 1, 1, "F")
    doc.setTextColor(72, 72, 74)
    doc.text(txt, lx + 4, y)
    lx += doc.getTextWidth(txt) + 14
  }
  y += 10

  // ── Totales por estatus ──────────────────────────────────────────────────────
  if (y > 235) { doc.addPage(); y = 20 }
  const totalPorEstado: Record<Estado, number> = { sin_fecha: 0, programado: 0, pagado: 0, vencido: 0 }
  for (const it of data.items) totalPorEstado[estadoItem(it)] += it.monto

  const totRows: [string, Estado][] = [
    ["Total por pagar programado", "programado"],
    ["Total por pagar sin programar", "sin_fecha"],
    ["Total pagado", "pagado"],
    ["Total vencido", "vencido"],
  ]
  doc.setFontSize(10)
  for (const [label, est] of totRows) {
    doc.setFont("helvetica", "bold")
    doc.setTextColor(...COLOR[est])
    doc.text(label, mL, y)
    doc.text(fmt(totalPorEstado[est]), pageW - mR, y, { align: "right" })
    y += 6
  }
  // Línea + total general
  y += 1
  doc.setDrawColor(29, 29, 31)
  doc.setLineWidth(0.4)
  doc.line(mL, y, pageW - mR, y)
  y += 7
  const totalGeneral = data.items.reduce((s, i) => s + i.monto, 0)
  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(29, 29, 31)
  doc.text("Total general de gastos", mL, y)
  doc.text(fmt(totalGeneral), pageW - mR, y, { align: "right" })
  y += 8

  // ── Footer ───────────────────────────────────────────────────────────────────
  const fechaGen = new Date().toLocaleDateString("es-MX", { dateStyle: "long" })
  doc.setFontSize(8)
  doc.setTextColor(161, 161, 166)
  doc.text(`Generado el ${fechaGen}`, mL, 272)

  doc.save(`Reporte_${(data.projectCode || data.projectName).replace(/[^a-zA-Z0-9]/g, "_")}.pdf`)
}
