// Días de descanso obligatorio en México (Ley Federal del Trabajo, art. 74).
// No cuentan como vacaciones: si alguien pide una semana con un festivo en
// medio, ese día no se le descuenta.
//
//  1 de enero · primer lunes de febrero (Constitución) · tercer lunes de marzo
//  (Benito Juárez) · 1 de mayo · 16 de septiembre · tercer lunes de noviembre
//  (Revolución) · 25 de diciembre · 1 de octubre cada seis años, cuando toma
//  posesión la presidencia (2024, 2030, …).

const pad = (n: number) => String(n).padStart(2, "0")
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`

/** El n-ésimo lunes de un mes (n = 1, 2, 3…). */
function lunes(y: number, m: number, n: number): string {
  const dow = new Date(y, m - 1, 1).getDay() // 0 = domingo
  const primero = 1 + ((8 - dow) % 7)
  return iso(y, m, primero + (n - 1) * 7)
}

export type Festivo = { fecha: string; nombre: string }

const cache = new Map<number, Festivo[]>()

/** Festivos oficiales de un año, en orden. */
export function festivosDelAnio(y: number): Festivo[] {
  const ya = cache.get(y)
  if (ya) return ya
  const lista: Festivo[] = [
    { fecha: iso(y, 1, 1), nombre: "Año Nuevo" },
    { fecha: lunes(y, 2, 1), nombre: "Día de la Constitución" },
    { fecha: lunes(y, 3, 3), nombre: "Natalicio de Benito Juárez" },
    { fecha: iso(y, 5, 1), nombre: "Día del Trabajo" },
    { fecha: iso(y, 9, 16), nombre: "Día de la Independencia" },
    ...(y >= 2024 && (y - 2024) % 6 === 0 ? [{ fecha: iso(y, 10, 1), nombre: "Transmisión del Poder Ejecutivo" }] : []),
    { fecha: lunes(y, 11, 3), nombre: "Día de la Revolución" },
    { fecha: iso(y, 12, 25), nombre: "Navidad" },
  ]
  cache.set(y, lista)
  return lista
}

/** El festivo de esa fecha (AAAA-MM-DD), o null si es día normal. */
export function festivo(fechaISO: string): Festivo | null {
  const f = fechaISO.slice(0, 10)
  return festivosDelAnio(Number(f.slice(0, 4))).find((x) => x.fecha === f) || null
}

export const esFestivo = (fechaISO: string) => festivo(fechaISO) !== null
