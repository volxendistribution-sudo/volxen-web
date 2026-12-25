import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { evaluateBackup, verifySite } from "../scripts/check-monitor.mjs";

const NOW = Date.parse("2026-12-25T06:00:00Z");
const recentRun = (overrides = {}) => ({
    id: 1,
    status: "completed",
    conclusion: "success",
    created_at: "2026-12-25T03:17:00Z",
    updated_at: "2026-12-25T03:17:20Z",
    html_url: "https://github.com/example/repo/actions/runs/1",
    ...overrides
});
const liveArtifact = { name: "supabase-backup-1", expired: false, size_in_bytes: 108864 };

test("backup reciente con artefacto vigente es correcto", () => {
    const result = evaluateBackup({ runs: [recentRun()], artifacts: [liveArtifact], now: NOW });
    assert.equal(result.ok, true);
    assert.match(result.detail, /2\.7 h/);
});

test("backup fallido, antiguo o sin artefacto genera alerta", () => {
    assert.equal(evaluateBackup({ runs: [], artifacts: [], now: NOW }).ok, false);
    assert.match(evaluateBackup({ runs: [recentRun({ conclusion: "failure" })], artifacts: [], now: NOW }).detail, /failure/);
    assert.match(evaluateBackup({ runs: [recentRun({ updated_at: "2026-12-24T01:00:00Z" })], artifacts: [liveArtifact], now: NOW }).detail, /máximo 26 h/);
    assert.match(evaluateBackup({ runs: [recentRun()], artifacts: [{ ...liveArtifact, expired: true }], now: NOW }).detail, /artefacto vigente/);
    assert.match(evaluateBackup({ runs: [recentRun({ conclusion: "success", status: "in_progress" })], artifacts: [liveArtifact], now: NOW }).detail, /No hay ejecuciones completadas/);
});

test("verifySite valida inicio, config y ruta del Worker", async () => {
    const responses = new Map([
        ["https://example.test/", () => new Response("<title>VOLXEN - Tecnología y Energía en Cuba</title>", { status: 200 })],
        ["https://example.test/config.js", () => new Response("window.VOLXEN_CONFIG={SUPABASE_URL:'x',TURNSTILE_SITE_KEY:'y'};", { status: 200 })],
        ["https://example.test/api/turnstile/verify", () => Response.json({ success: false, error: "Método no permitido." }, { status: 405 })]
    ]);
    const fetchImpl = async (url) => responses.get(String(url))();
    const result = await verifySite({ baseUrl: "https://example.test", fetchImpl, attempts: 1 });
    assert.equal(result.ok, true);
    assert.match(result.detail, /responden correctamente/);
});

test("verifySite reintenta y reporta el fallo si no se recupera", async () => {
    let calls = 0;
    const fetchImpl = async () => {
        calls += 1;
        return new Response("error", { status: 503 });
    };
    const result = await verifySite({ baseUrl: "https://example.test", fetchImpl, attempts: 2, delayMs: 0 });
    assert.equal(result.ok, false);
    assert.equal(calls, 6);
    assert.match(result.detail, /inicio: HTTP 503/);
    assert.match(result.detail, /config\.js: HTTP 503/);
    assert.match(result.detail, /api\/verify: HTTP 503/);
});

test("el workflow de monitor programa comprobación horaria con permisos de incidencias", () => {
    const workflow = fs.readFileSync(new URL("../.github/workflows/monitor.yml", import.meta.url), "utf8");
    assert.match(workflow, /schedule:/);
    assert.match(workflow, /cron:\s*"47 \* \* \* \*"/);
    assert.match(workflow, /workflow_dispatch:/);
    assert.match(workflow, /issues:\s*write/);
    assert.match(workflow, /actions:\s*read/);
    assert.match(workflow, /secrets\.GITHUB_TOKEN/);
    assert.match(workflow, /node scripts\/check-monitor\.mjs/);
});
