begin;

create extension if not exists pgcrypto with schema extensions;

alter table public.pedidos
  add column if not exists comision_pago_tasa numeric(18,6);

create table if not exists public.tasas_cambio (
  moneda text primary key check (moneda ~ '^[A-Z]{3}$'),
  tasa numeric(18,6) not null check (tasa > 0),
  actualizado_at timestamptz not null default now(),
  actualizado_por uuid references auth.users(id) on delete set null
);

alter table public.tasas_cambio enable row level security;

revoke all on public.tasas_cambio from anon, authenticated;
grant select on public.tasas_cambio to authenticated;

drop policy if exists tasas_cambio_select on public.tasas_cambio;
create policy tasas_cambio_select
on public.tasas_cambio
for select
to authenticated
using (true);

insert into public.tasas_cambio (moneda, tasa)
values
  ('USD', 1),
  ('CUP', 400),
  ('MLC', 1),
  ('EUR', 0.92)
on conflict (moneda) do nothing;

create table if not exists public.seguridad_usuario (
  user_id uuid primary key references auth.users(id) on delete cascade,
  segunda_clave_hash text not null,
  actualizado_at timestamptz not null default now(),
  intentos_fallidos integer not null default 0 check (intentos_fallidos >= 0),
  bloqueado_hasta timestamptz
);

alter table public.seguridad_usuario enable row level security;

revoke all on public.seguridad_usuario from anon, authenticated;

create or replace function public.admin_guardar_tasa_cambio(
  p_moneda text,
  p_tasa numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moneda text := upper(btrim(coalesce(p_moneda, '')));
  v_tasa numeric := p_tasa;
begin
  if auth.uid() is null or not public.vx_is_admin() then
    raise exception 'No autorizado';
  end if;

  if v_moneda !~ '^[A-Z]{3}$' then
    raise exception 'La moneda debe tener tres letras';
  end if;

  if v_tasa is null or v_tasa <= 0 or v_tasa > 1000000 then
    raise exception 'La tasa debe ser un número mayor que cero';
  end if;

  insert into public.tasas_cambio (moneda, tasa, actualizado_at, actualizado_por)
  values (v_moneda, v_tasa, now(), auth.uid())
  on conflict (moneda) do update
  set tasa = excluded.tasa,
      actualizado_at = now(),
      actualizado_por = auth.uid();

  return jsonb_build_object('moneda', v_moneda, 'tasa', v_tasa);
end;
$$;

create or replace function public.vx_segunda_clave_estado()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.seguridad_usuario%rowtype;
begin
  if v_uid is null then
    raise exception 'No autorizado';
  end if;

  select *
  into v_row
  from public.seguridad_usuario
  where user_id = v_uid;

  return jsonb_build_object(
    'activa', found,
    'actualizado_at', v_row.actualizado_at
  );
end;
$$;

create or replace function public.vx_guardar_segunda_clave(
  p_clave text,
  p_actual text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_hash text;
  v_nuevo text;
begin
  if v_uid is null then
    raise exception 'No autorizado';
  end if;

  if p_clave is null or char_length(p_clave) < 8 or char_length(p_clave) > 72 then
    raise exception 'La segunda contraseña debe tener entre 8 y 72 caracteres';
  end if;

  select segunda_clave_hash
  into v_hash
  from public.seguridad_usuario
  where user_id = v_uid;

  if found then
    if p_actual is null or extensions.crypt(p_actual, v_hash) <> v_hash then
      raise exception 'La segunda contraseña actual no es correcta';
    end if;
  end if;

  v_nuevo := extensions.crypt(p_clave, extensions.gen_salt('bf', 12));

  insert into public.seguridad_usuario (
    user_id,
    segunda_clave_hash,
    actualizado_at,
    intentos_fallidos,
    bloqueado_hasta
  )
  values (v_uid, v_nuevo, now(), 0, null)
  on conflict (user_id) do update
  set segunda_clave_hash = excluded.segunda_clave_hash,
      actualizado_at = now(),
      intentos_fallidos = 0,
      bloqueado_hasta = null;

  return jsonb_build_object('activa', true, 'actualizado_at', now());
end;
$$;

create or replace function public.vx_eliminar_segunda_clave(
  p_actual text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_hash text;
begin
  if v_uid is null then
    raise exception 'No autorizado';
  end if;

  select segunda_clave_hash
  into v_hash
  from public.seguridad_usuario
  where user_id = v_uid;

  if not found then
    return jsonb_build_object('activa', false);
  end if;

  if p_actual is null or extensions.crypt(p_actual, v_hash) <> v_hash then
    raise exception 'La segunda contraseña actual no es correcta';
  end if;

  delete from public.seguridad_usuario where user_id = v_uid;

  return jsonb_build_object('activa', false);
end;
$$;

create or replace function public.vx_verificar_segunda_clave(
  p_clave text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.seguridad_usuario%rowtype;
  v_intentos integer;
begin
  if v_uid is null then
    raise exception 'No autorizado';
  end if;

  select *
  into v_row
  from public.seguridad_usuario
  where user_id = v_uid
  for update;

  if not found then
    return jsonb_build_object('ok', true, 'activa', false);
  end if;

  if v_row.bloqueado_hasta is not null and v_row.bloqueado_hasta > now() then
    return jsonb_build_object(
      'ok', false,
      'activa', true,
      'bloqueada', true,
      'message', 'Demasiados intentos. Espera unos minutos antes de volver a intentarlo'
    );
  end if;

  if extensions.crypt(p_clave, v_row.segunda_clave_hash) = v_row.segunda_clave_hash then
    update public.seguridad_usuario
       set intentos_fallidos = 0,
           bloqueado_hasta = null
     where user_id = v_uid;

    return jsonb_build_object('ok', true, 'activa', true);
  end if;

  v_intentos := v_row.intentos_fallidos + 1;

  if v_intentos >= 5 then
    update public.seguridad_usuario
       set intentos_fallidos = 0,
           bloqueado_hasta = now() + interval '15 minutes'
     where user_id = v_uid;

    return jsonb_build_object(
      'ok', false,
      'activa', true,
      'bloqueada', true,
      'message', 'Demasiados intentos. Espera 15 minutos antes de volver a intentarlo'
    );
  end if;

  update public.seguridad_usuario
     set intentos_fallidos = v_intentos
   where user_id = v_uid;

  return jsonb_build_object(
    'ok', false,
    'activa', true,
    'intentos', v_intentos,
    'message', 'Segunda contraseña incorrecta'
  );
end;
$$;

drop function if exists public.admin_marcar_comision_pagada(uuid, text, text, numeric, text, text);

create or replace function public.admin_marcar_comision_pagada(
  p_pedido_id uuid,
  p_moneda text default 'USD',
  p_metodo text default 'Efectivo',
  p_monto numeric default null,
  p_referencia text default null,
  p_nota text default null,
  p_tasa numeric default null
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
    'comision_pago_referencia', v_pedido.comision_pago_referencia,
    'comision_pago_nota', v_pedido.comision_pago_nota
  );
end;
$$;

revoke all on function public.admin_guardar_tasa_cambio(text, numeric) from public, anon;
revoke all on function public.vx_segunda_clave_estado() from public, anon;
revoke all on function public.vx_guardar_segunda_clave(text, text) from public, anon;
revoke all on function public.vx_eliminar_segunda_clave(text) from public, anon;
revoke all on function public.vx_verificar_segunda_clave(text) from public, anon;
revoke all on function public.admin_marcar_comision_pagada(uuid, text, text, numeric, text, text, numeric) from public, anon;

grant execute on function public.admin_guardar_tasa_cambio(text, numeric) to authenticated;
grant execute on function public.vx_segunda_clave_estado() to authenticated;
grant execute on function public.vx_guardar_segunda_clave(text, text) to authenticated;
grant execute on function public.vx_eliminar_segunda_clave(text) to authenticated;
grant execute on function public.vx_verificar_segunda_clave(text) to authenticated;
grant execute on function public.admin_marcar_comision_pagada(uuid, text, text, numeric, text, text, numeric) to authenticated;

notify pgrst, 'reload schema';

commit;
