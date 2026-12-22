create or replace function public.promotor_pedidos(
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_resultado jsonb;
begin
  if v_uid is null or not (public.vx_is_gestor() or public.vx_is_promotor()) then
    raise exception 'No autorizado';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'codigo', p.codigo,
        'estado', p.estado,
        'nombre_cliente', p.nombre_cliente,
        'email', p.email,
        'telefono', p.telefono,
        'direccion', p.direccion,
        'municipio', p.municipio,
        'total_usd', p.total_usd,
        'created_at', p.created_at,
        'updated_at', p.updated_at,
        'comision_estado', p.comision_estado,
        'comision_porcentaje', p.comision_porcentaje,
        'comision_monto_usd', p.comision_monto_usd,
        'comision_disponible_at', p.comision_disponible_at,
        'comision_pagada_at', p.comision_pagada_at,
        'comision_pago_moneda', p.comision_pago_moneda,
        'comision_pago_metodo', p.comision_pago_metodo,
        'comision_pago_monto', p.comision_pago_monto,
        'comision_pago_tasa', p.comision_pago_tasa,
        'comision_pago_referencia', p.comision_pago_referencia,
        'comision_pago_nota', p.comision_pago_nota,
        'items', (
          select coalesce(
            jsonb_agg(
              jsonb_build_object(
                'producto_nombre', pi.producto_nombre,
                'cantidad', pi.cantidad,
                'precio_unitario', pi.precio_unitario,
                'subtotal', pi.subtotal
              )
              order by pi.created_at
            ),
            '[]'::jsonb
          )
          from public.pedido_items pi
          where pi.pedido_id = p.id
        )
      )
      order by p.created_at desc
    ),
    '[]'::jsonb
  )
  into v_resultado
  from (
    select *
    from public.pedidos
    where promotor_id = v_uid
    order by created_at desc
    limit v_limit
    offset v_offset
  ) p;

  return v_resultado;
end;
$$;

revoke all on function public.promotor_pedidos(integer, integer) from public, anon;
grant execute on function public.promotor_pedidos(integer, integer) to authenticated;
