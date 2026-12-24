const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const crypto = require("node:crypto");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const workerUrl = pathToFileURL(path.join(ROOT, "worker/index.mjs")).href;
const proofSecret = "test-proof-secret-0123456789abcdef";

test("Turnstile visible está en checkout, consulta y acceso", () => {
    const checkout = read("checkout.html");
    const consulta = read("consulta.html");
    const login = read("login.html");

    assert.match(checkout, /id="orderForm"[\s\S]*?data-vx-turnstile/);
    assert.match(consulta, /id="consultaForm"[\s\S]*?data-vx-turnstile/);
    assert.match(login, /id="loginForm"[\s\S]*?data-vx-turnstile/);
    assert.match(login, /id="registerForm"[\s\S]*?data-vx-turnstile/);
});

test("el cliente mantiene el PoW y verifica Turnstile en el Worker", () => {
    const antiBot = read("js/anti-bot.js");
    const config = read("config.js");
    const headers = read("_headers");
    const pedido = read("pedido.js");
    const consulta = read("js/pages/consulta.js");
    const auth = read("js/pages/auth-page.js");

    assert.doesNotThrow(() => new Function(antiBot));
    assert.match(antiBot, /x-vx-bot/);
    assert.match(antiBot, /vx_bot_reto/);
    assert.match(antiBot, /api\/turnstile\/verify/);
    assert.match(antiBot, /verifyTurnstile/);
    assert.match(antiBot, /challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/);
    assert.match(antiBot, /appearance:\s*"always"/);
    assert.match(antiBot, /x-vx-turnstile/);
    assert.match(antiBot, /currentTurnstileProof/);
    assert.match(antiBot, /saveTurnstileProof/);

    assert.match(config, /TURNSTILE_SITE_KEY:\s*"0x[0-9A-Za-z_-]+"/);
    assert.doesNotMatch(config, /TURNSTILE_SECRET_KEY|TURNSTILE_SECRET/i);
    assert.match(headers, /script-src[^;]*https:\/\/challenges\.cloudflare\.com/);
    assert.match(headers, /frame-src https:\/\/challenges\.cloudflare\.com/);
    assert.match(headers, /connect-src[^;]*https:\/\/challenges\.cloudflare\.com/);

    assert.match(pedido, /verifyTurnstile/);
    assert.match(consulta, /verifyTurnstile/);
    assert.match(auth, /getTurnstileToken/);
    assert.match(read("privacidad.html"), /Turnstile/);
    assert.match(read("cookies.html"), /Turnstile/);

    const migration = read("supabase/migrations/20261224090000_turnstile_server.sql");
    assert.match(migration, /create table if not exists public\.turnstile_config/);
    assert.match(migration, /activo boolean not null default false/);
    assert.match(migration, /vx_turnstile_prueba_valida/);
    assert.match(migration, /vx_turnstile_exigir/);
    assert.match(migration, /x-vx-turnstile/);
    assert.match(migration, /revoke all on public\.turnstile_config/);
    assert.match(migration, /perform public\.vx_turnstile_exigir\(p_contexto\)/);
});

test("el Worker valida Turnstile contra siteverify sin exponer el secreto", async () => {
    const originalFetch = global.fetch;
    let captured = null;
    global.fetch = async (url, init) => {
        captured = { url: String(url), init };
        return new Response(JSON.stringify({ success: true, "error-codes": [] }), {
            status: 200,
            headers: { "content-type": "application/json" }
        });
    };

    try {
        const worker = await import(workerUrl);
        const request = new Request("https://volxen-tienda.volxen-distribution.workers.dev/api/turnstile/verify", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "CF-Connecting-IP": "203.0.113.10"
            },
            body: JSON.stringify({ token: "turnstile-token" })
        });
        const response = await worker.default.fetch(request, {
            TURNSTILE_SECRET_KEY: "test-secret",
            TURNSTILE_PROOF_SECRET: proofSecret
        });
        assert.equal(response.status, 200);
        const data = await response.json();
        assert.equal(data.success, true);
        assert.match(data.proof, /^v1\.\d{10}\.[0-9a-f]{32}\.[0-9a-f]{64}$/);
        assert.ok(data.expires_at > Math.floor(Date.now() / 1000));
        const payload = data.proof.slice(0, data.proof.lastIndexOf("."));
        const expected = crypto.createHmac("sha256", proofSecret).update(payload).digest("hex");
        assert.equal(data.proof.split(".")[3], expected);
        assert.equal(captured.url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
        const body = new URLSearchParams(captured.init.body);
        assert.equal(body.get("secret"), "test-secret");
        assert.equal(body.get("response"), "turnstile-token");
        assert.equal(body.get("remoteip"), "203.0.113.10");
    } finally {
        global.fetch = originalFetch;
    }
});

test("el Worker rechaza Turnstile inválido, ausente o sin configurar", async () => {
    const originalFetch = global.fetch;
    global.fetch = async () => new Response(JSON.stringify({ success: false }), {
        status: 200,
        headers: { "content-type": "application/json" }
    });

    try {
        const worker = await import(workerUrl);
        const url = "https://volxen-tienda.volxen-distribution.workers.dev/api/turnstile/verify";
        const invalid = await worker.default.fetch(new Request(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ token: "bad-token" })
        }), { TURNSTILE_SECRET_KEY: "test-secret", TURNSTILE_PROOF_SECRET: proofSecret });
        assert.equal(invalid.status, 400);
        assert.equal((await invalid.json()).success, false);

        const missingToken = await worker.default.fetch(new Request(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({})
        }), { TURNSTILE_SECRET_KEY: "test-secret", TURNSTILE_PROOF_SECRET: proofSecret });
        assert.equal(missingToken.status, 400);

        const missingSecret = await worker.default.fetch(new Request(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ token: "turnstile-token" })
        }), {});
        assert.equal(missingSecret.status, 503);

        const missingProofSecret = await worker.default.fetch(new Request(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ token: "turnstile-token" })
        }), { TURNSTILE_SECRET_KEY: "test-secret" });
        assert.equal(missingProofSecret.status, 503);
    } finally {
        global.fetch = originalFetch;
    }
});
