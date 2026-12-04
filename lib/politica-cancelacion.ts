// Política de cancelación que sale en la carátula de todas las cotizaciones
// (PDF y Excel). El monto de cada plazo se calcula sobre el total de la
// cotización antes de IVA.

export const POLITICA_CANCELACION: { plazo: string; pct: number }[] = [
  { plazo: "Después de la asignación del proyecto", pct: 25 },
  { plazo: "Entre 7 y 14 días naturales antes de filmar", pct: 50 },
  { plazo: "Entre 3 y 6 días naturales antes de filmar", pct: 75 },
  { plazo: "Menos de 72 horas antes de filmar", pct: 100 },
]

export function montosCancelacion(total: number) {
  return POLITICA_CANCELACION.map((p) => ({ ...p, monto: Math.round(total * p.pct) / 100 }))
}
