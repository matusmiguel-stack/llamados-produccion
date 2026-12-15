"use client"

// El plan de trabajo: los días en orden, y dentro de cada día las escenas en el
// orden en que se filman, agrupadas por pieza y con sus separadores.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import type { DatosPlan } from "../../../../lib/rodaje/datos"
import { bloquesDia, diasVista, norm, secuenciaDia, slugEscena } from "../../../../lib/rodaje/orden"
import { ETIQUETAS, nombrePieza, palabras, type RodajeEscena, type RodajeToma } from "../../../../lib/rodaje/tipos"
import type { Acciones } from "./PlanRodaje"
import { BarraProgreso, TarjetaEscena, numeroEscena } from "./comun"
import { C, MONO, boton, botonChico, botonVerde, botonVioleta, campo, chip, chipVerde, panel, vacio } from "./estilos"

/** La locación con que se filtra una escena. */
const locacionDe = (e: RodajeEscena) => (e.locacion || "").trim().toUpperCase() || "SIN LOCACIÓN"

/** Tomas por escena, cada lista en su orden. */
export function agruparTomas(tomas: RodajeToma[]): Map<string, RodajeToma[]> {
  const m = new Map<string, RodajeToma[]>()
  for (const t of [...tomas].sort((a, b) => a.orden - b.orden)) {
    const lista = m.get(t.escena_id)
    if (lista) lista.push(t)
    else m.set(t.escena_id, [t])
  }
  return m
}

/** Un conjunto de ids que se recuerda en este navegador (qué está colapsado). */
export function useConjuntoGuardado(clave: string): [Set<string>, (id: string) => void, (ids: string[]) => void] {
  const [conjunto, setConjunto] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(window.localStorage.getItem(clave) || "[]") as string[])
    } catch {
      return new Set()
    }
  })
  const guardar = (s: Set<string>) => {
    try {
      window.localStorage.setItem(clave, JSON.stringify([...s]))
    } catch {
      // Sin almacenamiento (modo privado): funciona igual, solo no se recuerda.
    }
  }
  const alternar = (id: string) => {
    setConjunto((prev) => {
      const s = new Set(prev)
      if (s.has(id)) s.delete(id)
      else s.add(id)
      guardar(s)
      return s
    })
  }
  const fijar = (ids: string[]) => {
    const s = new Set(ids)
    guardar(s)
    setConjunto(s)
  }
  return [conjunto, alternar, fijar]
}

export function VistaPlan(props: {
  datos: DatosPlan
  puedeEditar: boolean
  esMovil: boolean
  acc: Acciones
  onGuion: (id: string, lista: string[]) => void
  onEditarEscena: (e: RodajeEscena) => void
  onTomas: (e: RodajeEscena) => void
  onOrdenar: () => void
  /** Ir a la vista por pieza, donde se agregan escenas a la unidad */
  onAgregarEscenas: () => void
  onListaFotos: () => void
  /** Cambia la unidad que se está viendo (filtro "Unidad") */
  onElegirUnidad: (id: string) => void
}) {
  const { datos, puedeEditar, esMovil, acc } = props
  const etq = ETIQUETAS[datos.plan.etiqueta] || ETIQUETAS.guion
  const p = palabras(datos.unidad.tipo)

  const [buscar, setBuscar] = useState("")
  const [soloPendientes, setSoloPendientes] = useState(false)
  const [soloHechas, setSoloHechas] = useState(false)
  const [locs, setLocs] = useState<Set<string>>(() => new Set())
  const [gente, setGente] = useState<Set<string>>(() => new Set())
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false)
  // Escenas elegidas para juntar (null: no se está juntando).
  const [sel, setSel] = useState<Set<string> | null>(null)
  const [colapsadas, alternarColapso, fijarColapsadas] = useConjuntoGuardado(`rodaje-col-${datos.plan.id}`)

  // La barra de avance se queda fija arriba al bajar por el plan. (No se usa
  // position: sticky porque html y body traen overflow y ahí no pega.)
  const ancla = useRef<HTMLDivElement | null>(null)
  const barra = useRef<HTMLDivElement | null>(null)
  const [fija, setFija] = useState<{ left: number; width: number; alto: number } | null>(null)
  useEffect(() => {
    let cuadro = 0
    const medir = () => {
      const el = ancla.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const alto = barra.current?.offsetHeight || 0
      setFija((prev) => {
        if (r.top >= 0) return null
        if (prev && prev.left === r.left && prev.width === r.width) return prev
        return { left: r.left, width: r.width, alto: prev?.alto || alto }
      })
    }
    const alMover = () => {
      cancelAnimationFrame(cuadro)
      cuadro = requestAnimationFrame(medir)
    }
    alMover()
    window.addEventListener("scroll", alMover, { passive: true })
    window.addEventListener("resize", alMover)
    return () => {
      cancelAnimationFrame(cuadro)
      window.removeEventListener("scroll", alMover)
      window.removeEventListener("resize", alMover)
    }
  }, [])

  const porGuion = useMemo(() => new Map(datos.guiones.map((g) => [g.id, g])), [datos.guiones])
  const tomasPorEscena = useMemo(() => agruparTomas(datos.tomas), [datos.tomas])
  const varias = datos.guiones.length > 1
  const dias = useMemo(() => diasVista(datos.dias), [datos.dias])

  const q = norm(buscar.trim())
  const filtrando = !!q || soloPendientes || soloHechas || locs.size > 0 || gente.size > 0
  const nFiltros = Number(soloPendientes) + Number(soloHechas) + locs.size + gente.size

  // Opciones de los filtros: las locaciones y los personajes de esta unidad.
  const opciones = useMemo(() => {
    const l = new Map<string, number>()
    const g = new Map<string, number>()
    for (const e of datos.escenas) {
      const k = locacionDe(e)
      l.set(k, (l.get(k) || 0) + 1)
      for (const x of e.personajes) g.set(x, (g.get(x) || 0) + 1)
    }
    const orden = (m: Map<string, number>) => [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "es"))
    return { locs: orden(l), gente: orden(g) }
  }, [datos.escenas])

  // Escenas juntas: grupo → escenas de esta unidad.
  const grupos = useMemo(() => {
    const m = new Map<string, RodajeEscena[]>()
    for (const e of datos.escenas) {
      if (!e.grupo) continue
      const l = m.get(e.grupo)
      if (l) l.push(e)
      else m.set(e.grupo, [e])
    }
    return m
  }, [datos.escenas])
  const companeras = (e: RodajeEscena) => (e.grupo ? grupos.get(e.grupo) || [e] : [e])

  const secciones = useMemo(() => {
    const pasa = (e: RodajeEscena) => {
      if (soloPendientes && e.filmada) return false
      if (soloHechas && !e.filmada) return false
      if (locs.size && !locs.has(locacionDe(e))) return false
      if (gente.size && !e.personajes.some((x) => gente.has(x))) return false
      const g = porGuion.get(e.guion_id)
      if (q) {
        const donde = norm(
          [e.numero, g?.numero, g?.titulo, slugEscena(e), e.descripcion, e.personajes.join(" ")].join(" ")
        )
        if (!donde.includes(q)) return false
      }
      return true
    }
    return dias.map((d) => {
      const items = secuenciaDia(d.id, datos.escenas, datos.seps, datos.guiones)
      const escenasDia = items.filter((i) => i.t === "e")
      const visibles = items.filter((i) => (i.t === "s" ? !filtrando : pasa(i.e)))
      return {
        d,
        total: escenasDia.length,
        filmadas: escenasDia.filter((i) => i.t === "e" && i.e.filmada).length,
        bloques: bloquesDia(visibles),
      }
    })
  }, [dias, datos.escenas, datos.seps, datos.guiones, porGuion, q, soloPendientes, soloHechas, locs, gente, filtrando])

  // Orden en que se recorren las escenas con ← → dentro del guion.
  const lista = useMemo(
    () => secciones.flatMap((s) => s.bloques.flatMap((b) => (b.t === "corrida" ? b.c.escenas.map((e) => e.id) : []))),
    [secciones]
  )

  const total = datos.escenas.length
  const filmadas = datos.escenas.filter((e) => e.filmada).length
  const visibles = lista.length
  const sinDias = datos.dias.length === 0
  const guionesEnPlan = [...new Set(datos.escenas.map((e) => e.guion_id))]
  const todoColapsado = varias && guionesEnPlan.length > 0 && guionesEnPlan.every((id) => colapsadas.has(id))

  const irA = (clave: string) => {
    document.getElementById(`dia-${clave}`)?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  // "escenas filmadas", o "fotos hechas" si la unidad solo trae listas de fotos.
  const soloFotos = total > 0 && datos.escenas.every((e) => porGuion.get(e.guion_id)?.tipo === "fotos")
  const cosas = soloFotos ? (total === 1 ? "foto" : "fotos") : total === 1 ? "escena" : "escenas"

  // La unidad todavía no tiene nada que hacer: se le agregan escenas del guion
  // o una lista de fotos.
  if (total === 0) {
    return (
      <div style={{ ...panel, padding: 14 }}>
        <div style={{ ...vacio, padding: "30px 20px" }}>
          <p style={{ margin: 0, color: C.texto, fontSize: 15, fontWeight: 600 }}>
            {datos.unidad.nombre} todavía no tiene escenas
          </p>
          {puedeEditar ? (
            <>
              <p style={{ margin: "8px auto 16px", maxWidth: 460 }}>
                Agrégale escenas del guion (una escena puede estar en varias unidades) o crea una lista de fotos.
              </p>
              <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                <button type="button" style={botonVioleta} onClick={props.onAgregarEscenas}>
                  Agregar escenas del guion
                </button>
                <button type="button" style={boton} onClick={props.onListaFotos}>
                  + Lista de fotos
                </button>
              </div>
            </>
          ) : (
            <p style={{ margin: "8px 0 0" }}>Cuando producción le asigne escenas, aquí vas a ver su plan.</p>
          )}
        </div>
      </div>
    )
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
      {/* Avance y saltos por día */}
      <div ref={ancla} style={{ minHeight: fija ? fija.alto : undefined }}>
      <div
        ref={barra}
        style={{
          ...panel,
          // En teléfono, al quedar fija deja libre el botón del menú.
          padding: fija && esMovil ? "10px 14px 10px 62px" : "10px 14px",
          borderRadius: fija ? "0 0 14px 14px" : 14,
          background: "#FFFFFF",
          ...(fija ? { position: "fixed", top: 0, left: fija.left, width: fija.width, zIndex: 50 } : {}),
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "space-between", marginBottom: 7 }}>
          <span style={{ color: C.texto2, fontSize: 13, fontWeight: 600 }}>
            <span style={{ fontFamily: MONO, color: C.verdeClaro }}>{filmadas}</span>
            <span style={{ color: C.apagado }}> de </span>
            <span style={{ fontFamily: MONO }}>{total}</span>
            <span style={{ color: C.apagado }}> {cosas} {total === 1 ? p.unaHecha : p.hechas}</span>
          </span>
          <span style={{ fontFamily: MONO, color: C.apagado, fontSize: 12 }}>
            {total ? Math.round((filmadas / total) * 100) : 0}%
          </span>
        </div>
        <BarraProgreso hecho={filmadas} total={total} />
        {secciones.length > 1 && (
          <div data-desliza style={{ display: "flex", gap: 6, marginTop: 9, overflowX: "auto", paddingBottom: 2 }}>
            {secciones
              .filter((s) => s.d.id || s.total > 0)
              .map((s) => {
                const lleno = s.total > 0 && s.filmadas === s.total
                return (
                  <button
                    key={s.d.clave}
                    type="button"
                    onClick={() => irA(s.d.clave)}
                    style={{ ...(lleno ? chipVerde : chip), cursor: "pointer", padding: "4px 10px", fontSize: 12 }}
                    title={s.d.titulo}
                  >
                    {s.d.id ? s.d.corto : "Sin día"}
                    <span style={{ fontFamily: MONO, opacity: 0.75 }}>{s.filmadas}/{s.total}</span>
                  </button>
                )
              })}
          </div>
        )}
      </div>
      </div>

      {/* Filtros */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input
          type="search"
          value={buscar}
          onChange={(ev) => setBuscar(ev.target.value)}
          placeholder="Buscar escena, locación o personaje"
          aria-label="Buscar en el plan"
          style={{ ...campo, flex: "1 1 220px", width: "auto" }}
        />
        <button
          type="button"
          onClick={() => setFiltrosAbiertos(!filtrosAbiertos)}
          aria-expanded={filtrosAbiertos}
          style={filtrosAbiertos || nFiltros ? botonVioleta : boton}
        >
          Filtros{nFiltros ? ` (${nFiltros})` : ""}
        </button>
        {varias && (
          <button
            type="button"
            style={boton}
            onClick={() => fijarColapsadas(todoColapsado ? [] : guionesEnPlan)}
          >
            {todoColapsado ? "Expandir todo" : "Colapsar todo"}
          </button>
        )}
      </div>

      {filtrosAbiertos && (
        <div style={{ ...panel, padding: "10px 12px", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10 }}>
          <GrupoFiltro titulo="Estado">
            <Ficha activa={soloPendientes} onClick={() => { setSoloPendientes(!soloPendientes); setSoloHechas(false) }}>
              Solo pendientes
            </Ficha>
            <Ficha activa={soloHechas} onClick={() => { setSoloHechas(!soloHechas); setSoloPendientes(false) }}>
              Solo {p.hechas}
            </Ficha>
          </GrupoFiltro>
          {datos.unidades.length > 1 && (
            <GrupoFiltro titulo="Unidad">
              {datos.unidades.map((u) => (
                <Ficha key={u.id} activa={u.id === datos.unidad.id} onClick={() => props.onElegirUnidad(u.id)}>
                  {u.nombre}
                </Ficha>
              ))}
            </GrupoFiltro>
          )}
          {opciones.locs.length > 1 && (
            <GrupoFiltro titulo="Locación">
              {opciones.locs.map(([k, n]) => (
                <Ficha key={k} activa={locs.has(k)} onClick={() => setLocs(alternar(locs, k))} n={n}>{k}</Ficha>
              ))}
            </GrupoFiltro>
          )}
          {opciones.gente.length > 0 && (
            <GrupoFiltro titulo="Personaje">
              {opciones.gente.map(([k, n]) => (
                <Ficha key={k} activa={gente.has(k)} onClick={() => setGente(alternar(gente, k))} n={n}>{k}</Ficha>
              ))}
            </GrupoFiltro>
          )}
          <div>
            <button
              type="button"
              style={botonChico}
              disabled={!filtrando}
              onClick={() => { setSoloPendientes(false); setSoloHechas(false); setLocs(new Set()); setGente(new Set()); setBuscar("") }}
            >
              Quitar filtros
            </button>
          </div>
        </div>
      )}

      {sel && (
        <div
          style={{
            position: "sticky", top: 8, zIndex: 40, ...panel, padding: "10px 12px",
            display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", border: `2px solid ${C.violeta}`,
          }}
        >
          <span style={{ flex: "1 1 200px", minWidth: 0, color: C.texto, fontSize: 13 }}>
            {sel.size >= 2
              ? <><strong>Juntar {sel.size} escenas:</strong> {[...sel].map((id) => {
                  const e = datos.escenas.find((x) => x.id === id)
                  return e ? numeroEscena(e, porGuion.get(e.guion_id), varias) : ""
                }).join(" · ")}</>
              : <strong>Toca las escenas que quieres juntar.</strong>}
            <span style={{ display: "block", color: C.apagado, fontSize: 12 }}>
              Las escenas juntas comparten la calificación de tomas y lo {p.unaHecha}.
            </span>
          </span>
          <button type="button" style={boton} onClick={() => setSel(null)}>Cancelar</button>
          <button
            type="button"
            style={{ ...botonVerde, opacity: sel.size >= 2 ? 1 : 0.5 }}
            disabled={sel.size < 2}
            onClick={() => { acc.juntarEscenas([...sel]); setSel(null) }}
          >
            {sel.size >= 2 ? `Juntar ${sel.size}` : "Juntar"}
          </button>
        </div>
      )}

      {sinDias && puedeEditar && (
        <div style={{ ...vacio, textAlign: "left", display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
          <span>Todavía no hay días de rodaje. Crea los días y reparte las escenas para armar el plan.</span>
          <button type="button" style={botonVioleta} onClick={props.onOrdenar}>Armar el plan</button>
        </div>
      )}

      {filtrando && visibles === 0 && <div style={vacio}>Ninguna escena coincide con el filtro.</div>}

      {secciones.map((s) => {
        // "Sin día" solo aparece si tiene escenas; un día vacío sí se muestra.
        if (!s.d.id && s.total === 0) return null
        if (filtrando && s.bloques.length === 0) return null
        return (
          <section key={s.d.clave} id={`dia-${s.d.clave}`} style={{ ...panel, padding: "14px 14px 12px", scrollMarginTop: 96 }}>
            <header style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: s.d.nota ? 4 : 10 }}>
              <h2 style={{ margin: 0, color: s.d.id ? C.texto : C.tenue, fontSize: 16, fontWeight: 600 }}>{s.d.titulo}</h2>
              <span style={{ color: C.apagado, fontSize: 12, fontFamily: MONO }}>
                {s.filmadas}/{s.total}
              </span>
              {s.total > 0 && s.filmadas === s.total && <span style={chipVerde}>Día completo</span>}
            </header>
            {s.d.nota && <p style={{ margin: "0 0 10px", color: C.tenue, fontSize: 13 }}>{s.d.nota}</p>}

            {s.bloques.length === 0 && (
              <p style={{ margin: 0, color: C.apagado, fontSize: 13 }}>Sin escenas asignadas.</p>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}>
              {s.bloques.map((b) => {
                if (b.t === "sep") {
                  return (
                    <div
                      key={"s" + b.s.id}
                      style={{
                        display: "flex", alignItems: "center", gap: 10, margin: "4px 0 2px",
                        color: C.ambar, fontSize: 12, fontWeight: 700,
                      }}
                    >
                      <span style={{ flex: "0 0 14px", height: 1, background: C.ambarBorde }} />
                      <span>{b.s.titulo}</span>
                      <span style={{ flex: 1, height: 1, background: C.ambarBorde }} />
                    </div>
                  )
                }
                const g = porGuion.get(b.c.guionId)
                const cerrada = varias && colapsadas.has(b.c.guionId)
                const hechas = b.c.escenas.filter((e) => e.filmada).length
                const tarjetas = b.c.escenas.map((e) => (
                  <TarjetaEscena
                    key={e.id}
                    escena={e}
                    guion={g}
                    varias={varias}
                    puedeEditar={puedeEditar}
                    tomas={tomasPorEscena.get(e.id)}
                    tipoUnidad={datos.unidad.tipo}
                    juntaCon={companeras(e)
                      .filter((x) => x.id !== e.id)
                      .map((x) => numeroEscena(x, porGuion.get(x.guion_id), varias))}
                    onJuntar={puedeEditar ? () => setSel(new Set(companeras(e).map((x) => x.id))) : undefined}
                    onSeparar={puedeEditar ? () => acc.separarEscena(e.id) : undefined}
                    seleccion={sel ? {
                      marcada: sel.has(e.id),
                      alternar: () => {
                        // Una escena que ya está junta con otras entra (o sale) con todo su grupo.
                        const ids = companeras(e).map((x) => x.id)
                        const s2 = new Set(sel)
                        const quitar = s2.has(e.id)
                        for (const id of ids) {
                          if (quitar) s2.delete(id)
                          else s2.add(id)
                        }
                        setSel(s2)
                      },
                    } : undefined}
                    onFilmada={(v) => acc.marcarFilmada(e.id, v)}
                    onGuion={() => props.onGuion(e.id, lista)}
                    onEditar={() => props.onEditarEscena(e)}
                    onTomas={() => props.onTomas(e)}
                  />
                ))
                if (!varias) return <div key={b.c.clave} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}>{tarjetas}</div>
                return (
                  <div key={b.c.clave} style={{ border: `1px solid ${C.lineaSuave}`, borderRadius: 13, background: C.hueco, overflow: "hidden" }}>
                    <button
                      type="button"
                      onClick={() => alternarColapso(b.c.guionId)}
                      aria-expanded={!cerrada}
                      style={{
                        display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left",
                        padding: "9px 11px", background: "none", border: "none", cursor: "pointer", color: C.texto2,
                      }}
                    >
                      <span style={{ color: C.apagado, fontSize: 11, width: 10 }}>{cerrada ? "▸" : "▾"}</span>
                      <span style={{ fontSize: 11, fontWeight: 700, color: C.violetaClaro, whiteSpace: "nowrap" }}>
                        {nombrePieza(etq, g)}
                      </span>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 600, color: C.texto, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {g?.titulo}
                      </span>
                      <span style={hechas === b.c.escenas.length ? chipVerde : chip}>
                        <span style={{ fontFamily: MONO }}>{hechas}/{b.c.escenas.length}</span>
                      </span>
                    </button>
                    {!cerrada && <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8, padding: "0 8px 8px" }}>{tarjetas}</div>}
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}

      {puedeEditar && !sinDias && (
        <div style={{ textAlign: "center" }}>
          <button type="button" style={botonChico} onClick={props.onOrdenar}>Cambiar el orden o los días</button>
        </div>
      )}
    </div>
  )
}

function alternar(s: Set<string>, k: string): Set<string> {
  const n = new Set(s)
  if (n.has(k)) n.delete(k)
  else n.add(k)
  return n
}

function GrupoFiltro(props: { titulo: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
      <span style={{ color: C.apagado, fontSize: 11, fontWeight: 700, letterSpacing: 0.6, textTransform: "uppercase", minWidth: 74 }}>
        {props.titulo}
      </span>
      {props.children}
    </div>
  )
}

function Ficha(props: { activa: boolean; onClick: () => void; n?: number; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={props.activa}
      onClick={props.onClick}
      style={{ ...(props.activa ? botonVioleta : botonChico), padding: "4px 10px", fontSize: 12 }}
    >
      {props.children}
      {props.n !== undefined && <span style={{ fontFamily: MONO, fontSize: 11, opacity: 0.6, marginLeft: 4 }}>{props.n}</span>}
    </button>
  )
}
