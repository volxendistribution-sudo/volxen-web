-- Solicitudes de eliminación de datos personales (clientes y gestores).
--
-- Flujo:
--   1. El titular solicita la eliminación desde su cuenta (RPC
--      solicitar_eliminacion_datos). Se abre una ventana de 30 días.
--   2. Durante esos 30 días los datos se conservan por seguridad antifraude.
--   3. Al vencer, un job de pg_cron ejecuta automaticamente
--      ejecutar_eliminaciones_vencidas() y anonimiza los datos personales.
--      El administrador tambien puede adelantar el proceso manualmente desde
--      el panel (procesar_eliminacion_datos).
--
-- Alcance del borrado: se anonimizan los datos personales de pedidos y
-- consultas y se desactivan las cuentas de gestor. Se conservan importes,
-- codigos y fechas por obligaciones contables y de prevencion de fraude.
-- La eliminacion de la cuenta de acceso (auth.users) se completa desde el
-- panel de autenticacion de Supabase con service_role; no se hace aqui para
-- no romper las relaciones de autenticacion.

alter table public.pedidos
    add column if not exists carnet text;

create table if not exists public.solicitudes_eliminacion (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    email text,
    rol text not null default 'cliente'
        check (rol in ('admin', 'gestor', 'promotor', 'cliente')),
    motivo text,
    estado text not null default 'pendiente'
        check (estado in ('pendiente', 'procesada', 'cancelada')),
    solicitado_at timestamptz not null default now(),
    vence_at timestamptz not null default (now() + interval '30 days'),
    procesado_at timestamptz,
    procesado_por uuid references auth.users(id) on delete set null,
    notas text
);

create index if not exists solicitudes_eliminacion_estado_idx
    on public.solicitudes_eliminacion (estado, vence_at);

-- Una sola solicitud pendiente por usuario.
create unique index if not exists solicitudes_eliminacion_pendiente_uidx
    on public.solicitudes_eliminacion (user_id)
    where estado = 'pendiente';

alter table public.solicitudes_eliminacion enable row level security;

drop policy if exists solicitudes_eliminacion_select_self
    on public.solicitudes_eliminacion;
create policy solicitudes_eliminacion_select_self
on public.solicitudes_eliminacion
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists solicitudes_eliminacion_select_admin
    on public.solicitudes_eliminacion;
create policy solicitudes_eliminacion_select_admin
on public.solicitudes_eliminacion
for select
to authenticated
using (public.vx_is_admin());

revoke all on public.solicitudes_eliminacion from anon, authenticated;
grant select on public.solicitudes_eliminacion to authenticated;

-- =====================================================================
-- Anonimizacion interna
-- =====================================================================

create or replace function public.vx_anonimizar_usuario(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_col text;
    v_place text;
    v_notnull boolean;
begin
    if p_user_id is null then
        return;
    end if;

    -- Pedidos: se borran o sustituyen los datos personales.
    for v_col, v_place in
        select t.col, t.place
        from (values
            ('nombre_cliente'::text, 'Cliente eliminado'::text),
            ('direccion'::text, 'Datos eliminados'::text),
            ('municipio'::text, 'Datos eliminados'::text),
            ('telefono'::text, 'Datos eliminados'::text),
            ('email'::text, null::text),
            ('notas'::text, null::text),
            ('carnet'::text, null::text)
        ) as t(col, place)
    loop
        v_notnull := null;

        select a.attnotnull
          into v_notnull
          from pg_attribute as a
         where a.attrelid = 'public.pedidos'::regclass
           and a.attname = v_col
           and a.attnum > 0
           and not a.attisdropped;

        if not found then
            continue;
        end if;

        if v_place is null then
            if v_notnull then
                execute format(
                    'update public.pedidos set %I = %L where user_id = $1',
                    v_col, 'Datos eliminados'
                ) using p_user_id;
            else
                execute format(
                    'update public.pedidos set %I = null where user_id = $1',
                    v_col
                ) using p_user_id;
            end if;
        else
            execute format(
                'update public.pedidos set %I = %L where user_id = $1',
                v_col, v_place
            ) using p_user_id;
        end if;
    end loop;

    -- Consultas: se anonimiza el contenido que puede identificar al titular.
    for v_col, v_place in
        select t.col, t.place
        from (values
            ('nombre'::text, 'Cliente eliminado'::text),
            ('contacto'::text, null::text),
            ('mensaje'::text, '[Contenido eliminado a solicitud del titular]'::text)
        ) as t(col, place)
    loop
        v_notnull := null;

        select a.attnotnull
          into v_notnull
          from pg_attribute as a
         where a.attrelid = 'public.consultas'::regclass
           and a.attname = v_col
           and a.attnum > 0
           and not a.attisdropped;

        if not found then
            continue;
        end if;

        if v_place is null then
            if v_notnull then
                execute format(
                    'update public.consultas set %I = %L where user_id = $1',
                    v_col, 'Datos eliminados'
                ) using p_user_id;
            else
                execute format(
                    'update public.consultas set %I = null where user_id = $1',
                    v_col
                ) using p_user_id;
            end if;
        else
            execute format(
                'update public.consultas set %I = %L where user_id = $1',
                v_col, v_place
            ) using p_user_id;
        end if;
    end loop;

    if to_regclass('public.promotores') is not null then
        update public.promotores
           set activo = false
         where user_id = p_user_id;
    end if;

    -- Se desactiva el rol para impedir el acceso a paneles privados.
    update public.user_roles
       set is_active = false
     where user_id = p_user_id;

    if to_regclass('public.gestor_precio_guardado') is not null then
        delete from public.gestor_precio_guardado
         where gestor_id = p_user_id;
    end if;

    if to_regclass('public.gestor_notificaciones_producto') is not null then
        delete from public.gestor_notificaciones_producto
         where user_id = p_user_id;
    end if;
end;
$$;

revoke all on function public.vx_anonimizar_usuario(uuid) from public;
revoke all on function public.vx_anonimizar_usuario(uuid) from anon, authenticated;

-- =====================================================================
-- RPCs del titular
-- =====================================================================

create or replace function public.solicitar_eliminacion_datos(
    p_motivo text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_uid uuid := auth.uid();
    v_row public.solicitudes_eliminacion;
    v_email text;
    v_dias integer;
begin
    if v_uid is null then
        raise exception 'Debes iniciar sesión para solicitar la eliminación de tus datos';
    end if;

    select s.*
      into v_row
      from public.solicitudes_eliminacion as s
     where s.user_id = v_uid
       and s.estado = 'pendiente'
     limit 1;

    if found then
        v_dias := greatest(
            0,
            ceil(extract(epoch from (v_row.vence_at - now())) / 86400.0)::integer
        );
        return jsonb_build_object(
            'ok', true,
            'duplicada', true,
            'estado', v_row.estado,
            'solicitado_at', v_row.solicitado_at,
            'vence_at', v_row.vence_at,
            'dias_restantes', v_dias
        );
    end if;

    select lower(u.email)
      into v_email
      from auth.users as u
     where u.id = v_uid;

    insert into public.solicitudes_eliminacion (user_id, email, rol, motivo)
    values (
        v_uid,
        v_email,
        coalesce(public.vx_role(), 'cliente'),
        nullif(btrim(coalesce(p_motivo, '')), '')
    )
    returning * into v_row;

    return jsonb_build_object(
        'ok', true,
        'duplicada', false,
        'estado', v_row.estado,
        'solicitado_at', v_row.solicitado_at,
        'vence_at', v_row.vence_at,
        'dias_restantes', 30
    );
end;
$$;

create or replace function public.mi_solicitud_eliminacion()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_uid uuid := auth.uid();
    v_row public.solicitudes_eliminacion;
    v_dias integer;
begin
    if v_uid is null then
        return null;
    end if;

    select s.*
      into v_row
      from public.solicitudes_eliminacion as s
     where s.user_id = v_uid
     order by (s.estado = 'pendiente') desc, s.solicitado_at desc
     limit 1;

    if not found then
        return null;
    end if;

    v_dias := greatest(
        0,
        ceil(extract(epoch from (v_row.vence_at - now())) / 86400.0)::integer
    );

    return jsonb_build_object(
        'estado', v_row.estado,
        'solicitado_at', v_row.solicitado_at,
        'vence_at', v_row.vence_at,
        'procesado_at', v_row.procesado_at,
        'dias_restantes', case when v_row.estado = 'pendiente' then v_dias else 0 end
    );
end;
$$;

create or replace function public.cancelar_solicitud_eliminacion()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_uid uuid := auth.uid();
    v_id uuid;
begin
    if v_uid is null then
        raise exception 'Debes iniciar sesión';
    end if;

    update public.solicitudes_eliminacion
       set estado = 'cancelada',
           procesado_at = now()
     where user_id = v_uid
       and estado = 'pendiente'
    returning id into v_id;

    if v_id is null then
        return jsonb_build_object('ok', false, 'mensaje', 'No hay una solicitud pendiente');
    end if;

    return jsonb_build_object('ok', true, 'mensaje', 'Solicitud cancelada');
end;
$$;

-- =====================================================================
-- RPCs del administrador
-- =====================================================================

create or replace function public.solicitudes_eliminacion_admin()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_result jsonb;
begin
    if not public.vx_is_admin() then
        raise exception 'No autorizado';
    end if;

    select coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', s.id,
                'user_id', s.user_id,
                'email', s.email,
                'rol', s.rol,
                'motivo', s.motivo,
                'estado', s.estado,
                'solicitado_at', s.solicitado_at,
                'vence_at', s.vence_at,
                'procesado_at', s.procesado_at,
                'dias_restantes', greatest(
                    0,
                    ceil(extract(epoch from (s.vence_at - now())) / 86400.0)::integer
                )
            )
            order by (s.estado = 'pendiente') desc, s.solicitado_at desc
        ),
        '[]'::jsonb
    )
      into v_result
      from public.solicitudes_eliminacion as s;

    return v_result;
end;
$$;

create or replace function public.procesar_eliminacion_datos(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_row public.solicitudes_eliminacion;
begin
    if not public.vx_is_admin() then
        raise exception 'No autorizado';
    end if;

    if p_id is null then
        raise exception 'La solicitud es obligatoria';
    end if;

    select s.*
      into v_row
      from public.solicitudes_eliminacion as s
     where s.id = p_id
     for update;

    if not found then
        raise exception 'La solicitud no existe';
    end if;

    if v_row.estado <> 'pendiente' then
        return jsonb_build_object(
            'ok', false,
            'estado', v_row.estado,
            'mensaje', 'La solicitud ya fue procesada o cancelada'
        );
    end if;

    perform public.vx_anonimizar_usuario(v_row.user_id);

    update public.solicitudes_eliminacion
       set estado = 'procesada',
           procesado_at = now(),
           procesado_por = auth.uid(),
           email = null,
           motivo = null
     where id = p_id;

    return jsonb_build_object(
        'ok', true,
        'estado', 'procesada',
        'mensaje', 'Datos personales anonimizados correctamente'
    );
end;
$$;

create or replace function public.ejecutar_eliminaciones_vencidas()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_row public.solicitudes_eliminacion;
    v_total integer := 0;
begin
    for v_row in
        select s.*
          from public.solicitudes_eliminacion as s
         where s.estado = 'pendiente'
           and s.vence_at <= now()
         for update skip locked
    loop
        perform public.vx_anonimizar_usuario(v_row.user_id);

        update public.solicitudes_eliminacion
           set estado = 'procesada',
               procesado_at = now(),
               email = null,
               motivo = null
         where id = v_row.id;

        v_total := v_total + 1;
    end loop;

    return v_total;
end;
$$;

revoke all on function public.solicitar_eliminacion_datos(text) from public;
revoke all on function public.mi_solicitud_eliminacion() from public;
revoke all on function public.cancelar_solicitud_eliminacion() from public;
revoke all on function public.solicitudes_eliminacion_admin() from public;
revoke all on function public.procesar_eliminacion_datos(uuid) from public;
revoke all on function public.ejecutar_eliminaciones_vencidas() from public;

grant execute on function public.solicitar_eliminacion_datos(text) to authenticated;
grant execute on function public.mi_solicitud_eliminacion() to authenticated;
grant execute on function public.cancelar_solicitud_eliminacion() to authenticated;
grant execute on function public.solicitudes_eliminacion_admin() to authenticated;
grant execute on function public.procesar_eliminacion_datos(uuid) to authenticated;

-- El job automatico no se expone a anon ni a authenticated.
revoke all on function public.ejecutar_eliminaciones_vencidas() from anon, authenticated;
grant execute on function public.ejecutar_eliminaciones_vencidas() to service_role;

-- Programacion automatica (solo si pg_cron esta disponible en el proyecto).
do $$
begin
    if exists (select 1 from pg_extension where extname = 'pg_cron') then
        begin
            if exists (
                select 1
                from cron.job
                where jobname = 'vx_eliminaciones_vencidas'
            ) then
                perform cron.unschedule('vx_eliminaciones_vencidas');
            end if;

            perform cron.schedule(
                'vx_eliminaciones_vencidas',
                '20 4 * * *',
                'select public.ejecutar_eliminaciones_vencidas();'
            );
        exception when others then
            raise notice 'No se pudo programar pg_cron: %', sqlerrm;
        end;
    else
        raise notice 'pg_cron no está instalado; usa el panel de admin para procesar las solicitudes.';
    end if;
end;
$$;

notify pgrst, 'reload schema';
