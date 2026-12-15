// Horario de una toma: en los planes de tomas la hora viene dentro de la
// descripción ("Toma individual en polo, 10:15, 15 min."). Se saca para
// mostrarla aparte y se quita del texto.

// 10:15 · 9:30 am · 13:05 hrs · 7:00 p.m. (con "inicio estimado", "a las"… antes)
const HORA =
  /(?:\b(?:hora(?:rio)?(?: estimad[ao])?|inicio(?: estimado)?|llamado|a las)\s*:?\s*)?\b([01]?\d|2[0-3]):([0-5]\d)\s*(a\.?\s?m\.?|p\.?\s?m\.?|hrs?\.?)?(?![\d:])/i

export type HoraEscena = {
  /** "10:15" (24 h), o null si la descripción no trae hora */
  hora: string | null
  /** La descripción sin la hora */
  resto: string
}

export function horaDeEscena(descripcion: string): HoraEscena {
  const texto = descripcion || ""
  const m = HORA.exec(texto)
  if (!m) return { hora: null, resto: texto }
  let h = parseInt(m[1], 10)
  const sufijo = (m[3] || "").toLowerCase().replace(/[\s.]/g, "")
  if (sufijo === "pm" && h < 12) h += 12
  if (sufijo === "am" && h === 12) h = 0
  const hora = `${String(h).padStart(2, "0")}:${m[2]}`
  const resto = (texto.slice(0, m.index) + texto.slice(m.index + m[0].length))
    .replace(/\s+([,.;])/g, "$1")
    .replace(/([,;])\s*([,.;])/g, "$2")
    .replace(/^\s*[,;.]\s*/, "")
    .replace(/\s{2,}/g, " ")
    .trim()
  return { hora, resto }
}
