"use client"

// Menú de PDF, con las mismas opciones que el plan de trabajo original:
//   Reporte de tomas buenas: en orden de piezas / en orden de rodaje
//   Plan de rodaje: plan completo / por día / por unidad
// Con varias unidades, el plan completo, el de un día y los reportes de tomas
// traen todas las unidades (cada día o pieza repartido por unidad); "por
// unidad" trae el plan completo de una sola.

import { useMemo, useState, type CSSProperties, type ReactNode } from "react"
import type { DatosCrudos } from "../../../../lib/rodaje/datos"
import { diasVista } from "../../../../lib/rodaje/orden"
import { descargarPlanPDF, descargarTomasPDF } from "../../../../lib/rodaje/pdf"
import { ETIQUETAS } from "../../../../lib/rodaje/tipos"
import { ordenarUnidades, proyectar } from "../../../../lib/rodaje/unidades"
import { Modal } from "./comun"
import { C, MONO, avisoError, boton, etiquetaCampo } from "./estilos"

export function ExportarPDF(props: {
  crudos: DatosCrudos
  /** La unidad que se está viendo: sale primero en "por unidad" */
  unidadId: string
  proyecto: string
  onCerrar: () => void
}) {
  const { crudos, proyecto } = props
  // El plan visto desde cada unidad, en su orden.
  const planes = useMemo(
    () => ordenarUnidades(crudos.unidades).map((u) => proyectar(crudos, u.id)),
    [crudos]
  )
  const base = planes[0]
  const etq = ETIQUETAS[crudos.plan.etiqueta] || ETIQUETAS.guion
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [error, setError] = useState("")

  const dias = diasVista(base?.dias || [])
  const enDia = (id: string | null) =>
    planes.reduce((n, d) => n + d.escenas.filter((e) => (e.dia_id || null) === id).length, 0)
  const total = planes.reduce((n, d) => n + d.escenas.length, 0)
  const conTomas = planes.reduce(
    (n, d) =>
      n + new Set(d.tomas.filter((t) => t.emplazamiento || t.buena || t.proteccion || t.notas).map((t) => t.escena_id)).size,
    0
  )
  const variasUnidades = planes.length > 1

  async function hacer(clave: string, tarea: () => Promise<void>) {
    if (ocupado) return
    setOcupado(clave)
    setError("")
    try {
      await tarea()
    } catch (err) {
      setError(`No se pudo generar el PDF: ${(err as Error).message}`)
    } finally {
      setOcupado(null)
    }
  }

  const opcion = (clave: string, texto: ReactNode, detalle: string, tarea: () => Promise<void>) => (
    <button
      key={clave}
      type="button"
      onClick={() => hacer(clave, tarea)}
      disabled={!!ocupado}
      style={{
        ...boton, width: "100%", justifyContent: "space-between", padding: "10px 12px", fontSize: 13.5,
        whiteSpace: "normal", textAlign: "left", opacity: ocupado && ocupado !== clave ? 0.5 : 1,
      }}
    >
      <span style={{ minWidth: 0 }}>{ocupado === clave ? "Generando…" : texto}</span>
      <span style={{ color: C.apagado, fontSize: 12, fontFamily: MONO, whiteSpace: "nowrap" }}>{detalle}</span>
    </button>
  )

  const subtitulo = (texto: string) => (
    <span style={{ color: C.tenue, fontSize: 12, fontWeight: 600, margin: "6px 2px 0" }}>{texto}</span>
  )
  const seccion: CSSProperties = { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 6 }
  const esc = (n: number) => `${n} esc.`
  // La unidad que se está viendo va primero en "por unidad".
  const porUnidad = [...planes].sort((a, b) => Number(b.unidad.id === props.unidadId) - Number(a.unidad.id === props.unidadId))

  return (
    <Modal titulo="Descargar PDF" sobre="Plan de rodaje" ancho={520} onCerrar={props.onCerrar}>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 18 }}>
        {error && <div style={avisoError}>{error}</div>}

        <section style={seccion}>
          <span style={etiquetaCampo}>Reporte de tomas buenas</span>
          {opcion("tomas:guion", "En orden de piezas", `por ${etq.uno.toLowerCase()}`, () =>
            descargarTomasPDF(planes, proyecto, "guion")
          )}
          {opcion("tomas:rodaje", "En orden de rodaje", "por día", () => descargarTomasPDF(planes, proyecto, "rodaje"))}
          <p style={{ margin: "2px 2px 0", color: C.apagado, fontSize: 12 }}>
            {conTomas} de {total} escenas con tomas calificadas{variasUnidades ? " · todas las unidades" : ""}.
          </p>
        </section>

        <section style={seccion}>
          <span style={etiquetaCampo}>Plan de rodaje</span>
          {opcion("plan:todo", "Plan completo", variasUnidades ? `${planes.length} unidades · ${esc(total)}` : esc(total), () =>
            descargarPlanPDF(planes, proyecto, { tipo: "todo" })
          )}

          {subtitulo("Por día")}
          {dias
            .filter((d) => d.id && enDia(d.id) > 0)
            .map((d) =>
              opcion(`plan:${d.clave}`, d.titulo, esc(enDia(d.id)), () =>
                descargarPlanPDF(planes, proyecto, { tipo: "dia", diaId: d.id })
              )
            )}
          {enDia(null) > 0 &&
            opcion("plan:sin-dia", "Sin día asignado", esc(enDia(null)), () =>
              descargarPlanPDF(planes, proyecto, { tipo: "dia", diaId: null })
            )}
          {!dias.some((d) => d.id && enDia(d.id) > 0) && (
            <p style={{ margin: "0 2px", color: C.apagado, fontSize: 12 }}>Todavía no hay días con escenas.</p>
          )}

          {variasUnidades && (
            <>
              {subtitulo("Por unidad")}
              {porUnidad
                .filter((d) => d.escenas.length > 0)
                .map((d) =>
                  opcion(`plan:u:${d.unidad.id}`, `${d.unidad.nombre} · plan completo`, esc(d.escenas.length), () =>
                    descargarPlanPDF([d], proyecto, { tipo: "todo" })
                  )
                )}
            </>
          )}
        </section>
      </div>
    </Modal>
  )
}
