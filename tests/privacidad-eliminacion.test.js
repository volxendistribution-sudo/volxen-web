const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

const DELETION_SQL =
    "supabase/migrations/20261209100000_solicitudes_eliminacion.sql";
const CARNET_SQL =
    "supabase/migrations/20261209095000_carnet_obligatorio.sql";

test("la migración crea la tabla de solicitudes con ventana de 30 días", () => {
    const sql = read(DELETION_SQL);

    assert.match(sql, /create table if not exists public\.solicitudes_eliminacion/i);
    assert.match(sql, /user_id uuid not null references auth\.users\(id\) on delete cascade/i);
    assert.match(sql, /vence_at timestamptz not null default \(now\(\) \+ interval '30 days'\)/i);
    assert.match(sql, /estado in \('pendiente', 'procesada', 'cancelada'\)/i);
    assert.match(sql, /create unique index if not exists solicitudes_eliminacion_pendiente_uidx/i);
    assert.match(sql, /where estado = 'pendiente'/i);
    assert.match(sql, /enable row level security/i);
});

test("la migración expone los RPC del titular y del administrador", () => {
    const sql = read(DELETION_SQL);

    [
        "solicitar_eliminacion_datos",
        "mi_solicitud_eliminacion",
        "cancelar_solicitud_eliminacion",
        "solicitudes_eliminacion_admin",
        "procesar_eliminacion_datos"
    ].forEach((name) => {
        assert.match(sql, new RegExp(`create or replace function public\\.${name}\\(`, "i"));
        assert.match(
            sql,
            new RegExp(`grant execute on function public\\.${name}\\([\\s\\S]*?to authenticated`, "i")
        );
    });

    assert.match(sql, /if not public\.vx_is_admin\(\) then[\s\S]*?raise exception 'No autorizado'/i);
});

test("la migración anonimiza datos personales y conserva los contables", () => {
    const sql = read(DELETION_SQL);

    assert.match(sql, /create or replace function public\.vx_anonimizar_usuario/i);
    assert.match(sql, /'nombre_cliente'::text, 'Cliente eliminado'::text/i);
    assert.match(sql, /'carnet'::text, null::text/i);
    assert.match(sql, /update public\.pedidos set %I/i);
    assert.match(sql, /update public\.consultas set %I/i);
    assert.match(sql, /set activo = false/i);
    assert.match(sql, /set is_active = false/i);
    assert.match(sql, /security definer/i);
    assert.match(sql, /revoke all on function public\.vx_anonimizar_usuario\(uuid\) from public/i);
});

test("la eliminación automática se programa con pg_cron y no se expone al cliente", () => {
    const sql = read(DELETION_SQL);

    assert.match(sql, /create or replace function public\.ejecutar_eliminaciones_vencidas\(\)/i);
    assert.match(sql, /from pg_extension where extname = 'pg_cron'/i);
    assert.match(sql, /cron\.schedule\(/i);
    assert.match(sql, /revoke all on function public\.ejecutar_eliminaciones_vencidas\(\) from anon, authenticated/i);
    assert.match(sql, /vence_at <= now\(\)/i);
});

test("el carnet pasa a ser obligatorio en la base de datos", () => {
    const sql = read(CARNET_SQL);

    assert.match(sql, /alter table public\.pedidos\s+add column if not exists carnet text/i);
    assert.match(sql, /drop function if exists public\.crear_pedido\(text, text, text, text, text, text, jsonb\)/i);
    assert.match(sql, /p_carnet text/i);
    assert.match(sql, /v_carnet !~ '\^\[0-9\]\{11\}\$'/i);
    assert.match(sql, /'El carnet de identidad es obligatorio y debe tener 11 dígitos'/i);
    assert.match(sql, /create or replace function public\.crear_pedido\([\s\S]*?security definer/i);
});

test("el checkout exige el carnet y lo envía al registrar el pedido", () => {
    const html = read("checkout.html");
    const js = read("pedido.js");

    assert.match(html, /id="fc"[^>]*required aria-required="true"/i);
    assert.match(html, /Carnet de identidad \*/i);
    assert.match(js, /if\(!ci\|\|ci\.length!==11\)/i);
    assert.match(js, /p_carnet:ci/);
});

test("la cuenta del cliente permite solicitar la eliminación", () => {
    const html = read("pedidos.html");
    const js = read("js/pages/pedidos.js");

    assert.match(html, /id="deleteDataOpen"/);
    assert.match(html, /id="deleteDataDlg"/);
    assert.match(html, /30 días/);
    assert.match(js, /\/rpc\/mi_solicitud_eliminacion/);
    assert.match(js, /\/rpc\/solicitar_eliminacion_datos/);
    assert.match(js, /formatShortDate\(data\.vence_at\)/);
});

test("el panel del gestor permite solicitar la eliminación", () => {
    const html = read("gestor.html");
    const js = read("js/pages/gestor.js");

    assert.match(html, /id="gsDeleteDataOpen"/);
    assert.match(html, /id="gsDeleteDataDialog"/);
    assert.match(js, /\/rpc\/mi_solicitud_eliminacion/);
    assert.match(js, /\/rpc\/solicitar_eliminacion_datos/);
    assert.match(js, /bindDeletionEvents\(\)/);
});

test("el admin tiene una pestaña para procesar las solicitudes", () => {
    const html = read("admin.html");

    assert.match(html, /onclick="tab\('e'\)"/);
    assert.match(html, /solicitudes_eliminacion_admin/);
    assert.match(html, /procesar_eliminacion_datos/);
    assert.match(html, /Procesar ahora/);
});

test("la política de privacidad está enlazada desde el pie y el checkout", () => {
    const core = read("volxen-core.js");
    const checkout = read("checkout.html");
    const privacy = read("privacidad.html");

    assert.match(core, /privacidad\.html/);
    assert.match(checkout, /href="privacidad\.html"/);
    assert.match(privacy, /Política de Privacidad|aviso de privacidad/i);
});

test("las páginas legales están publicadas sin marcadores de borrador", () => {
    const pages = ["privacidad.html", "terminos.html", "devoluciones.html", "cookies.html"];
    const sitemap = read("sitemap.xml");

    pages.forEach((page) => {
        const html = read(page);
        assert.doesNotMatch(html, /\[PENDIENTE|borrador/i, page);
        assert.doesNotMatch(html, /<meta name="robots" content="noindex/i, page);
        assert.match(sitemap, new RegExp(page.replace(".", "\\.")), page);
    });
});
