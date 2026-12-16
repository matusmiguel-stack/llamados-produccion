// Plantillas de correo para solicitudes de vacaciones.
// Mismo estilo que el resto de avisos de la app (lib/email-estilo.ts).

import {
  botonCentrado, correo, destacado, encabezado, esc, escLineas, grupo, nota as notaCaja, parrafo, pastilla,
  AMBAR, APP_URL, FONDO_AMBAR, FONDO_ROJO, PIE, ROJO, TINTA, VERDE,
} from "./email-estilo"
import { describirRango, formatFechaLarga } from "./vacaciones"

export const VACACIONES_FROM = "Retro Casa Productora <news@retrocasaproductora.com>"

export const urlSolicitudes = () => `${APP_URL}/solicitudes-vacaciones`
export const urlPerfil = () => `${APP_URL}/perfil`

// Los días se listan como rangos legibles ("12 al 16 de mayo") separados por <br>
export function listaDias(rangos: { start_date: string; end_date: string }[]): string {
  return rangos.map((r) => describirRango(r.start_date, r.end_date)).join("<br>")
}

const diasHabiles = (n: number) => `${n} día${n !== 1 ? "s" : ""} hábil${n !== 1 ? "es" : ""}`

export function htmlNuevaSolicitud(params: {
  solicitante: string
  dias: number
  rangos: { start_date: string; end_date: string }[]
  restantes: number | null
  nota: string | null
}): string {
  const { solicitante, dias, rangos, restantes, nota } = params
  return correo({
    titulo: "Nueva solicitud de vacaciones",
    encabezado: encabezado({ titulo: "Solicitud de vacaciones", estado: pastilla("Esperando respuesta", AMBAR, FONDO_AMBAR) }),
    cuerpo:
      parrafo(`<strong>${esc(solicitante)}</strong> solicitó vacaciones y está esperando respuesta.`, 0) +
      destacado({ etiqueta: "Días solicitados", valor: diasHabiles(dias), nota: listaDias(rangos) }) +
      grupo([
        { etiqueta: "Solicitante", valor: esc(solicitante) },
        restantes != null ? { etiqueta: "Le quedarían", valor: `${restantes} día${restantes !== 1 ? "s" : ""}` } : null,
        nota ? { etiqueta: "Nota", valor: escLineas(nota), alta: true } : null,
      ]) +
      botonCentrado(urlSolicitudes(), "Revisar solicitud"),
    pie: PIE,
  })
}

export function htmlResolucion(params: {
  solicitante: string
  aprobada: boolean
  dias: number
  rangos: { start_date: string; end_date: string }[]
  motivo: string | null
  resueltoPor: string
  restantes: number | null
  reseteoISO: string | null
}): string {
  const { solicitante, aprobada, dias, rangos, motivo, resueltoPor, restantes, reseteoISO } = params
  const nombre = esc(solicitante.split(" ")[0] || solicitante)

  return correo({
    titulo: aprobada ? "Vacaciones aprobadas" : "Vacaciones declinadas",
    encabezado: encabezado({ titulo: aprobada ? "Vacaciones aprobadas" : "Vacaciones declinadas" }),
    cuerpo:
      parrafo(aprobada
        ? `Hola ${nombre}, tu solicitud de vacaciones fue <strong style="color:${VERDE};">aprobada</strong> y ya quedó bloqueada en el calendario.`
        : `Hola ${nombre}, tu solicitud de vacaciones fue <strong style="color:${ROJO};">declinada</strong>.`, 0) +
      // El motivo va arriba y resaltado: es lo primero que tiene que leer.
      (!aprobada && motivo
        ? notaCaja(`<strong>Motivo:</strong><br>${escLineas(motivo)}`, ROJO, FONDO_ROJO, 14)
        : "") +
      destacado({ etiqueta: "Días solicitados", valor: diasHabiles(dias), nota: listaDias(rangos), color: aprobada ? VERDE : TINTA }) +
      grupo([
        { etiqueta: aprobada ? "Aprobó" : "Declinó", valor: esc(resueltoPor) },
        aprobada && restantes != null ? { etiqueta: "Días que te quedan", valor: `${restantes}` } : null,
        aprobada && reseteoISO ? { etiqueta: "Se reinician el", valor: formatFechaLarga(reseteoISO).replace(/^\D+/, "") } : null,
      ]) +
      (!aprobada && !motivo ? parrafo("No se registró un motivo. Habla con Adriana o Miguel para más detalle.", 16) : "") +
      botonCentrado(urlPerfil(), aprobada ? "Ver mi perfil" : "Solicitar otras fechas"),
    pie: PIE,
  })
}

// Aviso a finanzas cuando unas vacaciones quedan aprobadas. Va aparte del
// correo al solicitante porque aquí interesa quién se ausenta y en qué fechas,
// no el "felicidades, te las aprobaron".
export function htmlAprobadaFinanzas(params: {
  solicitante: string
  puesto: string | null
  dias: number
  rangos: { start_date: string; end_date: string }[]
  aprobadaPor: string
}): string {
  const { solicitante, puesto, dias, rangos, aprobadaPor } = params
  return correo({
    titulo: "Vacaciones aprobadas",
    encabezado: encabezado({ titulo: "Vacaciones aprobadas", apoyo: esc(solicitante) }),
    cuerpo:
      parrafo(`Se aprobaron vacaciones de <strong>${esc(solicitante)}</strong>. Ya quedaron bloqueadas en el calendario.`, 0) +
      destacado({ etiqueta: "Días", valor: diasHabiles(dias), nota: listaDias(rangos), color: VERDE }) +
      grupo([
        { etiqueta: "Quién", valor: esc(solicitante) },
        puesto ? { etiqueta: "Puesto", valor: esc(puesto) } : null,
        { etiqueta: "Aprobó", valor: esc(aprobadaPor) },
      ]) +
      botonCentrado(`${APP_URL}/`, "Ver calendario"),
    pie: PIE,
  })
}
