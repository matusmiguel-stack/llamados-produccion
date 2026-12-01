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
