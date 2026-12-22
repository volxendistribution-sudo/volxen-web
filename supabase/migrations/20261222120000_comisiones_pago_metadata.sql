-- Fase 2 · Pago de comisiones con moneda/método y vencimiento de garantía
-- Añade metadatos al pago de comisiones y expone la garantía al panel del gestor.

begin;

alter table public.pedidos
  add column if not exists comision_pago_moneda text,
  add column if not exists comision_pago_metodo text,
  add column if not exists comision_pago_monto numeric(14,2),
  add column if not exists comision_pago_referencia text,
  add column if not exists comision_pago_nota text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'pedidos_comision_pago_monto_check'
      and conrelid = 'public.pedidos'::regclass
  ) then
    alter table public.pedidos
      add constraint pedidos_comision_pago_monto_check
      check (comision_pago_monto is null or comision_pago_monto >= 0);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'pedidos_comision_pago_texto_check'
      and conrelid = 'public.pedidos'::regclass
  ) then
    alter table public.pedidos
      add constraint pedidos_comision_pago_texto_check
      check (
        (comision_pago_moneda is null or char_length(comision_pago_moneda) between 1 and 12)
        and (comision_pago_metodo is null or char_length(comision_pago_metodo) between 1 and 60)
        and (comision_pago_referencia is null or char_length(comision_pago_referencia) <= 120)
        and (comision_pago_nota is null or char_length(comision_pago_nota) <= 500)
      );
  end if;
end;
$$;

create or replace function public.vx_sync_comision_pedido()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.promotor_id is null then
    new.comision_porcentaje := null;
    new.comision_monto_usd := null;
    new.comision_estado := 'pendiente';
    new.comision_disponible_at := null;
    new.comision_pagada_at := null;
    new.comision_pagada_por := null;
    new.comision_pago_moneda := null;
    new.comision_pago_metodo := null;
    new.comision_pago_monto := null;
    new.comision_pago_referencia := null;
    new.comision_pago_nota := null;
    return new;
  end if;

  if new.comision_estado = 'pagada' then
    return new;
  end if;

  if new.estado = 'Cancelado' then
    new.comision_estado := 'cancelada';
    new.comision_disponible_at := null;
  elsif new.estado = 'Entregado' then
    if new.comision_estado in ('pendiente', 'cancelada') then
      new.comision_monto_usd := coalesce(
        new.comision_monto_usd,
        round(new.total_usd * coalesce(new.comision_porcentaje, 0) / 100, 2)
      );
      new.comision_estado := 'disponible';
      new.comision_disponible_at := coalesce(new.comision_disponible_at, now());
    end if;
  elsif new.comision_estado = 'disponible' then
    new.comision_estado := 'pendiente';
    new.comision_disponible_at := null;
  end if;

  return new;
end;
$$;

drop trigger if exists pedidos_sync_comision on public.pedidos;
create trigger pedidos_sync_comision
before update of estado, promotor_id, comision_estado, total_usd, comision_porcentaje, comision_monto_usd
on public.pedidos
for each row execute function public.vx_sync_comision_pedido();

create or replace function public.admin_asignar_promotor(
  p_pedido_id uuid,
  p_promotor_id uuid,
  p_comision_porcentaje numeric default null,
  p_comision_monto_usd numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pedido public.pedidos%rowtype;
  v_rol text;
  v_porcentaje numeric;
  v_monto numeric;
  v_estado text;
begin
  if auth.uid() is null or not public.vx_is_admin() then
    raise exception 'No autorizado';
  end if;

  if p_pedido_id is null then
    raise exception 'El pedido es obligatorio';
  end if;

  select *
  into v_pedido
  from public.pedidos
  where id = p_pedido_id
  for update;

  if v_pedido.id is null then
    raise exception 'El pedido no existe';
  end if;

  if v_pedido.comision_estado = 'pagada' then
    raise exception 'La comisión de este pedido ya fue pagada';
  end if;

  if p_promotor_id is null then
    update public.pedidos
       set promotor_id = null,
           comision_porcentaje = null,
           comision_monto_usd = null,
           comision_estado = 'pendiente',
           comision_disponible_at = null,
           comision_pagada_at = null,
           comision_pagada_por = null,
           comision_pago_moneda = null,
           comision_pago_metodo = null,
           comision_pago_monto = null,
           comision_pago_referencia = null,
           comision_pago_nota = null
     where id = p_pedido_id;

    return jsonb_build_object(
      'pedido_id', p_pedido_id,
      'promotor_id', null,
      'comision_estado', 'pendiente',
      'comision_monto_usd', null
    );
  end if;

  select r.role
  into v_rol
  from public.user_roles r
  where r.user_id = p_promotor_id
    and r.is_active;

  if v_rol is null or v_rol not in ('gestor', 'promotor') then
    raise exception 'El usuario no tiene rol de gestor o promotor';
  end if;

  select p.comision_porcentaje
  into v_porcentaje
  from public.promotores p
  where p.user_id = p_promotor_id;

  v_porcentaje := coalesce(p_comision_porcentaje, v_porcentaje, 0);

  if v_porcentaje < 0 or v_porcentaje > 100 then
    raise exception 'El porcentaje de comisión debe estar entre 0 y 100';
  end if;

  v_monto := coalesce(
    p_comision_monto_usd,
    round(v_pedido.total_usd * v_porcentaje / 100, 2)
  );

  if v_monto < 0 then
    raise exception 'El monto de la comisión no puede ser negativo';
  end if;

  v_estado := case
    when v_pedido.estado = 'Cancelado' then 'cancelada'
    when v_pedido.estado = 'Entregado' then 'disponible'
    else 'pendiente'
  end;

  update public.pedidos
     set promotor_id = p_promotor_id,
         comision_porcentaje = v_porcentaje,
         comision_monto_usd = v_monto,
         comision_estado = v_estado,
         comision_disponible_at = case when v_estado = 'disponible' then now() else null end,
         comision_pagada_at = null,
         comision_pagada_por = null,
         comision_pago_moneda = null,
         comision_pago_metodo = null,
         comision_pago_monto = null,
         comision_pago_referencia = null,
         comision_pago_nota = null
   where id = p_pedido_id;

  return jsonb_build_object(
    'pedido_id', p_pedido_id,
    'promotor_id', p_promotor_id,
    'comision_porcentaje', v_porcentaje,
    'comision_monto_usd', v_monto,
    'comision_estado', v_estado
  );
end;
$$;

drop function if exists public.admin_marcar_comision_pagada(uuid);
drop function if exists public.admin_marcar_comision_pagada(uuid, text, text, numeric, text, text);

create or replace function public.admin_marcar_comision_pagada(
  p_pedido_id uuid,
  p_moneda text default 'USD',
  p_metodo text default 'Efectivo',
  p_monto numeric default null,
  p_referencia text default null,
  p_nota text default null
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

  if p_monto is not null and p_monto < 0 then
    raise exception 'El monto pagado no puede ser negativo';
  end if;

  if v_referencia is not null and char_length(v_referencia) > 120 then
    raise exception 'La referencia del pago es demasiado larga';
  end if;

  if v_nota is not null and char_length(v_nota) > 500 then
    raise exception 'La nota del pago es demasiado larga';
  end if;

  update public.pedidos
     set comision_estado = 'pagada',
         comision_pagada_at = now(),
         comision_pagada_por = auth.uid(),
         comision_pago_moneda = v_moneda,
         comision_pago_metodo = v_metodo,
         comision_pago_monto = p_monto,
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
    'comision_pago_referencia', v_pedido.comision_pago_referencia,
    'comision_pago_nota', v_pedido.comision_pago_nota
  );
end;
$$;

create or replace function public.vx_garantia_vence_at(p_garantia text, p_start timestamptz)
returns timestamptz
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_text text := lower(translate(coalesce(p_garantia, ''), 'áéíóúüÁÉÍÓÚÜ', 'aeiouuAEIOUU'));
  v_row record;
  v_amount numeric;
  v_months numeric;
  v_days numeric;
  v_best_months numeric := 0;
  v_best_days numeric := 0;
  v_best_score numeric := -1;
  v_score numeric;
begin
  if p_start is null or btrim(v_text) = '' or v_text ~ 'sin garantia|no incluye garantia' then
    return null;
  end if;

  for v_row in
    select regexp_matches(v_text, '([0-9]+([.,][0-9]+)?)\s*(anos?|meses|mes|semanas?|dias?)', 'g') as match
  loop
    v_amount := replace(v_row.match[1], ',', '.')::numeric;
    if v_amount is null or v_amount <= 0 then
      continue;
    end if;

    v_months := 0;
    v_days := 0;
    if v_row.match[3] like 'ano%' then
      v_months := v_amount * 12;
    elsif v_row.match[3] like 'mes%' then
      v_months := v_amount;
    elsif v_row.match[3] like 'semana%' then
      v_days := v_amount * 7;
    else
      v_days := v_amount;
    end if;

    v_score := v_months * 30 + v_days;
    if v_score > v_best_score then
      v_best_score := v_score;
      v_best_months := v_months;
      v_best_days := v_days;
    end if;
  end loop;

  if v_best_score < 0 then
    return null;
  end if;

  return p_start + make_interval(
    months => floor(v_best_months)::integer,
    days => round((v_best_months - floor(v_best_months)) * 30 + v_best_days)::integer
  );
end;
$$;

create or replace function public.consultar_garantia(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido_id uuid;
  v_codigo text;
  v_estado text;
  v_created_at timestamptz;
  v_total numeric;
  v_garantia text;
  v_gestor text;
  v_activado_at timestamptz;
  v_entregado_at timestamptz;
  v_vence_at timestamptz;
  v_items jsonb;
begin
  if p_token is null or length(btrim(p_token)) < 64 then
    raise exception 'Certificado no válido';
  end if;

  select
    p.id,
    p.codigo,
    p.estado,
    p.created_at,
    p.total_usd,
    p.garantia,
    p.gestor_nombre,
    g.activado_at
  into
    v_pedido_id,
    v_codigo,
    v_estado,
    v_created_at,
    v_total,
    v_garantia,
    v_gestor,
    v_activado_at
  from public.pedidos p
  join public.pedido_garantias g on g.pedido_id = p.id
  where g.token = btrim(p_token)
    and g.activo = true
    and p.estado = 'Entregado';

  if not found then
    raise exception 'Certificado no válido o inactivo';
  end if;

  select ph.created_at
  into v_entregado_at
  from public.pedido_historial ph
  where ph.pedido_id = v_pedido_id
    and ph.estado = 'Entregado'
  order by ph.created_at desc
  limit 1;

  v_vence_at := public.vx_garantia_vence_at(v_garantia, coalesce(v_entregado_at, v_activado_at));
  if v_vence_at is not null and v_vence_at < now() then
    raise exception 'Certificado vencido';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'producto_nombre', pi.producto_nombre,
        'cantidad', pi.cantidad,
        'garantia', nullif(btrim(pi.garantia), '')
      )
      order by pi.created_at
    ),
    '[]'::jsonb
  )
  into v_items
  from public.pedido_items pi
  where pi.pedido_id = v_pedido_id;

  return jsonb_build_object(
    'codigo', v_codigo,
    'estado', v_estado,
    'fecha_pedido', v_created_at,
    'fecha_entrega', v_entregado_at,
    'vence_at', v_vence_at,
    'total_usd', v_total,
    'garantia', nullif(btrim(v_garantia), ''),
    'comercial', coalesce(nullif(btrim(v_gestor), ''), 'VOLXEN'),
    'productos', v_items
  );
end;
$$;

create or replace function public.promotor_garantia_pedido(p_pedido_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_activado_at timestamptz;
  v_garantia text;
  v_vence_at timestamptz;
begin
  if v_uid is null or not (public.vx_is_gestor() or public.vx_is_promotor()) then
    raise exception 'No autorizado';
  end if;

  if not exists (
    select 1
    from public.pedidos p
    where p.id = p_pedido_id
      and p.promotor_id = v_uid
  ) then
    raise exception 'No autorizado';
  end if;

  select g.token, g.activado_at, p.garantia
  into v_token, v_activado_at, v_garantia
  from public.pedidos p
  join public.pedido_garantias g on g.pedido_id = p.id
  where p.id = p_pedido_id
    and p.promotor_id = v_uid
    and p.estado = 'Entregado'
    and g.activo = true;

  if v_token is null then
    return jsonb_build_object('activo', false);
  end if;

  v_vence_at := public.vx_garantia_vence_at(v_garantia, v_activado_at);
  if v_vence_at is not null and v_vence_at < now() then
    return jsonb_build_object(
      'activo', false,
      'vencida', true,
      'vence_at', v_vence_at
    );
  end if;

  return jsonb_build_object(
    'activo', true,
    'token', v_token,
    'activado_at', v_activado_at,
    'garantia', nullif(btrim(v_garantia), ''),
    'vence_at', v_vence_at
  );
end;
$$;

revoke all on function public.vx_garantia_vence_at(text, timestamptz) from public, anon, authenticated;
revoke all on function public.admin_asignar_promotor(uuid, uuid, numeric, numeric) from public, anon;
revoke all on function public.admin_marcar_comision_pagada(uuid, text, text, numeric, text, text) from public, anon;
revoke all on function public.promotor_garantia_pedido(uuid) from public, anon;

grant execute on function public.admin_asignar_promotor(uuid, uuid, numeric, numeric) to authenticated;
grant execute on function public.admin_marcar_comision_pagada(uuid, text, text, numeric, text, text) to authenticated;
grant execute on function public.promotor_garantia_pedido(uuid) to authenticated;

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'pedidos'
      and column_name = 'comision_pago_moneda'
  ) then
    raise exception 'Falta pedidos.comision_pago_moneda';
  end if;

  if to_regprocedure('public.admin_marcar_comision_pagada(uuid,text,text,numeric,text,text)') is null then
    raise exception 'Falta admin_marcar_comision_pagada con metadatos de pago';
  end if;
end;
$$;

commit;
