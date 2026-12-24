create table if not exists public.turnstile_config (
  id integer primary key check (id = 1),
  activo boolean not null default false,
  secreto text check (secreto is null or length(secreto) >= 32),
  actualizado_at timestamptz not null default now()
);

insert into public.turnstile_config (id, activo, secreto)
values (1, false, null)
on conflict (id) do nothing;

alter table public.turnstile_config enable row level security;
revoke all on public.turnstile_config from public, anon, authenticated;

create or replace function public.vx_turnstile_activo()
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select coalesce((select activo from public.turnstile_config where id = 1), false);
$$;

create or replace function public.vx_turnstile_prueba_valida(p_prueba text)
returns boolean
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
declare
  v_partes text[];
  v_expira_texto text;
  v_nonce text;
  v_firma text;
  v_esperada text;
  v_secreto text;
  v_expira bigint;
  v_ahora bigint := extract(epoch from now())::bigint;
begin
  if p_prueba is null or length(btrim(p_prueba)) > 512 then
    return false;
  end if;

  v_partes := string_to_array(btrim(p_prueba), '.');
  if coalesce(array_length(v_partes, 1), 0) <> 4 or v_partes[1] <> 'v1' then
    return false;
  end if;

  v_expira_texto := v_partes[2];
  v_nonce := v_partes[3];
  v_firma := v_partes[4];

  if v_expira_texto !~ '^[0-9]{10,12}$'
     or v_nonce !~ '^[0-9a-f]{32}$'
     or v_firma !~ '^[0-9a-f]{64}$' then
    return false;
  end if;

  v_expira := v_expira_texto::bigint;
  if v_expira < v_ahora - 30 or v_expira > v_ahora + 300 then
    return false;
  end if;

  select secreto
    into v_secreto
    from public.turnstile_config
   where id = 1;

  if v_secreto is null or length(v_secreto) < 32 then
    return false;
  end if;

  v_esperada := encode(
    extensions.hmac('v1.' || v_expira_texto || '.' || v_nonce, v_secreto, 'sha256'),
    'hex'
  );

  return v_esperada = v_firma;
end;
$$;

create or replace function public.vx_turnstile_exigir(p_contexto text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_headers jsonb := '{}'::jsonb;
  v_prueba text;
begin
  if not public.vx_turnstile_activo() then
    return;
  end if;

  begin
    v_headers := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;

  v_prueba := v_headers ->> 'x-vx-turnstile';
  if not public.vx_turnstile_prueba_valida(v_prueba) then
    raise exception 'Verificación de seguridad requerida o expirada. Recarga la página e inténtalo de nuevo.';
  end if;
end;
$$;

create or replace function public.vx_bot_exigir(p_contexto text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_headers jsonb := '{}'::jsonb;
  v_token text;
begin
  if not public.vx_bot_activo() then
    return;
  end if;

  begin
    v_headers := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;

  v_token := v_headers ->> 'x-vx-bot';
  if not public.vx_bot_token_valido(v_token) then
    raise exception 'Verificación anti-bot requerida. Recarga la página e inténtalo de nuevo.';
  end if;

  perform public.vx_turnstile_exigir(p_contexto);
end;
$$;

revoke all on function public.vx_turnstile_activo() from public, anon, authenticated;
revoke all on function public.vx_turnstile_prueba_valida(text) from public, anon, authenticated;
revoke all on function public.vx_turnstile_exigir(text) from public, anon, authenticated;
revoke all on function public.vx_bot_exigir(text) from public, anon, authenticated;
