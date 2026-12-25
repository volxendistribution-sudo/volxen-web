const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

const PAGES_WITH_PRELOADS = [
    "404.html",
    "carrito.html",
    "catalogo.html",
    "checkout.html",
    "consulta.html",
    "cookies.html",
    "devoluciones.html",
    "garantia.html",
    "index.html",
    "login.html",
    "operadoras.html",
    "pedidos.html",
    "privacidad.html",
    "producto.html",
    "recuperar.html",
    "terminos.html"
];

const STORE_PAGES = [
    "404.html",
    "carrito.html",
    "catalogo.html",
    "checkout.html",
    "consulta.html",
    "index.html",
    "operadoras.html",
    "pedidos.html",
    "producto.html"
];

const SKIP_NAV_PAGES = [
    "404.html",
    "carrito.html",
    "catalogo.html",
    "checkout.html",
    "consulta.html",
    "cookies.html",
    "devoluciones.html",
    "index.html",
    "login.html",
    "operadoras.html",
    "pedidos.html",
    "privacidad.html",
    "producto.html",
    "recuperar.html",
    "terminos.html"
];

test("solo se precargan las dos fuentes críticas", () => {
    for (const page of PAGES_WITH_PRELOADS) {
        const html = read(page);
        const hrefs = [...html.matchAll(/<link rel="preload" as="font"[^>]+href="([^"]+)"/g)].map((match) => match[1]);
        assert.deepEqual(hrefs, [
            "dist/fonts/DM-Sans-Bold.woff2",
            "dist/fonts/InterTight-Regular.woff2"
        ], page);
        assert.doesNotMatch(html, /preload[^>]+(?:DM-Sans-(?:Regular|Medium|SemiBold|ExtraBold)|InterTight-(?:Light|Medium|SemiBold))/, page);
    }

    const gestor = read("gestor.html");
    const gestorFonts = [...gestor.matchAll(/<link rel="preload" as="font"[^>]+href="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(gestorFonts, [
        "dist/fonts/DM-Sans-Bold.woff2",
        "dist/fonts/DM-Sans-ExtraBold.woff2",
        "dist/fonts/InterTight-Regular.woff2"
    ]);
});

test("los scripts clásicos públicos no bloquean el renderizado", () => {
    for (const page of STORE_PAGES) {
        const html = read(page);
        for (const src of ["config.js", "js/anti-bot.js", "auth.js", "volxen-core.js", "js/pages/gestor-tienda.js"]) {
            assert.ok(html.includes(`<script defer src="${src}"></script>`), `${page} debe diferir ${src}`);
        }
        if (page === "checkout.html") {
            assert.ok(html.includes('<script defer src="pedido.js"></script>'));
        }
    }

    for (const page of ["login.html", "recuperar.html"]) {
        const html = read(page);
        for (const src of ["config.js", "js/anti-bot.js", "auth.js"]) {
            assert.ok(html.includes(`<script defer src="${src}"></script>`), `${page} debe diferir ${src}`);
        }
    }

    for (const src of ["config.js", "js/anti-bot.js", "js/pages/garantia-qr.js", "js/pages/garantia.js"]) {
        assert.ok(read("garantia.html").includes(`<script defer src="${src}"></script>`));
    }

    for (const page of ["cookies.html", "devoluciones.html", "privacidad.html", "terminos.html"]) {
        assert.ok(read(page).includes('<script defer src="js/anti-bot.js"></script>'), page);
    }
});

test("los enlaces de salto están dentro de un landmark", () => {
    for (const page of SKIP_NAV_PAGES) {
        const html = read(page);
        assert.match(html, /<nav aria-label="Acceso rápido">\s*<a href="#main" class="skip-link">Saltar al contenido principal<\/a>\s*<\/nav>/, page);
    }

    const garantia = read("garantia.html");
    assert.match(garantia, /<main id="main"[^>]*>\s*<a href="#main" class="skip-link">/);
    assert.doesNotMatch(garantia, /cuenta\.css|gestor\.css|menu|nav/i);
});

test("inicio tiene controles etiquetados y sin aside dentro de main", () => {
    const html = read("index.html");
    const core = read("volxen-core.js");

    assert.match(html, /<select id="homeCategorySelect" aria-label="Filtrar por categoría"/);
    assert.match(html, /<div class="hero-panel" role="group" aria-label="Antes de comprar">/);
    assert.doesNotMatch(html, /<aside\b|<\/aside>/);
    assert.match(core, /<input type="text" id="searchInput" aria-label="Buscar productos"/);
});

test("el footer usa contraste correcto y jerarquía de encabezados h2", () => {
    const core = read("volxen-core.js");
    const start = core.indexOf("const footer =");
    const end = core.indexOf("const overlays =", start);
    assert.ok(start !== -1 && end > start);
    const footer = core.slice(start, end);

    assert.match(footer, /<footer class="bg-fg text-dm /);
    assert.doesNotMatch(footer, /text-mu/);
    assert.doesNotMatch(footer, /<h4\b/);
    assert.match(footer, /<h2[^>]*>Departamentos<\/h2>/);
    assert.match(footer, /<h2[^>]*>Atención al Cliente<\/h2>/);
    assert.match(footer, /<h2[^>]*>Información<\/h2>/);
    assert.match(footer, /<img src="logo-negativo\.svg" alt="Logo VOLXEN" width="40" height="40"/);
});

test("checkout y garantía tienen h1 y atributos ARIA válidos", () => {
    const checkout = read("checkout.html");
    assert.match(checkout, /<h1 id="checkoutPageTitle" class="sr-only">Finalizar pedido<\/h1>/);
    assert.match(checkout, /<h2 id="form-title" class="sr-only">Formulario de pedido<\/h2>/);
    for (const step of ["Paso 1: Carrito completado", "Paso 2: Datos de entrega", "Paso 3: Confirmación"]) {
        assert.match(checkout, new RegExp(`class="stepper-circle" role="img" aria-label="${step}"`));
    }

    const garantia = read("garantia.html");
    assert.match(garantia, /<h1 id="gPageTitle" class="sr-only">Verificación de garantía VOLXEN<\/h1>/);
    assert.match(garantia, /<h2 id="gTitle" class="g-code"><\/h2>/);
});

test("registro conserva un encabezado principal accesible", () => {
    const html = read("registro.html");
    assert.match(html, /<main id="main">\s*<h1>Crear cuenta en VOLXEN<\/h1>/);
    assert.match(html, /location\.replace\("login\.html\?" \+ params\.toString\(\)\)/);
});

test("las imágenes dinámicas reservan dimensiones y se cargan de forma diferida", () => {
    const core = read("volxen-core.js");
    const catalogo = read("js/pages/catalogo.js");
    const inicio = read("js/pages/index.js");
    const producto = read("js/pages/producto.js");

    assert.match(core, /<img src="' \+ esc\(imgSrc\) \+ '" alt="' \+ esc\(p\.nombre\) \+ '" width="400" height="300" loading="lazy" decoding="async">/);
    assert.match(core, /width="80" height="80" class="cart-thumb" loading="lazy" decoding="async"/);
    assert.match(core, /width="56" height="56" class="track-thumb" loading="lazy" decoding="async"/);
    assert.match(core, /<div class="li" role="listitem">/);
    assert.match(catalogo, /width="480" height="360" loading="lazy" decoding="async"/);
    assert.match(catalogo, /width="600" height="420" loading="lazy" decoding="async"/);
    assert.match(inicio, /width="400" height="300" class="w-full h-full object-contain" loading="lazy" decoding="async"/);
    assert.match(producto, /width="260" height="200" loading="lazy" decoding="async"/);
    assert.match(producto, /id="pimg"[^>]*width="1200" height="900"/);
    assert.equal((core.match(/<img alt="" width="1200" height="900">/g) || []).length, 2);
});

test("el login de administración usa un main de nivel superior", () => {
    const html = read("admin.html");
    assert.match(html, /<main id="lg" class="adm-login" aria-labelledby="admLoginTitle">/);
    assert.match(html, /<div class="adm-login-art">/);
    assert.match(html, /<div class="adm-login-main">/);
    assert.doesNotMatch(html, /<aside class="adm-login-art">/);
});
