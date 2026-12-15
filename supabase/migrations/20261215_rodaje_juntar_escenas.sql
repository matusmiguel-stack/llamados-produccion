-- Plan de rodaje: escenas juntas. Dentro del plan de una unidad, varias
-- escenas que se filman de corrido pueden "juntarse": comparten calificación
-- de tomas y lo filmado. Todas las del grupo llevan el mismo uuid en `grupo`.
-- (Las tomas se copian a cada escena del grupo; al separar, cada una conserva
-- las suyas.)
alter table public.rodaje_asignaciones add column if not exists grupo uuid;
create index if not exists rodaje_asignaciones_grupo_idx on public.rodaje_asignaciones (grupo) where grupo is not null;
