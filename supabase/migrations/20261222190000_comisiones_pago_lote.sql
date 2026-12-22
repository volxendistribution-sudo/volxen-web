begin;

create or replace function public.admin_marcar_comisiones_pagadas(
  p_pedido_ids uuid[],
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
  v_ids uuid[];
  v_cantidad integer;
  v_encontrados integer;
  v_actualizados integer;
  v_comision_total numeric;
  v_moneda text := upper(btrim(coalesce(p_moneda, '')));
  v_metodo text := btrim(coalesce(p_metodo, ''));
  v_referencia text := nullif(btrim(coalesce(p_referencia, '')), '');
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_cuenta text := nullif(btrim(coalesce(p_cuenta, '')), '');
  v_monto numeric := p_monto;
begin
  if auth.uid() is null or not public.vx_is_admin() then
    raise exception 'No autorizado';
  end if;

  if p_pedido_ids is null then
    raise exception 'Selecciona al menos una comisión';
  end if;

  v_ids := array(select distinct x from unnest(p_pedido_ids) x where x is not null);
  v_cantidad := coalesce(array_length(v_ids, 1), 0);

  if v_cantidad = 0 then
    raise exception 'Selecciona al menos una comisión';
  end if;

  if v_cantidad > 100 then
    raise exception 'Máximo 100 comisiones por pago';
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

  select count(*), coalesce(sum(comision_monto_usd), 0)
    into v_encontrados, v_comision_total
    from public.pedidos
   where id = any(v_ids)
     and promotor_id is not null
     and comision_estado = 'disponible';

  if v_encontrados <> v_cantidad then
    raise exception 'Una o más comisiones ya no están disponibles para pago';
  end if;

  if v_monto is null and p_tasa is not null then
    v_monto := round(coalesce(v_comision_total, 0) * p_tasa, 2);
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
   where id = any(v_ids)
     and promotor_id is not null
     and comision_estado = 'disponible';

  get diagnostics v_actualizados = row_count;
  if v_actualizados <> v_cantidad then
    raise exception 'Una o más comisiones ya no están disponibles para pago';
  end if;

  return jsonb_build_object(
    'pedido_ids', to_jsonb(v_ids),
    'cantidad', v_cantidad,
    'comision_total_usd', v_comision_total,
    'comision_pago_moneda', v_moneda,
    'comision_pago_metodo', v_metodo,
    'comision_pago_monto', v_monto,
    'comision_pago_tasa', p_tasa,
    'comision_pago_cuenta', v_cuenta,
    'comision_pago_referencia', v_referencia,
    'comision_pago_nota', v_nota
  );
end;
$$;

revoke all on function public.admin_marcar_comisiones_pagadas(uuid[], text, text, numeric, text, text, numeric, text) from public, anon;
grant execute on function public.admin_marcar_comisiones_pagadas(uuid[], text, text, numeric, text, text, numeric, text) to authenticated;

notify pgrst, 'reload schema';

commit;
