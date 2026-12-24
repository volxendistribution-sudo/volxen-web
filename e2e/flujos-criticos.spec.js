const { test, expect } = require("@playwright/test");

const SUPABASE_ORIGIN = "https://zyszkujnpbievjapsuyy.supabase.co";
const TURNSTILE_TOKEN = "e2e-turnstile-token";
const TURNSTILE_PROOF = "v1.e2e.proof";
const POW_TOKEN = "e2e-pow-token";

async function prepareBrowser(page, { cart = null } = {}) {
    await page.route(/https:\/\/(?:cdnjs\.cloudflare\.com|static\.cloudflareinsights\.com|challenges\.cloudflare\.com)\//, route => route.abort());
    await page.addInitScript(({ token, proofToken, cart }) => {
        window.turnstile = {
            render(container, options) {
                options.callback(token);
                return "e2e-widget";
            },
            reset() {}
        };
        try {
            sessionStorage.setItem("vx_bot_token", JSON.stringify({
                token: proofToken,
                expira: Math.floor(Date.now() / 1000) + 3600
            }));
            if (cart) localStorage.setItem("vx_k", JSON.stringify(cart));
        } catch (error) {}
    }, { token: TURNSTILE_TOKEN, proofToken: POW_TOKEN, cart });
}

async function waitForAntiBot(page, selector) {
    await page.locator(selector).waitFor({ state: "visible" });
    await page.waitForTimeout(400);
}

async function mockBackend(page, { products = [] } = {}) {
    const state = { turnstileRequests: [] };

    await page.route(`${SUPABASE_ORIGIN}/**`, async route => {
        const url = new URL(route.request().url());
        const pathname = url.pathname;

        if (pathname.startsWith("/auth/v1/")) {
            await route.fulfill({ json: { external: {} } });
            return;
        }
        if (pathname.endsWith("/rpc/mi_rol")) {
            await route.fulfill({ json: "cliente" });
            return;
        }
        if (pathname.endsWith("/rpc/vx_segunda_clave_estado")) {
            await route.fulfill({ json: { activa: false } });
            return;
        }
        if (pathname.endsWith("/productos_publicos")) {
            await route.fulfill({ json: products });
            return;
        }
        await route.fulfill({ json: [] });
    });

    await page.route("**/api/turnstile/verify", async route => {
        const body = JSON.parse(route.request().postData() || "{}");
        state.turnstileRequests.push(body);
        if (body.token !== TURNSTILE_TOKEN) {
            await route.fulfill({ status: 400, json: { success: false, error: "Turnstile de prueba inválido" } });
            return;
        }
        await route.fulfill({
            json: {
                success: true,
                proof: TURNSTILE_PROOF,
                expires_at: Math.floor(Date.now() / 1000) + 180
            }
        });
    });

    return state;
}

function sessionFixture(email = "cliente@example.com") {
    const now = Math.floor(Date.now() / 1000);
    const iso = new Date().toISOString();
    return {
        access_token: "e2e-access-token",
        refresh_token: "e2e-refresh-token",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: now + 3600,
        user: {
            id: "e2e-user",
            aud: "authenticated",
            email,
            user_metadata: {},
            app_metadata: { provider: "email" },
            created_at: iso,
            last_sign_in_at: iso
        }
    };
}

test("login envía el token Turnstile a Supabase Auth", async ({ page }) => {
    await prepareBrowser(page);
    await mockBackend(page);

    let sentBody = null;
    await page.route(/\/auth\/v1\/token\?grant_type=password/, async route => {
        sentBody = JSON.parse(route.request().postData() || "{}");
        await route.fulfill({ json: sessionFixture() });
    });

    await page.goto("/login.html");
    await waitForAntiBot(page, "#loginForm");
    await page.fill("#loginEmail", "cliente@example.com");
    await page.fill("#loginPassword", "password123");
    await page.click("#loginBtn");

    await expect(page).toHaveURL(/\/pedidos\.html/);
    expect(sentBody).toMatchObject({
        email: "cliente@example.com",
        password: "password123",
        gotrue_meta_security: { captcha_token: TURNSTILE_TOKEN }
    });
});

test("registro envía el token Turnstile y muestra la confirmación", async ({ page }) => {
    await prepareBrowser(page);
    await mockBackend(page);

    let sentBody = null;
    await page.route(/\/auth\/v1\/signup/, async route => {
        sentBody = JSON.parse(route.request().postData() || "{}");
        await route.fulfill({ json: {} });
    });

    await page.goto("/login.html?modo=registro");
    await waitForAntiBot(page, "#registerForm");
    await page.fill("#registerEmail", "nuevo@example.com");
    await page.fill("#registerPassword", "password123");
    await page.fill("#registerPasswordConfirm", "password123");
    await page.check("#registerConsent");
    await page.click("#registerBtn");

    await expect(page.locator("#registerSuccess")).toBeVisible();
    await expect(page.locator("#registerSuccess")).toContainText("Revisa tu correo");
    expect(sentBody).toMatchObject({
        email: "nuevo@example.com",
        gotrue_meta_security: { captcha_token: TURNSTILE_TOKEN }
    });
});

test("recuperación envía el token Turnstile y avanza al código", async ({ page }) => {
    await prepareBrowser(page);
    await mockBackend(page);

    let sentBody = null;
    await page.route(/\/auth\/v1\/recover/, async route => {
        sentBody = JSON.parse(route.request().postData() || "{}");
        await route.fulfill({ json: {} });
    });

    await page.goto("/recuperar.html");
    await waitForAntiBot(page, "#recoverForm");
    await page.fill("#email", "cliente@example.com");
    await page.click("#recoverBtn");

    await expect(page.locator("#codeView")).toBeVisible();
    await expect(page.locator("#codeView")).toContainText("Escribe el código de 6 dígitos");
    expect(sentBody).toMatchObject({
        email: "cliente@example.com",
        gotrue_meta_security: { captcha_token: TURNSTILE_TOKEN }
    });
});

test("pedido valida Turnstile en el Worker y envía la prueba al RPC", async ({ page }) => {
    const product = {
        id: "p-e2e",
        nombre: "Equipo E2E",
        categoria_id: 1,
        precio_usd: 120,
        disponibilidad: "disponible",
        imagenes: []
    };
    await prepareBrowser(page, { cart: { "p-e2e": 1 } });
    const backend = await mockBackend(page, { products: [product] });

    let sentHeaders = null;
    let sentBody = null;
    await page.route(/\/rest\/v1\/rpc\/crear_pedido/, async route => {
        sentHeaders = route.request().headers();
        sentBody = JSON.parse(route.request().postData() || "{}");
        await route.fulfill({
            json: {
                codigo: "VX-2026-E2E01",
                total_usd: 120,
                tracking_token: "TRK-E2E-01"
            }
        });
    });

    await page.goto("/checkout.html");
    await waitForAntiBot(page, "#orderForm");
    await expect(page.locator("#cl")).toContainText("Equipo E2E");
    await page.fill("#fn", "Cliente Prueba");
    await page.fill("#fd", "Calle E2E 123");
    await page.fill("#ft", "55512345");
    await page.fill("#fe", "cliente@example.com");
    await page.selectOption("#fp", "Playa");
    await page.fill("#fc", "12345678901");
    await page.check("#privacyConsent");
    await page.click("#btnSend");

    await expect(page.locator("#orderConfirmation")).toBeVisible();
    await expect(page.locator("#orderConfirmation")).toContainText("¡Pedido registrado!");
    await expect(page.locator("#orderConfirmation")).toContainText("VX-2026-E2E01");
    expect(backend.turnstileRequests).toEqual([{ token: TURNSTILE_TOKEN }]);
    expect(sentHeaders["x-vx-turnstile"]).toBe(TURNSTILE_PROOF);
    expect(sentHeaders["x-vx-bot"]).toBe(POW_TOKEN);
    expect(sentBody).toMatchObject({
        p_nombre_cliente: "Cliente Prueba",
        p_telefono: "55512345",
        p_municipio: "Playa"
    });
});

test("consulta valida Turnstile en el Worker y envía la prueba al RPC", async ({ page }) => {
    await prepareBrowser(page);
    const backend = await mockBackend(page);

    let sentHeaders = null;
    let sentBody = null;
    await page.route(/\/rest\/v1\/rpc\/registrar_consulta_v2/, async route => {
        sentHeaders = route.request().headers();
        sentBody = JSON.parse(route.request().postData() || "{}");
        await route.fulfill({ json: { codigo: "CQ-2026-E2E01" } });
    });

    await page.goto("/consulta.html");
    await waitForAntiBot(page, "#consultaForm");
    await page.fill("#cnombre", "Cliente Prueba");
    await page.fill("#ct", "55512345");
    await page.fill("#ce", "cliente@example.com");
    await page.fill("#cm", "Necesito información sobre un producto.");
    await page.check("#consentimiento");
    await page.click("#csub");

    await expect(page.locator("#consultaOk")).toBeVisible();
    await expect(page.locator("#consultaOk")).toContainText("Mensaje recibido");
    await expect(page.locator("#consultaCode")).toHaveText("CQ-2026-E2E01");
    expect(backend.turnstileRequests).toEqual([{ token: TURNSTILE_TOKEN }]);
    expect(sentHeaders["x-vx-turnstile"]).toBe(TURNSTILE_PROOF);
    expect(sentHeaders["x-vx-bot"]).toBe(POW_TOKEN);
    expect(sentBody).toMatchObject({
        p_tipo: "consulta",
        p_nombre: "Cliente Prueba",
        p_mensaje: "Necesito información sobre un producto."
    });
});
