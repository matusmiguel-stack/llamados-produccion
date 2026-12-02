// Correos a proveedores: datos para facturar, factura recibida o rechazada y
// pago realizado.

import {
  correo, destacado, encabezado, esc, grupo, ligaFinanzas, nota, parrafo, pastilla,
  AMBAR, AZUL, FONDO_AMBAR, FONDO_ROJO, FONDO_VERDE, GRUPO, PIE, PIE_DUDAS, ROJO, TINTA, VERDE,
} from "./email-estilo"

const titulo = (t: string) => `<p style="margin:24px 2px 8px;color:${TINTA};font-size:17px;font-weight:700;">${t}</p>`

export function htmlDatosFacturacion(p: {
  proveedorNombre: string
  proveedorConcepto: string // "Actividad — Nombre/Empresa"
  montoStr: string          // monto sin IVA formateado
  proyectoLabel: string
  proyectoCodigo: string
  empresaLabel: string
  empresaRfc: string
  empresaDireccion: string
}): string {
  const ppd = "En la factura especificar que se realizará pago en parcialidades o definido (PPD). En este caso, el proveedor tendrá que mandar el complemento de pago (CFDI), el cual tendrá que contener el folio fiscal (UUID)."
  const li = (html: string, ultimo = false) => `<li style="margin:0 0 ${ultimo ? 0 : 8}px;">${html}</li>`
  const texto = (html: string, arriba = 12) => `<p style="margin:${arriba}px 0 0;color:${TINTA};font-size:14px;line-height:1.6;">${html}</p>`

  return correo({
    titulo: "Instrucciones de facturación",
    encabezado: encabezado({ titulo: "Instrucciones de facturación" }),
    cuerpo:
      parrafo(`Hola <strong>${esc(p.proveedorNombre)}</strong>,`, 0) +
      parrafo("A continuación encontrarás los datos para emitir tu factura:", 6) +
      grupo([
        { etiqueta: "Código de proyecto", valor: `${esc(p.proyectoCodigo)}<br><span style="font-size:14px;font-weight:400;">${esc(p.proyectoLabel)}</span>`, alta: true, fuerte: true },
        { etiqueta: "Concepto", valor: esc(p.proveedorConcepto), alta: true },
        { etiqueta: "Monto a facturar", valor: `${esc(p.montoStr)} <span style="font-size:14px;font-weight:400;">más IVA</span>`, alta: true, fuerte: true },
      ]) +
      grupo([
        { etiqueta: "Razón social", valor: esc(p.empresaLabel), alta: true },
        { etiqueta: "RFC", valor: esc(p.empresaRfc), alta: true },
        { etiqueta: "Domicilio fiscal", valor: esc(p.empresaDireccion), alta: true },
      ], "Facturar a nombre de") +
      titulo("Instrucciones para facturar") + `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${GRUPO};border-radius:14px;border-collapse:separate;">
        <tr><td style="padding:14px 16px;">
          ${texto("A continuación, te hacemos llegar el proceso de facturación y pagos que se llevará a cabo a partir de ahora.", 0)}
          <ol style="margin:12px 0 0;padding-left:20px;color:${TINTA};font-size:14px;line-height:1.6;">
            ${li("En el concepto de la factura se deberá agregar la clave del proyecto (información en este correo).")}
            ${li("Describir el servicio ofrecido a dicho proyecto.")}
            ${li("La cantidad de la factura antes de IVA exactamente como la aprobó el productor al realizar la negociación.")}
            ${li("Todos los requisitos del SAT claros.", true)}
          </ol>
          ${texto(`Las facturas se deberán subir a la página
            <a href="https://app.retrocasaproductora.com/facturas" style="color:${AZUL};text-decoration:none;font-weight:600;">app.retrocasaproductora.com/facturas</a>
            únicamente los días <strong>jueves de 10:00 a.m. a 7:00 p.m.</strong> (hora de la Ciudad de México). En caso de que falte algún dato antes mencionado recibirás un correo automático con la causa por la cual fue rechazada para que se vuelva a ingresar.`)}
          ${texto("El sistema mandará automáticamente la confirmación de la factura junto con la fecha estimada de pago.")}
        </td></tr>
      </table>` +
      titulo("Fechas estimadas de pago") + `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${GRUPO};border-radius:14px;border-collapse:separate;">
        <tr><td style="padding:14px 16px;">
          <ol style="margin:0;padding-left:20px;color:${TINTA};font-size:14px;line-height:1.6;">
            ${li(`Facturas de hasta 10 mil pesos antes de IVA se pagarán a los próximos <strong>30 días hábiles</strong> (no se cuentan fines de semana). ${ppd}`)}
            ${li(`Facturas de 10 mil a 30 mil pesos antes de IVA se pagarán a los próximos <strong>60 días hábiles</strong> (no se cuentan fines de semana). ${ppd}`)}
            ${li(`Facturas de más de 30 mil pesos antes de IVA se pagarán en los próximos <strong>75 días hábiles</strong> (no se cuentan fines de semana). ${ppd}`, true)}
          </ol>
          ${texto("*En todos los casos la fecha de pago se recorre al viernes más próximo, ya que los pagos se liberan los días viernes.")}
          ${texto("*Si hay una forma distinta de pago por la naturaleza del proyecto se verá directamente con el proveedor.", 8)}
        </td></tr>
      </table>` +
      nota(`<strong style="font-size:14px;">*NO SE PODRÁ TERCERIZAR FACTURAS, DEBERÁ SER RECIBO O FACTURA A NOMBRE DEL PROVEEDOR O NOMBRE DE LA EMPRESA QUE DÉ EL SERVICIO.</strong>`, AMBAR, FONDO_AMBAR),
    pie: PIE_DUDAS,
  })
}

export function htmlFacturaAceptada(p: { proveedorNombre: string; proyectoLabel: string; subtotal: string; fechaPago: string }): string {
  return correo({
    titulo: "Factura recibida",
    encabezado: encabezado({ titulo: "Factura recibida", estado: pastilla("Correcta", VERDE, FONDO_VERDE) }),
    cuerpo:
      parrafo(`Hola <strong>${esc(p.proveedorNombre)}</strong>,`, 0) +
      parrafo(`Tu factura fue revisada y es <strong style="color:${VERDE};">correcta</strong>. Quedó programada para pago.`, 6) +
      destacado({ etiqueta: "Fecha estimada de pago", valor: `<span style="font-size:21px;letter-spacing:-0.3px;">${esc(p.fechaPago.charAt(0).toUpperCase() + p.fechaPago.slice(1))}</span>`, color: VERDE }) +
      grupo([
        { etiqueta: "Proyecto", valor: esc(p.proyectoLabel) },
        { etiqueta: "Subtotal sin IVA", valor: esc(p.subtotal), fuerte: true },
      ]),
    pie: PIE_DUDAS,
  })
}

export function htmlFacturaRechazada(p: { proveedorNombre: string; proyectoLabel: string; motivo: string }): string {
  return correo({
    titulo: "Factura rechazada",
    encabezado: encabezado({ titulo: "Factura rechazada" }),
    cuerpo:
      parrafo(`Hola <strong>${esc(p.proveedorNombre)}</strong>,`, 0) +
      parrafo(`Revisamos tu factura${p.proyectoLabel ? ` para el proyecto <strong>${esc(p.proyectoLabel)}</strong>` : ""} y lamentablemente <strong style="color:${ROJO};">no pudo ser aceptada</strong>.`, 6) +
      nota(`<span style="display:block;font-size:13px;color:${ROJO};">Motivo del rechazo</span><span style="display:block;margin-top:3px;color:${TINTA};">${esc(p.motivo)}</span>`, TINTA, FONDO_ROJO, 18) +
      parrafo("Por favor corrige la factura y vuelve a subirla el próximo <strong>jueves</strong>, que es el día de recepción de facturas.", 16),
    pie: PIE_DUDAS,
  })
}

export function htmlPagoRealizado(p: { proveedorNombre: string; proyectoLabel: string; monto: string }): string {
  return correo({
    titulo: "Pago realizado",
    encabezado: encabezado({ titulo: "Pago realizado", apoyo: esc(p.proyectoLabel) }),
    cuerpo:
      parrafo(`Hola <strong>${esc(p.proveedorNombre)}</strong>,`, 0) +
      destacado({ etiqueta: "Monto pagado", valor: `${esc(p.monto)} <span style="font-size:16px;font-weight:500;letter-spacing:0;">+ IVA</span>`, color: VERDE, arriba: 14 }) +
      parrafo(`Te informamos que el pago de tu factura del proyecto <strong>${esc(p.proyectoLabel)}</strong> por <strong>${esc(p.monto)} + IVA</strong> ya fue realizado. Recuerda enviar tu complemento de pago (CFDI) con el folio fiscal (UUID) correspondiente a ${ligaFinanzas}.`, 18),
    pie: PIE,
  })
}
