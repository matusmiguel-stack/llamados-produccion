import Contacto from "./Contacto"

/* Propuesta de la nueva sección de Contacto: no está en el menú ni se indexa.
   Si se aprueba, reemplaza a /contacto. */
export const metadata = { title: "Contacto", robots: { index: false, follow: false } }

export default function ContactoPropuestaPage() {
  return <Contacto />
}
