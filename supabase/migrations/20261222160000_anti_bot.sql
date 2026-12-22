-- Protección anti-bot para los formularios públicos y límites de frecuencia
-- en la base de datos.
--
-- El reto es un proof-of-work firmado con un secreto que solo vive en la base
-- de datos. El cliente resuelve el reto y envía el token en la cabecera
-- x-vx-bot. Mientras bot_config.activo sea false solo se aplican los límites
-- de frecuencia; al activarlo se exige además el token válido.

create table if not exists public.bot_config (
  id integer primary key check (id = 1),
  activo boolean not null default false,
  dificultad integer not null default 3 check (dificultad between 1 and 5),
  secreto text not null,
  actualizado_at timestamptz not null default now()
);

insert into public.bot_config (id, activo, dificultad, secreto)
values (1, false, 3, encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (id) do nothing;

alter table public.bot_config enable row level security;
revoke all on public.bot_config from public, anon, authenticated;

create table if not exists public.bot_limites (
  clave text primary key,
  ventana timestamptz not null default now(),
  intentos integer not null default 0
);

alter table public.bot_limites enable row level security;
revoke all on public.bot_limites from public, anon, authenticated;

create or replace function public.vx_bot_activo()
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select coalesce((select activo from public.bot_config where id = 1), false);
$$;

create or replace function public.vx_bot_dificultad()
returns integer
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select coalesce((select dificultad from public.bot_config where id = 1), 3);
$$;

create or replace function public.vx_bot_ip()
returns text
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
declare
  v_headers jsonb := '{}'::jsonb;
  v_ip text := '';
begin
  begin
    v_headers := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;

  v_ip := coalesce(
    nullif(btrim(v_headers ->> 'cf-connecting-ip'), ''),
    nullif(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), ''),
    nullif(btrim(v_headers ->> 'x-real-ip'), ''),
    ''
  );

  return left(v_ip, 64);
end;
$$;

create or replace function public.vx_bot_limitar(
  p_clave text,
  p_limite integer,
  p_ventana_segundos integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_intentos integer;
  v_limite integer := greatest(1, coalesce(p_limite, 10));
  v_ventana integer := greatest(1, coalesce(p_ventana_segundos, 600));
begin
  if p_clave is null or btrim(p_clave) = '' then
    return;
  end if;

  insert into public.bot_limites (clave, ventana, intentos)
  values (left(p_clave, 200), now(), 1)
  on conflict (clave) do update
    set intentos = case
          when public.bot_limites.ventana < now() - (v_ventana * interval '1 second')
            then 1
          else public.bot_limites.intentos + 1
        end,
        ventana = case
          when public.bot_limites.ventana < now() - (v_ventana * interval '1 second')
            then now()
          else public.bot_limites.ventana
        end
  returning intentos into v_intentos;

  if v_intentos > v_limite then
    raise exception 'Demasiados intentos. Espera unos minutos antes de volver a intentarlo.';
  end if;
end;
$$;

create or replace function public.vx_bot_reto()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_secreto text;
  v_dificultad integer;
  v_nonce text;
  v_expira bigint;
  v_firma text;
  v_ip text := public.vx_bot_ip();
begin
  select secreto, dificultad
    into v_secreto, v_dificultad
    from public.bot_config
   where id = 1;

  if v_secreto is null then
    raise exception 'La protección anti-bot no está configurada';
  end if;

  if v_ip <> '' then
    perform public.vx_bot_limitar('reto:ip:' || md5(v_ip), 60, 60);
  end if;

  v_nonce := encode(extensions.gen_random_bytes(12), 'hex');
  v_expira := extract(epoch from now())::bigint + 300;
  v_firma := encode(extensions.hmac(v_nonce || '.' || v_expira::text, v_secreto, 'sha256'), 'hex');

  return jsonb_build_object(
    'nonce', v_nonce,
    'expira', v_expira,
    'firma', v_firma,
    'dificultad', v_dificultad
  );
end;
$$;

create or replace function public.vx_bot_token_valido(p_token text)
returns boolean
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
declare
  v_partes text[];
  v_nonce text;
  v_expira_texto text;
  v_expira bigint;
  v_firma text;
  v_respuesta text;
  v_secreto text;
  v_dificultad integer;
  v_esperada text;
  v_hash text;
begin
  if p_token is null or length(btrim(p_token)) > 512 then
    return false;
  end if;

  v_partes := string_to_array(btrim(p_token), '.');
  if coalesce(array_length(v_partes, 1), 0) <> 4 then
    return false;
  end if;

  v_nonce := v_partes[1];
  v_expira_texto := v_partes[2];
  v_firma := v_partes[3];
  v_respuesta := v_partes[4];

  if v_nonce !~ '^[0-9a-f]{24}$'
     or v_expira_texto !~ '^[0-9]{10,12}$'
     or v_firma !~ '^[0-9a-f]{64}$'
     or v_respuesta !~ '^[0-9]{1,12}$' then
    return false;
  end if;

  v_expira := v_expira_texto::bigint;
  if v_expira < extract(epoch from now())::bigint
     or v_expira > extract(epoch from now())::bigint + 600 then
    return false;
  end if;

  select secreto, dificultad
    into v_secreto, v_dificultad
    from public.bot_config
   where id = 1;

  if v_secreto is null then
    return false;
  end if;

  v_esperada := encode(extensions.hmac(v_nonce || '.' || v_expira_texto, v_secreto, 'sha256'), 'hex');
  if v_esperada <> v_firma then
    return false;
  end if;

  v_hash := encode(extensions.digest(v_nonce || '.' || v_expira_texto || ':' || v_respuesta, 'sha256'), 'hex');
  return left(v_hash, v_dificultad) = repeat('0', v_dificultad);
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
end;
$$;

create or replace function public.vx_bot_proteger_pedido()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ip text;
  v_contacto text;
begin
  if auth.uid() is not null and (public.vx_is_admin() or public.vx_is_gestor()) then
    return new;
  end if;

  perform public.vx_bot_exigir('pedido');

  v_ip := public.vx_bot_ip();
  if v_ip <> '' then
    perform public.vx_bot_limitar('pedido:ip:' || md5(v_ip), 20, 600);
  end if;

  v_contacto := lower(coalesce(new.email, '') || '|' || coalesce(new.telefono, ''));
  if v_contacto <> '|' then
    perform public.vx_bot_limitar('pedido:contacto:' || md5(v_contacto), 5, 600);
  end if;

  return new;
end;
$$;

create or replace function public.vx_bot_proteger_consulta()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ip text;
  v_contacto text;
begin
  if auth.uid() is not null and (public.vx_is_admin() or public.vx_is_gestor()) then
    return new;
  end if;

  perform public.vx_bot_exigir('consulta');

  v_ip := public.vx_bot_ip();
  if v_ip <> '' then
    perform public.vx_bot_limitar('consulta:ip:' || md5(v_ip), 15, 600);
  end if;

  v_contacto := lower(btrim(coalesce(new.contacto, '')));
  if v_contacto <> '' then
    perform public.vx_bot_limitar('consulta:contacto:' || md5(v_contacto), 4, 600);
  end if;

  return new;
end;
$$;

drop trigger if exists vx_bot_pedidos on public.pedidos;
create trigger vx_bot_pedidos
before insert on public.pedidos
for each row execute function public.vx_bot_proteger_pedido();

drop trigger if exists vx_bot_consultas on public.consultas;
create trigger vx_bot_consultas
before insert on public.consultas
for each row execute function public.vx_bot_proteger_consulta();

revoke all on function public.vx_bot_activo() from public, anon, authenticated;
revoke all on function public.vx_bot_dificultad() from public, anon, authenticated;
revoke all on function public.vx_bot_ip() from public, anon, authenticated;
revoke all on function public.vx_bot_limitar(text, integer, integer) from public, anon, authenticated;
revoke all on function public.vx_bot_token_valido(text) from public, anon, authenticated;
revoke all on function public.vx_bot_exigir(text) from public, anon, authenticated;
revoke all on function public.vx_bot_proteger_pedido() from public, anon, authenticated;
revoke all on function public.vx_bot_proteger_consulta() from public, anon, authenticated;
revoke all on function public.vx_bot_reto() from public, anon;
grant execute on function public.vx_bot_reto() to anon, authenticated;
