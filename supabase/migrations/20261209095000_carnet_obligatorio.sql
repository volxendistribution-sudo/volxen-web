-- Carnet de identidad obligatorio en el checkout del cliente.
--
-- Añade la columna public.pedidos.carnet y redefine public.crear_pedido para
-- exigir un carnet de 11 dígitos. La firma cambia (nuevo parámetro p_carnet),
-- por lo que se elimina primero la versión anterior para evitar sobrecargas
-- ambiguas en PostgREST.
--
-- AVISO: revisar el cuerpo contra la definición real de Supabase antes de
-- aplicarlo en producción, igual que la migración 20261209091000.

alter table public.pedidos
    add column if not exists carnet text;

drop function if exists public.crear_pedido(text, text, text, text, text, text, jsonb);

create or replace function public.crear_pedido(
  p_nombre_cliente text,
  p_email text,
  p_telefono text,
  p_carnet text,
  p_direccion text,
  p_municipio text,
  p_notas text,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nombre_cliente text;
  v_email text;
  v_telefono text;
  v_carnet text;
  v_direccion text;
  v_municipio text;
  v_notas text;
  v_pedido_id uuid;
  v_codigo text;
  v_tracking_token text;
  v_total numeric := 0;
  v_item jsonb;
  v_producto_id uuid;
  v_cantidad integer;
  v_nombre text;
  v_precio_producto numeric;
  v_precio_oferta numeric;
  v_precio_base numeric;
  v_garantia text;
  v_transporte text;
  v_subtotal numeric;
  v_garantia_pedido text;
  v_transporte_pedido text;
begin
  v_nombre_cliente := nullif(btrim(coalesce(p_nombre_cliente, '')), '');
  v_email := nullif(btrim(coalesce(p_email, '')), '');
  v_telefono := nullif(btrim(coalesce(p_telefono, '')), '');
  v_carnet := nullif(regexp_replace(coalesce(p_carnet, ''), '\D', '', 'g'), '');
  v_direccion := nullif(btrim(coalesce(p_direccion, '')), '');
  v_municipio := nullif(btrim(coalesce(p_municipio, '')), '');
  v_notas := nullif(btrim(coalesce(p_notas, '')), '');

  if v_nombre_cliente is null then
    raise exception 'El nombre del cliente es obligatorio';
  end if;

  if v_telefono is null then
    raise exception 'El teléfono del cliente es obligatorio';
  end if;

  if v_carnet is null or v_carnet !~ '^[0-9]{11}$' then
    raise exception 'El carnet de identidad es obligatorio y debe tener 11 dígitos';
  end if;

  if v_direccion is null then
    raise exception 'La dirección es obligatoria';
  end if;

  if v_municipio is null then
    raise exception 'El municipio es obligatorio';
  end if;

  if length(v_nombre_cliente) > 120 then
    raise exception 'El nombre es demasiado largo';
  end if;

  if length(v_telefono) > 40 then
    raise exception 'El teléfono es demasiado largo';
  end if;

  if length(v_direccion) > 240 then
    raise exception 'La dirección es demasiado larga';
  end if;

  if length(v_municipio) > 120 then
    raise exception 'El municipio es demasiado largo';
  end if;

  if v_notas is not null and length(v_notas) > 1000 then
    raise exception 'Las notas son demasiado largas';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido debe contener al menos un producto';
  end if;

  if jsonb_array_length(p_items) > 50 then
    raise exception 'El pedido contiene demasiados productos';
  end if;

  -- El trigger vx_set_user_id asigna auth.uid() al pedido si hay sesión.
  -- Un pedido anónimo queda con user_id nulo.
  insert into public.pedidos (
    nombre_cliente,
    email,
    telefono,
    carnet,
    direccion,
    municipio,
    notas,
    estado
  )
  values (
    v_nombre_cliente,
    v_email,
    v_telefono,
    v_carnet,
    v_direccion,
    v_municipio,
    v_notas,
    'Pedido recibido'
  )
  returning id, codigo, tracking_token
  into v_pedido_id, v_codigo, v_tracking_token;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Cada producto debe ser un objeto';
    end if;

    if not (v_item ? 'producto_id') or not (v_item ? 'cantidad') then
      raise exception 'Cada producto debe incluir producto_id y cantidad';
    end if;

    if (v_item ->> 'producto_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
      raise exception 'ID de producto inválido';
    end if;

    if (v_item ->> 'cantidad') !~ '^[0-9]+$' then
      raise exception 'Cantidad inválida';
    end if;

    v_producto_id := (v_item ->> 'producto_id')::uuid;
    v_cantidad := (v_item ->> 'cantidad')::integer;

    if v_cantidad <= 0 then
      raise exception 'La cantidad debe ser mayor que cero';
    end if;

    if v_cantidad > 100 then
      raise exception 'La cantidad por producto es demasiado alta';
    end if;

    select
      p.nombre,
      p.precio_usd,
      p.garantia,
      p.transporte
    into
      v_nombre,
      v_precio_producto,
      v_garantia,
      v_transporte
    from public.productos as p
    where p.id = v_producto_id
      and p.activo is true
      and lower(btrim(p.disponibilidad)) = 'disponible'
    for update;

    if not found then
      raise exception 'El producto no está disponible actualmente';
    end if;

    v_precio_oferta := null;

    select o.precio_oferta_usd
    into v_precio_oferta
    from public.ofertas as o
    where o.producto_id = v_producto_id
      and o.activa is true
      and (o.fecha_inicio is null or o.fecha_inicio <= now())
      and (o.fecha_fin is null or o.fecha_fin >= now())
    order by o.created_at desc
    limit 1;

    v_precio_base := round(coalesce(v_precio_oferta, v_precio_producto), 2);

    if v_precio_base is null or v_precio_base < 0 then
      raise exception 'El precio del producto no es válido';
    end if;

    v_subtotal := round(v_precio_base * v_cantidad, 2);
    v_total := v_total + v_subtotal;

    insert into public.pedido_items (
      pedido_id,
      producto_id,
      producto_nombre,
      cantidad,
      precio_unitario,
      garantia,
      transporte,
      subtotal,
      precio_volxen
    )
    values (
      v_pedido_id,
      v_producto_id,
      v_nombre,
      v_cantidad,
      v_precio_base,
      v_garantia,
      v_transporte,
      v_subtotal,
      v_precio_base
    );
  end loop;

  select
    string_agg(distinct btrim(pi.garantia), ' | ')
      filter (where pi.garantia is not null and btrim(pi.garantia) <> ''),
    string_agg(distinct btrim(pi.transporte), ' | ')
      filter (where pi.transporte is not null and btrim(pi.transporte) <> '')
  into v_garantia_pedido, v_transporte_pedido
  from public.pedido_items as pi
  where pi.pedido_id = v_pedido_id;

  update public.pedidos
     set total_usd = round(v_total, 2),
         garantia = v_garantia_pedido,
         transporte = v_transporte_pedido
   where id = v_pedido_id;

  -- No se devuelve el carnet para no exponerlo en la respuesta pública.
  return jsonb_build_object(
    'id', v_pedido_id,
    'codigo', v_codigo,
    'tracking_token', v_tracking_token,
    'estado', 'Pedido recibido',
    'total_usd', round(v_total, 2),
    'garantia', v_garantia_pedido,
    'transporte', v_transporte_pedido,
    'created_at', (
      select p.created_at
      from public.pedidos as p
      where p.id = v_pedido_id
    ),
    'nombre_cliente', v_nombre_cliente,
    'email', v_email,
    'telefono', v_telefono,
    'direccion', v_direccion,
    'municipio', v_municipio,
    'notas', v_notas,
    'items', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'producto_id', pi.producto_id,
            'producto_nombre', pi.producto_nombre,
            'cantidad', pi.cantidad,
            'precio_unitario', pi.precio_unitario,
            'subtotal', pi.subtotal,
            'garantia', pi.garantia,
            'transporte', pi.transporte
          )
          order by pi.created_at
        ),
        '[]'::jsonb
      )
      from public.pedido_items as pi
      where pi.pedido_id = v_pedido_id
    )
  );
end;
$$;

revoke all on function public.crear_pedido(text, text, text, text, text, text, text, jsonb)
  from public;

grant execute on function public.crear_pedido(text, text, text, text, text, text, text, jsonb)
  to anon, authenticated;

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'pedidos'
      and column_name = 'carnet'
  ) then
    raise exception 'La columna pedidos.carnet no existe';
  end if;

  if not exists (
    select 1
    from pg_proc as p
    join pg_namespace as n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'crear_pedido'
      and p.prosecdef
      and p.pronargs = 8
      and 'p_carnet' = any(p.proargnames)
  ) then
    raise exception 'crear_pedido no está versionado con p_carnet';
  end if;

  if not has_function_privilege(
    'anon',
    'public.crear_pedido(text,text,text,text,text,text,text,jsonb)',
    'EXECUTE'
  ) then
    raise exception 'anon no puede ejecutar crear_pedido';
  end if;
end;
$$;

notify pgrst, 'reload schema';
