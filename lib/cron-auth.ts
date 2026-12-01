/**
 * Verifica que la petición venga de un cron nuestro (Vercel Cron o pg_cron),
 * es decir, que traiga `Authorization: Bearer <CRON_SECRET>`.
 *
 * Falla cerrada: si CRON_SECRET no existe o está vacía, nadie pasa. Nunca
 * agregar aquí un valor de respaldo escrito en el código.
 */
export function isCronRequest(req: Request): boolean {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret?.trim()) return false
  return req.headers.get("authorization") === `Bearer ${cronSecret}`
}
