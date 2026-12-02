"use client"

import { useEffect, type RefObject } from "react"
import { gooTimeline } from "@/lib/goo"
import { onHeaderReveal } from "./stage/bus"

/* Entrada con goo de los textos de una página. Si se entró directo a la página,
   espera a que termine la intro (aparece junto con el menú). */
export function useGooIn(
  root: RefObject<HTMLElement | null>,
  { duration = 1.2, stagger = 0.1, delay = 0.15, onStart }: {
    duration?: number; stagger?: number; delay?: number; onStart?: () => void
  } = {},
) {
  useEffect(() => {
    let tl: ReturnType<typeof gooTimeline> | null = null
    const off = onHeaderReveal(() => {
      onStart?.()
      const els = Array.from(root.current?.querySelectorAll<HTMLElement>("[data-goo]") ?? [])
      tl = gooTimeline(els, "in", { duration, stagger, delay })
    })
    return () => { off(); tl?.kill() }
    // La animación corre una vez por visita a la página
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
