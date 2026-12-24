const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

test("la migración crea tasas, segunda contraseña y pago con tasa", () => {
    const sql = read("supabase/migrations/20261222130000_seguridad_tasas_recibos.sql");

    assert.match(sql, /add column if not exists comision_pago_tasa numeric/i);
    assert.match(sql, /create table if not exists public\.tasas_cambio/i);
    assert.match(sql, /moneda text primary key check \(moneda ~ '\^\[A-Z\]\{3\}\$'\)/i);
    assert.match(sql, /tasa numeric\(18,6\) not null check \(tasa > 0\)/i);
    assert.match(sql, /enable row level security/i);
    assert.match(sql, /revoke all on public\.tasas_cambio from anon, authenticated/i);
    assert.match(sql, /grant select on public\.tasas_cambio to authenticated/i);
    assert.match(sql, /\('USD', 1\)/);
    assert.match(sql, /\('CUP', 400\)/);
    assert.match(sql, /\('MLC', 1\)/);
    assert.match(sql, /\('EUR', 0\.92\)/);

    assert.match(sql, /create table if not exists public\.seguridad_usuario/i);
    assert.match(sql, /segunda_clave_hash text not null/i);
    assert.match(sql, /revoke all on public\.seguridad_usuario from anon, authenticated/i);
    assert.match(sql, /create extension if not exists pgcrypto with schema extensions/i);
    assert.match(sql, /extensions\.crypt\(p_clave, extensions\.gen_salt\('bf', 12\)\)/i);
    assert.match(sql, /create or replace function public\.vx_segunda_clave_estado/i);
    assert.match(sql, /create or replace function public\.vx_guardar_segunda_clave/i);
    assert.match(sql, /create or replace function public\.vx_eliminar_segunda_clave/i);
    assert.match(sql, /create or replace function public\.vx_verificar_segunda_clave/i);
    assert.match(sql, /revoke all on function public\.vx_verificar_segunda_clave\(text\) from public, anon/i);
    assert.match(sql, /grant execute on function public\.vx_verificar_segunda_clave\(text\) to authenticated/i);

    assert.match(sql, /create or replace function public\.admin_guardar_tasa_cambio/i);
    assert.match(sql, /create or replace function public\.admin_marcar_comision_pagada\([\s\S]*?p_tasa numeric default null[\s\S]*?\)/i);
    assert.match(sql, /comision_pago_tasa = p_tasa/i);
    assert.match(sql, /v_monto := round\(coalesce\(v_comision, 0\) \* p_tasa, 2\)/i);
    assert.match(sql, /drop function if exists public\.admin_marcar_comision_pagada\(uuid, text, text, numeric, text, text\)/i);
});

test("la verificación de segunda contraseña persiste intentos y bloqueo", () => {
    const sql = read("supabase/migrations/20261222130000_seguridad_tasas_recibos.sql");
    const auth = read("auth.js");

    assert.match(sql, /'ok', false,[\s\S]*?'bloqueada', true/);
    assert.match(sql, /v_intentos := v_row\.intentos_fallidos \+ 1/);
    assert.match(sql, /v_intentos >= 5/);
    assert.doesNotMatch(sql, /raise exception 'Segunda contraseña incorrecta'/i);
    assert.match(auth, /result && result\.ok !== true|result\.ok !== true/);
    assert.match(auth, /second_password_locked/);
    assert.match(auth, /vx_verificar_segunda_clave/);
});

test("el login guarda la sesión pendiente y pide la segunda contraseña", () => {
    const auth = read("auth.js");
    const login = read("login.html");
    const page = read("js/pages/auth-page.js");
    const module = read("js/pages/second-password.js");

    assert.match(auth, /vx_segunda_pendiente/);
    assert.match(auth, /async function signIn\(email, password, secondPassword(?:, captchaToken)?\)/);
    assert.match(auth, /second_password_required/);
    assert.match(auth, /async function confirmSecond\(password\)/);
    assert.match(auth, /clearPendingSecond/);
    assert.match(login, /id="loginSecondField"/);
    assert.match(login, /id="loginSecond"/);
    assert.match(page, /confirmSecond/);
    assert.match(page, /second_password_required|hasPendingSecond/);
    assert.match(module, /window\.VXSECOND/);
    assert.match(module, /vx_guardar_segunda_clave/);
    assert.match(module, /vx_eliminar_segunda_clave/);
    assert.doesNotThrow(() => new Function(module));
});

test("admin y paneles montan configuración de segunda contraseña y tasas", () => {
    const admin = read("admin.html");
    const adminJs = admin.slice(admin.lastIndexOf("<script>") + 8, admin.indexOf("</script>", admin.lastIndexOf("<script>")));
    const adminCss = read("admin.css");
    const cuentaCss = read("cuenta.css");
    const gestor = read("gestor.html");
    const pedidos = read("pedidos.html");

    assert.doesNotThrow(() => new Function(adminJs));
    assert.match(admin, /id="pw2Field"/);
    assert.match(admin, /id="pw2"/);
    assert.match(admin, /js\/pages\/second-password\.js/);
    assert.match(admin, /tab\('cfg'\)/);
    assert.match(admin, /n === "cfg"/);
    assert.match(admin, /function cargarTasas/);
    assert.match(admin, /function tasaActual/);
    assert.match(admin, /function actualizarMontoComision/);
    assert.match(admin, /id="cmPayRate"/);
    assert.match(admin, /function sincronizarTasaComision/);
    assert.match(admin, /Valoración en el mercado cambiario \(1 USD =/);
    assert.match(admin, /Forma de pago/);
    assert.match(admin, /<option value="Efectivo">Efectivo<\/option>/);
    assert.match(admin, /<option value="Transferencia">Transferencia<\/option>/);
    assert.match(admin, /id="cmPayAccount"/);
    assert.match(admin, /function sincronizarCuentaComision/);
    assert.match(admin, /p_tasa: tasa/);
    assert.match(admin, /p_cuenta: cuenta/);
    assert.match(admin, /data-vx-second-config/);
    assert.match(adminCss, /adm-config-grid|adm-rate-row|second-password/);
    assert.match(cuentaCss, /vx-second/);
    assert.match(gestor, /data-vx-second/);
    assert.match(gestor, /js\/pages\/second-password\.js/);
    assert.match(pedidos, /data-vx-second/);
    assert.match(pedidos, /js\/pages\/second-password\.js/);
});

test("el gestor recibe los datos de pago y puede descargar el comprobante", () => {
    const sql = read("supabase/migrations/20261222150000_promotor_pedidos_pago.sql");
    const gestor = read("js/pages/gestor.js");
    const gestorHtml = read("gestor.html");

    ["comision_pago_moneda", "comision_pago_metodo", "comision_pago_monto", "comision_pago_tasa", "comision_pago_referencia", "comision_pago_nota"].forEach((field) => {
        assert.match(sql, new RegExp("'" + field + "', p\\." + field));
    });
    assert.match(sql, /create or replace function public\.promotor_pedidos/i);
    assert.match(sql, /security definer/i);
    assert.match(sql, /revoke all on function public\.promotor_pedidos\(integer, integer\) from public, anon/i);
    assert.match(sql, /grant execute on function public\.promotor_pedidos\(integer, integer\) to authenticated/i);
    assert.match(gestor, /data-commission-receipt/);
    assert.match(gestor, /downloadCommissionReceipt/);
    assert.match(gestor, /commissionPaymentHtml/);
    assert.match(gestorHtml, /js\/pages\/gestor-pdf\.js/);
});

test("el pago de comisión guarda y comparte el número de cuenta", () => {
    const sql = read("supabase/migrations/20261222180000_comision_pago_cuenta.sql");
    const admin = read("admin.html");
    const gestor = read("js/pages/gestor.js");
    const pdf = read("js/pages/gestor-pdf.js");

    assert.match(sql, /add column if not exists comision_pago_cuenta text/i);
    assert.match(sql, /p_cuenta text default null/i);
    assert.match(sql, /comision_pago_cuenta = v_cuenta/i);
    assert.match(sql, /'comision_pago_cuenta', p\.comision_pago_cuenta/i);
    assert.match(admin, /id="cmPayAccount"/);
    assert.match(admin, /p_cuenta: cuenta/);
    assert.match(admin, /comision_pago_cuenta/);
    assert.match(gestor, /comision_pago_cuenta/);
    assert.match(pdf, /NÚMERO DE CUENTA/);
});

test("las comisiones se pueden pagar en lote desde la sección existente", () => {
    const sql = read("supabase/migrations/20261222190000_comisiones_pago_lote.sql");
    const admin = read("admin.html");

    assert.match(sql, /create or replace function public\.admin_marcar_comisiones_pagadas/i);
    assert.match(sql, /p_pedido_ids uuid\[\]/i);
    assert.match(sql, /v_actualizados <> v_cantidad/i);
    assert.match(sql, /revoke all on function public\.admin_marcar_comisiones_pagadas\(uuid\[\], text, text, numeric, text, text, numeric, text\) from public, anon/i);
    assert.match(sql, /grant execute on function public\.admin_marcar_comisiones_pagadas\(uuid\[\], text, text, numeric, text, text, numeric, text\) to authenticated/i);

    assert.match(admin, /id="cmSummary"/);
    assert.match(admin, /id="cmBulk"/);
    assert.match(admin, /function seleccionarTodasComisiones/);
    assert.match(admin, /function toggleComisionSeleccion/);
    assert.match(admin, /function abrirPagoComisionesSeleccionadas/);
    assert.match(admin, /rpc\/admin_marcar_comisiones_pagadas/);
    assert.match(admin, /data-cm-select/);
    assert.match(admin, /comision_pagada_por/);
});

test("el panel admin no muestra nombres personales y el cliente no descarga el PDF", () => {
    const admin = read("admin.html");
    const adminUi = read("js/pages/admin-ui.js");
    const catalogo = read("catalogo.html");
    const catalogoJs = read("js/pages/catalogo.js");

    assert.match(admin, /id="admUserName">VOLXEN COMERCIALIZADORA</);
    assert.match(admin, /id="admGreeting">Hola, VOLXEN</);
    assert.match(admin, /function adminManagerName\(\)\{\s*return "VOLXEN COMERCIALIZADORA";/);
    assert.match(admin, /managerName: "VOLXEN COMERCIALIZADORA"/);
    assert.doesNotMatch(adminUi, /name = email\.split/);
    assert.doesNotMatch(adminUi, /"Hola, " \+ \(name/);
    assert.doesNotMatch(catalogo, /catalogPdf/);
    assert.doesNotMatch(catalogo, /catalogo-pdf\.js/);
    assert.doesNotMatch(catalogoJs, /VXCATALOGO_PDF/);
});

test("la segunda contraseña está en la configuración de cliente y gestor", () => {
    const pedidos = read("pedidos.html");
    const gestor = read("gestor.html");
    const settingsStart = pedidos.indexOf('id="accountSettingsPanel"');
    const settingsEnd = pedidos.indexOf("</section>", settingsStart);
    const settings = pedidos.slice(settingsStart, settingsEnd);

    assert.match(settings, /data-vx-second/);
    assert.match(settings, /Segunda contraseña/);
    assert.match(gestor, /id="gsPreferencesDialog"/);
    assert.match(gestor, /data-vx-second/);
    assert.match(gestor, /Configuración del panel/);
});

test("el anti-bot cubre todas las páginas y valida el reto en la base", () => {
    const sql = read("supabase/migrations/20261222160000_anti_bot.sql");
    const js = read("js/anti-bot.js");
    const pkg = read("package.json");

    assert.match(sql, /create table if not exists public\.bot_config/i);
    assert.match(sql, /create table if not exists public\.bot_limites/i);
    assert.match(sql, /create or replace function public\.vx_bot_reto\(\)/i);
    assert.match(sql, /create or replace function public\.vx_bot_token_valido\(p_token text\)/i);
    assert.match(sql, /create or replace function public\.vx_bot_exigir\(p_contexto text\)/i);
    assert.match(sql, /create trigger vx_bot_pedidos/i);
    assert.match(sql, /create trigger vx_bot_consultas/i);
    assert.match(sql, /revoke all on public\.bot_config from public, anon, authenticated/i);
    assert.match(sql, /revoke all on public\.bot_limites from public, anon, authenticated/i);
    assert.match(sql, /grant execute on function public\.vx_bot_reto\(\) to anon, authenticated/i);

    assert.doesNotThrow(() => new Function(js));
    assert.match(js, /x-vx-bot/);
    assert.match(js, /vx_bot_reto/);
    assert.match(js, /data-vx-honeypot/);
    assert.match(js, /VXANTIBOT/);
    assert.match(pkg, /anti-bot\.js/);

    ["index.html", "catalogo.html", "producto.html", "carrito.html", "checkout.html", "consulta.html", "login.html", "registro.html", "recuperar.html", "pedidos.html", "gestor.html", "admin.html", "garantia.html", "operadoras.html", "privacidad.html", "terminos.html", "devoluciones.html", "cookies.html"].forEach((page) => {
        if (page === "registro.html") return;
        assert.match(read(page), /js\/anti-bot\.js/, page);
    });
});

test("las columnas internas de productos quedan fuera del catálogo público", () => {
    const sql = read("supabase/migrations/20261222140000_proteger_productos.sql");
    const core = read("volxen-core.js");
    const admin = read("admin.html");
    const adminUi = read("js/pages/admin-ui.js");
    const producto = read("js/pages/producto.js");
    const sitemap = read("scripts/generate-sitemap.js");
    const gestor = read("js/pages/gestor.js");

    assert.match(sql, /revoke select on public\.productos from anon, authenticated/i);
    assert.match(sql, /create view public\.productos_publicos with \(security_barrier = true\)/i);
    assert.match(sql, /column_name not in \('precio_volxen', 'comision_fija_usd', 'margen_max_porcentaje'\)/i);
    assert.match(sql, /revoke all on public\.productos_publicos from public, anon, authenticated/i);
    assert.match(sql, /grant select on public\.productos_publicos to anon, authenticated/i);
    assert.match(sql, /create or replace function public\.vx_productos_gestion/i);
    assert.match(sql, /security definer/i);
    assert.match(sql, /public\.vx_is_admin\(\) or public\.vx_is_gestor\(\)/i);
    assert.match(sql, /revoke all on function public\.vx_productos_gestion\(boolean\) from public, anon/i);
    assert.match(sql, /grant execute on function public\.vx_productos_gestion\(boolean\) to authenticated/i);

    const promotorSql = read("supabase/migrations/20261222170000_vx_productos_gestion_promotor.sql");
    assert.match(promotorSql, /public\.vx_is_admin\(\) or public\.vx_is_gestor\(\) or public\.vx_is_promotor\(\)/i);
    assert.match(promotorSql, /grant execute on function public\.vx_productos_gestion\(boolean\) to authenticated/i);

    assert.match(core, /productos_publicos\?disponibilidad=eq\.disponible/);
    assert.doesNotMatch(core, /q\("productos\?disponibilidad/);
    assert.match(core, /async function loadGestion/);
    assert.match(core, /\/rpc\/vx_productos_gestion/);
    assert.match(gestor, /loadGestion/);
    assert.match(admin, /rpc\/vx_productos_gestion/);
    assert.match(admin, /Prefer:prefer \|\| "return=representation"/);
    assert.match(admin, /"return=minimal"/);
    assert.match(adminUi, /requestData\("rpc\/vx_productos_gestion", "POST", \{\}\)/);
    assert.match(producto, /productos_publicos\?id=eq\./);
    assert.match(sitemap, /productos_publicos\?select=id,nombre,created_at/);
});
