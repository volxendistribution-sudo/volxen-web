const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const zlib = require("node:zlib");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

function loadCatalogPdf(overrides) {
    const config = {
        PREFIJO_CUBA: "53",
        WHATSAPP: "5350760258",
        OPERADORAS_PRINCIPALES: [{ nombre: "Atención principal", whatsapp: "50760258" }]
    };
    const products = [
        {
            id: "p1",
            nombre: "Aire split",
            categoria_id: "c1",
            precio_usd: 200,
            imagenes: ["https://img.example/aire.jpg"],
            descripcion: "Equipo inverter",
            transporte: "La Habana",
            caracteristicas: ["600W", "15 amp"],
            garantia: "1 mes",
            disponibilidad: "disponible",
            activo: true
        },
        {
            id: "p2",
            nombre: "Producto oculto",
            categoria_id: "c1",
            precio_usd: 100,
            activo: false
        },
        {
            id: "p3",
            nombre: "Nevera",
            categoria_id: "c2",
            precio_usd: 300,
            imagen_principal: "https://img.example/nevera.jpg",
            disponibilidad: "bajo_pedido"
        }
    ];
    const categories = [
        { id: "c1", nombre: "Climatización" },
        { id: "c2", nombre: "Línea blanca" }
    ];
    const offers = { p1: 180 };
    let received = null;
    const messages = [];
    const sandbox = {
        Promise,
        setTimeout,
        clearTimeout,
        window: Object.assign({
            VOLXEN_CONFIG: config,
            VX: {
                getP: () => products,
                getCs: () => categories,
                getO: () => offers,
                getOps: () => [{ nombre: "Atención", whatsapp: "50760258", activa: true }],
                toast: (text, type) => messages.push({ text, type })
            },
            VXGESTOR_PDF: {
                downloadCatalog: (payload) => {
                    received = payload;
                    return Promise.resolve("catalogo-volxen-2026-12-22.pdf");
                }
            }
        }, overrides || {})
    };
    vm.runInNewContext(read("js/pages/catalogo-pdf.js"), sandbox);
    return {
        api: sandbox.window.VXCATALOGO_PDF,
        get received() { return received; },
        messages: messages
    };
}

function loadXlsx() {
    const sandbox = {
        window: {},
        TextEncoder,
        Uint8Array,
        DataView,
        Date,
        Math,
        Number,
        String,
        Object,
        Array,
        Promise,
        setTimeout,
        clearTimeout
    };
    vm.runInNewContext(read("js/pages/xlsx-lite.js"), sandbox);
    return sandbox.window.VXXLSX;
}

function unzipStored(buffer) {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const files = {};
    let offset = 0;
    while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
        const method = view.getUint16(offset + 8, true);
        assert.equal(method, 0);
        const crc = view.getUint32(offset + 14, true);
        const size = view.getUint32(offset + 18, true);
        const nameLength = view.getUint16(offset + 26, true);
        const extraLength = view.getUint16(offset + 28, true);
        const name = Buffer.from(bytes.subarray(offset + 30, offset + 30 + nameLength)).toString("utf8");
        const start = offset + 30 + nameLength + extraLength;
        const data = Buffer.from(bytes.subarray(start, start + size));
        files[name] = { data, crc };
        offset = start + size;
    }
    return files;
}

test("el catálogo público y el admin ofrecen descargar el PDF de VOLXEN", () => {
    const catalog = read("catalogo.html");
    const catalogJs = read("js/pages/catalogo.js");
    const admin = read("admin.html");
    const adminUi = read("js/pages/admin-ui.js");

    assert.match(catalog, /id="catalogPdf"/);
    assert.match(catalog, /Descargar catálogo PDF/);
    assert.match(catalog, /js\/pages\/catalogo-pdf\.js/);
    assert.ok(catalog.indexOf("catalogo-pdf.js") < catalog.indexOf("dist/main.min.js"));
    assert.match(catalogJs, /VXCATALOGO_PDF/);
    assert.match(catalogJs, /downloadPublic/);

    assert.match(admin, /js\/vendor\/jspdf\.umd\.min\.js/);
    assert.match(admin, /js\/pages\/gestor-pdf\.js/);
    assert.match(admin, /js\/pages\/catalogo-pdf\.js/);
    assert.match(admin, /js\/pages\/xlsx-lite\.js/);
    assert.ok(admin.indexOf("js/vendor/jspdf.umd.min.js") < admin.indexOf("js/pages/gestor-pdf.js"));
    assert.ok(admin.indexOf("js/pages/gestor-pdf.js") < admin.indexOf("js/pages/catalogo-pdf.js"));
    assert.match(adminUi, /Descargar inventario PDF/);
    assert.match(adminUi, /downloadAdmin/);
    assert.match(adminUi, /VXXLSX/);
    assert.match(adminUi, /volxen-resumen-.*\.xlsx/);
    assert.doesNotMatch(adminUi, /addEventListener\("click", exportCsv\)/);
});

test("el PDF público incluye todo el inventario publicado con fotos, ofertas y WhatsApp", async () => {
    const loaded = loadCatalogPdf();
    const payload = loaded.api.storePayload();

    assert.equal(payload.products.length, 2);
    assert.equal(payload.products[0].name, "Aire split");
    assert.equal(payload.products[0].category, "Climatización");
    assert.equal(payload.products[0].price, 180);
    assert.equal(payload.products[0].image, "https://img.example/aire.jpg");
    assert.deepEqual(payload.products[0].features, ["600W", "15 amp"]);
    assert.equal(payload.products[1].name, "Nevera");
    assert.equal(payload.products[1].category, "Línea blanca");
    assert.equal(payload.products[1].image, "https://img.example/nevera.jpg");
    assert.equal(payload.managerName, "VOLXEN COMERCIALIZADORA");
    assert.equal(payload.managerPhone, "5350760258");
    assert.equal(payload.contacts[0].phone, "5350760258");

    const button = {
        dataset: {},
        innerHTML: '<span>Descargar catálogo PDF</span>',
        disabled: false,
        textContent: "",
        attrs: {},
        setAttribute(key, value) { this.attrs[key] = value; },
        removeAttribute(key) { delete this.attrs[key]; }
    };
    const messages = [];
    const filename = await loaded.api.downloadPublic(button, {
        notify: (text, isError) => messages.push({ text, isError })
    });

    assert.equal(filename, "catalogo-volxen-2026-12-22.pdf");
    assert.equal(loaded.received.products.length, 2);
    assert.equal(button.disabled, false);
    assert.equal(button.innerHTML, '<span>Descargar catálogo PDF</span>');
    assert.equal(messages[messages.length - 1].isError, false);
});

test("el PDF devuelve un aviso claro cuando no hay productos publicados", async () => {
    const loaded = loadCatalogPdf({
        VX: {
            getP: () => [],
            getCs: () => [],
            getO: () => ({}),
            getOps: () => []
        }
    });
    const messages = [];
    const filename = await loaded.api.downloadPublic(null, {
        notify: (text, isError) => messages.push({ text, isError })
    });

    assert.equal(filename, "");
    assert.equal(loaded.received, null);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].isError, true);
    assert.match(messages[0].text, /No hay productos publicados/);
});

test("el XLSX del resumen tiene hojas, estilos, filtros y valores válidos", () => {
    const api = loadXlsx();
    const bytes = api.build({
        name: "Resumen",
        cols: [18, 22, 24, 20],
        merges: ["A1:D1", "A2:D2"],
        autoFilter: "A4:D5",
        rows: [
            { height: 36, cells: [{ v: "VOLXEN · Resumen de operaciones", s: "title" }, { s: "title" }, { s: "title" }, { s: "title" }] },
            { height: 22, cells: [{ v: "Periodo <A&B>", s: "subtitle" }, { s: "subtitle" }, { s: "subtitle" }, { s: "subtitle" }] },
            { cells: [{ v: "Fecha", s: "tableHeader" }, { v: "Ventas actual (USD)", s: "tableHeader" }, { v: "Ventas anteriores (USD)", s: "tableHeader" }, { v: "Diferencia (USD)", s: "tableHeader" }] },
            { cells: [{ v: "2026-12-22", s: "center" }, { v: 123.45, s: "money" }, { v: 100, s: "money" }, { v: 23.45, s: "diff" }] }
        ]
    });

    assert.ok(bytes instanceof Uint8Array);
    assert.ok(bytes.length > 5000);
    const files = unzipStored(bytes);
    const names = Object.keys(files);
    ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml"]
        .forEach((name) => assert.ok(names.includes(name), name));
    if (typeof zlib.crc32 === "function") {
        names.forEach((name) => assert.equal(zlib.crc32(files[name].data), files[name].crc, name));
    }

    const sheet = files["xl/worksheets/sheet1.xml"].data.toString("utf8");
    const styles = files["xl/styles.xml"].data.toString("utf8");
    const workbook = files["xl/workbook.xml"].data.toString("utf8");
    assert.match(sheet, /showGridLines="0"/);
    assert.match(sheet, /<mergeCells count="2">/);
    assert.match(sheet, /<autoFilter ref="A4:D5"\/>/);
    assert.match(sheet, /<col min="1" max="1" width="18" customWidth="1"\/>/);
    assert.match(sheet, /VOLXEN · Resumen de operaciones/);
    assert.match(sheet, /Periodo &lt;A&amp;B&gt;/);
    assert.match(sheet, /<c r="B4" s="10"><v>123\.45<\/v><\/c>/);
    assert.match(styles, /numFmtId="164"/);
    assert.match(styles, /formatCode="&quot;\$&quot;#,##0\.00"/);
    assert.match(styles, /FF2E4A3F/);
    assert.match(workbook, /sheet name="Resumen"/);
});
