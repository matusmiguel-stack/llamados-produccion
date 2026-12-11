"use client"
import { useEffect, useState } from "react"
import { supabase } from "./supabase"
import { COMISION_COLS, type Comision } from "./comisiones"

const VACIO: Comision[] = []

/** Comisiones colgadas de una cotización (vacío si no hay o no hay permiso). */
export function useComisiones(quoteId: string | null | undefined): Comision[] {
  // Se guardan junto con la cotización a la que pertenecen: si cambia, no se
  // muestran las de la anterior mientras llegan las nuevas.
  const [estado, setEstado] = useState<{ quoteId: string; comisiones: Comision[] } | null>(null)
  useEffect(() => {
    if (!quoteId) return
    let cancel = false
    supabase.from("comisiones").select(COMISION_COLS).eq("quote_id", quoteId).order("created_at")
      .then(({ data }: { data: unknown[] | null }) => {
        if (!cancel) setEstado({ quoteId, comisiones: (data || []) as Comision[] })
      })
    return () => { cancel = true }
  }, [quoteId])
  return quoteId && estado?.quoteId === quoteId ? estado.comisiones : VACIO
}
