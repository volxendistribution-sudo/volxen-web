-- Protege las columnas internas de productos (costo, comisión y margen).
-- El catálogo público usa la vista productos_publicos; admin y gestor leen
-- las columnas internas mediante el RPC vx_productos_gestion.

begin;

revoke select on public.productos from anon, authenticated;

do $$
declare
    v_public_cols text;
begin
    select string_agg(format('%I', column_name), ', ' order by ordinal_position)
      into v_public_cols
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'productos'
       and column_name not in ('precio_volxen', 'comision_fija_usd', 'margen_max_porcentaje');

    if v_public_cols is null then
        raise exception 'No se encontraron columnas públicas en public.productos';
    end if;

    execute 'drop view if exists public.productos_publicos';
    execute 'create view public.productos_publicos with (security_barrier = true) as select '
        || v_public_cols || ' from public.productos where activo = true';
end $$;

revoke all on public.productos_publicos from public, anon, authenticated;
grant select on public.productos_publicos to anon, authenticated;

create or replace function public.vx_productos_gestion(p_solo_disponibles boolean default false)
returns setof public.productos
language plpgsql
security definer
set search_path = public
as $$
begin
    if not (public.vx_is_admin() or public.vx_is_gestor()) then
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

commit;
