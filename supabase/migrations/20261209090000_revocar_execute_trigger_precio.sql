-- El trigger no necesita EXECUTE directo: PostgreSQL no exige el privilegio
-- EXECUTE al rol que dispara un trigger; la función solo debe invocarse a
-- través del trigger de la tabla, no como RPC pública.
revoke all on function public.gestor_precio_guardado_validar()
  from public, anon, authenticated;

notify pgrst, 'reload schema';
