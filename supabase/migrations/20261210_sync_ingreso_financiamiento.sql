-- El ingreso que sigue a su cotización perdía el financiamiento: al editar la
-- cotización se recalculaba como venta × (1 + markup) y se comía el
-- financiamiento que sí se había cobrado al aprobar (RS3020 Saba Maternidad,
-- 12%: de 398,260.80 bajó a 355,590.00). Ahora usa la misma fórmula que la
-- aprobación: venta × (1 + (markup + financiamiento) / 100). Y un cambio de
-- financiamiento en la cotización también vuelve a sincronizar.

CREATE OR REPLACE FUNCTION public.sync_ingreso_from_quote(p_quote_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_venta numeric;
  v_markup numeric;
  v_financiamiento numeric;
  v_subtotal numeric;
BEGIN
  IF p_quote_id IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM ingresos WHERE quote_id = p_quote_id) THEN RETURN; END IF;

  SELECT coalesce(sum(qi.qty * qi.days * qi.unit_price * (1 + coalesce(qi.released_expense,0)/100.0)), 0)
    INTO v_venta
    FROM quote_items qi
    JOIN quote_sections qs ON qs.id = qi.section_id
    WHERE qs.quote_id = p_quote_id;

  SELECT coalesce(markup_percentage, 0), coalesce(financiamiento_percentage, 0)
    INTO v_markup, v_financiamiento
    FROM quotes WHERE id = p_quote_id;

  v_subtotal := round((v_venta * (1 + (v_markup + v_financiamiento)/100.0))::numeric, 2);

  UPDATE ingresos i
     SET subtotal = v_subtotal,
         iva = round((v_subtotal * 0.16)::numeric, 2),
         updated_at = now()
   WHERE i.quote_id = p_quote_id
     -- Solo mientras el ingreso sigue en producción: facturado o cobrado, el
     -- monto ya es un hecho (CFDI / dinero recibido) y no sigue a la cotización.
     AND i.estatus = 'en_produccion'
     -- Ni cuando ya se partió (factura o pago parcial): el total vive en dos líneas.
     AND NOT EXISTS (
       SELECT 1 FROM ingresos r
        WHERE r.liquidacion_project_id = i.project_id AND r.notas LIKE 'Remanente%'
     )
     AND (i.subtotal IS DISTINCT FROM v_subtotal);  -- evitar escrituras/loops innecesarios
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_quotes_sync_ingreso()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  IF NEW.markup_percentage IS DISTINCT FROM OLD.markup_percentage
     OR NEW.financiamiento_percentage IS DISTINCT FROM OLD.financiamiento_percentage THEN
    PERFORM sync_ingreso_from_quote(NEW.id);
  END IF;
  RETURN NULL;
END;
$function$;
