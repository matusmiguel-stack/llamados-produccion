"use client"

// Ventana para editar las comisiones de una cotización desde Ingresos:
// cambiar a quién se le paga, el monto o porcentaje, borrar o agregar otra.
// (En Control de egresos está la misma captura, con selector de cotización.)

import { useState, type CSSProperties } from "react"
import { supabase } from "../lib/supabase"
import { COMISION_COLS, etiquetaComision, montoComision, type Comision } from "../lib/comisiones"

const fmt = (n: number) => n.toLocaleString("es-MX", { style: "currency", currency: "MXN", minimumFractionDigits: 2, maximumFractionDigits: 2 })

type Form = { id: string; beneficiario: string; concepto: string; tipo: "pct" | "monto"; valor: string }
const VACIO: Form = { id: "", beneficiario: "", concepto: "", tipo: "pct", valor: "" }

export function ComisionesModal(props: {
  projectId: string
  quoteId: string
  /** Total antes de comisiones (subtotal sin IVA del ingreso) */
  base: number
  titulo: string
  comisiones: Comision[]
  /** Comisión que se abre ya en edición */
  editar?: Comision | null
  onCambio: (comisiones: Comision[]) => void
  onCerrar: () => void
}) {
  const { base, comisiones } = props
  const desde = (c: Comision): Form => ({
    id: c.id, beneficiario: c.beneficiario, concepto: c.concepto || "",
    tipo: c.porcentaje != null ? "pct" : "monto",
    valor: String(c.porcentaje != null ? c.porcentaje : c.monto),
  })
  const [form, setForm] = useState<Form>(() => (props.editar ? desde(props.editar) : VACIO))
  const [guardando, setGuardando] = useState(false)

  const valor = parseFloat(form.valor) || 0
  const preview = form.tipo === "pct" ? montoComision({ porcentaje: valor, monto: 0 }, base) : valor
  const total = comisiones.reduce((s, c) => s + montoComision(c, base), 0)

  async function recargar() {
    const { data } = await supabase.from("comisiones").select(COMISION_COLS).eq("quote_id", props.quoteId).order("created_at")
    props.onCambio((data || []) as Comision[])
  }

  async function guardar() {
    const beneficiario = form.beneficiario.trim()
    if (!beneficiario) { alert("Escribe a quién se le paga la comisión"); return }
    if (!valor || valor <= 0) { alert(form.tipo === "pct" ? "Escribe el porcentaje" : "Escribe el monto"); return }
    if (form.tipo === "pct" && valor > 100) { alert("El porcentaje no puede ser mayor a 100"); return }
    const porcentaje = form.tipo === "pct" ? valor : null
    const fila = {
      project_id: props.projectId,
      quote_id: props.quoteId,
      beneficiario,
      concepto: form.concepto.trim() || null,
      porcentaje,
      monto: porcentaje != null ? montoComision({ porcentaje, monto: 0 }, base) : Math.round(valor * 100) / 100,
      updated_at: new Date().toISOString(),
    }
    setGuardando(true)
    const { error } = form.id
      ? await supabase.from("comisiones").update(fila).eq("id", form.id)
      : await supabase.from("comisiones").insert(fila)
    setGuardando(false)
    if (error) { alert("No se pudo guardar la comisión: " + error.message); return }
    await recargar()
    setForm(VACIO)
  }

  async function borrar(c: Comision) {
    if (!confirm(`¿Borrar la comisión de ${c.beneficiario} (${fmt(montoComision(c, base))})?`)) return
    setGuardando(true)
    const { error } = await supabase.from("comisiones").delete().eq("id", c.id)
    setGuardando(false)
    if (error) { alert("No se pudo borrar: " + error.message); return }
    if (form.id === c.id) setForm(VACIO)
    await recargar()
  }

  const seg = (on: boolean): CSSProperties => ({
    flex: 1, padding: "8px 10px", borderRadius: 8, cursor: "pointer", fontSize: 12.5, fontWeight: 600,
    border: on ? "1px solid rgba(175,82,222,0.45)" : "1px solid rgba(0,0,0,0.13)",
    background: on ? "rgba(175,82,222,0.10)" : "#FFFFFF", color: on ? "#8944AB" : "#6E6E73",
  })

  return (
    <div style={fondo} onClick={() => !guardando && props.onCerrar()}>
      <div style={caja} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Comisiones">
        <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: "#8944AB" }}>Comisiones · {props.titulo}</p>
        <p style={{ margin: "6px 0 14px", fontSize: 12, color: "#6E6E73" }}>
          Suben el gasto del proyecto; la venta y el ingreso no cambian.
        </p>

        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#3A3A3C", margin: "0 0 4px" }}>
          <span>Total antes de comisiones</span>
          <span style={mono}>{fmt(base)}</span>
        </div>
        {comisiones.map((c) => (
          <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, padding: "5px 0", borderTop: "1px solid rgba(0,0,0,0.06)", background: form.id === c.id ? "rgba(175,82,222,0.06)" : undefined }}>
            <span style={{ flex: 1, minWidth: 0, color: "#1D1D1F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.concepto || undefined}>
              {c.beneficiario}{c.concepto ? <span style={{ color: "#6E6E73" }}> · {c.concepto}</span> : null}
            </span>
            <span style={{ color: "#8944AB", fontWeight: 700 }}>{etiquetaComision(c)}</span>
            <span style={{ ...mono, color: "#D70015", fontWeight: 600, minWidth: 96, textAlign: "right" }}>−{fmt(montoComision(c, base))}</span>
            <button type="button" onClick={() => setForm(desde(c))} disabled={guardando} title="Editar" aria-label={`Editar la comisión de ${c.beneficiario}`} style={icono}>✎</button>
            <button type="button" onClick={() => borrar(c)} disabled={guardando} title="Borrar" aria-label={`Borrar la comisión de ${c.beneficiario}`} style={{ ...icono, color: "#D70015" }}>✕</button>
          </div>
        ))}
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 700, color: "#1D1D1F", padding: "6px 0 0", borderTop: "1px solid rgba(0,0,0,0.12)" }}>
          <span>Total después de comisiones</span>
          <span style={mono}>{fmt(base - total)}</span>
        </div>

        <p style={{ margin: "18px 0 8px", fontSize: 11, fontWeight: 700, color: "#3A3A3C" }}>{form.id ? "Editar comisión" : "Nueva comisión"}</p>
        <label style={etiqueta}>A quién se le paga *</label>
        <input value={form.beneficiario} onChange={(e) => setForm((f) => ({ ...f, beneficiario: e.target.value }))} placeholder="Nombre o empresa" style={campo} autoFocus={!!props.editar} />
        <label style={{ ...etiqueta, marginTop: 10 }}>Concepto (opcional)</label>
        <input value={form.concepto} onChange={(e) => setForm((f) => ({ ...f, concepto: e.target.value }))} placeholder="Ej. Comisión por venta" style={campo} />
        <div style={{ display: "flex", gap: 8, margin: "12px 0 8px" }}>
          <button type="button" onClick={() => setForm((f) => ({ ...f, tipo: "pct" }))} style={seg(form.tipo === "pct")}>Porcentaje</button>
          <button type="button" onClick={() => setForm((f) => ({ ...f, tipo: "monto" }))} style={seg(form.tipo === "monto")}>Monto fijo</button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <input
            type="number" min="0" step={form.tipo === "pct" ? "0.5" : "100"}
            value={form.valor}
            onChange={(e) => setForm((f) => ({ ...f, valor: e.target.value }))}
            onKeyDown={(e) => { if (e.key === "Enter" && !guardando) guardar() }}
            placeholder={form.tipo === "pct" ? "%" : "$"}
            style={{ ...campo, flex: 1 }}
          />
          <span style={{ fontSize: 12, color: "#6E6E73", whiteSpace: "nowrap" }}>{valor > 0 ? `= ${fmt(preview)}` : ""}</span>
        </div>

        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 20, flexWrap: "wrap" }}>
          {form.id && (
            <button type="button" onClick={() => setForm(VACIO)} disabled={guardando} style={secundario}>Cancelar edición</button>
          )}
          <button type="button" onClick={props.onCerrar} disabled={guardando} style={secundario}>Cerrar</button>
          <button type="button" onClick={guardar} disabled={guardando}
            style={{ ...secundario, borderColor: "rgba(175,82,222,0.35)", background: "rgba(175,82,222,0.10)", color: "#8944AB", opacity: guardando ? 0.6 : 1 }}>
            {guardando ? "Guardando…" : form.id ? "✓ Guardar cambios" : "+ Agregar"}
          </button>
        </div>
      </div>
    </div>
  )
}

const fondo: CSSProperties = {
  position: "fixed", inset: 0, background: "rgba(0,0,0,0.35)", zIndex: 1000,
  display: "flex", alignItems: "center", justifyContent: "center", padding: 16,
}
const caja: CSSProperties = {
  background: "#FFFFFF", borderRadius: 16, padding: 20, width: "100%", maxWidth: 520,
  maxHeight: "92vh", overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,0.25)",
}
const mono: CSSProperties = { fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums", fontWeight: 700 }
const icono: CSSProperties = { background: "none", border: "none", color: "#6E6E73", cursor: "pointer", fontSize: 13, padding: "2px 4px" }
const etiqueta: CSSProperties = { display: "block", fontSize: 12, fontWeight: 600, color: "#3A3A3C", marginBottom: 5 }
const campo: CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 9,
  border: "1px solid rgba(0,0,0,0.15)", fontSize: 14, color: "#1D1D1F", background: "#FFFFFF",
}
const secundario: CSSProperties = {
  padding: "9px 14px", borderRadius: 9, border: "1px solid rgba(0,0,0,0.13)",
  background: "#FFFFFF", color: "#1D1D1F", fontSize: 13, fontWeight: 600, cursor: "pointer",
}
