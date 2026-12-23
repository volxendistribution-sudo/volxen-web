-- Cierra la exposición directa de columnas internas de pedidos y productos.
-- Los clientes y promotores deben usar mis_pedidos/promotor_*; admin conserva
-- sus políticas de gestión. También revoca privilegios amplios heredados de
-- los grants por defecto de Supabase en tablas de configuración de precios.

begin;

drop policy if exists pedidos_cliente_ver_propios on public.pedidos;
drop policy if exists pedido_items_cliente_ver_propios on public.pedido_items;
drop policy if exists pedido_historial_cliente_ver_propios on public.pedido_historial;

drop policy if exists pedidos_promotor_ver_atribuidos on public.pedidos;
drop policy if exists pedido_items_promotor_ver_atribuidos on public.pedido_items;
drop policy if exists pedido_historial_promotor_ver_atribuidos on public.pedido_historial;

revoke select on public.productos from public, anon, authenticated;

revoke all on public.gestor_permiso_precio from public, anon, authenticated;
grant select on public.gestor_permiso_precio to authenticated;

revoke all on public.gestor_precio_config from public, anon, authenticated;
grant select on public.gestor_precio_config to authenticated;

revoke all on public.gestor_precio_guardado from public, anon, authenticated;
grant select, insert, update, delete on public.gestor_precio_guardado to authenticated;

commit;
