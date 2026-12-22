begin;

alter table public.pedidos
  add column if not exists comision_pago_cuenta text;

drop function if exists public.admin_marcar_comision_pagada(uuid, text, text, numeric, text, text, numeric);

create or replace function public.admin_marcar_comision_pagada(
  p_pedido_id uuid,
  p_moneda text default 'USD',
  p_metodo text default 'Efectivo',
  p_monto numeric default null,
  p_referencia text default null,
  p_nota text default null,
  p_tasa numeric default null,
  p_cuenta text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pedido public.pedidos%rowtype;
  v_moneda text := upper(btrim(coalesce(p_moneda, '')));
  v_metodo text := btrim(coalesce(p_metodo, ''));
  v_referencia text := nullif(btrim(coalesce(p_referencia, '')), '');
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_cuenta text := nullif(btrim(coalesce(p_cuenta, '')), '');
  v_comision numeric;
  v_monto numeric := p_monto;
begin
  if auth.uid() is null or not public.vx_is_admin() then
    raise exception 'No autorizado';
  end if;

  if p_pedido_id is null then
    raise exception 'El pedido es obligatorio';
  end if;

  if v_moneda = '' or char_length(v_moneda) > 12 then
    raise exception 'Indica una moneda válida para el pago';
  end if;

  if v_metodo = '' or char_length(v_metodo) > 60 then
    raise exception 'Indica un método de pago válido';
  end if;

  if p_tasa is not null and (p_tasa <= 0 or p_tasa > 1000000) then
    raise exception 'La tasa de cambio no es válida';
  end if;

  if v_cuenta is not null and char_length(v_cuenta) > 120 then
    raise exception 'El número de cuenta es demasiado largo';
  end if;

  if v_referencia is not null and char_length(v_referencia) > 120 then
    raise exception 'La referencia del pago es demasiado larga';
  end if;

  if v_nota is not null and char_length(v_nota) > 500 then
    raise exception 'La nota del pago es demasiado larga';
  end if;

  select comision_monto_usd
  into v_comision
  from public.pedidos
  where id = p_pedido_id
    and promotor_id is not null
    and comision_estado = 'disponible'
  for update;

  if not found then
    raise exception 'La comisión no está disponible para pago';
  end if;

  if v_monto is null and p_tasa is not null then
    v_monto := round(coalesce(v_comision, 0) * p_tasa, 2);
  end if;

  if v_monto is not null and v_monto < 0 then
    raise exception 'El monto pagado no puede ser negativo';
  end if;

  update public.pedidos
     set comision_estado = 'pagada',
         comision_pagada_at = now(),
         comision_pagada_por = auth.uid(),
         comision_pago_moneda = v_moneda,
         comision_pago_metodo = v_metodo,
         comision_pago_monto = v_monto,
         comision_pago_tasa = p_tasa,
         comision_pago_cuenta = v_cuenta,
         comision_pago_referencia = v_referencia,
         comision_pago_nota = v_nota
   where id = p_pedido_id
     and promotor_id is not null
     and comision_estado = 'disponible'
  returning * into v_pedido;

  if v_pedido.id is null then
    raise exception 'La comisión no está disponible para pago';
  end if;

  return jsonb_build_object(
    'pedido_id', v_pedido.id,
    'comision_estado', v_pedido.comision_estado,
    'comision_monto_usd', v_pedido.comision_monto_usd,
    'comision_pagada_at', v_pedido.comision_pagada_at,
    'comision_pago_moneda', v_pedido.comision_pago_moneda,
    'comision_pago_metodo', v_pedido.comision_pago_metodo,
    'comision_pago_monto', v_pedido.comision_pago_monto,
    'comision_pago_tasa', v_pedido.comision_pago_tasa,
    'comision_pago_cuenta', v_pedido.comision_pago_cuenta,
    'comision_pago_referencia', v_pedido.comision_pago_referencia,
    'comision_pago_nota', v_pedido.comision_pago_nota
  );
end;
$$;

revoke all on function public.admin_marcar_comision_pagada(uuid, text, text, numeric, text, text, numeric, text) from public, anon;
grant execute on function public.admin_marcar_comision_pagada(uuid, text, text, numeric, text, text, numeric, text) to authenticated;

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
        'comision_pago_cuenta', p.comision_pago_cuenta,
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

notify pgrst, 'reload schema';

commit;
