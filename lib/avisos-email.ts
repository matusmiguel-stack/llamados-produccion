// Avisos al equipo: proyecto aprobado e ingreso pagado.

import { botonCentrado, correo, destacado, encabezado, esc, grupo, parrafo, PIE, VERDE } from "./email-estilo"

export function htmlProyectoAprobado(p: {
  codigo: string
  nombre: string
  cliente: string
  responsable: string
  empresaLabel: string
  costo: string
  projectUrl: string
}): string {
  return correo({
    titulo: "Proyecto aprobado",
    encabezado: encabezado({ titulo: "Proyecto aprobado", apoyo: esc([p.codigo, p.nombre].filter((t) => t && t !== "—").join(" ")) }),
    cuerpo:
      parrafo("Hola equipo, se acaba de cerrar este proyecto:", 0) +
      destacado({ etiqueta: "Costo antes de IVA", valor: esc(p.costo), color: VERDE }) +
      grupo([
        { etiqueta: "Código", valor: esc(p.codigo), fuerte: true },
        { etiqueta: "Nombre", valor: esc(p.nombre) },
        { etiqueta: "Cliente", valor: esc(p.cliente) },
        { etiqueta: "Responsable", valor: esc(p.responsable) },
        { etiqueta: "Empresa", valor: esc(p.empresaLabel) },
      ]) +
      botonCentrado(p.projectUrl, "Ver proyecto"),
    pie: PIE,
  })
}

export function htmlIngresoPagado(p: {
  proyecto: string
  cliente: string
  empresaLabel: string
  factura: string
  subtotal: string
  totalConIva: string
  fechaPago: string
  marcadoPor: string
  ingresosUrl: string
}): string {
  return correo({
    titulo: "Ingreso pagado",
    encabezado: encabezado({ titulo: "Ingreso pagado", apoyo: esc(p.proyecto) }),
    cuerpo:
      parrafo(`Hola equipo, se marcó como <strong style="color:${VERDE};">pagado</strong> el siguiente ingreso:`, 0) +
      destacado({ etiqueta: "Total con IVA", valor: esc(p.totalConIva), color: VERDE }) +
      grupo([
        { etiqueta: "Proyecto", valor: esc(p.proyecto) },
        { etiqueta: "Cliente / Agencia", valor: esc(p.cliente) },
        { etiqueta: "Empresa", valor: esc(p.empresaLabel) },
        { etiqueta: "Factura", valor: esc(p.factura) },
        { etiqueta: "Monto antes de IVA", valor: esc(p.subtotal) },
        { etiqueta: "Fecha de pago", valor: esc(p.fechaPago) },
        { etiqueta: "Marcado por", valor: esc(p.marcadoPor) },
      ]) +
      botonCentrado(p.ingresosUrl, "Ver ingresos"),
    pie: PIE,
  })
}
