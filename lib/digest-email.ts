// Correo del resumen del día: los mismos bloques que la agenda de la app (hora a
// la izquierda, barra del color del tipo de evento y el detalle a la derecha).

import { correo, esc, escLineas, pastilla, AZUL, GRIS, GRIS_CLARO, GRUPO, TINTA, TIPO_COLOR } from "./email-estilo"

const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"]

export function formatFecha(dateStr: string) {
  const [y, m, d] = dateStr.split("-")
  const dow = new Date(dateStr + "T12:00:00").toLocaleDateString("es-MX", { weekday: "long" })
  return `${dow.charAt(0).toUpperCase() + dow.slice(1)}, ${parseInt(d)} de ${MESES[parseInt(m) - 1]} de ${y}`
}

// Gente interna de Retro siempre con su nickname
const dispName = (e: any) => (e?.nickname?.trim() || e?.nombre || "")

const linea = (html: string, color = GRIS) =>
  `<p style="margin:3px 0 0;color:${color};font-size:13px;line-height:1.45;">${html}</p>`

/** Título de sección con su número de eventos. */
function seccion(titulo: string, cuantos: number, filas: string): string {
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;">
      <tr>
        <td style="padding:0 2px 8px;font-size:17px;font-weight:700;color:${TINTA};">${titulo}</td>
        <td style="padding:0 2px 8px;font-size:14px;color:${GRIS_CLARO};text-align:right;">${cuantos}</td>
      </tr>
    </table>
    ${filas}`
}

/** Renglón de agenda: hora, barra de color y contenido. */
function renglon(p: { color: string; desde?: string; hasta?: string; titulo: string; detalle: string }): string {
  const hora = p.desde !== undefined
    ? `<td width="62" valign="top" style="width:62px;">
              <p style="margin:0;font-size:15px;font-weight:600;color:${TINTA};line-height:1.35;">${p.desde || "&nbsp;"}</p>
              ${p.hasta ? `<p style="margin:1px 0 0;font-size:13px;color:${GRIS_CLARO};line-height:1.3;">${p.hasta}</p>` : ""}
            </td>`
    : ""
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${GRUPO};border-radius:12px;border-collapse:separate;margin-bottom:8px;">
      <tr>
        <td style="padding:13px 14px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;">
            <tr>
              ${hora}
              <td width="4" bgcolor="${p.color}" style="width:4px;background:${p.color};border-radius:2px;font-size:0;line-height:0;">&nbsp;</td>
              <td valign="top" style="padding-left:12px;">
                <p style="margin:0;color:${TINTA};font-size:15px;font-weight:600;line-height:1.35;">${p.titulo}</p>
                ${p.detalle}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`
}

const TIPO_ENTREGA_COLOR: Record<string, string> = {
  "CDT Interna": "#8E8E93", "CDT Cliente": "#0071E3", "CDT Agencia": "#B25000",
  "Entrega final": "#248A3D", "Ronda Ajustes": "#C2410C",
  "Edición y Post": "#8E8E93", "Online CC y Audio": "#D70040",
  "Entrega Interna": "#8E8E93", "Entrega Cliente": "#0071E3", "Entrega Final": "#248A3D",
}

export function buildDigestHtml(data: {
  fecha: string
  shoots: any[]
  juntas: any[]
  ensayos: any[]
  entregas: any[]
  shootEmployees: any[]
  juntaAttendees: any[]
  employees: any[]
  vacationEmployeeIds: Set<string>
}) {
  const { fecha, shoots, juntas, ensayos, entregas, shootEmployees, juntaAttendees, employees, vacationEmployeeIds } = data

  // Vacaciones: employees que están de vacaciones hoy
  const onVacation = employees.filter((e: any) => vacationEmployeeIds.has(e.id))

  // Cumpleaños: employees cuyo cumpleanos sea MM-DD de hoy
  const [anio, mm, dd] = fecha.split("-")
  const birthdays = employees.filter((e: any) => {
    if (!e.cumpleanos) return false
    const [, em, ed] = (e.cumpleanos as string).split("-")
    return em === mm && ed === dd
  })

  // Aniversarios: employees cuya fecha_ingreso sea MM-DD de hoy (y año distinto)
  const anniversaries = employees.filter((e: any) => {
    if (!e.fecha_ingreso) return false
    const [ey, em, ed] = (e.fecha_ingreso as string).split("-")
    if (ey === anio) return false // mismo año = no es aniversario
    return em === mm && ed === dd
  }).map((e: any) => ({ ...e, years: parseInt(anio) - parseInt(e.fecha_ingreso.split("-")[0]) }))

  const total = shoots.length + juntas.length + ensayos.length + entregas.length

  const gente = (filas: any[], campo: string, id: string) =>
    filas
      .filter((f: any) => f[campo] === id)
      .map((f: any) => employees.find((e: any) => e.id === f.employee_id))
      .filter(Boolean)
      .map((e: any) => esc(dispName(e)))
      .join(", ")

  const bloques: string[] = []

  if (shoots.length > 0) {
    bloques.push(seccion("Llamados", shoots.length, shoots.map((s: any) => {
      const crew = gente(shootEmployees, "shoot_id", s.id)
      return renglon({
        color: TIPO_COLOR.llamado,
        desde: s.all_day ? "Todo" : esc(s.start_time?.slice(11, 16) || ""),
        hasta: s.all_day ? "el día" : esc(s.end_time?.slice(11, 16) || ""),
        titulo: esc(s.title || "Sin título"),
        detalle: (s.location ? linea(esc(s.location)) : "") + (crew ? linea(crew, GRIS_CLARO) : ""),
      })
    }).join("")))
  }

  if (juntas.length > 0) {
    bloques.push(seccion("Juntas", juntas.length, juntas.map((j: any) => {
      const asistentes = gente(juntaAttendees, "junta_id", j.id)
      return renglon({
        color: TIPO_COLOR.junta,
        desde: esc(j.hora_inicio), hasta: esc(j.hora_fin || ""),
        titulo: esc(j.titulo || j.tipo),
        detalle:
          (j.titulo ? linea(esc(j.tipo)) : "") +
          (asistentes ? linea(asistentes, GRIS_CLARO) : "") +
          (j.notas ? linea(escLineas(j.notas), GRIS_CLARO) : "") +
          (j.link ? linea(`<a href="${esc(j.link)}" style="color:${AZUL};text-decoration:none;font-weight:600;">Unirse a la reunión</a>`) : ""),
      })
    }).join("")))
  }

  if (ensayos.length > 0) {
    bloques.push(seccion("Ensayos", ensayos.length, ensayos.map((e: any) => {
      const todoElDia = e.all_day || !e.hora_inicio
      return renglon({
        color: TIPO_COLOR.ensayo,
        desde: todoElDia ? "Todo" : esc(e.hora_inicio),
        hasta: todoElDia ? "el día" : esc(e.hora_fin || ""),
        titulo: esc(e.titulo || "Ensayo"), detalle: "",
      })
    }).join("")))
  }

  // Entregas: Post Producción y Diseño van en secciones aparte
  const entregasDe = (titulo: string, lista: any[], base: string) => {
    if (lista.length === 0) return
    bloques.push(seccion(titulo, lista.length, lista.map((e: any) => {
      const editores: string[] = Array.isArray(e.editores) ? e.editores : (e.editor ? [e.editor] : [])
      const color = TIPO_ENTREGA_COLOR[e.tipo] || base
      const donde = [e.proyecto, e.cliente].filter(Boolean).map(esc).join(", ")
      return renglon({
        color,
        desde: e.hora ? esc(e.hora) : "",
        titulo: esc(e.titulo),
        detalle:
          (e.tipo ? `<p style="margin:4px 0 0;">${pastilla(esc(e.tipo), color === "#8E8E93" ? GRIS : color, "#FFFFFF")}</p>` : "") +
          (donde ? linea(donde) : "") +
          (editores.length ? linea(editores.map(esc).join(", "), GRIS_CLARO) : ""),
      })
    }).join("")))
  }
  entregasDe("Post Producción", entregas.filter((e: any) => e.area !== "diseno"), TIPO_COLOR.post)
  entregasDe("Diseño", entregas.filter((e: any) => e.area === "diseno"), TIPO_COLOR.diseno)

  if (onVacation.length > 0) {
    bloques.push(seccion("De vacaciones", onVacation.length, onVacation.map((e: any) => renglon({
      color: TIPO_COLOR.vacaciones, titulo: esc(dispName(e)), detalle: e.puesto ? linea(esc(e.puesto)) : "",
    })).join("")))
  }

  if (birthdays.length > 0) {
    bloques.push(seccion("Cumpleaños", birthdays.length, birthdays.map((e: any) => renglon({
      color: TIPO_COLOR.cumple, titulo: esc(dispName(e)), detalle: e.puesto ? linea(esc(e.puesto)) : "",
    })).join("")))
  }

  if (anniversaries.length > 0) {
    bloques.push(seccion("Aniversarios", anniversaries.length, anniversaries.map((e: any) => renglon({
      color: TIPO_COLOR.aniversario, titulo: esc(dispName(e)),
      detalle: linea(`${e.years} año${e.years !== 1 ? "s" : ""} en Retro Casa`) + (e.puesto ? linea(esc(e.puesto), GRIS_CLARO) : ""),
    })).join("")))
  }

  const cuerpo = bloques.length > 0
    ? bloques.join("").replace("margin-top:24px", "margin-top:0")
    : `<p style="margin:0;padding:22px 0;text-align:center;color:${GRIS};font-size:15px;">Sin actividad registrada para hoy.</p>`

  return correo({
    titulo: "Resumen del día",
    encabezado: `
      <h1 style="margin:0;color:${TINTA};font-size:26px;font-weight:700;letter-spacing:-0.4px;line-height:1.2;">Resumen del día</h1>
      <p style="margin:5px 0 0;color:${GRIS};font-size:15px;">${formatFecha(fecha)}</p>
      ${total > 0 ? `<p style="margin:12px 0 0;">${pastilla(`${total} evento${total !== 1 ? "s" : ""} hoy`, "#0066CC", "#E6F0FC")}</p>` : ""}`,
    cuerpo,
    pie: "Retro Casa Productora<br>Resumen automático del sistema de producción",
  })
}
