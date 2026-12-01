// Estilo de los PDFs de la app (cotización, hoja de llamado, plan de rodaje y
// reporte de egresos): encabezado negro con los logos, hoja blanca, grises
// neutros y un solo acento azul.

export const PDF = {
  negro: "#111111", // el mismo fondo de /public/pdf-logo-*.jpg
  sobreNegro: "#FFFFFF",
  sobreNegroGris: "#A1A1A6",
  tinta: "#1D1D1F",
  gris: "#6E6E73",
  grisClaro: "#A1A1A6",
  linea: "#E5E5EA",
  grupo: "#F5F5F7",
  fila: "#FFFFFF",
  filaAlt: "#FAFAFC",
  azul: "#0071E3",
  azulTexto: "#0058B0",
  azulClaro: "#E6F0FC",
  azulSobreAzul: "#CFE4FA",
  verde: "#248A3D",
  ambar: "#B25000",
} as const

/** Un color por rubro de la cotización, sin morados. */
export const RUBRO_COLOR: Record<string, string> = {
  "Preproducción": "#0071E3",
  "Personal Técnico": "#0B8A80",
  "Gastos de Producción": "#32ADE6",
  "Utilería y Vestuario": "#34C759",
  "Foro y Escenografía": "#F5B800",
  "Renta de Equipo": "#FF9500",
  "Talento": "#FF2D55",
  "Edición y Audio": "#8E8E93",
  "Postproducción": "#3A3A3C",
}

// ── Encabezado ──────────────────────────────────────────────────────
type DocPdf = {
  setFillColor: (r: number, g: number, b: number) => unknown
  rect: (x: number, y: number, w: number, h: number, estilo: string) => unknown
  addImage: (datos: string, formato: string, x: number, y: number, w: number, h: number) => unknown
  internal: { pageSize: { getWidth: () => number } }
}

// Proporción alto/ancho de /public/pdf-logo-*.jpg
const RETRO = { ancho: 30, razon: 0.4350 }
const TODO = { ancho: 41, razon: 0.2976 }

async function imagen(url: string): Promise<string | null> {
  try {
    const resp = await fetch(url)
    if (!resp.ok) return null
    const blob = await resp.blob()
    return await new Promise((resolve) => {
      const lector = new FileReader()
      lector.onload = () => resolve(lector.result as string)
      lector.onerror = () => resolve(null)
      lector.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

/**
 * Franja negra a todo lo ancho con Retro a la izquierda y #TODOesPOSIBLE a la
 * derecha, al ras del margen. El título lo escribe cada PDF encima, en blanco.
 */
export async function dibujarEncabezado(doc: DocPdf, margen: number, alto: number): Promise<void> {
  const [retro, todo] = await Promise.all([imagen("/pdf-logo-retro.jpg"), imagen("/pdf-logo-todo.jpg")])
  const ancho = doc.internal.pageSize.getWidth()
  doc.setFillColor(17, 17, 17)
  doc.rect(0, 0, ancho, alto, "F")
  if (retro) {
    const h = RETRO.ancho * RETRO.razon
    doc.addImage(retro, "JPEG", margen, alto / 2 - h / 2, RETRO.ancho, h)
  }
  if (todo) {
    const h = TODO.ancho * TODO.razon
    doc.addImage(todo, "JPEG", ancho - margen - TODO.ancho, alto / 2 - h / 2, TODO.ancho, h)
  }
}
