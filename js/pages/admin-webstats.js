(function () {
    "use strict";

    let token = "";
    let days = 7;
    let bound = false;
    let requestId = 0;

    const PATH_LABELS = {
        "/": "Inicio",
        "/catalogo": "Catálogo",
        "/producto": "Producto",
        "/carrito": "Carrito",
        "/checkout": "Checkout",
        "/consulta": "Consulta",
        "/operadoras": "Operadoras",
        "/gestor": "Gestor",
        "/pedidos": "Pedidos",
        "/garantia": "Garantía",
        "/login": "Iniciar sesión",
        "/registro": "Registro",
        "/recuperar": "Recuperar cuenta",
        "/cookies": "Cookies",
        "/privacidad": "Privacidad",
        "/terminos": "Términos",
        "/devoluciones": "Devoluciones"
    };

    const DEVICE_LABELS = {
        mobile: "Móvil",
        desktop: "Escritorio",
        tablet: "Tablet",
        other: "Otros"
    };

    const $ = (id) => document.getElementById(id);

    function number(value) {
        return Number(value || 0).toLocaleString("es-ES");
    }

    function make(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function friendlyPath(path) {
        return PATH_LABELS[path] || path;
    }

    function deviceName(name) {
        return DEVICE_LABELS[String(name || "").toLowerCase()] || name || "Desconocido";
    }

    function formatDay(value) {
        const date = new Date(String(value) + "T00:00:00Z");
        if (Number.isNaN(date.getTime())) return String(value || "");
        return new Intl.DateTimeFormat("es-ES", {
            day: "2-digit",
            month: "short",
            timeZone: "UTC"
        }).format(date);
    }

    function formatUpdated(value) {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return "";
        return new Intl.DateTimeFormat("es-ES", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit"
        }).format(date);
    }

    function trend(current, previous) {
        if (previous <= 0) {
            return current > 0
                ? { label: "Actividad nueva", className: "is-up" }
                : { label: "Sin actividad", className: "is-flat" };
        }
        const delta = Math.round(((current - previous) / previous) * 100);
        if (delta === 0) return { label: "0%", className: "is-flat" };
        return {
            label: (delta > 0 ? "+" : "") + delta + "%",
            className: delta > 0 ? "is-up" : "is-down"
        };
    }

    function renderLoading() {
        const body = $("admWebstatsBody");
        if (!body) return;
        body.replaceChildren(make("div", "adm-loading-box", "Cargando estadísticas…"));
    }

    function renderError(message) {
        const body = $("admWebstatsBody");
        if (!body) return;
        const box = make("div", "adm-webstats-error");
        box.append(make("span", "", message || "No se pudieron cargar las estadísticas web."));
        const retry = make("button", "", "Reintentar");
        retry.type = "button";
        retry.dataset.webstatsRetry = "1";
        box.append(retry);
        body.replaceChildren(box);
    }

    function createKpi(label, value, metaNode) {
        const card = make("article", "adm-webstats-kpi");
        card.append(make("span", "adm-webstats-kpi-label", label));
        card.append(make("strong", "adm-webstats-kpi-value", value));
        if (metaNode) card.append(metaNode);
        return card;
    }

    function createList(items, options) {
        const opts = options || {};
        const list = make("div", "adm-webstats-list");
        if (!items || !items.length) {
            list.append(make("p", "adm-webstats-empty", opts.emptyText || "Sin datos en este periodo."));
            return list;
        }
        const max = items.reduce((highest, item) => Math.max(highest, Number(item.count || 0)), 0) || 1;
        items.forEach((item, index) => {
            const row = make("div", "adm-webstats-row");
            const label = make("span", "adm-webstats-row-label", opts.label ? opts.label(item) : item.name);
            label.title = opts.label ? opts.label(item) : String(item.name || "");
            const bar = make("span", "adm-webstats-row-bar");
            const fill = make("span", "adm-webstats-row-fill");
            fill.style.width = Math.max(4, Math.round((Number(item.count || 0) / max) * 100)) + "%";
            bar.append(fill);
            const value = make("strong", "adm-webstats-row-value", number(item.count));
            row.append(label, bar, value);
            if (typeof opts.rank === "function") row.dataset.rank = String(opts.rank(item, index));
            list.append(row);
        });
        return list;
    }

    function createChart(daily) {
        const wrap = make("div", "adm-webstats-bars");
        const max = (daily || []).reduce((highest, item) => Math.max(highest, Number(item.pageviews || 0)), 0) || 1;
        const total = (daily || []).reduce((sum, item) => sum + Number(item.pageviews || 0), 0);
        wrap.setAttribute("role", "img");
        wrap.setAttribute("aria-label", `${number(total)} páginas vistas en el periodo seleccionado`);
        (daily || []).forEach((item, index) => {
            const column = make("div", "adm-webstats-bar-col");
            const track = make("div", "adm-webstats-bar-track");
            const fill = make("div", "adm-webstats-bar-fill");
            const value = Number(item.pageviews || 0);
            fill.style.height = value > 0 ? Math.max(6, Math.round((value / max) * 100)) + "%" : "0%";
            fill.title = `${formatDay(item.date)}: ${number(value)} páginas vistas`;
            track.append(fill);
            const showLabel = daily.length <= 7 || index === 0 || index === daily.length - 1 || index % 5 === 0;
            const label = make("span", "adm-webstats-bar-label", showLabel ? formatDay(item.date) : "");
            label.setAttribute("aria-hidden", "true");
            column.append(track, label);
            wrap.append(column);
        });
        return wrap;
    }

    function renderStats(data) {
        const body = $("admWebstatsBody");
        if (!body) return;
        const totals = data.totals || {};
        const summary = data.summary || {};
        const change = trend(Number(totals.pageviews || 0), Number(totals.previous_pageviews || 0));

        const kpis = make("div", "adm-webstats-kpis");

        const pageviewsMeta = make("p", "adm-webstats-kpi-meta");
        pageviewsMeta.append(
            make("span", "adm-trend " + change.className, change.label),
            document.createTextNode(" vs periodo anterior")
        );
        kpis.append(createKpi("Páginas vistas", number(totals.pageviews), pageviewsMeta));
        kpis.append(createKpi(
            "Páginas con tráfico",
            number(summary.pages),
            make("p", "adm-webstats-kpi-meta", "Rutas distintas registradas")
        ));
        kpis.append(createKpi(
            "Países",
            number(summary.countries),
            make("p", "adm-webstats-kpi-meta", "Con al menos una página vista")
        ));

        const grid = make("div", "adm-webstats-grid");

        const chartPanel = make("section", "adm-webstats-panel");
        chartPanel.append(make("h4", "", "Páginas vistas por día"));
        chartPanel.append(createChart(data.daily || []));
        if (!Number(totals.pageviews || 0)) {
            chartPanel.append(make("p", "adm-webstats-empty", "Todavía no hay tráfico registrado en este periodo."));
        }
        grid.append(chartPanel);

        const pagesPanel = make("section", "adm-webstats-panel");
        pagesPanel.append(make("h4", "", "Páginas más vistas"));
        pagesPanel.append(createList(data.top_pages || [], {
            label: (item) => friendlyPath(item.path),
            emptyText: "Sin páginas registradas."
        }));
        grid.append(pagesPanel);

        const split = make("div", "adm-webstats-split");

        const countriesPanel = make("section", "adm-webstats-panel");
        countriesPanel.append(make("h4", "", "Países"));
        countriesPanel.append(createList(data.countries || [], {
            label: (item) => item.name,
            emptyText: "Sin países registrados."
        }));
        split.append(countriesPanel);

        const devicesPanel = make("section", "adm-webstats-panel");
        devicesPanel.append(make("h4", "", "Dispositivos"));
        devicesPanel.append(createList(data.devices || [], {
            label: (item) => deviceName(item.name),
            emptyText: "Sin dispositivos registrados."
        }));
        split.append(devicesPanel);

        const foot = make("p", "adm-webstats-foot");
        const range = `${formatDay(data.start_date)} – ${formatDay(data.end_date)}`;
        const updated = formatUpdated(data.updated_at);
        foot.textContent = "Datos de Cloudflare Web Analytics · " + range + (updated ? " · Actualizado " + updated : "");

        body.replaceChildren(kpis, grid, split, foot);
    }

    async function loadStats() {
        if (!token) {
            renderError("Inicia sesión para ver las estadísticas.");
            return;
        }
        const currentRequest = ++requestId;
        renderLoading();
        try {
            const response = await fetch("/api/admin/webstats?days=" + encodeURIComponent(days), {
                method: "GET",
                headers: {
                    Accept: "application/json",
                    Authorization: "Bearer " + token
                },
                cache: "no-store"
            });
            let payload = null;
            try {
                payload = await response.json();
            } catch (e) {}
            if (currentRequest !== requestId) return;
            if (response.status === 401) {
                renderError("Tu sesión ha expirado. Vuelve a iniciar sesión.");
                return;
            }
            if (response.status === 403) {
                renderError("Tu cuenta no tiene permiso para ver las estadísticas.");
                return;
            }
            if (!response.ok || !payload || !payload.success) {
                renderError((payload && payload.error) || "No se pudieron cargar las estadísticas web.");
                return;
            }
            renderStats(payload);
        } catch (e) {
            if (currentRequest !== requestId) return;
            renderError("No se pudo conectar con el servicio de estadísticas.");
        }
    }

    function updatePeriodButtons() {
        document.querySelectorAll("[data-webstats-days]").forEach((button) => {
            const active = Number(button.dataset.webstatsDays) === days;
            button.classList.toggle("is-active", active);
            button.setAttribute("aria-pressed", active ? "true" : "false");
        });
    }

    function bind() {
        if (bound) return;
        bound = true;
        document.addEventListener("click", (event) => {
            const periodButton = event.target.closest("[data-webstats-days]");
            if (periodButton) {
                const next = Number(periodButton.dataset.webstatsDays) === 30 ? 30 : 7;
                if (next !== days) {
                    days = next;
                    updatePeriodButtons();
                    loadStats();
                }
                return;
            }
            const retryButton = event.target.closest("[data-webstats-retry]");
            if (retryButton) {
                loadStats();
            }
        });
        updatePeriodButtons();
    }

    function load(nextToken) {
        if (nextToken) token = nextToken;
        bind();
        return loadStats();
    }

    window.ADMWEBSTATS = { load };
})();
