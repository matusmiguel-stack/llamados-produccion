// lib/exportQuotePdf.ts
// PDF de cotización orientado al cliente — márgenes ocultos, precios finales

import { dibujarEncabezado, PDF, RUBRO_COLOR } from "./pdf-estilo"
import { montosCancelacion } from "./politica-cancelacion"

export interface QuoteItemPDF {
  label: string
  qty: string
  days: string
  cost: string
  markup: string   // hidden — sólo para calcular precio final al cliente
  isInternal: boolean
  isCommission?: boolean
}

export interface QuoteRubroPDF {
  num: number
  label: string
  hexColor: string
  items: QuoteItemPDF[]
  financials: { gasto: number; utilidad: number; venta: number }
}

export interface QuotePDFData {
  quoteName: string
  atencion: string
  clientName: string      // CLIENTE = carpeta raíz
  subfolderName?: string  // MARCA = subcarpeta
  projectName: string
  status: string
  date: string
  rubros: QuoteRubroPDF[]
  globalFinancials: { gasto: number; utilidad: number; venta: number }
  visibleMarkupPct: number  // markup global mostrado al cliente (quote.markup_percentage)
  visibleFinanciamientoPct?: number // financiamiento global (quote.financiamiento_percentage)
  entregables?: string
}

// ─── Tipos para exportar desde DB ────────────────────────────────────────────

export interface DBQuoteItem {
  description: string
  qty: number
  days: number
  unit_price: number       // costo real
  released_expense: number // markup % (oculto)
  real_expense: number     // 1 = recurso interno
  supplier: string | null
}

export interface DBQuoteSection {
  name: string
  order_index: number
  items: DBQuoteItem[]
}

export interface DBQuoteDetail {
  quote: { name: string; status: string; markup_percentage: number; financiamiento_percentage?: number; atencion?: string; entregables?: string }
  sections: DBQuoteSection[]
}

export async function exportQuotePdfFromDetail(
  detail: DBQuoteDetail,
  clientName: string,
  projectName: string,
  subfolderName?: string
): Promise<void> {
  const date = new Intl.DateTimeFormat("es-MX", { dateStyle: "long" }).format(new Date())

  const rubros: QuoteRubroPDF[] = detail.sections
    .slice()
    .sort((a, b) => a.order_index - b.order_index)
    .map((sec, idx) => {
      const items: QuoteItemPDF[] = sec.items.map((item) => ({
        label: item.description,
        qty: String(item.qty),
        days: String(item.days),
        cost: String(item.unit_price),
        markup: String(item.released_expense),
        isInternal: item.real_expense === 1,
      }))

      let gasto = 0
      let utilidad = 0
      for (const item of sec.items) {
        const amount = item.qty * item.days * item.unit_price
        const u = amount * ((item.released_expense || 0) / 100)
        if (item.real_expense === 1) {
          // Interno: no genera gasto; el monto + markup va completo a utilidad
          utilidad += amount + u
        } else {
          gasto += amount
          utilidad += u
        }
      }

      return {
        num: idx + 1,
        label: sec.name,
        hexColor: colorRubro(sec.name),
        items,
        financials: { gasto, utilidad, venta: gasto + utilidad },
      }
    })

  const globalFinancials = rubros.reduce(
    (acc, r) => ({
      gasto: acc.gasto + r.financials.gasto,
      utilidad: acc.utilidad + r.financials.utilidad,
      venta: acc.venta + r.financials.venta,
    }),
    { gasto: 0, utilidad: 0, venta: 0 }
  )

  await exportQuotePdf({
    quoteName: detail.quote.name,
    atencion: detail.quote.atencion || "",
    clientName,
    subfolderName,
    projectName,
    status: detail.quote.status,
    date,
    rubros,
    globalFinancials,
    visibleMarkupPct: detail.quote.markup_percentage,
    visibleFinanciamientoPct: detail.quote.financiamiento_percentage || 0,
    entregables: detail.quote.entregables,
  })
}

// ─── helpers ─────────────────────────────────────────────────────────────────

function rawAmt(qty: string, days: string, cost: string): number {
  return (parseFloat(qty) || 0) * (parseFloat(days) || 0) * (parseFloat(cost) || 0)
}

// Precio unitario que ve el cliente (markup oculto ya incluido)
// Aplica el markup también a los conceptos internos: el cliente paga
// costo + markup y, como el interno no genera gasto, todo va a utilidad.
function clientUnitPrice(item: QuoteItemPDF): number {
  const cost = parseFloat(item.cost) || 0
  return cost * (1 + (parseFloat(item.markup) || 0) / 100)
}

function fmt(n: number): string {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(n)
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 113, 227]
}

/** El color sale del nombre del rubro, para que sea el mismo en el editor y en el detalle. */
function colorRubro(nombre: string, otro: string = PDF.azul): string {
  return RUBRO_COLOR[nombre] ?? otro
}

/** El color muy diluido sobre blanco. */
function lightBg(r: number, g: number, b: number): [number, number, number] {
  const mezcla = (c: number) => Math.round(255 - (255 - c) * 0.1)
  return [mezcla(r), mezcla(g), mezcla(b)]
}

// ─── Carátula (página 1) ──────────────────────────────────────────────────────

async function drawCoverPage(doc: any, data: QuotePDFData): Promise<void> {
  const pageW = 215.9
  const pageH = 279.4
  const mL = 15
  const mR = 15
  const contentW = pageW - mL - mR

  // ── Encabezado ───────────────────────────────────────────────────────────────
  const headerH = 40
  await dibujarEncabezado(doc, mL, headerH)

  let y = headerH + 13

  // ── Info sección ─────────────────────────────────────────────────────────────
  // ATENCIÓN (grande)
  doc.setFont("helvetica", "normal")
  doc.setFontSize(7)
  doc.setTextColor(110, 110, 115)
  doc.text("ATENCIÓN:", mL, y)

  y += 8
  doc.setFont("helvetica", "bold")
  doc.setFontSize(18)
  doc.setTextColor(29, 29, 31)
  doc.text(data.atencion || data.clientName, mL, y)

  y += 10
  // Grid de 4 columnas: Cliente | Campaña | Marca | Fecha
  const colW = contentW / 4
  const infoGrid = [
    { label: "CLIENTE", value: data.clientName },
    { label: "CAMPAÑA", value: data.projectName },
    { label: "MARCA", value: data.subfolderName || "—" },
    { label: "FECHA", value: data.date },
  ]
  infoGrid.forEach((col, i) => {
    const cx = mL + i * colW
    doc.setFont("helvetica", "normal")
    doc.setFontSize(6.5)
    doc.setTextColor(110, 110, 115)
    doc.text(col.label, cx, y)
    doc.setFont("helvetica", "bold")
    doc.setFontSize(8.5)
    doc.setTextColor(29, 29, 31)
    doc.text(col.value, cx, y + 5, { maxWidth: colW - 3 })
  })

  y += 16
  doc.setDrawColor(229, 229, 234)
  doc.setLineWidth(0.3)
  doc.line(mL, y, pageW - mR, y)
  y += 8

  // ── Tabla de rubros ──────────────────────────────────────────────────────────
  const tableHeaderH = 9
  doc.setFillColor(245, 245, 247)
  doc.roundedRect(mL, y, contentW, tableHeaderH, 1.6, 1.6, "F")
  doc.setFont("helvetica", "bold")
  doc.setFontSize(8)
  doc.setTextColor(110, 110, 115)
  doc.text("CONCEPTO", mL + 6, y + 6)
  doc.text("PESOS", pageW - mR - 3, y + 6, { align: "right" })
  y += tableHeaderH

  const rowH = 8.5
  data.rubros.forEach((rubro) => {
    const rubroClientTotal = rubro.items.reduce(
      (sum, item) =>
        sum +
        (parseFloat(item.qty) || 0) *
          (parseFloat(item.days) || 0) *
          clientUnitPrice(item),
      0
    )

    const [r, g, b] = hexToRgb(colorRubro(rubro.label, rubro.hexColor))

    // Punto de color del rubro
    doc.setFillColor(r, g, b)
    doc.circle(mL + 3, y + rowH / 2, 1.15, "F")

    // Nombre del rubro
    doc.setFont("helvetica", "normal")
    doc.setFontSize(8.5)
    doc.setTextColor(29, 29, 31)
    doc.text(`${rubro.num}. ${rubro.label}`, mL + 7, y + 5.6)

    // Monto
    if (rubroClientTotal > 0) {
      doc.setFont("helvetica", "bold")
      doc.setTextColor(29, 29, 31)
    } else {
      doc.setFont("helvetica", "normal")
      doc.setTextColor(161, 161, 166)
    }
    doc.text(fmt(rubroClientTotal), pageW - mR - 3, y + 5.6, { align: "right" })

    // Línea separadora
    doc.setDrawColor(229, 229, 234)
    doc.setLineWidth(0.15)
    doc.line(mL, y + rowH, pageW - mR, y + rowH)

    y += rowH
  })

  y += 12

  // ── Sección inferior: términos (izq) + totales (der) ─────────────────────────
  const clientSubtotal = data.globalFinancials.venta
  const markupAmt = clientSubtotal * ((data.visibleMarkupPct || 0) / 100)
  const financiamientoAmt = clientSubtotal * ((data.visibleFinanciamientoPct || 0) / 100)
  const totalBeforeIva = clientSubtotal + markupAmt + financiamientoAmt

  const rightStartX = pageW - mR - 78
  let ry = y

  // Sub-Total
  doc.setFont("helvetica", "normal")
  doc.setFontSize(8.5)
  doc.setTextColor(72, 72, 74)
  doc.text("Sub-Total", rightStartX, ry)
  doc.setFont("helvetica", "bold")
  doc.setFontSize(8.5)
  doc.setTextColor(29, 29, 31)
  doc.text(fmt(clientSubtotal), pageW - mR, ry, { align: "right" })
  ry += 7.5

  if (data.visibleMarkupPct > 0) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(8.5)
    doc.setTextColor(72, 72, 74)
    doc.text(`Markup (${data.visibleMarkupPct}%)`, rightStartX, ry)
    doc.setFont("helvetica", "bold")
    doc.setFontSize(8.5)
    doc.setTextColor(29, 29, 31)
    doc.text(fmt(markupAmt), pageW - mR, ry, { align: "right" })
    ry += 7.5
  }

  // Financiamiento: solo sale si se capturó un porcentaje
  if ((data.visibleFinanciamientoPct || 0) > 0) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(8.5)
    doc.setTextColor(72, 72, 74)
    doc.text(`Financiamiento (${data.visibleFinanciamientoPct}%)`, rightStartX, ry)
    doc.setFont("helvetica", "bold")
    doc.setFontSize(8.5)
    doc.setTextColor(29, 29, 31)
    doc.text(fmt(financiamientoAmt), pageW - mR, ry, { align: "right" })
    ry += 7.5
  }

  // Caja "Total antes de IVA"
  const totalBoxH = 15
  const totalBoxX = rightStartX - 4
  const totalBoxW = pageW - mR - totalBoxX + 2
  doc.setFillColor(230, 240, 252)
  doc.roundedRect(totalBoxX, ry - 2, totalBoxW, totalBoxH, 2.5, 2.5, "F")
  doc.setFont("helvetica", "normal")
  doc.setFontSize(7.5)
  doc.setTextColor(0, 88, 176)
  doc.text("Total antes de IVA", rightStartX, ry + 5.5)
  doc.setFont("helvetica", "bold")
  doc.setFontSize(13)
  doc.setTextColor(0, 88, 176)
  doc.text(fmt(totalBeforeIva), pageW - mR, ry + 10.5, { align: "right" })

  // Política de cancelación (chiquita, bajo el total): plazo · % · monto
  let cy = ry + totalBoxH + 4
  doc.setFont("helvetica", "bold")
  doc.setFontSize(6.5)
  doc.setTextColor(29, 29, 31)
  doc.text("POLÍTICA DE CANCELACIÓN", rightStartX, cy)
  cy += 3.8
  const pctX = pageW - mR - 22
  for (const p of montosCancelacion(totalBeforeIva)) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(6)
    doc.setTextColor(72, 72, 74)
    doc.text(p.plazo, rightStartX, cy)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(29, 29, 31)
    doc.text(`${p.pct}%`, pctX, cy, { align: "right" })
    doc.text(fmt(p.monto), pageW - mR, cy, { align: "right" })
    cy += 3.4
  }

  // Columna izquierda: Entregables / No incluye / Términos
  // Available width for left column (stop before right totals block)
  const leftColW = rightStartX - mL - 8
  let ly = y

  if (data.entregables && data.entregables.trim()) {
    doc.setFont("helvetica", "bold")
    doc.setFontSize(8)
    doc.setTextColor(29, 29, 31)
    doc.text("ENTREGABLES:", mL, ly)
    ly += 5.5
    doc.setFont("helvetica", "normal")
    doc.setFontSize(7.5)
    doc.setTextColor(72, 72, 74)
    const entregablesLines = doc.splitTextToSize(data.entregables.trim(), leftColW)
    doc.text(entregablesLines, mL + 2, ly)
    ly += entregablesLines.length * 4.5 + 7
  }

  doc.setFont("helvetica", "bold")
  doc.setFontSize(8)
  doc.setTextColor(29, 29, 31)
  doc.text("NO INCLUYE:", mL, ly)
  ly += 5.5
  doc.setFont("helvetica", "normal")
  doc.setFontSize(8)
  doc.setTextColor(72, 72, 74)
  doc.text("· IVA", mL + 2, ly)

  ly += 10
  doc.setFont("helvetica", "bold")
  doc.setFontSize(8)
  doc.setTextColor(29, 29, 31)
  doc.text("TÉRMINOS:", mL, ly)
  ly += 5.5
  doc.setFont("helvetica", "normal")
  doc.setFontSize(7.5)
  doc.setTextColor(72, 72, 74)
  doc.text("Esta cotización no contempla IVA.", mL + 2, ly)
  ly += 5
  doc.text("Vigencia: 15 días a partir de su expedición.", mL + 2, ly)

  // ── Pie ──────────────────────────────────────────────────────────────────────
  const footerY = pageH - 22
  const centro = pageW / 2
  doc.setDrawColor(229, 229, 234)
  doc.setLineWidth(0.3)
  doc.line(mL, footerY, pageW - mR, footerY)
  doc.setFont("helvetica", "bold")
  doc.setFontSize(9.5)
  doc.setTextColor(29, 29, 31)
  doc.text("retrocasaproductora.com", centro, footerY + 6.5, { align: "center" })
  doc.setFont("helvetica", "normal")
  doc.setFontSize(8)
  doc.setTextColor(110, 110, 115)
  doc.text("55 5277 6158      Vimeo: Retro Casa Productora      Instagram: @retrocasaproductora", centro, footerY + 11.3, { align: "center" })
  doc.text("Benjamín Franklin 233, Hipódromo Condesa, México CDMX.", centro, footerY + 15.8, { align: "center" })
}

// ─── exportación principal ────────────────────────────────────────────────────

export async function exportQuotePdf(data: QuotePDFData): Promise<void> {
  const { jsPDF } = await import("jspdf")
  const autoTable = (await import("jspdf-autotable")).default

  const doc = new jsPDF({ format: "letter", unit: "mm" })
  const pageW = 215.9
  const pageH = 279.4
  const mL = 15
  const mR = 15
  const contentW = pageW - mL - mR

  // ── Página 1: Carátula ───────────────────────────────────────────────────────
  await drawCoverPage(doc, data)

  // ── Página 2+: Detalle por rubro ─────────────────────────────────────────────
  doc.addPage()

  const STATUS_LABEL: Record<string, string> = {
    draft: "Borrador",
    sent: "Enviada",
    approved: "Aprobada",
  }
  const STATUS_COLOR: Record<string, [number, number, number]> = {
    draft: [72, 72, 74],
    sent: [14, 165, 233],
    approved: [22, 163, 74],
  }

  // ── Encabezado del detalle (limpio, sin texto encima) ─────────────────
  const detailHeaderH = 30
  await dibujarEncabezado(doc, mL, detailHeaderH)

  let y = detailHeaderH + 7

  // ── Rubros ───────────────────────────────────────────────────────────────────
  for (const rubro of data.rubros) {
    // Solo ítems con importe > 0
    const visible = rubro.items.filter(
      (item) => rawAmt(item.qty, item.days, item.cost) > 0
    )
    if (visible.length === 0) continue

    const minSpace = 8 + 6 + visible.length * 6
    if (y + minSpace > pageH - mR - 50) {
      doc.addPage()
      y = mL
    }

    // Cabecera del rubro
    const [r, g, b] = hexToRgb(colorRubro(rubro.label, rubro.hexColor))
    doc.setFillColor(...lightBg(r, g, b))
    doc.roundedRect(mL, y, contentW, 7.5, 1.6, 1.6, "F")
    doc.setFillColor(r, g, b)
    doc.circle(mL + 3.2, y + 3.75, 1.15, "F")

    const rubroClientTotal = visible.reduce(
      (sum, item) =>
        sum +
        (parseFloat(item.qty) || 0) *
          (parseFloat(item.days) || 0) *
          clientUnitPrice(item),
      0
    )

    doc.setFont("helvetica", "bold")
    doc.setFontSize(8.5)
    doc.setTextColor(29, 29, 31)
    doc.text(`${rubro.num}. ${rubro.label}`, mL + 6.5, y + 5)
    doc.text(fmt(rubroClientTotal), pageW - mR - 2.5, y + 5, { align: "right" })

    y += 9

    // Filas — precios para el cliente (markup oculto incluido)
    const rows = visible.map((item) => {
      const unitP = clientUnitPrice(item)
      const lineTotal =
        (parseFloat(item.qty) || 0) * (parseFloat(item.days) || 0) * unitP
      return [item.label, item.qty, item.days, fmt(unitP), fmt(lineTotal)]
    })

    autoTable(doc, {
      startY: y,
      margin: { left: mL, right: mR },
      head: [["Concepto", ...["Cantidad", "Días", "Costo unitario", "Costo total"].map((content) => ({ content, styles: { halign: "right" as const } }))]],
      body: rows,
      styles: {
        fontSize: 7.8,
        cellPadding: { top: 1.8, bottom: 1.8, left: 2.5, right: 2.5 },
        lineColor: [229, 229, 234],
        lineWidth: 0.2,
        textColor: [29, 29, 31],
      },
      headStyles: {
        fillColor: [245, 245, 247],
        textColor: [72, 72, 74],
        fontStyle: "bold",
        fontSize: 7.5,
      },
      columnStyles: {
        0: { cellWidth: "auto" },
        1: { cellWidth: 18, halign: "right" },
        2: { cellWidth: 14, halign: "right" },
        3: { cellWidth: 38, halign: "right" },
        4: { cellWidth: 38, halign: "right", fontStyle: "bold" },
      },
      alternateRowStyles: { fillColor: [250, 250, 252] },
    })

    y = (doc as any).lastAutoTable.finalY + 7
  }

  // ── Resumen financiero ────────────────────────────────────────────────────────
  if (y + 55 > pageH - mR) {
    doc.addPage()
    y = mL
  }

  doc.setDrawColor(110, 110, 115)
  doc.setLineWidth(0.4)
  doc.line(mL, y, pageW - mR, y)
  y += 7

  const subtotal = data.globalFinancials.venta
  const markupAmt = subtotal * ((data.visibleMarkupPct || 0) / 100)
  const financiamientoAmt = subtotal * ((data.visibleFinanciamientoPct || 0) / 100)
  const totalBeforeIva = subtotal + markupAmt + financiamientoAmt

  const summaryBody: (string | number)[][] = [
    ["Subtotal", fmt(subtotal)],
    ...(data.visibleMarkupPct > 0
      ? [[`Markup (${data.visibleMarkupPct}%)`, fmt(markupAmt)]]
      : []),
    ...((data.visibleFinanciamientoPct || 0) > 0
      ? [[`Financiamiento (${data.visibleFinanciamientoPct}%)`, fmt(financiamientoAmt)]]
      : []),
    ["Total antes de IVA", fmt(totalBeforeIva)],
  ]

  autoTable(doc, {
    startY: y,
    margin: { left: mL, right: mR },
    body: summaryBody,
    styles: {
      fontSize: 9,
      cellPadding: { top: 2.8, bottom: 2.8, left: 4, right: 4 },
      lineColor: [229, 229, 234],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { cellWidth: 120, textColor: [72, 72, 74] },
      1: {
        cellWidth: "auto",
        halign: "right",
        fontStyle: "bold",
        textColor: [29, 29, 31],
      },
    },
    alternateRowStyles: { fillColor: [250, 250, 252] },
    didParseCell: (hookData: any) => {
      if (
        hookData.section === "body" &&
        hookData.row.index === summaryBody.length - 1
      ) {
        hookData.cell.styles.fontSize = 10.5
        hookData.cell.styles.textColor = [0, 88, 176]
        hookData.cell.styles.fillColor = [230, 240, 252]
      }
    },
  })

  // ── Firma ────────────────────────────────────────────────────────────────────
  let finalY = (doc as any).lastAutoTable.finalY

  // Firma, "No incluye" y términos miden 59 mm y van siempre juntos
  if (finalY + 59 > pageH - mR) {
    doc.addPage()
    finalY = mL
  }

  finalY += 18

  doc.setFont("helvetica", "bold")
  doc.setFontSize(11)
  doc.setTextColor(29, 29, 31)
  doc.text("Miguel Matus", mL, finalY)

  finalY += 5.5
  doc.setFont("helvetica", "normal")
  doc.setFontSize(9)
  doc.setTextColor(72, 72, 74)
  doc.text("Director General", mL, finalY)

  // ── No incluye / Términos ─────────────────────────────────────────────────────
  finalY += 14

  doc.setFont("helvetica", "bold")
  doc.setFontSize(8)
  doc.setTextColor(29, 29, 31)
  doc.text("No incluye:", mL, finalY)
  finalY += 4.5
  doc.setFont("helvetica", "normal")
  doc.setTextColor(72, 72, 74)
  doc.text("· IVA", mL + 2, finalY)

  finalY += 8
  doc.setFont("helvetica", "bold")
  doc.setFontSize(8)
  doc.setTextColor(29, 29, 31)
  doc.text("Términos:", mL, finalY)
  finalY += 4.5
  doc.setFont("helvetica", "normal")
  doc.setTextColor(72, 72, 74)
  doc.text("Esta cotización no contempla IVA.", mL + 2, finalY)
  finalY += 4.5
  doc.text("Vigencia de la cotización: 15 días a partir de su expedición.", mL + 2, finalY)

  // ── Guardar ──────────────────────────────────────────────────────────────────
  const safeName = (data.quoteName || "cotizacion")
    .replace(/[^a-z0-9áéíóúñ\s_-]/gi, "")
    .replace(/\s+/g, "_")
  doc.save(`${safeName}.pdf`)
}
