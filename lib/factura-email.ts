// Correo al cliente con su factura (PDF + XML adjuntos), enviado por la app
// con Resend en lugar del correo genérico de Facturapi. Mismo estilo que el
// resto de avisos de la app (lib/email-estilo.ts).
import { Resend } from "resend"
import { correo, destacado, encabezado, esc, grupo, parrafo } from "./email-estilo"

const EMPRESA_NOMBRE: Record<string, string> = { retro_studio: "Retro Studio", retro_films: "Retro Films" }
// Las respuestas del cliente le llegan a finanzas, que además recibe copia
const FINANZAS = "finanzas@retrocasaproductora.com"

const money = (n: number) => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(n)

function html(p: { emisor: string; numero: string; receptor: string; total: number; uuid: string | null }): string {
  return correo({
    titulo: `Factura ${p.numero}`,
    encabezado: encabezado({ titulo: `Factura ${esc(p.numero)}`, apoyo: esc(p.emisor) }),
    cuerpo:
      parrafo("Hola,", 0) +
      parrafo(`Te compartimos la factura de <strong>${esc(p.emisor)}</strong>. Adjuntamos el PDF y el XML.`, 6) +
      destacado({ etiqueta: "Total", valor: money(p.total) }) +
      grupo([
        { etiqueta: "Folio", valor: esc(p.numero) },
        { etiqueta: "Facturado a", valor: esc(p.receptor) },
        p.uuid ? { etiqueta: "Folio fiscal", valor: `<span style="font-family:Menlo,Consolas,monospace;font-size:13px;word-break:break-all;">${esc(p.uuid)}</span>`, alta: true } : null,
      ]) +
      parrafo("Cualquier duda, responde a este correo.", 18),
    pie: p.emisor === "Retro Casa Productora" ? p.emisor : `${esc(p.emisor)}, Retro Casa Productora`,
  })
}

// `para` acepta varios correos separados por coma o punto y coma.
export async function enviarFacturaCliente(p: {
  para: string
  empresa: string
  numero: string
  receptor: string
  total: number
  uuid: string | null
  pdf: Buffer
  xml: Buffer
}): Promise<void> {
  const to = p.para.split(/[,;]/).map(s => s.trim()).filter(Boolean)
  if (to.length === 0) throw new Error("Sin destinatario")
  const emisor = EMPRESA_NOMBRE[p.empresa] || "Retro Casa Productora"
  const archivo = p.numero.replace(/[^a-zA-Z0-9._-]/g, "_")
  const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from: `${emisor} <news@retrocasaproductora.com>`,
    to,
    cc: [FINANZAS],
    replyTo: FINANZAS,
    subject: `Factura ${p.numero} · ${emisor}`,
    html: html({ emisor, numero: p.numero, receptor: p.receptor, total: p.total, uuid: p.uuid }),
    attachments: [
      { filename: `${archivo}.pdf`, content: p.pdf.toString("base64") },
      { filename: `${archivo}.xml`, content: p.xml.toString("base64") },
    ],
  })
  if (error) throw new Error(error.message)
}
