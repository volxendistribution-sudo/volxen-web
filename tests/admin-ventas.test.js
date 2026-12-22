const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

test("el admin reutiliza la foto compartible del gestor y respeta la garantía del producto", () => {
    const admin = read("admin.html");
    assert.match(admin, /js\/pages\/gestor-docs\.js/);
    assert.ok(admin.indexOf("js/pages/gestor-docs.js") < admin.indexOf("const msg"));
    assert.match(admin, /data-share-product=/);
    assert.match(admin, /Compartir foto/);
    assert.match(admin, /VXGESTOR_DOCS/);
    assert.match(admin, /productImageBlob/);
    assert.match(admin, /guarantee: product\.garantia/);
    assert.match(admin, /adminProductPrice/);
    assert.match(admin, /docs\.shareFile/);
    assert.match(admin, /docs\.downloadBlob/);
    assert.match(admin, /precio_oferta_usd/);
});

test("el admin genera comprobantes PDF de ventas con QR de garantía cuando está activo", () => {
    const admin = read("admin.html");
    assert.match(admin, /data-pdf-order=/);
    assert.match(admin, /COMPROBANTE PDF/);
    assert.match(admin, /DESCARGAR COMPROBANTE PDF/);
    assert.match(admin, /pedido_items\?pedido_id=eq\./);
    assert.match(admin, /pedido_garantias\?pedido_id=eq\./);
    assert.match(admin, /downloadReceipt/);
    assert.match(admin, /guaranteeToken: guaranteeToken/);
    assert.match(admin, /order\.garantia_activa \|\| \/\^Entregado\$\/i\.test\(order\.estado \|\| ""\)/);
    assert.match(admin, /Object\.assign\(\{\}, order, \{ items: items \}\)/);
    assert.match(admin, /!\/\^Cancelado\$\/i\.test\(o\.estado \|\| ""\)/);
});

test("el admin muestra un contador de ventas realizadas y lo incluye en la exportación", () => {
    const admin = read("admin.html");
    const ui = read("js/pages/admin-ui.js");
    assert.match(admin, /id="admKpiSalesCount"/);
    assert.match(admin, /id="admSalesSummary"/);
    assert.match(admin, /admSalesSummary/);
    assert.match(admin, /sales\.length === 1 \? "1 venta" : sales\.length \+ " ventas"/);
    assert.match(ui, /var salesCountValue = document\.getElementById\("admKpiSalesCount"\)/);
    assert.match(ui, /function formatSalesCount/);
    assert.match(ui, /if \(!canceled\) salesCountCurrent \+= 1/);
    assert.match(ui, /if \(!canceled\) salesCountPrevious \+= 1/);
    assert.match(ui, /salesCountValue\.textContent = formatSalesCount\(model\.sales\.count\.current\)/);
    assert.match(ui, /Ventas realizadas: " \+ formatSalesCount\(model\.sales\.count\.current\)/);
});
