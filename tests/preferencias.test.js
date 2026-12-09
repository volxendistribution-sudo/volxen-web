const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

const PAGES = [
    "index.html",
    "catalogo.html",
    "producto.html",
    "carrito.html",
    "checkout.html",
    "pedidos.html",
    "consulta.html",
    "operadoras.html",
    "login.html",
    "recuperar.html",
    "garantia.html",
    "404.html"
];

test("las páginas cargan las preferencias antes del CSS", () => {
    PAGES.forEach((page) => {
        const html = read(page);
        const prefs = html.indexOf("js/pages/prefs.js");
        const css = html.indexOf("volxen.css");

        assert.notEqual(prefs, -1, page + " no carga prefs.js");
        assert.notEqual(css, -1, page + " no carga volxen.css");
        assert.ok(prefs < css, page + " debe cargar prefs.js antes del CSS");
    });
});

test("Mi cuenta muestra la sección de preferencias", () => {
    const html = read("pedidos.html");

    assert.match(html, /id="preferences"/);
    assert.match(html, /data-vx-prefs/);
    assert.match(html, /js\/pages\/prefs\.js/);
});

test("el gestor abre la configuración en un diálogo", () => {
    const html = read("gestor.html");
    const css = read("gestor.css");

    assert.match(html, /id="gsPreferencesOpen"/);
    assert.match(html, /id="gsPreferencesDialog"/);
    assert.match(html, /id="gsPreferencesMount"/);
    assert.match(html, /data-vx-prefs/);
    assert.match(html, /id="gsPreferencesClose"/);
    assert.match(css, /\.gs-prefs-dialog/);
});

test("el store y el gestor comparten el mismo motor de preferencias", () => {
    const js = read("js/pages/prefs.js");

    assert.match(js, /volxen-prefs/);
    assert.match(js, /volxen-gs-theme/);
    assert.match(js, /data-theme/);
    assert.match(js, /data-font/);
    assert.match(js, /data-text-size/);
    assert.match(js, /data-lang/);
    assert.match(js, /data-vx-prefs/);
    assert.match(js, /startViewTransition/);
    assert.match(js, /prefers-reduced-motion/);
    assert.match(js, /Restablecer preferencias/);
    assert.match(js, /Política de privacidad/);
});

test("el tema oscuro no pisa el tema propio del gestor", () => {
    const css = read("volxen.css");

    assert.match(css, /:root\[data-theme="dark"\]:not\(\[data-surface="gestor"\]\)/);
    assert.match(css, /--on-dark:/);
    assert.match(css, /--inverse-bg:/);
    assert.match(css, /--pf-text:/);
    assert.match(css, /--ox-text:/);
});

test("tipografía y tamaño se controlan con atributos globales", () => {
    const css = read("volxen.css");

    assert.match(css, /\[data-font="system"\]/);
    assert.match(css, /\[data-font="compact"\]/);
    assert.match(css, /html\[data-text-size="large"\]/);
    assert.match(css, /html\[data-text-size="xlarge"\]/);
    assert.match(css, /\.font-sans\s*\{\s*font-family:\s*var\(--s\)/);
});

test("la cuenta usa los tokens globales y no fuentes fijas", () => {
    const css = read("cuenta.css");

    assert.match(css, /--auth-bg:\s*var\(--s2\)/);
    assert.match(css, /--auth-text:\s*var\(--fg\)/);
    assert.match(css, /body\.auth-page[\s\S]*?font-family:\s*var\(--s\)/);
    assert.match(css, /\.vx-prefs\s*\{/);
    assert.match(css, /\.vx-prefs-option:has\(input:checked\)/);
});

test("el gestor hereda la fuente elegida y escala el texto", () => {
    const css = read("gestor.css");

    assert.match(css, /--gs-display:\s*var\(--d\)/);
    assert.match(css, /--gs-text:\s*var\(--s\)/);
    assert.match(css, /font-size:\s*0\.875rem/);
});
