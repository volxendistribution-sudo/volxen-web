const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

const PUBLIC_PAGES = [
    "index.html",
    "catalogo.html",
    "producto.html",
    "carrito.html",
    "checkout.html",
    "pedidos.html",
    "consulta.html",
    "operadoras.html",
    "404.html",
    "privacidad.html",
    "terminos.html",
    "devoluciones.html",
    "cookies.html"
];

test("las páginas públicas tienen título único y canónica propia", () => {
    const titles = new Set();

    PUBLIC_PAGES.forEach((page) => {
        const html = read(page);
        const title = html.match(/<title>([^<]+)<\/title>/);
        const canonical = html.match(/<link rel="canonical" href="https:\/\/volxen-tienda\.volxen-distribution\.workers\.dev\/([^"]*)">/);

        assert.ok(title && title[1].trim(), `falta <title> en ${page}`);
        assert.ok(!titles.has(title[1]), `título duplicado en ${page}: ${title[1]}`);
        titles.add(title[1]);
        assert.ok(canonical, `falta canonical en ${page}`);
        assert.equal(canonical[1], page === "index.html" ? "" : page, `canonical incorrecta en ${page}`);
    });
});

test("las páginas transaccionales quedan fuera del sitemap y marcadas noindex", () => {
    const sitemap = read("sitemap.xml");
    const headers = read("_headers");

    ["carrito.html", "checkout.html", "pedidos.html"].forEach((page) => {
        const html = read(page);
        assert.match(html, /<meta name="robots" content="noindex, follow">/, page);
        assert.doesNotMatch(sitemap, new RegExp(`<loc>https://volxen-tienda\\.volxen-distribution\\.workers\\.dev/${page.replace(".", "\\.")}</loc>`), page);
        assert.match(headers, new RegExp(`/${page.replace(".", "\\.")}\\s*\\n\\s+X-Robots-Tag: noindex`), page);
    });
});

test("las páginas de producto y categoría actualizan sus metadatos", () => {
    const core = read("volxen-core.js");
    const producto = read("js/pages/producto.js");
    const catalogo = read("js/pages/catalogo.js");

    assert.match(core, /function setPageMeta\(meta\)/);
    assert.match(core, /window\.VX = \{[^}]*setPageMeta/);
    assert.match(producto, /VX\.setPageMeta\(/);
    assert.match(producto, /producto\.html\?id=/);
    assert.match(producto, /"url": pageUrl/);
    assert.match(catalogo, /function syncMeta\(\)/);
    assert.match(catalogo, /VX\.setPageMeta\(/);
    assert.match(catalogo, /catalogo\.html" \+ \(c0 \? "\?cat="/);
});

test("el pie y el menú de ayuda ofrecen consultar un pedido", () => {
    const core = read("volxen-core.js");
    const js = read("js/pages/pedidos.js");

    assert.ok((core.match(/pedidos\.html\?consulta=1/g) || []).length >= 2);
    assert.match(core, /text: "Consultar un pedido"/);
    assert.match(js, /params\.get\("consulta"\) === "1"/);
});
