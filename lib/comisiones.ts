// Comisiones de un proyecto (ver supabase/migrations/20261211_comisiones.sql).
// Son un gasto: suben el gasto real y bajan la utilidad, pero no tocan la
// venta ni el ingreso. La base de las que van en porcentaje es el total antes
// de comisiones: la venta de la cotización (= subtotal del ingreso, sin IVA).

export type Comision = {
  id: string
  project_id: string
  quote_id: string
  beneficiario: string
  concepto: string | null
  porcentaje: number | null
  monto: number
}

export const COMISION_COLS = "id,project_id,quote_id,beneficiario,concepto,porcentaje,monto"

const r2 = (n: number) => Math.round(n * 100) / 100

/** Monto de una comisión: su % de la base, o el monto fijo. */
export function montoComision(c: Pick<Comision, "porcentaje" | "monto">, base: number): number {
  if (c.porcentaje != null) return r2(base * (Number(c.porcentaje) / 100))
  return r2(Number(c.monto) || 0)
}

/** Suma de las comisiones sobre una base. */
export function totalComisiones(cs: Pick<Comision, "porcentaje" | "monto">[], base: number): number {
  return r2(cs.reduce((s, c) => s + montoComision(c, base), 0))
}

/** Etiqueta corta: "10%" o "Monto fijo". */
export function etiquetaComision(c: Pick<Comision, "porcentaje">): string {
  if (c.porcentaje == null) return "Monto fijo"
  return `${Number(c.porcentaje).toLocaleString("es-MX", { maximumFractionDigits: 2 })}%`
}
