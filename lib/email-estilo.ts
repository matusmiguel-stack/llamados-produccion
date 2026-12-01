// Estilo de los correos de la app: claro, letra del sistema y los mismos colores
// por tipo de evento que el calendario. Todo va en tablas y estilos en línea
// porque es lo único que respetan Gmail, Outlook y Mail.

export const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://app.retrocasaproductora.com"

export const TIPO_COLOR = {
  llamado: "#0071E3",
  junta: "#0B8A80",
  ensayo: "#FF9500",
  post: "#FF2D55",
  diseno: "#32ADE6",
  vacaciones: "#34C759",
  cumple: "#FF2D55",
  aniversario: "#F5B800",
} as const

export const TINTA = "#1D1D1F"
export const GRIS = "#6E6E73"
export const GRIS_CLARO = "#86868B"
export const LINEA = "#E5E5EA"
export const GRUPO = "#F5F5F7"
export const AZUL = "#0071E3"
export const VERDE = "#248A3D"
export const ROJO = "#D70015"
export const AMBAR = "#B25000"
export const FONDO_VERDE = "#E6F6EA"
export const FONDO_ROJO = "#FFEBEA"
export const FONDO_AMBAR = "#FFF4E0"
export const FONDO_AZUL = "#E6F0FC"

export const LETRA = "-apple-system,BlinkMacSystemFont,'SF Pro Text','Helvetica Neue','Segoe UI',Arial,sans-serif"

export function esc(t: unknown): string {
  return String(t ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}

/** Texto libre con saltos de línea. */
export const escLineas = (t: unknown) => esc(t).replace(/\r?\n/g, "<br>")

export function boton(href: string, texto: string): string {
  return `<a href="${esc(href)}" style="display:inline-block;padding:11px 24px;background:${AZUL};color:#FFFFFF;text-decoration:none;border-radius:999px;font-size:15px;font-weight:600;">${texto}</a>`
}

export function pastilla(texto: string, color: string, fondo: string): string {
  return `<span style="display:inline-block;padding:3px 11px;border-radius:999px;background:${fondo};color:${color};font-size:12px;font-weight:600;">${texto}</span>`
}

// ── Avisos: proyecto aprobado, pagos, facturas y vacaciones ───────────────────

/** Encabezado centrado: título, estado en pastilla y una línea de apoyo. */
export function encabezado(p: { titulo: string; estado?: string; apoyo?: string }): string {
  return `
      <h1 style="margin:0;color:${TINTA};font-size:26px;font-weight:700;letter-spacing:-0.4px;line-height:1.2;">${p.titulo}</h1>
      ${p.apoyo ? `<p style="margin:5px 0 0;color:${GRIS};font-size:15px;line-height:1.45;">${p.apoyo}</p>` : ""}
      ${p.estado ? `<p style="margin:10px 0 0;">${p.estado}</p>` : ""}`
}

export function parrafo(html: string, arriba = 12): string {
  return `<p style="margin:${arriba}px 0 0;color:${TINTA};font-size:15px;line-height:1.55;">${html}</p>`
}

/** El dato principal del aviso (un monto, una fecha), grande y centrado. */
export function destacado(p: { valor: string; etiqueta: string; color?: string; nota?: string; arriba?: number }): string {
  return `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:${p.arriba ?? 18}px;background:${GRUPO};border-radius:14px;border-collapse:separate;">
        <tr>
          <td style="padding:18px 16px;text-align:center;">
            <p style="margin:0;color:${GRIS};font-size:13px;">${p.etiqueta}</p>
            <p style="margin:4px 0 0;color:${p.color || TINTA};font-size:28px;font-weight:700;letter-spacing:-0.5px;line-height:1.2;">${p.valor}</p>
            ${p.nota ? `<p style="margin:5px 0 0;color:${GRIS};font-size:14px;line-height:1.45;">${p.nota}</p>` : ""}
          </td>
        </tr>
      </table>`
}

export type Fila = { etiqueta: string; valor: string; alta?: boolean; fuerte?: boolean }

/** Lista agrupada. Las filas "altas" llevan el valor debajo de la etiqueta. */
export function grupo(filas: (Fila | null)[], titulo = ""): string {
  const lista = filas.filter((f): f is Fila => !!f)
  const borde = (i: number) => (i === lista.length - 1 ? "" : `border-bottom:1px solid ${LINEA};`)
  return `
      ${titulo ? `<p style="margin:24px 2px 8px;color:${TINTA};font-size:17px;font-weight:700;">${titulo}</p>` : ""}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${titulo ? "" : "margin-top:12px;"}background:${GRUPO};border-radius:14px;border-collapse:separate;">
        ${lista.map((f, i) => f.alta
          ? `<tr><td colspan="2" style="padding:13px 16px;${borde(i)}">
              <p style="margin:0;color:${GRIS};font-size:13px;">${f.etiqueta}</p>
              <p style="margin:2px 0 0;color:${TINTA};font-size:${f.fuerte ? 18 : 15}px;font-weight:${f.fuerte ? 700 : 400};line-height:1.5;">${f.valor}</p>
            </td></tr>`
          : `<tr>
              <td valign="top" style="padding:13px 8px 13px 16px;color:${GRIS};font-size:15px;line-height:1.45;white-space:nowrap;${borde(i)}">${f.etiqueta}</td>
              <td valign="top" style="padding:13px 16px 13px 8px;color:${TINTA};font-size:15px;font-weight:${f.fuerte ? 600 : 500};line-height:1.45;text-align:right;${borde(i)}">${f.valor}</td>
            </tr>`).join("")}
      </table>`
}

/** Caja de color para un motivo o una advertencia. */
export function nota(html: string, color: string, fondo: string, arriba = 12): string {
  return `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:${arriba}px;background:${fondo};border-radius:14px;border-collapse:separate;">
        <tr><td style="padding:14px 16px;color:${color};font-size:15px;line-height:1.55;">${html}</td></tr>
      </table>`
}

export const botonCentrado = (href: string, texto: string) =>
  `<p style="margin:22px 0 0;text-align:center;">${boton(href, texto)}</p>`

export const PIE = "Retro Casa Productora"

const MAIL_FINANZAS = "finanzas@retrocasaproductora.com"
export const ligaFinanzas = `<a href="mailto:${MAIL_FINANZAS}" style="color:${AZUL};text-decoration:none;">${MAIL_FINANZAS}</a>`
export const PIE_DUDAS = `Si tienes alguna duda, escribe a ${ligaFinanzas}<br>o al productor del proyecto.<br>Retro Casa Productora`

/** Hoja completa: logo arriba, encabezado, contenido y pie. */
export function correo(p: { titulo: string; encabezado: string; cuerpo: string; pie: string }): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="format-detection" content="telephone=no,date=no,address=no">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(p.titulo)}</title>
</head>
<body style="margin:0;padding:0;background:${GRUPO};font-family:${LETRA};color:${TINTA};-webkit-text-size-adjust:100%;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${GRUPO};padding:28px 12px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1px solid ${LINEA};border-radius:18px;max-width:560px;width:100%;">
        <tr>
          <td style="padding:28px 28px 0;text-align:center;">
            <img src="${APP_URL}/logo-retro-correo.png" alt="Retro" width="84" style="display:block;margin:0 auto;width:84px;height:auto;border:0;">
          </td>
        </tr>
        <tr><td style="padding:14px 28px 0;text-align:center;">${p.encabezado}</td></tr>
        <tr><td style="padding:22px 24px 28px;">${p.cuerpo}</td></tr>
        <tr>
          <td style="padding:16px 28px;border-top:1px solid ${LINEA};text-align:center;">
            <p style="margin:0;color:${GRIS_CLARO};font-size:12px;line-height:1.5;">${p.pie}</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}
