/* Datos del formulario de Contacto que comparten la página y la ruta que manda
   el correo. */

export type Kind = "proyecto" | "equipo"

// A quién le llega cada tipo de mensaje
export const DESTINO: Record<Kind, string> = {
  proyecto: "paulina@retrocasaproductora.com",
  equipo: "adriana@retrocasaproductora.com",
}

export const LIMITES = { nombre: 120, responder: 200, reel: 500, mensaje: 3000 }

export function replyKind(v: string): "Correo" | "Teléfono" | null {
  const t = v.trim()
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t)) return "Correo"
  // Con extensión, "WhatsApp" o dos números también cuenta
  if (!t.includes("@") && t.replace(/\D/g, "").length >= 10) return "Teléfono"
  return null
}
