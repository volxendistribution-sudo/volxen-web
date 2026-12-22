const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

function loadGuaranteeQr() {
    const sandbox = {
        window: { location: { href: "https://volxen.example/garantia.html" } },
        Date,
        Math,
        Number,
        String,
        Object,
        Array,
        Promise,
        URL,
        isFinite,
        setTimeout,
        clearTimeout
    };
    vm.runInNewContext(read("js/pages/garantia-qr.js"), sandbox);
    return sandbox.window.VXGarantia;
}

test("el vencimiento se calcula desde la garantía y la fecha de entrega", () => {
    const api = loadGuaranteeQr();
    const duration = api.parseWarrantyDuration("1 Mes ");
    assert.equal(duration.months, 1);
    assert.equal(duration.days, 0);
    assert.equal(api.parseWarrantyDuration("2 años").months, 24);
    assert.equal(api.parseWarrantyDuration("Sin garantía"), null);

    const endOfMonth = api.expiryDate("1 Mes", "2026-01-31");
    assert.equal(endOfMonth.getFullYear(), 2026);
    assert.equal(endOfMonth.getMonth(), 1);
    assert.equal(endOfMonth.getDate(), 28);

    const twoMonths = api.expiryDate("2 meses", "2026-01-31");
    assert.equal(twoMonths.getMonth(), 2);
    assert.equal(twoMonths.getDate(), 31);
    assert.equal(api.expiryDate("Sin garantía", "2026-01-31"), null);
});

test("el certificado, el QR y el comprobante muestran el vencimiento", () => {
    const html = read("garantia.html");
    const guarantee = read("js/pages/garantia.js");
    const qr = read("js/pages/garantia-qr.js");
    const admin = read("admin.html");

    assert.match(html, /id="gExpires"/);
    assert.match(html, /js\/pages\/garantia-qr\.js/);
    assert.match(guarantee, /data\.vence_at/);
    assert.match(guarantee, /Vencimiento de garantía|gExpires/);
    assert.match(qr, /Vence: /);
    assert.match(qr, /expiresAt/);
    assert.doesNotMatch(guarantee, /comision|precio_volxen|ganancia/i);
    assert.match(admin, /garantiaVencimientoLabel/);
    assert.match(admin, /guaranteeExpiresAt/);
});

test("la migración hace vencer la garantía y la desactiva al consultarla", () => {
    const sql = read("supabase/migrations/20261222120000_comisiones_pago_metadata.sql");

    assert.match(sql, /create or replace function public\.vx_garantia_vence_at\(p_garantia text, p_start timestamptz\)/i);
    assert.match(sql, /make_interval\(/);
    assert.match(sql, /create or replace function public\.consultar_garantia\(p_token text\)/i);
    assert.match(sql, /v_vence_at := public\.vx_garantia_vence_at\(/);
    assert.match(sql, /Certificado vencido/);
    assert.match(sql, /'vence_at', v_vence_at/);
    assert.match(sql, /create or replace function public\.promotor_garantia_pedido\(p_pedido_id uuid\)/i);
    assert.match(sql, /'vencida', true/);
    assert.match(sql, /revoke all on function public\.vx_garantia_vence_at\(text, timestamptz\)/i);
});

test("el admin registra moneda, método y comprobante del pago de comisiones", () => {
    const admin = read("admin.html");
    const css = read("admin.css");
    const pdf = read("js/pages/gestor-pdf.js");
    const sql = read("supabase/migrations/20261222120000_comisiones_pago_metadata.sql");

    assert.match(admin, /id="cmPayDlg"/);
    assert.match(admin, /id="cmPayCurrency"/);
    assert.match(admin, /id="cmPayMethod"/);
    assert.match(admin, /id="cmPayAmount"/);
    assert.match(admin, /id="cmPayRef"/);
    assert.match(admin, /id="cmPayNote"/);
    assert.match(admin, /function abrirPagoComision/);
    assert.match(admin, /function guardarPagoComision/);
    assert.match(admin, /function descargarComprobanteComision/);
    assert.match(admin, /downloadCommissionReceipt/);
    assert.match(admin, /data-pdf-comision=/);
    assert.match(admin, /comision_pago_moneda/);
    assert.match(admin, /comision_pago_metodo/);
    assert.match(admin, /comision_pago_monto/);
    assert.match(admin, /comision_pago_referencia/);
    assert.match(admin, /comision_pago_nota/);
    assert.match(css, /#cmPayDlg/);
    assert.match(pdf, /function downloadCommissionReceipt/);
    assert.match(pdf, /downloadCommissionReceipt: downloadCommissionReceipt/);

    assert.match(sql, /add column if not exists comision_pago_moneda text/i);
    assert.match(sql, /add column if not exists comision_pago_metodo text/i);
    assert.match(sql, /add column if not exists comision_pago_monto numeric/i);
    assert.match(sql, /add column if not exists comision_pago_referencia text/i);
    assert.match(sql, /add column if not exists comision_pago_nota text/i);
    assert.match(sql, /drop function if exists public\.admin_marcar_comision_pagada\(uuid\)/i);
    assert.match(sql, /create or replace function public\.admin_marcar_comision_pagada\([\s\S]*?p_moneda text default 'USD'[\s\S]*?p_metodo text default 'Efectivo'/i);
});
