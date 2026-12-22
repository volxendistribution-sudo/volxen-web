-- El panel de gestor también atiende a cuentas con rol promotor.
-- Permite que esas cuentas lean el catálogo con columnas internas mediante el RPC.

begin;

create or replace function public.vx_productos_gestion(p_solo_disponibles boolean default false)
returns setof public.productos
language plpgsql
security definer
set search_path = public
as $$
begin
    if not (public.vx_is_admin() or public.vx_is_gestor() or public.vx_is_promotor()) then
        raise exception 'No autorizado' using errcode = '42501';
    end if;

    if public.vx_is_admin() then
        return query
            select p.*
              from public.productos p
             where (not coalesce(p_solo_disponibles, false) or p.disponibilidad = 'disponible')
             order by p.created_at desc;
    else
        return query
            select p.*
              from public.productos p
             where p.disponibilidad = 'disponible'
             order by p.created_at desc;
    end if;
end;
$$;

revoke all on function public.vx_productos_gestion(boolean) from public, anon;
grant execute on function public.vx_productos_gestion(boolean) to authenticated;

notify pgrst, 'reload schema';

commit;
