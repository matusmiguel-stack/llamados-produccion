"use client"

import { useRef } from "react"
import PageTransition from "@/components/PageTransition"
import { useGooIn } from "@/components/useGooIn"
import { useScrollExit } from "@/components/useScrollExit"
import styles from "./nosotros.module.css"

export default function NosotrosContent() {
  const root = useRef<HTMLDivElement>(null)

  // Scroll o swipe: abajo → Proyectos, arriba → regresa a Home
  useScrollExit("/proyectos", "/")
  useGooIn(root)

  return (
    <PageTransition>
      <div ref={root} className={styles.wrap}>
        {/* Con nombre propio para que al salir se desvanezca en su lugar (globals.css) */}
        <div className={styles.shade} style={{ viewTransitionName: "nosotros-fondo" }} aria-hidden />
        <div className={styles.content}>
          <h1 className={styles.title}><span data-goo data-goo-max="12.8">Nosotros</span></h1>
          <div className={styles.lead}>
            <p data-goo>
              Somos una fusión de Agencia creativa y Casa Productora, los clientes son nuestros aliados
              y con ellos hacemos equipo para poder realizar campañas publicitarias, pero principalmente
              para contar sus historias a través de contenidos para cualquier plataforma off y online.
            </p>
            <p data-goo>
              Historias que han ido cambiando, evolucionando y reinventándose al igual que nosotros,
              porque estamos seguros que al final, son estas historias las que nos hacen creer que en
              Retro…
            </p>
          </div>
        </div>
      </div>
    </PageTransition>
  )
}
