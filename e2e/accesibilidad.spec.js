const { test, expect } = require("@playwright/test");
const axePath = require.resolve("axe-core/axe.min.js");

const SUPABASE_ORIGIN = "https://zyszkujnpbievjapsuyy.supabase.co";
const PRODUCTS = [
    {
        id: "p-a11y-1",
        nombre: "Panel solar 500W",
        categoria_id: 1,
        precio_usd: 120,
        disponibilidad: "disponible",
        imagenes: ["logo.svg"],
        descripcion: "Panel solar de alta eficiencia para el hogar.",
        caracteristicas: ["Potencia 500W", "Garantía 12 meses"],
        garantia: "12 meses",
        calificacion: 4.5,
        calificacion_count: 2
    },
    {
        id: "p-a11y-2",
        nombre: "Batería solar 5kWh",
        categoria_id: 1,
        precio_usd: 450,
        disponibilidad: "disponible",
        imagenes: ["logo.svg"],
        descripcion: "Batería de almacenamiento para energía solar.",
        caracteristicas: ["Capacidad 5kWh"],
        garantia: "24 meses",
        calificacion: 4.8,
        calificacion_count: 1
    }
];

async function preparePage(page, { cart = null } = {}) {
    await page.route(/https:\/\/(?:cdnjs\.cloudflare\.com|static\.cloudflareinsights\.com|challenges\.cloudflare\.com)\//, route => route.abort());
    await page.addInitScript(({ cart }) => {
        window.turnstile = {
            render(container, options) {
                options.callback("e2e-turnstile-token");
                return "e2e-widget";
            },
            reset() {}
        };
        try {
            sessionStorage.setItem("vx_bot_token", JSON.stringify({
                token: "e2e-pow-token",
                expira: Math.floor(Date.now() / 1000) + 3600
            }));
            if (cart) localStorage.setItem("vx_k", JSON.stringify(cart));
        } catch (error) {}
    }, { cart });

    await page.route(`${SUPABASE_ORIGIN}/**`, async route => {
        const url = new URL(route.request().url());
        const pathname = url.pathname;
        if (pathname.endsWith("/productos_publicos")) {
            await route.fulfill({ json: PRODUCTS });
            return;
        }
        if (pathname.endsWith("/categorias")) {
            await route.fulfill({ json: [{ id: 1, nombre: "Energía solar", orden: 1 }] });
            return;
        }
        await route.fulfill({ json: [] });
    });
}

async function assertNoAxeViolations(page, path) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);
    await page.addScriptTag({ path: axePath });

    const violations = await page.evaluate(async () => {
        const result = await window.axe.run(document, {
            runOnly: {
                type: "tag",
                values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"]
            }
        });
        return result.violations.map(violation => ({
            id: violation.id,
            impact: violation.impact,
            targets: violation.nodes.slice(0, 3).map(node => node.target.join(" "))
        }));
    });

    expect(violations, path).toEqual([]);
}

test("la tienda pública no tiene violaciones axe con productos y carrito cargados", async ({ page }) => {
    test.setTimeout(60000);
    await preparePage(page, { cart: { "p-a11y-1": 1 } });

    for (const path of ["/", "/catalogo.html", "/producto.html?id=p-a11y-1", "/carrito.html", "/checkout.html"]) {
        await assertNoAxeViolations(page, path);
    }
});

test("auth, garantía, legal, administración y gestor no tienen violaciones axe", async ({ page }) => {
    test.setTimeout(60000);
    await preparePage(page);

    for (const path of ["/login.html", "/login.html?modo=registro", "/garantia.html", "/privacidad.html", "/admin.html", "/gestor.html"]) {
        await assertNoAxeViolations(page, path);
    }
});
