// PDF del plan de rodaje: el plan de trabajo (completo, de un día o de una
// unidad) y el reporte de tomas buenas (en orden de piezas o de rodaje). Los
// dos reciben uno o varios planes ya vistos desde su unidad (ver proyectar):
// con varias unidades, cada día (o cada pieza) sale repartido por unidad.
//
// Mismo lenguaje visual que la hoja de llamado (lib/exportHojaPdf.ts): logos de Retro
// a los lados y el título al centro, tira azul, cajas de datos,
// barras de sección azul claro, tablas con encabezado gris y pie interno.
// Corre en el navegador; jsPDF se carga solo cuando se pide un PDF.

import type { jsPDF as JsPDF } from "jspdf"
import { dibujarEncabezado, PDF } from "../pdf-estilo"
import type { DatosPlan } from "./datos"
import { horaDeEscena } from "./hora"
import { bloquesDia, comparadorGuion, diasVista, secuenciaDia, slugEscena, type DiaVista } from "./orden"
import { ETIQUETAS, nombrePieza, palabras, type RodajeEscena, type RodajeGuion, type RodajeToma } from "./tipos"

// ── Hoja y colores (los mismos de la hoja de llamado) ─────────────────────────
const PAGE_W = 215.9
const PAGE_H = 279.4
const MARGIN = 10
const W = PAGE_W - MARGIN * 2
const X = MARGIN
const FONDO = PAGE_H - MARGIN - 8 // límite inferior del contenido (deja el pie)

const C_AZUL = PDF.azul
const C_AZUL_CLARO = PDF.azulClaro
const C_AZUL_TEXTO = PDF.azulTexto
const C_TEXTO = PDF.tinta
const C_GRIS = PDF.gris
const C_GRIS_CLARO = PDF.grisClaro
const C_FILA = PDF.fila
const C_FILA_ALT = PDF.filaAlt
const C_CAJA = PDF.grupo
const C_BORDE = PDF.linea
const C_VERDE = PDF.verde
const C_AMBAR = PDF.ambar

export type AlcancePlan =
  | { tipo: "todo" }
  | { tipo: "dia"; diaId: string | null }

export type OrdenTomas = "guion" | "rodaje"

/** Las fuentes estándar del PDF solo traen el alfabeto latino: lo demás se cambia o se quita. */
export function textoPdf(t: unknown): string {
  return String(t ?? "")
    .replace(/[✓✔]/g, "OK")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/ /g, " ")
    .replace(/[^\u0000-ÿ—–…€]/g, "")
}

function rgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "")
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

function hoy(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]
function fechaCorta(d = new Date()): string {
  return `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}`
}

function paraArchivo(nombre: string): string {
  return (nombre || "proyecto").replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, " ").trim().slice(0, 80)
}

function plural(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`
}

/** Atajos de dibujo sobre un documento. */
function pincel(doc: JsPDF) {
  const p = {
    fondo: (hex: string) => doc.setFillColor(...rgb(hex)),
    color: (hex: string) => doc.setTextColor(...rgb(hex)),
    trazo: (hex: string) => doc.setDrawColor(...rgb(hex)),
    fuente: (peso: "normal" | "bold", tam: number) => {
      doc.setFont("helvetica", peso)
      doc.setFontSize(tam)
    },
    partir: (t: string, ancho: number): string[] => {
      const s = textoPdf(t)
      return s ? (doc.splitTextToSize(s, ancho) as string[]) : []
    },
    /** Recorta con "…" lo que no quepa en un renglón. */
    ajustar: (t: string, ancho: number): string => {
      let s = textoPdf(t)
      if (doc.getTextWidth(s) <= ancho) return s
      while (s.length > 1 && doc.getTextWidth(s + "…") > ancho) s = s.slice(0, -1)
      return s.trimEnd() + "…"
    },
  }
  return p
}
type Pincel = ReturnType<typeof pincel>

/** Franja negra con los logos a los lados y el título al centro. Devuelve dónde sigue el contenido. */
async function encabezado(doc: JsPDF, p: Pincel, titulo: string, subtitulo: string): Promise<number> {
  const alto = 30
  await dibujarEncabezado(doc, MARGIN, alto)
  const centro = PAGE_W / 2
  p.color(PDF.sobreNegro); p.fuente("bold", 20)
  doc.text(textoPdf(titulo), centro, alto / 2 + 1, { align: "center" })
  p.color(PDF.sobreNegroGris); p.fuente("normal", 8)
  doc.text(p.ajustar(subtitulo.toUpperCase(), 108), centro, alto / 2 + 7, { align: "center" })
  return alto + 4
}

/** Tira azul: fecha a la izquierda, nombre del proyecto al centro. */
function tira(doc: JsPDF, p: Pincel, y: number, izquierda: string, centro: string): number {
  p.fondo(C_AZUL)
  doc.roundedRect(X, y, W, 8, 1.6, 1.6, "F")
  p.color(PDF.azulSobreAzul); p.fuente("bold", 10)
  doc.text(textoPdf(izquierda), X + 3, y + 5.4)
  const anchoIzq = doc.getTextWidth(textoPdf(izquierda)) + 6
  p.color("#ffffff"); p.fuente("bold", 11)
  doc.text(p.ajustar(centro, W - anchoIzq * 2), X + W / 2, y + 5.5, { align: "center" })
  return y + 10
}

function caja(doc: JsPDF, p: Pincel, x: number, y: number, w: number, etiqueta: string, valor: string, h = 9) {
  p.fondo(C_CAJA); p.trazo(C_BORDE)
  doc.setLineWidth(0.1)
  doc.rect(x, y, w, h, "FD")
  p.color(C_GRIS); p.fuente("bold", 7)
  doc.text(textoPdf(etiqueta.toUpperCase()), x + 1.5, y + 3)
  p.color(C_TEXTO); p.fuente("normal", 9.5)
  doc.text(p.ajustar(valor || "—", w - 3), x + 1.5, y + 6.5)
}

function cajas(doc: JsPDF, p: Pincel, y: number, datos: [string, string][]): number {
  const w = W / datos.length
  datos.forEach(([etiqueta, valor], i) => caja(doc, p, X + i * w, y, w, etiqueta, valor))
  return y + 9
}

/** Caja de etiqueta + texto que crece con el texto (nota del día, pendientes). */
function cajaTexto(doc: JsPDF, p: Pincel, y: number, etiqueta: string, texto: string, colorEtiqueta: string = C_GRIS): number {
  p.fuente("normal", 9)
  const lineas = p.partir(texto, W - 3)
  const h = 5.2 + Math.max(1, lineas.length) * 3.6 + 1.3
  p.fondo(C_FILA_ALT); p.trazo(C_BORDE)
  doc.setLineWidth(0.1)
  doc.rect(X, y, W, h, "FD")
  p.color(colorEtiqueta); p.fuente("bold", 7)
  doc.text(textoPdf(etiqueta.toUpperCase()), X + 1.5, y + 3.2)
  p.color(C_TEXTO); p.fuente("normal", 9)
  doc.text(lineas, X + 1.5, y + 7.2)
  return y + h
}

function barraSeccion(doc: JsPDF, p: Pincel, y: number, titulo: string, derecha = ""): number {
  const h = 5.5
  p.fondo(C_AZUL_CLARO)
  doc.roundedRect(X, y, W, h, 1.2, 1.2, "F")
  p.fuente("normal", 8)
  const d = textoPdf(derecha)
  const anchoDer = d ? doc.getTextWidth(d) + 6 : 0
  if (d) {
    p.color(C_AZUL_TEXTO)
    doc.text(d, X + W - 2, y + 3.8, { align: "right" })
  }
  p.color(C_AZUL_TEXTO); p.fuente("bold", 9.5)
  doc.text(p.ajustar(titulo.toUpperCase(), W - anchoDer - 4), X + 2, y + 3.8)
  return y + h
}

type Columna = { titulo: string; w: number; centro?: boolean }

function cabezaTabla(doc: JsPDF, p: Pincel, y: number, cols: Columna[]): number {
  const h = 6
  let cx = X
  p.fondo(C_CAJA)
  doc.rect(X, y, W, h, "F")
  p.color(C_GRIS); p.fuente("bold", 8)
  for (const c of cols) {
    doc.text(textoPdf(c.titulo), c.centro ? cx + c.w / 2 : cx + 1.5, y + 4, { align: c.centro ? "center" : "left" })
    cx += c.w
  }
  return y + h
}

/** Renglón que cruza toda la tabla: la pieza (gris) o un separador (oscuro). */
function renglonAncho(
  doc: JsPDF, p: Pincel, y: number,
  opciones: { texto: string; derecha?: string; fondo: string; color: string; centrado?: boolean }
): number {
  const h = 5.5
  p.fondo(opciones.fondo); p.trazo(C_BORDE)
  doc.setLineWidth(0.1)
  doc.rect(X, y, W, h, "FD")
  p.fuente("bold", 8); p.color(opciones.color)
  const der = textoPdf(opciones.derecha || "")
  const anchoDer = der ? doc.getTextWidth(der) + 6 : 0
  if (der) doc.text(der, X + W - 2, y + 3.8, { align: "right" })
  if (opciones.centrado) {
    doc.text(p.ajustar(opciones.texto.toUpperCase(), W - 10), X + W / 2, y + 3.8, { align: "center", charSpace: 0.3 })
  } else {
    doc.text(p.ajustar(opciones.texto.toUpperCase(), W - anchoDer - 4), X + 2, y + 3.8)
  }
  return y + h
}

/** Pie de la hoja de llamado: línea, leyenda interna y número de página. */
function pie(doc: JsPDF, p: Pincel, documento: string) {
  const total = doc.getNumberOfPages()
  for (let n = 1; n <= total; n++) {
    doc.setPage(n)
    const y = PAGE_H - MARGIN - 4
    p.trazo(C_BORDE)
    doc.setLineWidth(0.3)
    doc.line(X, y, X + W, y)
    p.color(C_GRIS_CLARO); p.fuente("normal", 7.5)
    doc.text(p.ajustar(`RETRO CASA PRODUCTORA — ${documento}`, W - 26), X, y + 3)
    doc.text(`Pág. ${n} / ${total}`, X + W, y + 3, { align: "right" })
  }
}

type Contexto = {
  varias: boolean
  porGuion: Map<string, RodajeGuion>
  numero: (e: RodajeEscena) => string
  pieza: (g: RodajeGuion | undefined) => string
  /** Nombre de la unidad, o "" si el plan solo tiene una (no hace falta decirlo) */
  unidad: string
  /** "filmada" para video, "hecha" para foto */
  p: ReturnType<typeof palabras>
}

const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

function contexto(datos: DatosPlan): Contexto {
  const etq = ETIQUETAS[datos.plan.etiqueta] || ETIQUETAS.guion
  const varias = datos.guiones.length > 1
  const porGuion = new Map(datos.guiones.map((g) => [g.id, g]))
  return {
    varias,
    porGuion,
    numero: (e) => {
      const g = porGuion.get(e.guion_id)
      // Las claves que ya se identifican solas ("A01") no llevan la pieza delante.
      return varias && g && /^\d/.test(e.numero) ? `${g.numero}.${e.numero}` : e.numero
    },
    pieza: (g) => (g ? `${nombrePieza(etq, g)}${g.titulo ? " · " + g.titulo : ""}` : etq.uno),
    unidad: datos.unidades.length > 1 ? datos.unidad.nombre : "",
    p: palabras(datos.unidad.tipo),
  }
}

// ── Plan de trabajo ───────────────────────────────────────────────────────────

/** Qué parte del plan: todo (todas las unidades que se pasen) o un día. */
export type AlcancePlanPDF = AlcancePlan

function nombreUnidades(planes: DatosPlan[]): string {
  const total = planes[0]?.unidades.length || 1
  if (total <= 1) return ""
  return planes.length === 1 ? planes[0].unidad.nombre : planes.length === total ? "Todas las unidades" : planes.map((d) => d.unidad.nombre).join(", ")
}

export function nombrePlanPDF(planes: DatosPlan[], proyecto: string, alcance: AlcancePlan): string {
  let parte = "Plan completo"
  if (alcance.tipo === "dia") {
    const d = diasVista(planes[0]?.dias || []).find((x) => x.id === alcance.diaId)
    parte = d && d.id ? `Día ${d.n}` : "Sin día asignado"
  }
  const total = planes[0]?.unidades.length || 1
  const unidad = total > 1 && planes.length === 1 ? `${paraArchivo(planes[0].unidad.nombre)} - ` : ""
  return `Plan de trabajo - ${paraArchivo(proyecto)} - ${unidad}${parte} - ${hoy()}.pdf`
}

export async function generarPlanPDF(planes: DatosPlan[], proyecto: string, alcance: AlcancePlan): Promise<JsPDF> {
  const { jsPDF } = await import("jspdf")
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "letter" })
  const p = pincel(doc)
  const base = planes[0]
  const variasUnidades = (base?.unidades.length || 1) > 1
  const queUnidad = nombreUnidades(planes)
  // Con una sola unidad, las palabras son las suyas ("hechas" en foto); con varias, las de video.
  const pal = palabras(planes.length === 1 ? base?.unidad.tipo : "video")

  const todos = diasVista(base?.dias || [])
  const tiene = (d: DiaVista) => planes.some((u) => u.escenas.some((e) => (e.dia_id || null) === d.id))
  const dias: DiaVista[] = alcance.tipo === "dia" ? todos.filter((d) => d.id === alcance.diaId) : todos.filter(tiene)
  const enAlcance = planes.flatMap((u) => u.escenas.filter((e) => dias.some((d) => d.id === (e.dia_id || null))))
  const filmadas = enAlcance.filter((e) => e.filmada).length
  const diasDeRodaje = dias.filter((d) => d.id).length

  const queEs = [queUnidad, alcance.tipo === "dia" ? dias[0]?.titulo || "Día" : "plan completo"].filter(Boolean).join(" · ")

  // Encabezado, tira y cajas de datos
  let y = await encabezado(doc, p, "PLAN DE TRABAJO", queEs)
  y = tira(doc, p, y, fechaCorta(), proyecto)
  y = cajas(doc, p, y, [
    ["Escenas", String(enAlcance.length)],
    [mayuscula(pal.hechas), String(filmadas)],
    [pal.pendientes, String(enAlcance.length - filmadas)],
    ["Días de rodaje", String(diasDeRodaje)],
    [planes.length > 1 ? "Unidades" : "Unidad", planes.length > 1 ? String(planes.length) : base?.unidad.nombre || ""],
  ])
  y += 3

  if (!enAlcance.length) {
    p.color(C_GRIS); p.fuente("normal", 10)
    doc.text("No hay escenas que mostrar con esta selección.", X, y + 6)
  }

  dias.forEach((d) => {
    for (const datos of planes) {
      const escenas = datos.escenas
      const delDia = escenas.filter((e) => (e.dia_id || null) === d.id)
      if (!delDia.length) continue
      const ctx = contexto(datos)
      const COLS: Columna[] = [
        { titulo: "ESC.", w: 17 },
        { titulo: "LOCACIÓN / ACCIÓN", w: W - 17 - 48 - 17 },
        { titulo: "PERSONAJES", w: 48 },
        { titulo: ctx.p.hecha.toUpperCase(), w: 17, centro: true },
      ]
      const titulo = d.titulo + (variasUnidades ? ` · ${datos.unidad.nombre}` : "")
      const conteo = `${plural(delDia.length, "escena", "escenas")} · ${plural(delDia.filter((e) => e.filmada).length, ctx.p.unaHecha, ctx.p.hechas)}`
      // La nota del día es de cada unidad (la de `d` es la de la primera).
      const nota = d.id ? datos.dias.find((x) => x.id === d.id)?.nota || "" : ""
      const abrirSeccion = (continua: boolean) => {
        y = barraSeccion(doc, p, y, titulo + (continua ? "  (continúa)" : ""), conteo)
        if (nota && !continua) y = cajaTexto(doc, p, y, variasUnidades ? `Nota del día · ${datos.unidad.nombre}` : "Nota del día", nota)
        y = cabezaTabla(doc, p, y, COLS)
      }
      // La barra nunca queda huérfana al fondo: necesita espacio para un par de renglones.
      if (y + 5.5 + 6 + 20 > FONDO) { doc.addPage(); y = MARGIN }
      abrirSeccion(false)

      const bloques = bloquesDia(secuenciaDia(d.id, escenas, datos.seps, datos.guiones))

      let fila = 0
      for (const b of bloques) {
        if (b.t === "sep") {
          if (y + 5.5 + 7 > FONDO) { doc.addPage(); y = MARGIN; abrirSeccion(true) }
          y = renglonAncho(doc, p, y, { texto: b.s.titulo, fondo: C_TEXTO, color: "#FFFFFF", centrado: true })
          continue
        }

        const g = ctx.porGuion.get(b.c.guionId)
        const renglonPieza = (continua: boolean) => {
          if (!ctx.varias) return
          y = renglonAncho(doc, p, y, {
            texto: ctx.pieza(g) + (continua ? "  (continúa)" : ""),
            fondo: C_FILA_ALT,
            color: C_TEXTO,
          })
        }
        let faltaPieza = true

        for (const e of b.c.escenas) {
          const { hora, resto } = horaDeEscena(e.descripcion)
          const juntas = e.grupo ? escenas.filter((x) => x.grupo === e.grupo && x.id !== e.id).map(ctx.numero) : []
          const texto = [resto, juntas.length ? `JUNTA CON ${juntas.join(", ")}` : ""].filter(Boolean).join("  ·  ")
          p.fuente("bold", 8.5); const tituloE = p.partir(slugEscena(e), COLS[1].w - 3)
          p.fuente("normal", 8); const desc = p.partir(texto, COLS[1].w - 3)
          p.fuente("normal", 7.5); const gente = p.partir(e.personajes.join(" · "), COLS[2].w - 3)
          const alto = Math.max(hora ? 9.5 : 6.5, 2.4 + tituloE.length * 3.5 + desc.length * 3.2 + 1, 2.6 + gente.length * 3 + 1)

          if (y + alto + (faltaPieza && ctx.varias ? 5.5 : 0) > FONDO) {
            doc.addPage(); y = MARGIN
            abrirSeccion(true)
            renglonPieza(!faltaPieza)
            faltaPieza = false
          } else if (faltaPieza) {
            renglonPieza(false)
            faltaPieza = false
          }

          p.fondo(fila % 2 === 0 ? C_FILA : C_FILA_ALT); p.trazo(C_BORDE)
          doc.setLineWidth(0.1)
          doc.rect(X, y, W, alto, "FD")
          fila++

          let cx = X
          p.fuente("bold", 10); p.color(e.filmada ? C_VERDE : C_AZUL_TEXTO)
          doc.text(p.ajustar(ctx.numero(e), COLS[0].w - 3), cx + 1.5, y + 4.4)
          if (hora) {
            p.fuente("bold", 8.5); p.color(C_TEXTO)
            doc.text(hora, cx + 1.5, y + 8.2)
          }
          cx += COLS[0].w

          p.fuente("bold", 8.5); p.color(C_TEXTO)
          doc.text(tituloE, cx + 1.5, y + 4.1, { lineHeightFactor: 1.17 })
          if (desc.length) {
            p.fuente("normal", 8); p.color(C_GRIS)
            doc.text(desc, cx + 1.5, y + 4.1 + tituloE.length * 3.5, { lineHeightFactor: 1.13 })
          }
          cx += COLS[1].w

          if (gente.length) {
            p.fuente("normal", 7.5); p.color(C_GRIS)
            doc.text(gente, cx + 1.5, y + 4.1, { lineHeightFactor: 1.13 })
          }
          cx += COLS[2].w

          // Casilla de filmado
          const lado = 3.8
          const bx = cx + COLS[3].w / 2 - lado / 2
          const by = y + Math.min(alto / 2 - lado / 2, 1.6)
          if (e.filmada) {
            p.fondo(C_VERDE); p.trazo(C_VERDE)
            doc.setLineWidth(0.3)
            doc.rect(bx, by, lado, lado, "FD")
            doc.setDrawColor(255, 255, 255); doc.setLineWidth(0.55)
            doc.line(bx + 0.85, by + 2.0, bx + 1.6, by + 2.85)
            doc.line(bx + 1.6, by + 2.85, bx + 3.0, by + 1.0)
          } else {
            p.trazo(C_GRIS_CLARO)
            doc.setLineWidth(0.3)
            doc.rect(bx, by, lado, lado, "S")
          }
          y += alto
        }
      }
      y += 4
    }
  })

  pie(doc, p, `Plan de trabajo · ${[proyecto, queUnidad].filter(Boolean).join(" · ")}`)
  return doc
}

// ── Reporte de tomas buenas ───────────────────────────────────────────────────

const TITULO_ORDEN: Record<OrdenTomas, string> = { guion: "orden de piezas", rodaje: "orden de rodaje" }

export function nombreTomasPDF(planes: DatosPlan[], proyecto: string, orden: OrdenTomas): string {
  const total = planes[0]?.unidades.length || 1
  const unidad = total > 1 && planes.length === 1 ? `${paraArchivo(planes[0].unidad.nombre)} - ` : ""
  return `Reporte de tomas - ${paraArchivo(proyecto)} - ${unidad}${orden === "rodaje" ? "Orden de rodaje" : "Orden de piezas"} - ${hoy()}.pdf`
}

/** Una escena del reporte, con la unidad desde la que se califica. */
type EntradaTomas = {
  e: RodajeEscena
  datos: DatosPlan
  ctx: Contexto
  tomas: RodajeToma[]
  donde?: { dia: DiaVista; i: number }
}

export async function generarTomasPDF(planes: DatosPlan[], proyecto: string, orden: OrdenTomas): Promise<JsPDF> {
  const { jsPDF } = await import("jspdf")
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "letter" })
  const p = pincel(doc)
  const base = planes[0]
  const variasUnidades = (base?.unidades.length || 1) > 1
  const queUnidad = nombreUnidades(planes)
  const pal = palabras(planes.length === 1 ? base?.unidad.tipo : "video")
  const dias = diasVista(base?.dias || [])
  const indiceDia = new Map(dias.map((d, i) => [d.clave, i]))
  const ordenGuion = base ? comparadorGuion(base.guiones) : () => 0

  // Cada escena de cada unidad, con sus tomas y su lugar en el rodaje de esa unidad.
  const entradas: (EntradaTomas & { u: number })[] = []
  planes.forEach((datos, u) => {
    const ctx = contexto(datos)
    const tomasDe = new Map<string, RodajeToma[]>()
    for (const t of [...datos.tomas].sort((a, b) => a.orden - b.orden)) {
      if (!(t.emplazamiento || t.buena || t.proteccion || t.notas)) continue
      const lista = tomasDe.get(t.escena_id)
      if (lista) lista.push(t)
      else tomasDe.set(t.escena_id, [t])
    }
    const lugar = new Map<string, { dia: DiaVista; i: number }>()
    const enRodaje: RodajeEscena[] = []
    for (const d of dias) {
      let i = 0
      for (const it of secuenciaDia(d.id, datos.escenas, datos.seps, datos.guiones)) {
        if (it.t !== "e") continue
        lugar.set(it.e.id, { dia: d, i: ++i })
        enRodaje.push(it.e)
      }
    }
    const lista = orden === "rodaje" ? enRodaje : [...datos.escenas].sort(comparadorGuion(datos.guiones))
    for (const e of lista) entradas.push({ e, datos, ctx, tomas: tomasDe.get(e.id) || [], donde: lugar.get(e.id), u })
  })
  // Rodaje: día por día y, dentro del día, unidad por unidad. Piezas: pieza por
  // pieza y, dentro de la pieza, unidad por unidad. (sort es estable: dentro de
  // cada grupo se queda el orden de la unidad.)
  if (planes.length > 1) {
    entradas.sort((a, b) =>
      orden === "rodaje"
        ? (indiceDia.get(a.donde?.dia.clave || "") ?? 1e9) - (indiceDia.get(b.donde?.dia.clave || "") ?? 1e9) || a.u - b.u
        : ordenGuion(a.e, b.e) || a.u - b.u
    )
  }

  const conTomas = entradas.filter((x) => x.tomas.length).length
  const nFilmadas = entradas.filter((x) => x.e.filmada).length
  const sinCalificar = entradas.filter((x) => x.e.filmada && !x.tomas.length)
  const tituloOrden = TITULO_ORDEN[orden]
  const nombreEn = (x: EntradaTomas) => x.ctx.numero(x.e) + (planes.length > 1 ? ` (${x.datos.unidad.nombre})` : "")

  // Encabezado, tira y cajas de datos
  const hechas = mayuscula(pal.hechas)
  let y = await encabezado(doc, p, "TOMAS BUENAS", [queUnidad, `Reporte · ${tituloOrden}`].filter(Boolean).join(" · "))
  y = tira(doc, p, y, fechaCorta(), proyecto)
  y = cajas(doc, p, y, [
    ["Escenas", String(entradas.length)],
    [hechas, String(nFilmadas)],
    ["Con tomas", String(conTomas)],
    [`${hechas} sin calificar`, String(sinCalificar.length)],
    ["Orden", orden === "rodaje" ? "De rodaje" : "De piezas"],
  ])
  if (sinCalificar.length) {
    y = cajaTexto(doc, p, y, `${hechas} sin calificar (${sinCalificar.length})`, sinCalificar.map(nombreEn).join(", "), C_AMBAR)
  }
  y += 3

  const COLS: Columna[] = [
    { titulo: "ESC.", w: 17 },
    { titulo: "ESCENA", w: 62 },
    { titulo: "EMPLAZAMIENTO", w: 36 },
    { titulo: "BUENA", w: 15, centro: true },
    { titulo: "PROT.", w: 15, centro: true },
    { titulo: "NOTAS", w: W - 17 - 62 - 36 - 15 - 15 },
  ]
  const xEmp = X + COLS[0].w + COLS[1].w
  const wTomas = W - COLS[0].w - COLS[1].w

  const seccionDe = (x: EntradaTomas) =>
    (orden === "rodaje" ? x.donde?.dia.clave || "" : x.e.guion_id) + "|" + x.datos.unidad.id

  const abrirSeccion = (x: EntradaTomas, continua: boolean) => {
    const { datos, ctx, e } = x
    let izq: string, der: string
    if (orden === "rodaje") {
      const d = x.donde?.dia
      const delDia = datos.escenas.filter((s) => (s.dia_id || null) === (d?.id ?? null))
      izq = d?.titulo || "Sin día asignado"
      der = `${plural(delDia.length, "escena", "escenas")} · ${plural(delDia.filter((s) => s.filmada).length, ctx.p.unaHecha, ctx.p.hechas)}`
    } else {
      const g = ctx.porGuion.get(e.guion_id)
      izq = ctx.pieza(g)
      const lugarDe = new Map(entradas.filter((z) => z.datos === datos).map((z) => [z.e.id, z.donde]))
      const ns = [...new Set(
        datos.escenas.filter((s) => s.guion_id === e.guion_id).map((s) => lugarDe.get(s.id)?.dia.n).filter((n): n is number => !!n)
      )].sort((a, b) => a - b)
      der = ns.length ? `Día ${ns.join(", ")}` : "Sin día asignado"
    }
    if (variasUnidades) izq += ` · ${datos.unidad.nombre}`
    y = barraSeccion(doc, p, y, izq + (continua ? "  (continúa)" : ""), der)
    y = cabezaTabla(doc, p, y, COLS)
  }

  let actual: string | null = null
  let fila = 0
  for (const x of entradas) {
    const { e, ctx, tomas, donde, datos } = x
    const sec = seccionDe(x)
    const g = ctx.porGuion.get(e.guion_id)

    // Lo que va en la celda de la escena
    const { hora, resto } = horaDeEscena(e.descripcion)
    p.fuente("bold", 8.5); const titulo = p.partir((hora ? `${hora} · ` : "") + slugEscena(e), COLS[1].w - 3)
    p.fuente("normal", 7.5); const desc = p.partir(resto, COLS[1].w - 3)
    const meta: string[] = []
    if (orden === "rodaje" && ctx.varias) meta.push(ctx.pieza(g))
    if (e.grupo) {
      const juntas = datos.escenas.filter((s) => s.grupo === e.grupo && s.id !== e.id).map(ctx.numero)
      if (juntas.length) meta.push(`Junta con ${juntas.join(", ")}`)
    }
    p.fuente("normal", 7); const metaL = p.partir(meta.join(" · "), COLS[1].w - 3)
    const altoEscena = 2.4 + titulo.length * 3.5 + desc.length * 3 + metaL.length * 2.9 + 1.2
    const pos = donde ? (!donde.dia.id ? "s/día" : orden === "rodaje" ? `#${donde.i}` : `D${donde.dia.n} #${donde.i}`) : ""

    // Renglones de tomas (o uno solo con el aviso si no hay)
    type Renglon = { emp: string[]; buena: string; prot: string; notas: string[]; h: number; aviso?: { texto: string; color: string } }
    const renglones: Renglon[] = tomas.length
      ? tomas.map((t, i) => {
          p.fuente("normal", 8.5); const emp = p.partir(t.emplazamiento.trim() || `Emplazamiento ${i + 1}`, COLS[2].w - 3)
          p.fuente("normal", 8); const notas = p.partir(t.notas, COLS[5].w - 3)
          return {
            emp, notas, buena: textoPdf(t.buena.trim()), prot: textoPdf(t.proteccion.trim()),
            h: Math.max(6.5, 2.6 + Math.max(emp.length * 3.5, notas.length * 3.3) + 1),
          }
        })
      : [{
          emp: [], notas: [], buena: "", prot: "", h: 6.5,
          aviso: e.filmada
            ? { texto: "Sin calificar", color: C_AMBAR }
            : { texto: datos.unidad.tipo === "foto" ? "Pendiente" : "Pendiente de filmar", color: C_GRIS_CLARO },
        }]
    const sumaTomas = renglones.reduce((a, r) => a + r.h, 0)
    if (sumaTomas < altoEscena) renglones[renglones.length - 1].h += altoEscena - sumaTomas
    const altoTotal = Math.max(sumaTomas, altoEscena)

    // Sección nueva o salto de página. La escena se mantiene junta si cabe en una hoja.
    const cabeEntera = altoTotal <= FONDO - MARGIN - 5.5 - 6
    if (sec !== actual) {
      if (actual !== null) y += 4
      if (y + 5.5 + 6 + (cabeEntera ? altoTotal : renglones[0].h) > FONDO) { doc.addPage(); y = MARGIN }
      abrirSeccion(x, false)
      actual = sec
    } else if (y + (cabeEntera ? altoTotal : renglones[0].h) > FONDO) {
      doc.addPage(); y = MARGIN
      abrirSeccion(x, true)
    }

    const fondoFila = fila % 2 === 0 ? C_FILA : C_FILA_ALT
    fila++

    // Dibuja la celda de la escena para un tramo de altura h (se repite si la escena cruza de página).
    const celdaEscena = (yy: number, h: number, continua: boolean) => {
      p.fondo(fondoFila); p.trazo(C_BORDE)
      doc.setLineWidth(0.1)
      doc.rect(X, yy, COLS[0].w + COLS[1].w, h, "FD")
      p.fuente("bold", 10); p.color(e.filmada ? C_VERDE : C_AZUL_TEXTO)
      doc.text(p.ajustar(ctx.numero(e), COLS[0].w - 3), X + 1.5, yy + 4.4)
      if (pos) {
        p.fuente("normal", 7); p.color(C_GRIS_CLARO)
        doc.text(pos, X + 1.5, yy + 7.6)
      }
      const cx = X + COLS[0].w + 1.5
      if (continua) {
        p.fuente("normal", 8); p.color(C_GRIS)
        doc.text("(continúa)", cx, yy + 4.1)
        return
      }
      p.fuente("bold", 8.5); p.color(C_TEXTO)
      doc.text(titulo, cx, yy + 4.1, { lineHeightFactor: 1.17 })
      let ty = yy + 4.1 + titulo.length * 3.5
      if (desc.length) {
        p.fuente("normal", 7.5); p.color(C_GRIS)
        doc.text(desc, cx, ty, { lineHeightFactor: 1.13 })
        ty += desc.length * 3
      }
      if (metaL.length) {
        p.fuente("normal", 7); p.color(C_GRIS_CLARO)
        doc.text(metaL, cx, ty, { lineHeightFactor: 1.15 })
      }
    }

    let inicioTramo = y
    let continua = false
    renglones.forEach((r, i) => {
      if (y + r.h > FONDO) {
        // La escena cruza de página: cierra el tramo y sigue en la siguiente.
        celdaEscena(inicioTramo, y - inicioTramo, continua)
        doc.addPage(); y = MARGIN
        abrirSeccion(x, true)
        inicioTramo = y
        continua = true
      }
      p.fondo(fondoFila); p.trazo(C_BORDE)
      doc.setLineWidth(0.1)
      doc.rect(xEmp, y, wTomas, r.h, "FD")
      if (r.aviso) {
        p.fuente("bold", 8.5); p.color(r.aviso.color)
        doc.text(r.aviso.texto, xEmp + 1.5, y + 4.2)
      } else {
        let cx = xEmp
        p.fuente("normal", 8.5); p.color(C_TEXTO)
        doc.text(r.emp, cx + 1.5, y + 4.2, { lineHeightFactor: 1.17 })
        cx += COLS[2].w
        if (r.buena) { p.fuente("bold", 10); p.color(C_VERDE) } else { p.fuente("normal", 9); p.color(C_BORDE) }
        doc.text(p.ajustar(r.buena || "—", COLS[3].w - 2), cx + COLS[3].w / 2, y + 4.4, { align: "center" })
        cx += COLS[3].w
        if (r.prot) { p.fuente("bold", 9.5); p.color(C_TEXTO) } else { p.fuente("normal", 9); p.color(C_BORDE) }
        doc.text(p.ajustar(r.prot || "—", COLS[4].w - 2), cx + COLS[4].w / 2, y + 4.4, { align: "center" })
        cx += COLS[4].w
        if (r.notas.length) {
          p.fuente("normal", 8); p.color(C_TEXTO)
          doc.text(r.notas, cx + 1.5, y + 4.2, { lineHeightFactor: 1.17 })
        }
      }
      y += r.h
      if (i === renglones.length - 1) celdaEscena(inicioTramo, y - inicioTramo, continua)
    })
  }

  if (!entradas.length) {
    p.color(C_GRIS); p.fuente("normal", 10)
    doc.text("Este plan todavía no tiene escenas.", X, y + 6)
  }

  pie(doc, p, `Reporte de tomas buenas (${tituloOrden}) · ${[proyecto, queUnidad].filter(Boolean).join(" · ")}`)
  return doc
}

/** Genera el PDF del plan de trabajo y lo descarga. */
export async function descargarPlanPDF(planes: DatosPlan[], proyecto: string, alcance: AlcancePlan): Promise<void> {
  const doc = await generarPlanPDF(planes, proyecto, alcance)
  doc.save(nombrePlanPDF(planes, proyecto, alcance))
}

/** Genera el reporte de tomas buenas y lo descarga. */
export async function descargarTomasPDF(planes: DatosPlan[], proyecto: string, orden: OrdenTomas): Promise<void> {
  const doc = await generarTomasPDF(planes, proyecto, orden)
  doc.save(nombreTomasPDF(planes, proyecto, orden))
}
