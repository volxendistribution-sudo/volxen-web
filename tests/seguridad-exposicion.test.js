const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

test("la migración cierra la lectura directa de columnas internas de pedidos y productos", () => {
    const sql = read("supabase/migrations/20261223090000_endurecer_exposicion_pedidos_productos.sql");

    assert.match(sql, /drop policy if exists pedidos_cliente_ver_propios on public\.pedidos/i);
    assert.match(sql, /drop policy if exists pedido_items_cliente_ver_propios on public\.pedido_items/i);
    assert.match(sql, /drop policy if exists pedido_historial_cliente_ver_propios on public\.pedido_historial/i);
    assert.match(sql, /drop policy if exists pedidos_promotor_ver_atribuidos on public\.pedidos/i);
    assert.match(sql, /drop policy if exists pedido_items_promotor_ver_atribuidos on public\.pedido_items/i);
    assert.match(sql, /drop policy if exists pedido_historial_promotor_ver_atribuidos on public\.pedido_historial/i);
    assert.match(sql, /revoke select on public\.productos from public, anon, authenticated/i);
    assert.match(sql, /revoke all on public\.gestor_permiso_precio from public, anon, authenticated/i);
    assert.match(sql, /revoke all on public\.gestor_precio_config from public, anon, authenticated/i);
    assert.match(sql, /revoke all on public\.gestor_precio_guardado from public, anon, authenticated/i);
    assert.doesNotMatch(sql, /grant .*truncate/i);
});

test("el panel de gestor y la ficha de producto usan solo datos públicos", () => {
    const gestor = read("js/pages/gestor.js");
    const producto = read("js/pages/producto.js");

    assert.match(gestor, /productos_publicos\?select=id,nombre,precio_usd/);
    assert.doesNotMatch(gestor, /\/productos\?select=id,nombre,precio_usd/);
    assert.match(producto, /VX\.esc\(VX\.cn\(rp\.categoria_id\)\)/);
});
