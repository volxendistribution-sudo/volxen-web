(function () {
    "use strict";

    const COMMISSION_LABELS = {
        pendiente: "Pendiente",
        disponible: "Lista para cobrar",
        pagada: "Pagada",
        cancelada: "Cancelada"
    };

    const COMMISSION_CLASSES = {
        pendiente: "gs-badge-pending",
        disponible: "gs-badge-ready",
        pagada: "gs-badge-paid",
        cancelada: "gs-badge-cancelled"
    };

    const ORDER_STATUS_ORDER = [
        "Pedido recibido",
        "Confirmando pedido",
        "Preparando pedido",
        "En camino",
        "Entregado",
        "Cancelado"
    ];

    const MAX_MARGIN_PERCENT = 20;

    const STATUS_DONUT_COLORS = {
        "Pedido recibido": { color: "var(--gs-muted)", opacity: 1 },
        "Confirmando pedido": { color: "var(--gs-gold)", opacity: 1 },
        "Preparando pedido": { color: "var(--gs-gold-dark)", opacity: 1 },
        "En camino": { color: "var(--gs-green)", opacity: 0.6 },
        "Entregado": { color: "var(--gs-green)", opacity: 1 },
        "Cancelado": { color: "var(--gs-red)", opacity: 1 }
    };

    const state = {
        session: null,
        summary: null,
        orders: [],
        clients: [],
        roleRow: null,
        promoter: null,
        query: "",
        queryInput: "",
        status: "",
        period: "30",
        reportPeriod: "30",
        categoryPeriod: "30",
        sort: "recent",
        panelView: "dashboard",
        catalogCategory: "",
       catalogQuery: "",
       catalogQueryInput: "",
       lastRecordedSearch: "",
        catalogSort: "featured",
        catalogPdfScope: "",
        catalogReady: false,
        catalogLoading: false,
        catalogPromise: null,
        catalogProductId: "",
        directItem: null,
        deselectedIds: [],
        checkoutStep: 1,
        checkoutBusy: false,
        checkoutComplete: false,
        loading: false,
        hasMore: false,
        allOrdersLoaded: false,
        allOrdersPromise: null,
        ordersVersion: 0,
        searchTimer: 0,
        searchToken: 0,
        searchBusy: false,
        receiptOrder: null,
        receiptGuarantees: {},
        receiptGuaranteeExpiry: {},
        operatorOrder: null,
        operatorToken: 0,
        lastOrder: null,
        managerNameOverride: "",
        productChanges: [],
        productChangesLoading: false,
        dismissedChangeIds: [],
        offers: [],
        offerProducts: {},
        offersLoading: false,
        savedPriceAdjustments: [],
        managerPrices: {},
        managerPricesLoading: false,
        managerPricesError: ""
    };

    const refs = {};
    let cartClearTimer = 0;
    let productZoomTimer = 0;

    function id(value) {
        return document.getElementById(value);
    }

    function escapeHtml(value) {
        return String(value == null ? "" : value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function money(value) {
        const amount = Number(value);
        if (!Number.isFinite(amount)) return "$0.00";
        return "$" + amount.toLocaleString("en-US", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
    }

    function roundMoney(value) {
        const amount = Number(value);
        return Number.isFinite(amount) ? Math.round(amount * 100) / 100 : 0;
    }

    function commissionMoney(value) {
        const amount = Number(value);
        return Number.isFinite(amount) && amount > 0 ? money(amount) : "—";
    }

    function commissionPaymentAmount(order) {
        const raw = order && order.comision_pago_monto;
        if (raw === null || raw === undefined || raw === "") return "";
        const amount = Number(raw);
        const text = Number.isFinite(amount)
            ? amount.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
            : String(raw);
        const currency = String(order.comision_pago_moneda || "").trim();
        return currency ? text + " " + currency : text;
    }

    function commissionPaymentParts(order) {
        if (!order || (order.comision_estado || "pendiente") !== "pagada") return [];
        const parts = [];
        const amount = commissionPaymentAmount(order);
        if (order.comision_pago_metodo) parts.push("Método: " + order.comision_pago_metodo);
        if (amount) parts.push("Pagado: " + amount);
        if (Number(order.comision_pago_tasa) > 0) {
            const currency = String(order.comision_pago_moneda || "").trim();
            parts.push("Valoración: 1 USD = " + Number(order.comision_pago_tasa).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 6 }) + (currency ? " " + currency : ""));
        }
        if (order.comision_pago_cuenta) parts.push("Cuenta: " + order.comision_pago_cuenta);
        if (order.comision_pago_referencia) parts.push("Ref.: " + order.comision_pago_referencia);
        if (order.comision_pago_nota) parts.push("Nota: " + order.comision_pago_nota);
        return parts;
    }

    function commissionPaymentHtml(order) {
        if (!order || (order.comision_estado || "pendiente") !== "pagada") return "";
        const parts = commissionPaymentParts(order);
        const summary = parts.length ? '<p class="gs-commission-payment">' + escapeHtml(parts.join(" · ")) + "</p>" : "";
        return summary +
            '<button class="gs-order-qr-link" type="button" data-commission-receipt="' + escapeHtml(order.id) + '">' +
                '<i class="fa-solid fa-file-pdf" aria-hidden="true"></i> Descargar comprobante de pago' +
            "</button>";
    }

    function productMode(product) {
        return product && product.modo_precio === "sin_comision" ? "sin_comision" : "comision_fija";
    }

    function productBasePrice(product) {
        const api = catalogApi();
        const amount = Number(api && typeof api.pr === "function" ? api.pr(product) : product && product.precio_usd);
        return Number.isFinite(amount) && amount >= 0 ? roundMoney(amount) : 0;
    }

    function productMaxPrice(product) {
        const margin = Number(product && product.margen_max_porcentaje);
        const percent = Number.isFinite(margin)
            ? Math.max(0, Math.min(MAX_MARGIN_PERCENT, margin))
            : MAX_MARGIN_PERCENT;
        return roundMoney(productBasePrice(product) * (1 + percent / 100));
    }

    function managerPriceEntry(productId) {
        const entry = state.managerPrices[String(productId || "")];
        return entry && typeof entry === "object" ? entry : null;
    }

    function managerPriceInfo(product) {
        const base = productBasePrice(product);
        const maxPrice = productMaxPrice(product);
        if (!product || productMode(product) !== "sin_comision") {
            return { saved: false, valid: false, outdated: false, price: base, storedPrice: null, base: base, maxPrice: maxPrice, updatedAt: "" };
        }

        const entry = managerPriceEntry(product.id);
        if (!entry) {
            return { saved: false, valid: false, outdated: false, price: base, storedPrice: null, base: base, maxPrice: maxPrice, updatedAt: "" };
        }

        const storedPrice = Number(entry.precio_usd);
        const hasPrice = Number.isFinite(storedPrice);
        const valid = hasPrice && storedPrice >= base && storedPrice <= maxPrice;
        return {
            saved: true,
            valid: valid,
            outdated: !valid,
            price: valid ? roundMoney(storedPrice) : base,
            storedPrice: hasPrice ? roundMoney(storedPrice) : null,
            base: base,
            maxPrice: maxPrice,
            updatedAt: entry.updated_at || ""
        };
    }

    function managerPriceForOutput(product) {
        const info = managerPriceInfo(product);
        return info.saved && info.valid ? info.price : null;
    }

    function managerOutputPrice(product) {
        const info = managerPriceInfo(product);
        if (info.outdated) {
            return {
                price: null,
                blocked: true,
                reason: "El precio guardado de \"" + (product && product.nombre ? product.nombre : "este producto") + "\" ya no es válido. Ábrelo y guárdalo de nuevo."
            };
        }
        return {
            price: info.saved && info.valid ? info.price : productBasePrice(product),
            blocked: false,
            reason: ""
        };
    }

    function setManagerPriceStatus(text, tone) {
        if (!refs.gsProductPriceStatus) return;
        refs.gsProductPriceStatus.textContent = text || "";
        refs.gsProductPriceStatus.classList.toggle("is-saved", tone === "saved");
        refs.gsProductPriceStatus.classList.toggle("is-warning", tone === "warning");
        refs.gsProductPriceStatus.classList.toggle("is-error", tone === "error");
        refs.gsProductPriceStatus.classList.toggle("is-busy", tone === "busy");
    }

    function updateManagerPriceStatusFromInput() {
        const product = findCatalogProduct(state.catalogProductId);
        if (!product || productMode(product) !== "sin_comision" || !refs.gsProductSalePrice) return;

        const info = managerPriceInfo(product);
        const amount = Number(refs.gsProductSalePrice.value);
        if (!info.saved) {
            setManagerPriceStatus("Sin guardar", "warning");
            return;
        }
        if (info.outdated) {
            setManagerPriceStatus("El precio guardado ya no es válido. Guarda uno nuevo.", "warning");
            return;
        }
        if (Number.isFinite(amount) && roundMoney(amount) === info.price) {
            setManagerPriceStatus("Precio guardado", "saved");
            return;
        }
        setManagerPriceStatus("Cambios sin guardar", "warning");
    }

    async function loadManagerPrices() {
        const uid = state.session && state.session.user ? state.session.user.id : "";
        if (!uid || !window.VXAUTH || typeof VXAUTH.rest !== "function") return;

        state.managerPricesLoading = true;
        state.managerPricesError = "";
        try {
            const rows = await VXAUTH.rest(
                "/gestor_precio_guardado?select=producto_id,precio_usd,updated_at&gestor_id=eq." + encodeURIComponent(uid)
            );
            const prices = {};
            (Array.isArray(rows) ? rows : []).forEach(function (row) {
                if (!row || !row.producto_id) return;
                prices[String(row.producto_id)] = {
                    precio_usd: Number(row.precio_usd),
                    updated_at: row.updated_at || ""
                };
            });
            state.managerPrices = prices;
        } catch (error) {
            state.managerPrices = state.managerPrices || {};
            state.managerPricesError = error && error.message
                ? error.message
                : "No se pudieron cargar tus precios guardados.";
        } finally {
            state.managerPricesLoading = false;
        }
    }

    async function saveManagerPrice(productId, value) {
        const product = findCatalogProduct(productId);
        const uid = state.session && state.session.user ? state.session.user.id : "";
        if (!product || !uid || !window.VXAUTH || typeof VXAUTH.rest !== "function") return false;

        const info = managerPriceInfo(product);
        const amount = roundMoney(Number(value));
        if (productMode(product) !== "sin_comision" || !Number.isFinite(amount) || amount < info.base || amount > info.maxPrice) {
            setNotice("El precio de venta debe estar entre " + money(info.base) + " y " + money(info.maxPrice) + ".", true);
            return false;
        }

        if (refs.gsProductPriceSave) refs.gsProductPriceSave.disabled = true;
        if (refs.gsProductPriceBase) refs.gsProductPriceBase.disabled = true;
        setManagerPriceStatus("Guardando…", "busy");
        try {
            const result = await VXAUTH.rest("/gestor_precio_guardado?on_conflict=gestor_id,producto_id", {
                method: "POST",
                headers: { Prefer: "resolution=merge-duplicates,return=representation" },
                body: {
                    gestor_id: uid,
                    producto_id: product.id,
                    precio_usd: amount
                }
            });
            const saved = Array.isArray(result) ? result[0] : result;
            state.managerPrices[String(product.id)] = {
                precio_usd: amount,
                updated_at: saved && saved.updated_at ? saved.updated_at : new Date().toISOString()
            };
            if (refs.gsProductSalePrice && String(state.catalogProductId) === String(product.id)) {
                refs.gsProductSalePrice.value = amount.toFixed(2);
            }
            setManagerPriceStatus("Precio guardado", "saved");
            return true;
        } catch (error) {
            setManagerPriceStatus("No se pudo guardar", "error");
            setNotice(error && error.message ? error.message : "No se pudo guardar el precio.", true);
            return false;
        } finally {
            if (refs.gsProductPriceSave) refs.gsProductPriceSave.disabled = false;
            if (refs.gsProductPriceBase) refs.gsProductPriceBase.disabled = false;
        }
    }

    function adjustSavedPrices() {
        const api = catalogApi();
        if (!api || typeof api.getG !== "function" || typeof api.gcSetPrice !== "function" || typeof api.getP !== "function") return;
        const cart = api.getG() || {};
        const products = api.getP() || [];
        let adjusted = false;

        Object.keys(cart).forEach(function (productId) {
            const entry = cart[productId];
            if (!entry || entry.price == null) return;
            const product = products.find(function (item) {
                return String(item.id) === String(productId);
            });
            if (!product || productMode(product) !== "sin_comision") return;

            const saved = Number(entry.price);
            const maxPrice = productMaxPrice(product);
            if (!Number.isFinite(saved) || saved <= maxPrice) return;

            api.gcSetPrice(productId, maxPrice);
            if (!state.savedPriceAdjustments.some(function (item) {
                return String(item.productId) === String(productId) && Number(item.from) === saved && Number(item.to) === maxPrice;
            })) {
                state.savedPriceAdjustments.push({
                    productId: productId,
                    name: product.nombre || "",
                    from: saved,
                    to: maxPrice
                });
            }
            adjusted = true;
        });

        if (adjusted) {
            renderNotifications();
            if (state.panelView === "cart") renderCart();
        }
    }

    function productCommissionInfo(product) {
        if (productMode(product) === "sin_comision") {
            return { amount: 0 };
        }

        const fixed = Number(product && product.comision_fija_usd);
        return { amount: Number.isFinite(fixed) ? roundMoney(fixed) : 0 };
    }

    function cartLineFor(product, quantity, storedPrice) {
        const mode = productMode(product);
        const base = productBasePrice(product);
        const price = Number(storedPrice);
        const salePrice = mode === "sin_comision"
            ? (Number.isFinite(price) && price > 0 ? roundMoney(price) : base)
            : base;
        const commission = productCommissionInfo(product);
        return {
            product: product,
            qty: Number(quantity) || 0,
            base: base,
            salePrice: salePrice,
            mode: mode,
            commission: mode === "sin_comision" ? 0 : commission.amount,
            markup: mode === "sin_comision" ? Math.max(0, roundMoney(salePrice - base)) : 0,
            maxPrice: productMaxPrice(product)
        };
    }

    function cartLines() {
        const api = catalogApi();
        if (!api || typeof api.gcItems !== "function") return [];

        return api.gcItems().map(function (entry) {
            return cartLineFor(entry.product, entry.qty, entry.price);
        });
    }

    function directLine() {
        if (!state.directItem) return null;
        const product = findCatalogProduct(state.directItem.productId);
        if (!product) return null;
        return cartLineFor(product, state.directItem.qty, state.directItem.price);
    }

    function isCartSelected(productId) {
        return state.deselectedIds.indexOf(String(productId)) === -1;
    }

    function selectedCartLines() {
        return cartLines().filter(function (line) {
            return isCartSelected(line.product.id);
        });
    }

    function checkoutLines() {
        if (state.directItem) {
            const direct = directLine();
            return direct ? [direct] : [];
        }
        return selectedCartLines();
    }

    function pruneCartSelection(lines) {
        const known = new Set((Array.isArray(lines) ? lines : cartLines()).map(function (line) {
            return String(line.product.id);
        }));
        state.deselectedIds = state.deselectedIds.filter(function (productId) {
            return known.has(String(productId));
        });
    }

    function linePrice(line) {
        return line.mode === "sin_comision" ? line.salePrice : line.base;
    }

    function lineGain(line) {
        return line.mode === "sin_comision" ? line.markup : line.commission;
    }

    function cartTotals(lines) {
        const source = Array.isArray(lines) ? lines : cartLines();
        const totals = source.reduce(function (result, line) {
            const qty = Number(line.qty) || 0;
            result.units += qty;
            result.total += linePrice(line) * qty;
            result.commission += line.commission * qty;
            result.markup += line.markup * qty;
            return result;
        }, { units: 0, total: 0, commission: 0, markup: 0 });

        totals.total = roundMoney(totals.total);
        totals.commission = roundMoney(totals.commission);
        totals.markup = roundMoney(totals.markup);
        totals.gain = roundMoney(totals.commission + totals.markup);
        return totals;
    }

    function count(value) {
        const amount = Number(value);
        return Number.isFinite(amount) ? amount.toLocaleString("es-ES") : "0";
    }

    function dateLabel(value) {
        if (!value) return "Sin fecha";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return "Sin fecha";
        return new Intl.DateTimeFormat("es-ES", {
            day: "2-digit",
            month: "short",
            year: "numeric"
        }).format(date);
    }

    function dateTimeLabel(value) {
        if (!value) return "";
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

    function renderOrderTimeline(current, history) {
        const entries = Array.isArray(history) ? history.slice().sort(function (a, b) {
            return String(a.created_at).localeCompare(String(b.created_at));
        }) : [];
        const byState = {};
        entries.forEach(function (entry) {
            if (entry && entry.estado) byState[entry.estado] = entry;
        });

        const isCancelled = /cancel/i.test(String(current || ""));
        let states = ORDER_STATUS_ORDER.filter(function (status) {
            return status !== "Cancelado";
        });

        if (isCancelled) {
            states = entries.map(function (entry) { return entry.estado; }).filter(function (state, index, all) {
                return state && all.indexOf(state) === index;
            });
            if (states.indexOf("Cancelado") === -1) states.push("Cancelado");
        } else if (states.indexOf(current) === -1) {
            states.push(current);
        }

        const currentIndex = states.indexOf(current);
        return '<ol class="gs-timeline">' + states.map(function (status, index) {
            const entry = byState[status];
            const reached = Boolean(entry) || status === current;
            const done = reached && (currentIndex === -1 || index <= currentIndex);
            const isCurrent = status === current;
            const comment = entry && entry.comentario ? String(entry.comentario).trim() : "";
            const date = entry ? dateTimeLabel(entry.created_at) : "";

            return '<li class="gs-timeline-step ' + (done ? "is-done " : "is-pending ") + (isCurrent ? "is-current" : "") + '"' +
                (isCurrent ? ' aria-current="step"' : "") + '>' +
                '<span class="gs-timeline-dot" aria-hidden="true"></span>' +
                '<div class="gs-timeline-copy">' +
                    '<p class="gs-timeline-state">' + escapeHtml(orderStatusInfo(status).label) + "</p>" +
                    '<p class="gs-timeline-date">' + escapeHtml(date || (isCurrent ? "En curso" : "Pendiente")) + "</p>" +
                    (comment ? '<p class="gs-timeline-comment">' + escapeHtml(comment) + "</p>" : "") +
                "</div>" +
            "</li>";
        }).join("") + "</ol>";
    }

    function guaranteeExpiryLabel(warranty, start) {
        if (!window.VXGarantia || typeof window.VXGarantia.expiryLabel !== "function") return "";
        return window.VXGarantia.expiryLabel(warranty, start || null);
    }

    function guaranteeExpiryFromRpc(data, order) {
        if (data && data.vence_at) {
            const date = new Date(data.vence_at);
            if (!isNaN(date.getTime())) {
                return date.toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" });
            }
        }
        return guaranteeExpiryLabel((data && data.garantia) || (order && order.garantia), data && data.activado_at);
    }

    function loadOrderDetail(row, body) {
        if (!row || !body || body.getAttribute("data-detail-loaded") === "true") return;
        body.setAttribute("data-detail-loaded", "true");

        const order = findOrderById(row.getAttribute("data-order-id"));
        if (!order) return;

        const historyHost = body.querySelector("[data-order-history]");
        const guaranteeHost = body.querySelector("[data-guarantee-order]");

        if (historyHost) {
            historyHost.innerHTML = '<h3>Seguimiento</h3><p class="gs-timeline-state">Cargando seguimiento…</p>';
            VXAUTH.rest("/rpc/promotor_pedido_historial", { method: "POST", body: { p_pedido_id: order.id } }).then(function (history) {
                historyHost.innerHTML = "<h3>Seguimiento</h3>" + renderOrderTimeline(order.estado, history);
            }).catch(function () {
                historyHost.innerHTML = '<h3>Seguimiento</h3><p class="gs-timeline-state">No se pudo cargar el seguimiento.</p>';
            });
        }

        if (guaranteeHost && window.VXGarantia && typeof window.VXGarantia.renderInline === "function") {
            const managerName = order.gestor_nombre ||
                (state.session && state.session.user && state.session.user.nombre) ||
                "VOLXEN";
            guaranteeHost.innerHTML = '<p class="gs-timeline-state">Cargando certificado…</p>';
            VXAUTH.rest("/rpc/promotor_garantia_pedido", { method: "POST", body: { p_pedido_id: order.id } }).then(function (data) {
                if (!data || data.activo !== true || !data.token) {
                    guaranteeHost.innerHTML = '<p class="gs-timeline-state">El certificado de garantía no está activo.</p>';
                    return;
                }
                window.VXGarantia.renderInline(guaranteeHost, data.token, {
                    code: order.codigo || "Pedido VOLXEN",
                    managerName: managerName,
                    expiresAt: guaranteeExpiryFromRpc(data, order),
                    showLink: true
                });
            }).catch(function () {
                guaranteeHost.innerHTML = '<p class="gs-timeline-state">No se pudo cargar el certificado de garantía.</p>';
            });
        }
    }

    function openGuaranteeDialog(order) {
        if (!order || !window.VXGarantia || typeof window.VXGarantia.renderInline !== "function") return;

        let dialog = document.getElementById("gsGuaranteeDialog");
        if (!dialog) {
            dialog = document.createElement("dialog");
            dialog.id = "gsGuaranteeDialog";
            dialog.className = "gs-doc-dialog";
            dialog.setAttribute("aria-labelledby", "gsGuaranteeTitle");
            dialog.innerHTML =
                '<div class="gs-doc-dialog-card">' +
                    '<div class="gs-doc-dialog-head">' +
                        '<div><p class="gs-eyebrow">Certificado</p><h2 id="gsGuaranteeTitle">QR de garantía</h2></div>' +
                        '<button type="button" class="gs-product-close" data-guarantee-close aria-label="Cerrar QR"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>' +
                    "</div>" +
                    '<div data-guarantee-body aria-live="polite"></div>' +
                "</div>";
            document.body.appendChild(dialog);
            dialog.addEventListener("click", function (event) {
                if (event.target === dialog || event.target.closest("[data-guarantee-close]")) dialog.close();
            });
        }

        const host = dialog.querySelector("[data-guarantee-body]");
        if (!host) return;
        host.innerHTML = '<p class="gs-timeline-state">Generando certificado…</p>';
        dialog.showModal();

        VXAUTH.rest("/rpc/promotor_garantia_pedido", { method: "POST", body: { p_pedido_id: order.id } }).then(function (data) {
            if (!data || data.activo !== true || !data.token) {
                host.innerHTML = '<p class="gs-timeline-state">El certificado no está activo. El pedido debe estar Entregado.</p>';
                return;
            }
            window.VXGarantia.renderInline(host, data.token, {
                code: order.codigo || "Pedido VOLXEN",
                managerName: order.gestor_nombre || "VOLXEN",
                expiresAt: guaranteeExpiryFromRpc(data, order),
                showLink: true
            });
        }).catch(function () {
            host.innerHTML = '<p class="gs-timeline-state">No se pudo generar el certificado.</p>';
        });
    }

    function normalize(value) {
        return String(value == null ? "" : value)
            .toLocaleLowerCase("es")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "");
    }

    function userInitial(name, email) {
        return (String(name || "").trim() || String(email || "").trim() || "V")
            .charAt(0)
            .toUpperCase();
    }

    function orderStatusInfo(status) {
        const value = String(status || "").trim();

        if (value === "Entregado") {
            return { label: value, className: "is-complete" };
        }
        if (value === "Cancelado") {
            return { label: value, className: "is-cancelled" };
        }
        if (value === "Pedido recibido") {
            return { label: value, className: "is-pending" };
        }
        return { label: value || "Sin estado", className: "is-progress" };
    }

    function thresholdForDays(days) {
        const amount = Number(days);
        if (!Number.isFinite(amount) || amount <= 0) return null;
        const threshold = new Date();
        threshold.setHours(0, 0, 0, 0);
        threshold.setDate(threshold.getDate() - (amount - 1));
        return threshold;
    }

    function periodThreshold() {
        if (state.period === "all") return null;
        return thresholdForDays(state.period);
    }

    function orderDate(order) {
        const date = new Date(order && order.created_at);
        return Number.isNaN(date.getTime()) ? null : date;
    }

    function orderUnits(order) {
        const items = Array.isArray(order && order.items) ? order.items : [];
        return items.reduce(function (total, item) {
            const quantity = Number(item.cantidad || item.qty || 0);
            return total + (Number.isFinite(quantity) ? quantity : 0);
        }, 0);
    }

    function orderGross(order) {
        const amount = Number(order && order.total_usd);
        return Number.isFinite(amount) ? amount : 0;
    }

    function orderCommissionValue(order) {
        const amount = Number(order && order.comision_monto_usd);
        return Number.isFinite(amount) ? amount : 0;
    }

    function orderCompleted(order) {
        return String(order && order.estado) !== "Cancelado";
    }

    function withinThreshold(order, threshold) {
        if (!threshold) return true;
        const date = orderDate(order);
        return Boolean(date && date >= threshold);
    }

    function compactMoney(value) {
        const amount = Number(value);
        if (!Number.isFinite(amount) || amount <= 0) return "$0";
        if (amount >= 1000000) return "$" + (amount / 1000000).toLocaleString("es-ES", { maximumFractionDigits: 1 }) + "M";
        if (amount >= 1000) return "$" + (amount / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 }) + "k";
        return "$" + Math.round(amount).toLocaleString("es-ES");
    }

    function niceMax(value) {
        const amount = Number(value);
        if (!Number.isFinite(amount) || amount <= 0) return 1;
        const power = Math.pow(10, Math.floor(Math.log10(amount)));
        const normalized = amount / power;
        const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
        return step * power;
    }

    function dateRangeLabel(date, days) {
        if (!date) return "";
        if (Number(days) <= 7) {
            return new Intl.DateTimeFormat("es-ES", { weekday: "short" }).format(date).replace(".", "");
        }
        return new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "short" }).format(date).replace(".", "");
    }

    function statusCounts() {
        const summary = state.summary || {};
        const byState = summary.pedidos_por_estado && typeof summary.pedidos_por_estado === "object"
            ? summary.pedidos_por_estado
            : null;

        if (byState) {
            const normalized = {};
            ORDER_STATUS_ORDER.forEach(function (status) {
                normalized[status] = Number(byState[status] || 0);
            });
            return normalized;
        }

        const fallback = {};
        ORDER_STATUS_ORDER.forEach(function (status) {
            fallback[status] = 0;
        });
        state.orders.forEach(function (order) {
            const status = String(order.estado || "");
            if (Object.prototype.hasOwnProperty.call(fallback, status)) fallback[status] += 1;
        });
        return fallback;
    }

    function cleanPhone(value) {
        return String(value == null ? "" : value).replace(/[^\d]/g, "");
    }

    function whatsappHref(phone) {
        let digits = cleanPhone(phone);
        if (digits.length === 8) digits = "53" + digits;
        return digits ? "https://wa.me/" + digits : "";
    }

    function configApi() {
        return window.VOLXEN_CONFIG || {};
    }

    function primaryOperators() {
        const config = configApi();
        const list = Array.isArray(config.OPERADORAS_PRINCIPALES) ? config.OPERADORAS_PRINCIPALES : [];
        if (list.length) return list;
        return config.WHATSAPP ? [{ nombre: "Atención VOLXEN", whatsapp: config.WHATSAPP }] : [];
    }

    function sessionManagerName() {
        const user = state.session && state.session.user ? state.session.user : {};
        return String(state.managerNameOverride || user.nombre || "").trim();
    }

    function ensureManagerName() {
        const current = sessionManagerName();
        if (current) return current;
        const entered = window.prompt("Escribe tu nombre de comercial para el documento:", "");
        if (entered && entered.trim()) {
            state.managerNameOverride = entered.trim();
            return state.managerNameOverride;
        }
        setNotice("Tu cuenta no tiene nombre de comercial. Agrégalo en Mi cuenta antes de exportar.", true);
        return "";
    }

    function fullWhatsapp(value) {
        const prefix = String(configApi().PREFIJO_CUBA || "53").replace(/\D/g, "") || "53";
        let digits = cleanPhone(value);
        if (!digits) return "";
        if (digits.indexOf(prefix) === 0 && digits.length > prefix.length + 7) return digits;
        if (digits.length === 8) return prefix + digits;
        return digits;
    }

    function operatorPhoneLabel(value) {
        const digits = fullWhatsapp(value);
        if (!digits) return "Sin número";
        if (digits.indexOf("53") === 0 && digits.length === 10) {
            return "+53 " + digits.slice(2, 6) + " " + digits.slice(6);
        }
        return "+" + digits;
    }

    function operatorIntro() {
        const name = sessionManagerName();
        return name ? "Hola, soy " + name + ", comercial de VOLXEN." : "Hola, soy comercial de VOLXEN.";
    }

    function operatorMessage(order) {
        if (order && order.codigo) {
            return operatorIntro() + " Consulto el estado del pedido " + order.codigo + ".";
        }
        return operatorIntro() + " Consulto sobre el límite de precio de un producto.";
    }

    function operatorHref(value, message) {
        const digits = fullWhatsapp(value);
        return digits ? "https://wa.me/" + digits + "?text=" + encodeURIComponent(message || operatorMessage()) : "";
    }

    function operatorLinksHtml(message) {
        const links = primaryOperators().map(function (operator) {
            const href = operatorHref(operator.whatsapp, message);
            return href
                ? '<a href="' + escapeHtml(href) + '" target="_blank" rel="noopener">' + escapeHtml(operator.nombre || operatorPhoneLabel(operator.whatsapp)) + "</a>"
                : "";
        }).filter(Boolean);
        return links.length ? links.join(" o ") : '<a href="operadoras.html" target="_blank" rel="noopener">operadoras</a>';
    }

    function reportPeriodLabel(value) {
        const days = Number(value);
        if (days === 7) return "Últimos 7 días";
        if (days === 90) return "Últimos 90 días";
        if (days === 365) return "Últimos 12 meses";
        return "Últimos 30 días";
    }

    function safeFilename(value) {
        return normalize(value || "archivo").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "archivo";
    }

    function roleLabel() {
        return "Promotor";
    }

    function commissionReason(order) {
        const status = order.comision_estado || "pendiente";
        if (status === "cancelada") return "Pedido cancelado";
        if (status === "pagada") return "Pago registrado por administración";
        if (status === "disponible") return "Pedido entregado";
        return "Pendiente de entrega";
    }

    function commissionDate(order) {
        const status = order.comision_estado || "pendiente";
        if (status === "pagada") return order.comision_pagada_at || order.updated_at || order.created_at;
        if (status === "disponible") return order.comision_disponible_at || order.updated_at || order.created_at;
        if (status === "cancelada") return order.updated_at || order.created_at;
        return order.created_at || order.updated_at;
    }

    function commissionEvent(order) {
        const status = order.comision_estado || "pendiente";
        const code = order.codigo || "Pedido";
        const amount = commissionMoney(order.comision_monto_usd);

        if (status === "pagada") {
            return {
                date: commissionDate(order),
                tone: "is-paid",
                icon: "fa-circle-check",
                title: "Comisión pagada",
                body: code + " · " + amount
            };
        }

        if (status === "disponible") {
            return {
                date: commissionDate(order),
                tone: "is-ready",
                icon: "fa-coins",
                title: "Comisión lista para cobrar",
                body: code + " · " + amount
            };
        }

        if (status === "cancelada") {
            return {
                date: commissionDate(order),
                tone: "is-cancelled",
                icon: "fa-circle-xmark",
                title: "Comisión cancelada",
                body: code + " · Motivo: pedido cancelado"
            };
        }

        return {
            date: order.created_at,
            tone: "",
            icon: "fa-clock",
            title: "Pedido atribuido",
            body: code + " · Comisión pendiente"
        };
    }

    function setView(view) {
        ["gsGuest", "gsDenied", "gsLoading", "gsError", "gsDashboard"].forEach(function (name) {
            if (refs[name]) refs[name].hidden = name !== view;
        });
        document.body.dataset.gsView = view;
        if (view !== "gsDashboard") closeNav();
    }

    function isMobileNav() {
        return window.matchMedia("(max-width: 1024px)").matches;
    }

    function openNav() {
        if (!refs.gsApp) return;
        refs.gsApp.classList.add("is-nav-open");
        if (refs.gsScrim) refs.gsScrim.hidden = false;
        if (refs.gsMenuToggle) refs.gsMenuToggle.setAttribute("aria-expanded", "true");
    }

    function closeNav() {
        if (!refs.gsApp) return;
        refs.gsApp.classList.remove("is-nav-open");
        if (refs.gsScrim) refs.gsScrim.hidden = true;
        if (refs.gsMenuToggle) refs.gsMenuToggle.setAttribute("aria-expanded", "false");
    }

    function setSidebarCollapsed(collapsed) {
        if (!refs.gsApp) return;
        refs.gsApp.classList.toggle("is-sidebar-collapsed", collapsed);
        if (refs.gsSidebarToggle) {
            refs.gsSidebarToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
            refs.gsSidebarToggle.setAttribute("aria-label", collapsed ? "Expandir menú" : "Contraer menú");
        }
    }

    function setActiveNav(link) {
        if (!refs.gsSidebar) return;
        refs.gsSidebar.querySelectorAll("[data-gs-nav]").forEach(function (item) {
            item.classList.toggle("is-active", item === link);
            if (item === link) {
                item.setAttribute("aria-current", "page");
            } else {
                item.removeAttribute("aria-current");
            }
        });
    }

    function setNotice(message, isError) {
        if (!refs.gsNotice) return;
        refs.gsNotice.textContent = message || "";
        refs.gsNotice.classList.toggle("is-error", Boolean(isError));
        refs.gsNotice.hidden = !message;
    }

    function setBusy(value) {
        state.loading = value;
        if (refs.gsMore) refs.gsMore.disabled = value;
    }

    function renderHeader() {
        const user = state.session && state.session.user ? state.session.user : {};
        const name = String(user.nombre || "").trim();

        if (refs.gsGreeting) refs.gsGreeting.textContent = "Hola de nuevo";
        refs.gsTitle.textContent = name || "Tu panel comercial";
        if (refs.gsTopAvatar) refs.gsTopAvatar.textContent = userInitial(name, user.email);
    }

    function summaryCommission(summary) {
        return roundMoney(
            Number(summary.comision_pendiente_usd || 0) +
            Number(summary.comision_disponible_usd || 0) +
            Number(summary.comision_pagada_usd || 0)
        );
    }

    function renderSummary() {
        const summary = state.summary || {};
        refs.gsSales.textContent = money(summaryCommission(summary));
        refs.gsOrdersCount.textContent = count(summary.pedidos_total);
        refs.gsClientsCount.textContent = count(summary.clientes_total);
        refs.gsCommissionAvailable.textContent = money(summary.comision_disponible_usd);
        refs.gsCommissionPaid.textContent = money(summary.comision_pagada_usd);
        refs.gsCommissionPending.textContent = money(summary.comision_pendiente_usd);
        refs.gsCommissionReady.textContent = money(summary.comision_disponible_usd);
        refs.gsCommissionDone.textContent = money(summary.comision_pagada_usd);
    }

    function renderSparklines() {
        const charts = chartsApi();
        if (!charts) return;

        if (refs.gsSalesSpark) {
            const monthly = charts.monthlyCommission(state.orders, 12);
            refs.gsSalesSpark.innerHTML = charts.sparklineSvg({
                values: monthly.map(function (item) { return item.value; }),
                color: "var(--gs-gold)"
            });
        }

        if (refs.gsOrdersSpark) {
            const days = Number(state.reportPeriod) || 30;
            const buckets = charts.evolution(state.orders, days);
            refs.gsOrdersSpark.innerHTML = charts.sparklineSvg({
                values: buckets.map(function (item) { return item.value; }),
                color: "var(--gs-green)"
            });
        }
    }

    function renderProfile() {
        const user = state.session && state.session.user ? state.session.user : {};
        const role = user.role || (state.roleRow && state.roleRow.role) || "";
        const promoter = state.promoter || null;
        const name = String(user.nombre || "").trim();
        const initial = userInitial(name, user.email);
        const commission = promoter && promoter.comision_porcentaje != null
            ? Number(promoter.comision_porcentaje).toLocaleString("es-ES", { maximumFractionDigits: 2 }) + "%"
            : "Por definir";

        if (refs.gsProfileInitial) refs.gsProfileInitial.textContent = initial;
        if (refs.gsTopAvatar) refs.gsTopAvatar.textContent = initial;
        if (refs.gsProfileName) refs.gsProfileName.textContent = name || "Tu cuenta";
        if (refs.gsProfileEmail) refs.gsProfileEmail.textContent = user.email || "";
        if (refs.gsProfileRole) refs.gsProfileRole.textContent = roleLabel(role);
        if (refs.gsProfileCommission) refs.gsProfileCommission.textContent = commission;
        if (refs.gsProfileState) {
            refs.gsProfileState.textContent = promoter
                ? (promoter.activo === false ? "Inactivo" : "Activo")
                : "Sin registro de comisión";
        }
        if (refs.gsProfileSince) {
            refs.gsProfileSince.textContent = state.roleRow && state.roleRow.assigned_at
                ? dateLabel(state.roleRow.assigned_at)
                : "—";
        }
    }

    function renderDeletionState(data) {
        var status = refs.gsDeleteDataStatus;
        var button = refs.gsDeleteDataOpen;
        if (!status) return;
        if (button) {
            button.disabled = false;
            button.textContent = "Solicitar eliminación de mis datos";
        }
        if (!data) {
            status.textContent = "No tienes solicitudes de eliminación activas.";
            return;
        }
        if (data.estado === "pendiente") {
            var until = data.vence_at ? dateLabel(data.vence_at) : "";
            var days = data.dias_restantes == null ? "" : " (" + data.dias_restantes + " días)";
            status.textContent = "Solicitud registrada. Tus datos se eliminarán el " + until + days + ". Hasta entonces se conservan por seguridad antifraude.";
            if (button) {
                button.disabled = true;
                button.textContent = "Solicitud en curso";
            }
        } else if (data.estado === "procesada") {
            var done = data.procesado_at ? " el " + dateLabel(data.procesado_at) : "";
            status.textContent = "Tus datos personales ya fueron eliminados" + done + ".";
            if (button) {
                button.disabled = true;
                button.textContent = "Datos eliminados";
            }
        } else {
            status.textContent = "Tu última solicitud fue cancelada. Puedes volver a solicitarlo.";
        }
    }

    function loadDeletionState() {
        if (!window.VXAUTH || typeof VXAUTH.rest !== "function") return Promise.resolve();
        return VXAUTH.rest("/rpc/mi_solicitud_eliminacion", { method: "POST", body: {} })
            .then(renderDeletionState)
            .catch(function () {
                if (refs.gsDeleteDataStatus) {
                    refs.gsDeleteDataStatus.textContent = "No se pudo comprobar tu solicitud en este momento.";
                }
            });
    }

    function requestDeletion() {
        var button = refs.gsDeleteDataConfirm;
        if (!button || !window.VXAUTH || typeof VXAUTH.rest !== "function") return;
        button.disabled = true;
        button.textContent = "Enviando…";
        VXAUTH.rest("/rpc/solicitar_eliminacion_datos", { method: "POST", body: { p_motivo: "" } })
            .then(function (data) {
                renderDeletionState(data);
                if (refs.gsDeleteDataDialog && refs.gsDeleteDataDialog.open) refs.gsDeleteDataDialog.close();
            })
            .catch(function (error) {
                if (refs.gsDeleteDataStatus) {
                    refs.gsDeleteDataStatus.textContent = (error && error.message) || "No se pudo registrar la solicitud.";
                }
            })
            .then(function () {
                button.disabled = false;
                button.textContent = "Sí, solicitar eliminación";
            });
    }

    function bindDeletionEvents() {
        if (refs.gsDeleteDataOpen && refs.gsDeleteDataDialog) {
            refs.gsDeleteDataOpen.addEventListener("click", function () {
                if (typeof refs.gsDeleteDataDialog.showModal === "function") {
                    refs.gsDeleteDataDialog.showModal();
                }
            });
        }
        [refs.gsDeleteDataClose, refs.gsDeleteDataCancel].forEach(function (button) {
            if (button) {
                button.addEventListener("click", function () {
                    if (refs.gsDeleteDataDialog) refs.gsDeleteDataDialog.close();
                });
            }
        });
        if (refs.gsDeleteDataConfirm) {
            refs.gsDeleteDataConfirm.addEventListener("click", requestDeletion);
        }
    }

    function renderActivity() {
        if (!refs.gsActivity) return;

        const summary = state.summary || {};
        const byState = summary.pedidos_por_estado && typeof summary.pedidos_por_estado === "object"
            ? summary.pedidos_por_estado
            : {};
        const items = ORDER_STATUS_ORDER.filter(function (status) {
            return Number(byState[status] || 0) > 0;
        }).map(function (status) {
            return '<span class="gs-activity-item"><strong>' + escapeHtml(count(byState[status])) + "</strong>" + escapeHtml(status) + "</span>";
        });

        refs.gsActivity.innerHTML = items.length
            ? items.join("")
            : '<p class="gs-muted">Todavía no hay pedidos atribuidos a tu cuenta.</p>';
    }

    function changeAmount(value) {
        if (value == null || value === "") return "—";
        const amount = Number(value);
        return Number.isFinite(amount) ? money(amount) : "—";
    }

    function changePercent(value) {
        if (value == null || value === "") return "—";
        const amount = Number(value);
        return Number.isFinite(amount) ? amount.toLocaleString("es-ES", { maximumFractionDigits: 1 }) + "%" : "—";
    }

    function changeDirection(change) {
        const before = change && change.precio_anterior != null ? Number(change.precio_anterior) : null;
        const after = change && change.precio_nuevo != null ? Number(change.precio_nuevo) : null;
        if (before == null || after == null || !Number.isFinite(before) || !Number.isFinite(after) || before === after) {
            return { key: "same", label: "", icon: "fa-tag" };
        }
        return after > before
            ? { key: "up", label: "Subida", icon: "fa-arrow-trend-up" }
            : { key: "down", label: "Rebaja", icon: "fa-arrow-trend-down" };
    }

    function limitDirection(change) {
        const before = change && change.margen_anterior != null ? Number(change.margen_anterior) : null;
        const after = change && change.margen_nuevo != null ? Number(change.margen_nuevo) : null;
        if (before == null || after == null || !Number.isFinite(before) || !Number.isFinite(after) || before === after) return "";
        return after > before ? "Límite subido" : "Límite bajado";
    }

    function productChangeSummary(change) {
        const parts = [];
        if (change.precio_anterior != null || change.precio_nuevo != null) {
            parts.push("Precio: <b>" + escapeHtml(changeAmount(change.precio_anterior)) + " → " + escapeHtml(changeAmount(change.precio_nuevo)) + "</b>");
        }
        if (change.margen_anterior != null || change.margen_nuevo != null) {
            const limit = limitDirection(change);
            parts.push((limit ? limit + ": " : "Límite de subida: ") + "<b>" + escapeHtml(changePercent(change.margen_anterior)) + " → " + escapeHtml(changePercent(change.margen_nuevo)) + "</b>");
        }
        if (!parts.length) parts.push("El producto se actualizó.");
        return parts.join(" · ");
    }

    function notifStore() {
        return window.VXGESTOR_NOTIFS && typeof window.VXGESTOR_NOTIFS.read === "function"
            ? window.VXGESTOR_NOTIFS
            : null;
    }

    function notifUserId() {
        return state.session && state.session.user ? state.session.user.id : "";
    }

    function loadDismissedChanges() {
        const store = notifStore();
        state.dismissedChangeIds = store ? store.read(notifUserId()) : [];
    }

    function saveDismissedChanges(ids) {
        state.dismissedChangeIds = (Array.isArray(ids) ? ids : []).map(String);
        const store = notifStore();
        if (store && typeof store.write === "function") {
            store.write(notifUserId(), state.dismissedChangeIds);
        }
    }

    function isChangeDismissed(change) {
        return Boolean(change && state.dismissedChangeIds.indexOf(String(change.id)) !== -1);
    }

    function visibleProductChanges() {
        return (Array.isArray(state.productChanges) ? state.productChanges : []).filter(function (change) {
            return !isChangeDismissed(change);
        });
    }

    function offerDismissKey(offer) {
        return "offer:" + String(offer && offer.id) + ":" + String(offer && offer.precio_oferta_usd);
    }

    function visibleOffers() {
        return (Array.isArray(state.offers) ? state.offers : []).filter(function (offer) {
            return state.dismissedChangeIds.indexOf(offerDismissKey(offer)) === -1;
        });
    }

    function productChangeRow(change, mode) {
        const unread = !change.leida;
        const direction = changeDirection(change);
        const tag = direction.label
            ? '<span class="gs-change-tag is-' + direction.key + '">' + escapeHtml(direction.label) + "</span>"
            : "";
        const action = mode === "dismiss"
            ? '<button class="gs-change-read" type="button" data-change-dismiss="' + escapeHtml(change.id) + '" aria-label="Quitar notificación">Quitar</button>'
            : (unread
                ? '<button class="gs-change-read" type="button" data-change-read="' + escapeHtml(change.id) + '">Leer</button>'
                : "<time>" + escapeHtml(dateLabel(change.created_at)) + "</time>");

        return '<article class="gs-change' + (unread ? " is-unread" : "") + (direction.key !== "same" ? " is-" + direction.key : "") + '">' +
            '<span class="gs-change-icon" aria-hidden="true"><i class="fa-solid ' + direction.icon + '"></i></span>' +
            '<span class="gs-change-copy"><strong>' + escapeHtml(change.producto_nombre || "Producto actualizado") + (unread ? ' · <span class="gs-chip-muted">Nuevo</span>' : "") + " " + tag + "</strong>" +
                '<small>' + productChangeSummary(change) + "</small></span>" +
            action +
        "</article>";
    }

    function renderProductChanges() {
        if (!refs.gsProductChanges) return;

        const changes = visibleProductChanges().slice(0, 8);
        const adjustments = Array.isArray(state.savedPriceAdjustments) ? state.savedPriceAdjustments.slice(0, 4) : [];
        const rows = [];

        adjustments.forEach(function (item) {
            rows.push(
                '<article class="gs-change is-local">' +
                    '<span class="gs-change-icon" aria-hidden="true"><i class="fa-solid fa-wand-magic-sparkles"></i></span>' +
                    '<span class="gs-change-copy"><strong>Ajustamos tu precio guardado</strong>' +
                        '<small>' + escapeHtml(item.name) + ' · <b>' + escapeHtml(money(item.from)) + " → " + escapeHtml(money(item.to)) + "</b> · Nuevo límite de subida.</small></span>" +
                "</article>"
            );
        });

        changes.forEach(function (change) {
            rows.push(productChangeRow(change, "read"));
        });

        refs.gsProductChanges.innerHTML = rows.length
            ? rows.join("")
            : '<p class="gs-empty"><strong>Sin cambios de producto.</strong>Si administración actualiza un precio o el límite de subida, aparecerá aquí.</p>';
    }

    function commissionEvents() {
        return state.orders.map(commissionEvent)
            .filter(function (event) { return Boolean(event.date); })
            .sort(function (a, b) { return new Date(b.date) - new Date(a.date); });
    }

    function notificationEventRow(event) {
        return '<article class="gs-notification ' + event.tone + '">' +
            '<span class="gs-notification-icon" aria-hidden="true"><i class="fa-solid ' + event.icon + '"></i></span>' +
            '<span class="gs-notification-copy"><strong>' + escapeHtml(event.title) + "</strong><small>" + escapeHtml(event.body) + "</small></span>" +
            "<time datetime=\"" + escapeHtml(event.date) + "\">" + escapeHtml(dateLabel(event.date)) + "</time>" +
        "</article>";
    }

    function offerRow(offer) {
        const product = state.offerProducts[String(offer.producto_id)] || null;
        const name = product && product.nombre ? product.nombre : "Producto";
        const offerPrice = Number(offer.precio_oferta_usd);
        const basePrice = product && product.precio_usd != null ? Number(product.precio_usd) : null;
        const discount = Number.isFinite(basePrice) && Number.isFinite(offerPrice) && basePrice > offerPrice
            ? Math.round((1 - offerPrice / basePrice) * 100)
            : 0;

        return '<article class="gs-change is-offer">' +
            '<span class="gs-change-icon" aria-hidden="true"><i class="fa-solid fa-tags"></i></span>' +
            '<span class="gs-change-copy"><strong>' + escapeHtml(name) + "</strong>" +
                '<small><b>' + escapeHtml(money(offerPrice)) + "</b>" +
                (Number.isFinite(basePrice) ? " <s>" + escapeHtml(money(basePrice)) + "</s>" : "") +
                (discount ? ' · <span class="gs-change-tag is-down">-' + escapeHtml(discount) + "%</span>" : "") +
                "</small></span>" +
            '<button class="gs-change-read" type="button" data-offer-dismiss="' + escapeHtml(offerDismissKey(offer)) + '" aria-label="Quitar oferta">Quitar</button>' +
        "</article>";
    }

    function renderNotifDrawer() {
        const changes = visibleProductChanges();
        const unread = changes.filter(function (change) { return !change.leida; }).length;
        const events = commissionEvents();
        const offers = visibleOffers();

        if (refs.gsNotifDrawerCount) {
            const summary = [];
            if (unread) summary.push(count(unread) + " cambio" + (unread === 1 ? "" : "s") + " sin leer");
            if (offers.length) summary.push(count(offers.length) + " oferta" + (offers.length === 1 ? "" : "s"));
            if (events.length) summary.push(count(events.length) + " novedad" + (events.length === 1 ? "" : "es"));
            refs.gsNotifDrawerCount.textContent = summary.length ? summary.join(" · ") : "Sin novedades";
        }

        if (refs.gsNotifClearAll) {
            refs.gsNotifClearAll.hidden = !changes.length && !offers.length;
        }

        if (refs.gsNotifDrawerChanges) {
            refs.gsNotifDrawerChanges.innerHTML = changes.length
                ? changes.slice(0, 20).map(function (change) { return productChangeRow(change, "dismiss"); }).join("")
                : '<p class="gs-empty"><strong>Sin cambios de precio.</strong>Cuando administración suba o rebaje un precio o cambie el límite, aparecerá aquí.</p>';
        }

        if (refs.gsNotifDrawerOffers) {
            refs.gsNotifDrawerOffers.innerHTML = offers.length
                ? offers.slice(0, 12).map(offerRow).join("")
                : (state.offers.length
                    ? '<p class="gs-empty"><strong>Sin ofertas pendientes.</strong>Quitaste las ofertas de tu vista.</p>'
                    : '<p class="gs-empty"><strong>Sin ofertas activas.</strong>Las rebajas publicadas por administración aparecerán aquí.</p>');
        }

        if (refs.gsNotifDrawerEvents) {
            refs.gsNotifDrawerEvents.innerHTML = events.length
                ? events.slice(0, 8).map(notificationEventRow).join("")
                : '<p class="gs-empty">Sin novedades de pedidos ni comisiones.</p>';
        }
    }

    function renderNotifications() {
        if (!refs.gsNotifications) return;

        const changes = visibleProductChanges();
        const unreadChanges = changes.filter(function (change) { return !change.leida; }).length;
        const events = commissionEvents().slice(0, 6);
        const ready = state.orders.filter(function (order) {
            return (order.comision_estado || "pendiente") === "disponible";
        }).length;

        if (refs.gsNotificationsCount) {
            const summary = [];
            if (unreadChanges) summary.push(count(unreadChanges) + " cambio" + (unreadChanges === 1 ? "" : "s") + " sin leer");
            if (ready) summary.push(count(ready) + " lista" + (ready === 1 ? "" : "s") + " para cobrar");
            refs.gsNotificationsCount.textContent = summary.length
                ? summary.join(" · ")
                : (events.length ? "Sin acciones pendientes" : "Sin novedades");
        }

        if (refs.gsNotificationsReadAll) {
            refs.gsNotificationsReadAll.hidden = !unreadChanges;
        }

        if (refs.gsBellBadge) {
            const pending = unreadChanges + events.length;
            refs.gsBellBadge.hidden = !pending;
            refs.gsBellBadge.textContent = pending ? count(Math.min(pending, 9)) + (pending > 9 ? "+" : "") : "";
        }

        renderProductChanges();

        refs.gsNotifications.innerHTML = events.length
            ? events.map(notificationEventRow).join("")
            : '<p class="gs-empty"><strong>Sin notificaciones por ahora.</strong>Las novedades de tus pedidos y comisiones aparecerán aquí.</p>';

        renderNotifDrawer();
    }

    async function loadOffers() {
        if (!window.VXAUTH || typeof VXAUTH.rest !== "function" || state.offersLoading) return;
        state.offersLoading = true;
        try {
            const rows = await VXAUTH.rest(
                "/ofertas?select=id,producto_id,precio_oferta_usd,created_at&activa=eq.true&order=created_at.desc&limit=20"
            );
            state.offers = Array.isArray(rows) ? rows : [];
            const ids = state.offers.map(function (offer) { return offer.producto_id; }).filter(Boolean);
            state.offerProducts = {};
            if (ids.length) {
                try {
                    const list = ids.map(function (value) { return encodeURIComponent(value); }).join(",");
                    const products = await VXAUTH.rest("/productos_publicos?select=id,nombre,precio_usd&id=in.(" + list + ")");
                    (Array.isArray(products) ? products : []).forEach(function (product) {
                        state.offerProducts[String(product.id)] = product;
                    });
                } catch (error) {
                    state.offerProducts = {};
                }
            }
        } catch (error) {
            state.offers = [];
            state.offerProducts = {};
        } finally {
            state.offersLoading = false;
            renderNotifDrawer();
        }
    }

    function openNotifDrawer() {
        if (!refs.gsNotifDrawer) return;
        refs.gsNotifDrawer.hidden = false;
        if (refs.gsNotifScrim) refs.gsNotifScrim.hidden = false;
        document.body.classList.add("gs-notif-open");
        renderNotifDrawer();
        loadOffers();
        if (refs.gsNotifClose) refs.gsNotifClose.focus();
    }

    function closeNotifDrawer() {
        const wasOpen = Boolean(refs.gsNotifDrawer && !refs.gsNotifDrawer.hidden);
        if (refs.gsNotifDrawer) refs.gsNotifDrawer.hidden = true;
        if (refs.gsNotifScrim) refs.gsNotifScrim.hidden = true;
        document.body.classList.remove("gs-notif-open");
        if (wasOpen && refs.gsBellButton) refs.gsBellButton.focus();
    }

    function toggleNotifDrawer() {
        if (refs.gsNotifDrawer && !refs.gsNotifDrawer.hidden) {
            closeNotifDrawer();
        } else {
            openNotifDrawer();
        }
    }

    function dismissProductChange(changeId) {
        if (!changeId) return;
        const ids = state.dismissedChangeIds.slice();
        if (ids.indexOf(String(changeId)) === -1) ids.push(String(changeId));
        saveDismissedChanges(ids);
        renderNotifications();
    }

    function dismissOffer(key) {
        if (!key) return;
        const ids = state.dismissedChangeIds.slice();
        if (ids.indexOf(String(key)) === -1) ids.push(String(key));
        saveDismissedChanges(ids);
        renderNotifications();
    }

    async function dismissAllProductChanges() {
        const ids = state.dismissedChangeIds.slice();
        visibleProductChanges().forEach(function (change) {
            if (change.id != null && ids.indexOf(String(change.id)) === -1) ids.push(String(change.id));
        });
        visibleOffers().forEach(function (offer) {
            const key = offerDismissKey(offer);
            if (ids.indexOf(key) === -1) ids.push(key);
        });
        saveDismissedChanges(ids);
        renderNotifications();
    }


    async function loadProductChanges() {
        if (!window.VXAUTH || typeof VXAUTH.rest !== "function" || state.productChangesLoading) return;
        state.productChangesLoading = true;
        try {
            const rows = await VXAUTH.rest(
                "/gestor_notificaciones_producto?select=id,producto_id,producto_nombre,precio_anterior,precio_nuevo,margen_anterior,margen_nuevo,leida,created_at&order=created_at.desc&limit=20"
            );
            state.productChanges = Array.isArray(rows) ? rows : [];
        } catch (error) {
            state.productChanges = [];
        } finally {
            state.productChangesLoading = false;
            renderNotifications();
        }
    }

    async function markProductChangeRead(changeId) {
        if (!changeId || !window.VXAUTH || typeof VXAUTH.rest !== "function") return;
        const previous = state.productChanges;
        state.productChanges = state.productChanges.map(function (change) {
            return String(change.id) === String(changeId) ? Object.assign({}, change, { leida: true }) : change;
        });
        renderNotifications();
        try {
            await VXAUTH.rest("/gestor_notificaciones_producto?id=eq." + encodeURIComponent(changeId), {
                method: "PATCH",
                body: { leida: true }
            });
        } catch (error) {
            state.productChanges = previous;
            renderNotifications();
            setNotice("No se pudo marcar el cambio como leído.", true);
        }
    }

    async function markAllProductChangesRead() {
        const uid = state.session && state.session.user ? state.session.user.id : "";
        if (!uid || !window.VXAUTH || typeof VXAUTH.rest !== "function") return;
        const previous = state.productChanges;
        state.productChanges = state.productChanges.map(function (change) {
            return Object.assign({}, change, { leida: true });
        });
        renderNotifications();
        try {
            await VXAUTH.rest("/gestor_notificaciones_producto?user_id=eq." + encodeURIComponent(uid) + "&leida=eq.false", {
                method: "PATCH",
                body: { leida: true }
            });
        } catch (error) {
            state.productChanges = previous;
            renderNotifications();
            setNotice("No se pudieron marcar los cambios como leídos.", true);
        }
    }

    function renderHistory() {
        if (!refs.gsCommissionHistory) return;

        if (!state.orders.length) {
            refs.gsCommissionHistory.innerHTML = '<p class="gs-empty"><strong>Todavía no hay historial de comisiones.</strong>Cuando administración te atribuya un pedido, su comisión aparecerá aquí.</p>';
            return;
        }

        const rows = state.orders.slice().sort(function (a, b) {
            return new Date(commissionDate(b)) - new Date(commissionDate(a));
        });

        refs.gsCommissionHistory.innerHTML = rows.map(function (order) {
            const status = order.comision_estado || "pendiente";
            const label = COMMISSION_LABELS[status] || "Pendiente";
            const badge = COMMISSION_CLASSES[status] || "gs-badge-pending";

            return '<article class="gs-history-row">' +
                "<div><h3>" + escapeHtml(order.codigo || "Pedido") + " · " + escapeHtml(order.nombre_cliente || "Cliente") + "</h3>" +
                    "<p>" + escapeHtml(dateLabel(commissionDate(order))) + " · " + escapeHtml(commissionReason(order)) + "</p>" +
                    commissionPaymentHtml(order) + "</div>" +
                '<span class="gs-badge ' + badge + '">' + escapeHtml(label) + "</span>" +
                '<strong class="gs-history-amount">' + escapeHtml(commissionMoney(order.comision_monto_usd)) + "</strong>" +
            "</article>";
        }).join("");
    }

    function orderMatches(order) {
        if (state.status && order.estado !== state.status) return false;

        const threshold = periodThreshold();
        if (threshold) {
            const created = new Date(order.created_at);
            if (Number.isNaN(created.getTime()) || created < threshold) return false;
        }

        if (!state.query) return true;
        const itemNames = (Array.isArray(order.items) ? order.items : []).map(function (item) {
            return item.producto_nombre || item.nombre || item.nombre_producto || "";
        });
        const haystack = normalize([
            order.codigo,
            order.nombre_cliente,
            order.telefono,
            order.email,
            order.direccion,
            order.municipio
        ].concat(itemNames).join(" "));
        return haystack.indexOf(state.query) !== -1;
    }

    function sortOrders(orders) {
        const copy = orders.slice();
        const byDate = function (order) {
            const date = new Date(order.created_at);
            return Number.isNaN(date.getTime()) ? 0 : date.getTime();
        };

        if (state.sort === "amount") {
            copy.sort(function (a, b) {
                return orderCommissionValue(b) - orderCommissionValue(a);
            });
            return copy;
        }

        if (state.sort === "status") {
            copy.sort(function (a, b) {
                const indexA = ORDER_STATUS_ORDER.indexOf(a.estado);
                const indexB = ORDER_STATUS_ORDER.indexOf(b.estado);
                const orderA = indexA === -1 ? ORDER_STATUS_ORDER.length : indexA;
                const orderB = indexB === -1 ? ORDER_STATUS_ORDER.length : indexB;
                return orderA - orderB || byDate(b) - byDate(a);
            });
            return copy;
        }

        copy.sort(function (a, b) { return byDate(b) - byDate(a); });
        return copy;
    }

    function chartsApi() {
        return window.VXGESTOR_CHARTS || null;
    }

    function docsApi() {
        return window.VXGESTOR_DOCS || null;
    }

    function pdfApi() {
        return window.VXGESTOR_PDF || null;
    }

    function renderReport() {
        if (!refs.gsReportTotal || !refs.gsChart) return;

        const days = Number(state.reportPeriod) || 30;
        const threshold = thresholdForDays(days);
        const periodOrders = state.orders.filter(function (order) {
            return withinThreshold(order, threshold);
        });
        const earnedOrders = periodOrders.filter(orderCompleted);
        const commission = earnedOrders.reduce(function (sum, order) { return sum + orderCommissionValue(order); }, 0);
        const average = earnedOrders.length ? commission / earnedOrders.length : 0;

        refs.gsReportTotal.textContent = money(commission);
        refs.gsReportAverage.textContent = count(periodOrders.length);
        refs.gsReportCommission.textContent = money(average);

        const charts = chartsApi();
        const monthly = charts ? charts.monthlyCommission(state.orders, 12) : [];
        refs.gsChart.innerHTML = charts
            ? charts.barChartSvg({
                title: "Comisión ganada por mes",
                description: "Comisión ganada por mes en los últimos 12 meses.",
                items: monthly,
                format: compactMoney,
                yLabel: "USD",
                xLabel: "Mes",
                color: "var(--gs-gold)",
                empty: "Sin comisión en los últimos 12 meses."
            })
            : '<p class="gs-muted">No se pudo cargar la gráfica.</p>';

        if (charts) charts.bindTooltips(refs.gsChart);
        refs.gsChart.setAttribute("aria-label", periodOrders.length
            ? "Comisión ganada por mes en los últimos 12 meses"
            : "Sin comisión en los últimos 12 meses");
    }

    function renderEvolution() {
        if (!refs.gsEvolutionChart) return;

        const days = Number(state.reportPeriod) || 30;
        const threshold = thresholdForDays(days);
        const periodOrders = state.orders.filter(function (order) {
            return withinThreshold(order, threshold);
        });
        const charts = chartsApi();
        const buckets = charts ? charts.evolution(periodOrders, days) : [];
        refs.gsEvolutionChart.innerHTML = charts
            ? charts.lineChartSvg({
                title: "Evolución de pedidos",
                description: "Pedidos registrados en el periodo seleccionado.",
                items: buckets,
                format: count,
                yLabel: "Pedidos",
                xLabel: "Fecha",
                color: "var(--gs-green)",
                empty: "Sin pedidos en este periodo."
            })
            : '<p class="gs-muted">No se pudo cargar la gráfica.</p>';

        if (charts) charts.bindTooltips(refs.gsEvolutionChart);
        if (refs.gsEvolutionPeriod) refs.gsEvolutionPeriod.textContent = reportPeriodLabel(days);
        refs.gsEvolutionChart.setAttribute("aria-label", periodOrders.length
            ? "Evolución de pedidos del periodo seleccionado"
            : "Sin pedidos en este periodo");
    }

    function renderBubbles() {
        if (!refs.gsBubbleStage) return;

        const days = Number(state.categoryPeriod) || 30;
        const threshold = thresholdForDays(days);
        const periodOrders = state.orders.filter(function (order) {
            return withinThreshold(order, threshold);
        });
        const charts = chartsApi();
        const top = charts ? charts.topProducts(periodOrders, 6) : [];

        refs.gsBubbleStage.innerHTML = charts
            ? charts.horizontalBarSvg({
                title: "Productos más pedidos",
                description: "Unidades pedidas por producto en el periodo seleccionado.",
                items: top,
                format: count,
                xLabel: "Unidades",
                color: "var(--gs-gold)",
                empty: "Sin productos atribuidos en este periodo."
            })
            : '<p class="gs-muted">No se pudo cargar la gráfica.</p>';

        if (charts) charts.bindTooltips(refs.gsBubbleStage);
        refs.gsBubbleStage.setAttribute("aria-label", top.length
            ? "Productos más vendidos: " + top.map(function (product) {
                return product.label + ", " + product.value + " unidades";
            }).join("; ")
            : "Sin productos destacados en este periodo");
    }

    function renderGauge() {
        if (!refs.gsGauge) return;

        const byState = statusCounts();
        const delivered = Number(byState.Entregado || 0);
        const cancelled = Number(byState.Cancelado || 0);
        const total = ORDER_STATUS_ORDER.reduce(function (sum, status) {
            return sum + Number(byState[status] || 0);
        }, 0);
        const active = Math.max(0, total - cancelled);
        const rate = active > 0 ? (delivered / active) * 100 : null;

        if (refs.gsGaugeProgress) {
            refs.gsGaugeProgress.style.strokeDasharray = (rate || 0).toFixed(2) + " 100";
        }

        if (refs.gsGaugeValue) refs.gsGaugeValue.textContent = rate === null ? "—" : Math.round(rate) + "%";
        if (refs.gsGaugeLabel) refs.gsGaugeLabel.textContent = rate === null ? "Sin pedidos" : "Tasa de entrega";
        if (refs.gsGaugeBadge) refs.gsGaugeBadge.textContent = rate === null ? "Sin datos" : "Tasa de entrega";
        if (refs.gsGaugeNote) {
            refs.gsGaugeNote.textContent = active
                ? count(delivered) + " de " + count(active) + " pedidos activos entregados."
                : "Calculado con los pedidos entregados.";
        }

        refs.gsGauge.setAttribute("aria-label", rate === null
            ? "Tasa de entrega sin pedidos"
            : "Tasa de entrega del " + Math.round(rate) + " por ciento");
    }

    function wholePercentages(items, total) {
        const exact = items.map(function (item) {
            return (Number(item.value) / total) * 100;
        });
        const values = exact.map(Math.floor);
        const remainder = 100 - values.reduce(function (sum, value) { return sum + value; }, 0);

        exact.map(function (value, index) {
            return { index: index, fraction: value - Math.floor(value) };
        }).sort(function (a, b) {
            return b.fraction - a.fraction;
        }).forEach(function (entry, index) {
            if (index < remainder) values[entry.index] += 1;
        });

        return values;
    }

    function renderStatus() {
        if (!refs.gsStatusTrack) return;

        const summary = state.summary || {};
        const byState = summary.pedidos_por_estado && typeof summary.pedidos_por_estado === "object"
            ? summary.pedidos_por_estado
            : null;
        const items = byState
            ? ORDER_STATUS_ORDER.map(function (status) {
                const style = STATUS_DONUT_COLORS[status] || { color: "var(--gs-green)", opacity: 1 };
                return {
                    label: status,
                    value: Number(byState[status] || 0),
                    color: style.color,
                    opacity: style.opacity
                };
            }).filter(function (item) {
                return item.value > 0;
            })
            : [];
        const total = items.reduce(function (sum, item) { return sum + item.value; }, 0);

        if (!total) {
            refs.gsStatusTrack.innerHTML = '<p class="gs-donut-empty">Aún no hay pedidos para mostrar.</p>';
            refs.gsStatusTrack.setAttribute("aria-label", "Sin pedidos por estado");
            if (refs.gsStatusBadge) refs.gsStatusBadge.textContent = "Sin datos";
            return;
        }

        const percents = wholePercentages(items, total);
        items.forEach(function (item, index) {
            item.percent = percents[index];
        });

        const legend = '<ul class="gs-status-legend" aria-label="Detalle de pedidos por estado">' + items.map(function (item) {
            return '<li>' +
                '<span class="gs-status-dot" style="background:' + escapeHtml(item.color) +
                    (item.opacity < 1 ? ";opacity:" + item.opacity : "") + '" aria-hidden="true"></span>' +
                '<span class="gs-status-name">' + escapeHtml(item.label) + '</span>' +
                '<strong>' + escapeHtml(count(item.value)) + '</strong>' +
                '<span class="gs-status-pct">' + item.percent + '%</span>' +
            '</li>';
        }).join("") + '</ul>';

        const charts = chartsApi();
        refs.gsStatusTrack.innerHTML =
            '<div class="gs-donut-figure">' +
                (charts
                    ? charts.donutChartSvg({
                        items: items,
                        format: count,
                        empty: "Sin pedidos para mostrar."
                    })
                    : '<p class="gs-muted">No se pudo cargar la gráfica.</p>') +
            '</div>' + legend;
        refs.gsStatusTrack.setAttribute("aria-label", "Pedidos por estado: " + items.map(function (item) {
            return item.label + ", " + item.value + " (" + item.percent + "%)";
        }).join("; "));

        if (refs.gsStatusBadge) {
            refs.gsStatusBadge.textContent = count(total) + (total === 1 ? " pedido" : " pedidos");
        }
    }

    function renderItems(items) {
        if (!Array.isArray(items) || !items.length) {
            return '<p class="gs-muted">Sin detalle de productos.</p>';
        }

        return '<ul class="gs-order-products">' + items.map(function (item) {
            const name = item.nombre || item.producto_nombre || item.nombre_producto || "Producto";
            const quantity = item.cantidad || item.qty || 1;
            return "<li><span>" + escapeHtml(name) + " × " + escapeHtml(quantity) + "</span></li>";
        }).join("") + "</ul>";
    }

    function emptyOrderRow(html) {
        return '<tr class="gs-empty-row"><td colspan="7">' + html + "</td></tr>";
    }

    function searchOrderMatches(order, query) {
        if (!query) return false;
        const itemNames = (Array.isArray(order.items) ? order.items : []).map(function (item) {
            return item.producto_nombre || item.nombre || item.nombre_producto || "";
        });
        return normalize([
            order.codigo,
            order.nombre_cliente,
            order.telefono,
            order.email
        ].concat(itemNames).join(" ")).indexOf(query) !== -1;
    }

    function searchProductMatches(product, query) {
        if (!query) return false;
        const api = catalogApi();
        const category = api && typeof api.cn === "function" ? api.cn(product.categoria_id) : "";
        return normalize([product.nombre, product.descripcion, category].join(" ")).indexOf(query) !== -1;
    }

    function hideSearchResults(cancelPending) {
        if (cancelPending !== false) {
            window.clearTimeout(state.searchTimer);
            state.searchTimer = 0;
            state.searchToken += 1;
            state.searchBusy = false;
        }
        if (refs.gsSearchResults) {
            refs.gsSearchResults.hidden = true;
            refs.gsSearchResults.innerHTML = "";
        }
    }

    function renderSearchResults() {
        if (!refs.gsSearchResults) return;
        const input = refs.gsSearch ? refs.gsSearch.value : "";
        const query = normalize(input.trim());

        if (!query) {
            hideSearchResults();
            return;
        }

        refs.gsSearchResults.hidden = false;
        if (state.searchBusy) {
            refs.gsSearchResults.innerHTML = '<p class="gs-search-state">Buscando en todo tu historial…</p>';
            return;
        }

        const api = catalogApi();
        const orders = state.orders.filter(function (order) {
            return searchOrderMatches(order, query);
        }).slice(0, 5);
        const products = api && typeof api.getP === "function"
            ? api.getP().filter(function (product) {
                return searchProductMatches(product, query);
            }).slice(0, 5)
            : [];

        if (!state.searchBusy && products.length && api && typeof api.rec === "object") {
            var term = input.trim();
            if (term && term !== state.lastRecordedSearch) {
                state.lastRecordedSearch = term;
                api.rec.record(term, "gestor");
            }
        }

        if (!orders.length && !products.length) {
            refs.gsSearchResults.innerHTML = '<p class="gs-search-state">Sin resultados para "' + escapeHtml(input.trim()) + '".</p>';
            return;
        }

        const orderGroup = orders.length
            ? '<div class="gs-search-group"><p class="gs-search-group-title">Pedidos</p>' + orders.map(function (order) {
                const status = orderStatusInfo(order.estado);
                return '<button class="gs-search-item" type="button" data-search-order="' + escapeHtml(order.id) + '">' +
                    '<span class="gs-search-item-copy"><strong>' + escapeHtml(order.codigo || "Sin código") + '</strong>' +
                    "<small>" + escapeHtml(order.nombre_cliente || "Cliente") + " · " + escapeHtml(order.telefono || "Sin teléfono") + "</small></span>" +
                    '<span class="gs-search-item-meta"><span class="gs-badge gs-badge-state ' + status.className + '">' + escapeHtml(status.label) + "</span>" +
                    "<small>" + escapeHtml(commissionMoney(order.comision_monto_usd)) + "</small></span>" +
                "</button>";
            }).join("") + "</div>"
            : "";

        const productGroup = products.length
            ? '<div class="gs-search-group"><p class="gs-search-group-title">Productos</p>' + products.map(function (product) {
                const category = api && typeof api.cn === "function" ? api.cn(product.categoria_id) : "Producto";
                const price = api && typeof api.pr === "function" ? api.pr(product) : product.precio_usd;
                return '<button class="gs-search-item" type="button" data-search-product="' + escapeHtml(product.id) + '">' +
                    '<span class="gs-search-item-copy"><strong>' + escapeHtml(product.nombre || "Producto") + '</strong>' +
                    "<small>" + escapeHtml(category || "Producto") + "</small></span>" +
                    '<span class="gs-search-item-meta"><strong>' + escapeHtml(money(price)) + "</strong></span>" +
                "</button>";
            }).join("") + "</div>"
            : "";

        refs.gsSearchResults.innerHTML = orderGroup + productGroup;
    }

    async function runSearch() {
        const token = ++state.searchToken;
        const query = refs.gsSearch ? refs.gsSearch.value.trim() : "";

        if (!query) {
            state.searchBusy = false;
            hideSearchResults(false);
            return;
        }

        state.searchBusy = true;
        renderSearchResults();

        try {
            await ensureCatalog();
            if (!state.allOrdersLoaded) await loadAllOrders({ silent: true });
        } catch (error) {
            if (token !== state.searchToken) return;
            state.searchBusy = false;
            if (refs.gsSearchResults) {
                refs.gsSearchResults.hidden = false;
                refs.gsSearchResults.innerHTML = '<p class="gs-search-state">No se pudieron cargar los resultados. Inténtalo de nuevo.</p>';
            }
            return;
        }

        if (token !== state.searchToken) return;
        state.searchBusy = false;
        renderSearchResults();
    }

    function openOrderFromSearch(orderId) {
        const order = state.orders.find(function (item) {
            return String(item.id) === String(orderId);
        });
        if (!order) return;

        const code = order.codigo || "";
        state.queryInput = code;
        state.query = normalize(code);
        state.status = "";
        state.period = "all";
        state.sort = "recent";
        if (refs.gsSearch) refs.gsSearch.value = code;
        if (refs.gsStatusFilter) refs.gsStatusFilter.value = "";
        if (refs.gsPeriod) refs.gsPeriod.value = "all";
        if (refs.gsSort) refs.gsSort.value = "recent";
        hideSearchResults();
        navigatePanel("dashboard", { scroll: false });
        renderOrders();

        window.requestAnimationFrame(function () {
            if (!refs.gsOrdersList) return;
            const row = refs.gsOrdersList.querySelector('[data-order-id="' + String(order.id) + '"]');
            if (!row) return;
            const toggle = row.querySelector("[data-order-toggle]");
            if (toggle && toggle.getAttribute("aria-expanded") !== "true") toggle.click();
            row.scrollIntoView({ behavior: "smooth", block: "center" });
        });
    }

    function openProductFromSearch(productId) {
        hideSearchResults();
        navigatePanel("catalog", { scroll: false });
        ensureCatalog().then(function () {
            openProductDialog(productId);
        });
    }

    function renderOrders() {
        if (!refs.gsOrdersList) return;

        const visible = sortOrders(state.orders.filter(orderMatches));

        if (refs.gsMoreWrap) refs.gsMoreWrap.hidden = !state.hasMore;

        if (!state.orders.length) {
            refs.gsOrdersList.innerHTML = emptyOrderRow('<p class="gs-empty"><strong>Aún no tienes pedidos asignados.</strong>Cuando el administrador confirme una venta y te la atribuya, aparecerá aquí con su estado y comisión.</p>');
            return;
        }

        if (!visible.length) {
            refs.gsOrdersList.innerHTML = emptyOrderRow('<p class="gs-empty"><strong>No hay pedidos con esos filtros.</strong><button class="gs-button" type="button" data-clear-filters>Limpiar filtros</button></p>');
            return;
        }

        refs.gsOrdersList.innerHTML = visible.map(function (order, index) {
            const commissionState = order.comision_estado || "pendiente";
            const commissionLabel = COMMISSION_LABELS[commissionState] || "Pendiente";
            const commissionClass = COMMISSION_CLASSES[commissionState] || "gs-badge-pending";
            const statusInfo = orderStatusInfo(order.estado);
            const phoneHref = order.telefono ? "tel:" + escapeHtml(cleanPhone(order.telefono)) : "";
            const mailHref = order.email ? "mailto:" + encodeURIComponent(order.email) : "";
            const items = Array.isArray(order.items) ? order.items : [];
            const units = orderUnits(order);
            const quantity = units || items.length;
            const firstItem = items.length
                ? String(items[0].producto_nombre || items[0].nombre || items[0].nombre_producto || "Producto")
                : "";
            const extraItems = Math.max(0, items.length - 1);
            const commissionMeta = order.comision_pagada_at
                ? "Pagada el " + dateLabel(order.comision_pagada_at)
                : order.comision_disponible_at
                    ? "Disponible desde " + dateLabel(order.comision_disponible_at)
                    : "Se activa al confirmar la entrega";
            const contact = phoneHref
                ? '<p><a href="' + phoneHref + '">' + escapeHtml(order.telefono) + "</a>" +
                    (mailHref ? ' · <a href="' + mailHref + '">' + escapeHtml(order.email) + "</a>" : "") + "</p>"
                : (mailHref ? '<p><a href="' + mailHref + '">' + escapeHtml(order.email) + "</a></p>" : "");

            return '<tr class="gs-order-row" data-order-id="' + escapeHtml(order.id) + '">' +
                '<td class="gs-cell-order">' +
                    '<button class="gs-order-toggle" type="button" data-order-toggle="' + index + '" aria-expanded="false" aria-controls="gs-order-body-' + index + '">' +
                        '<span class="gs-order-code">' + escapeHtml(order.codigo || "Sin código") + "</span>" +
                        '<span class="gs-order-date">' + escapeHtml(dateLabel(order.created_at)) + "</span>" +
                    "</button>" +
                "</td>" +
                '<td class="gs-cell-product" data-label="Producto"><span class="gs-product-name">' + escapeHtml(firstItem || "Sin detalle") + "</span>" +
                    (extraItems ? "<small>+" + escapeHtml(count(extraItems)) + " producto" + (extraItems === 1 ? "" : "s") + "</small>" : (firstItem ? "<small>Producto principal</small>" : "")) + "</td>" +
                '<td class="gs-cell-client" data-label="Cliente"><span class="gs-order-client">' + escapeHtml(order.nombre_cliente || "Cliente") + "</span>" +
                    "<small>" + escapeHtml(order.telefono || order.email || "Sin contacto") + "</small>" +
                    (statusInfo.label === "Entregado"
                        ? '<button class="gs-order-qr-link" type="button" data-guarantee-qr="' + escapeHtml(order.id) + '"><i class="fa-solid fa-qrcode" aria-hidden="true"></i> Generar QR de garantía</button>'
                        : "") +
                    "</td>" +
                '<td class="gs-cell-qty" data-label="Unidades"><strong class="gs-order-total">' + escapeHtml(count(quantity)) + "</strong><small>uds.</small></td>" +
                '<td class="gs-cell-total" data-label="Comisión"><strong class="gs-order-total">' + escapeHtml(commissionMoney(order.comision_monto_usd)) + "</strong>" +
                    "<small>" + escapeHtml(commissionLabel) + "</small></td>" +
                '<td class="gs-cell-state" data-label="Estado"><span class="gs-badge gs-badge-state ' + statusInfo.className + '">' + escapeHtml(statusInfo.label) + "</span>" +
                    '<button class="gs-order-op-link" type="button" data-operator-order="' + escapeHtml(order.id) + '">Operadora</button></td>' +
                '<td class="gs-cell-chevron"><i class="fa-solid fa-chevron-down gs-order-chevron" aria-hidden="true"></i></td>' +
            "</tr>" +
            '<tr class="gs-order-detail" id="gs-order-body-' + index + '" hidden>' +
                '<td colspan="7">' +
                    '<div class="gs-order-grid">' +
                        "<div><h3>Cliente</h3><p>" + escapeHtml(order.nombre_cliente || "Cliente") + "</p>" + contact + "</div>" +
                        "<div><h3>Entrega</h3><address>" + escapeHtml(order.direccion || "Sin dirección") + "<br>" + escapeHtml(order.municipio || "Sin municipio") + "</address></div>" +
                        "<div><h3>Productos</h3>" + renderItems(order.items) + "</div>" +
                        '<div class="gs-order-timeline" data-order-history="' + escapeHtml(order.id) + '"><h3>Seguimiento</h3><p class="gs-timeline-state">Abra el detalle para cargar el seguimiento.</p></div>' +
                        (statusInfo.label === "Entregado"
                            ? '<div class="gs-order-guarantee" data-guarantee-order="' + escapeHtml(order.id) + '"><h3>Garantía</h3><p class="gs-timeline-state">Cargando certificado…</p></div>'
                            : "") +
                        '<div class="gs-cell-commission"><h3>Comisión</h3>' +
                            '<p class="gs-commission-line"><strong class="gs-commission-amount">' + escapeHtml(commissionMoney(order.comision_monto_usd)) + "</strong>" +
                            '<span class="gs-badge ' + commissionClass + '">' + escapeHtml(commissionLabel) + "</span></p>" +
                            "<small>Calculada por el servidor · " + escapeHtml(commissionMeta) + "</small>" +
                            commissionPaymentHtml(order) +
                        "</div>" +
                        '<div class="gs-order-actions">' +
                            '<button class="gs-button gs-button-primary" type="button" data-share-order="' + escapeHtml(order.id) + '"><i class="fa-solid fa-share-nodes" aria-hidden="true"></i> Compartir comprobante</button>' +
                            '<button class="gs-button" type="button" data-operator-order="' + escapeHtml(order.id) + '"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Consultar operadora</button>' +
                        "</div>" +
                    "</div>" +
                "</td>" +
            "</tr>";
        }).join("");
    }

    function catalogApi() {
        return window.VX && typeof window.VX.load === "function" ? window.VX : null;
    }

    function renderCatalogSkeleton() {
        if (!refs.gsCatalogGrid) return;
        refs.gsCatalogEmpty.hidden = true;
        refs.gsCatalogGrid.innerHTML = new Array(8).fill('<div class="gs-skeleton-card" aria-hidden="true"></div>').join("");
        if (refs.gsCatalogCount) refs.gsCatalogCount.textContent = "Cargando catálogo…";
    }

    function renderCatalogCategories() {
        if (!refs.gsCatalogCategories) return;

        const api = catalogApi();
        const categories = api && typeof api.getCs === "function" ? api.getCs() : [];
        if (state.catalogCategory && !categories.some(function (category) {
            return String(category.id) === state.catalogCategory;
        })) {
            state.catalogCategory = "";
        }

        const buttons = [{ id: "", nombre: "Todos" }].concat(categories).map(function (category) {
            const value = String(category.id || "");
            const active = value === state.catalogCategory;
            return '<button class="gs-cat-chip' + (active ? " is-active" : "") + '" type="button" ' +
                'data-catalog-category="' + escapeHtml(value) + '" aria-pressed="' + (active ? "true" : "false") + '">' +
                escapeHtml(category.nombre || "Categoría") + "</button>";
        });

        refs.gsCatalogCategories.innerHTML = buttons.join("");
    }

    function renderCatalogPdfScope() {
        if (!refs.gsCatalogPdfScope) return;

        const api = catalogApi();
        const categories = api && typeof api.getCs === "function" ? api.getCs() : [];
        const products = api && typeof api.getP === "function" ? api.getP() : [];
        const counts = {};
        products.forEach(function (product) {
            if (typeof api.ag === "function" && api.ag(product)) return;
            const key = String(product.categoria_id || "");
            counts[key] = (counts[key] || 0) + 1;
        });

        const options = ['<option value="">Catálogo completo</option>'];
        categories.forEach(function (category) {
            const value = String(category.id || "");
            if (!counts[value]) return;
            options.push('<option value="' + escapeHtml(value) + '">' + escapeHtml(category.nombre || "Categoría") + "</option>");
        });
        refs.gsCatalogPdfScope.innerHTML = options.join("");

        if (state.catalogPdfScope && !counts[state.catalogPdfScope]) state.catalogPdfScope = "";
        refs.gsCatalogPdfScope.value = state.catalogPdfScope;
    }

    function catalogProducts() {
        const api = catalogApi();
        if (!api || typeof api.getP !== "function") return [];

        const query = state.catalogQuery;
        return api.getP().filter(function (product) {
            if (state.catalogCategory && String(product.categoria_id || "") !== state.catalogCategory) return false;
            if (!query) return true;
            const category = typeof api.cn === "function" ? api.cn(product.categoria_id) : "";
            return normalize([product.nombre, product.descripcion, category].join(" ")).indexOf(query) !== -1;
        });
    }

    function renderCatalogProducts() {
        if (!refs.gsCatalogGrid) return;

        if (!state.catalogReady) {
            renderCatalogSkeleton();
            return;
        }

        const api = catalogApi();
        const products = catalogProducts();
        const query = state.catalogQueryInput.trim();
        const category = refs.gsCatalogCategories
            ? refs.gsCatalogCategories.querySelector(".gs-cat-chip.is-active")
            : null;
        const categoryLabel = category ? category.textContent : "Todos";

        products.sort(function (a, b) {
            if (state.catalogSort === "price-asc") {
                return Number(api && api.pr ? api.pr(a) : a.precio_usd) - Number(api && api.pr ? api.pr(b) : b.precio_usd);
            }
            if (state.catalogSort === "price-desc") {
                return Number(api && api.pr ? api.pr(b) : b.precio_usd) - Number(api && api.pr ? api.pr(a) : a.precio_usd);
            }
            if (state.catalogSort === "name") {
                return String(a.nombre || "").localeCompare(String(b.nombre || ""), "es");
            }
            return 0;
        });

        if (refs.gsCatalogCount) {
            const parts = [products.length + (products.length === 1 ? " producto" : " productos")];
            if (query) parts.push('para "' + query + '"');
            if (state.catalogCategory) parts.push("en " + categoryLabel);
            refs.gsCatalogCount.textContent = parts.join(" ");
        }

        if (refs.gsCatalogEmpty) refs.gsCatalogEmpty.hidden = products.length > 0;
        refs.gsCatalogGrid.innerHTML = products.length
            ? products.map(function (product) {
                return api.pcard(product, { buy: true, price: managerPriceForOutput(product) });
            }).join("")
            : "";
    }

    function ensureCatalog() {
        if (state.catalogReady) {
            renderCatalogPdfScope();
            renderCatalogProducts();
            return Promise.resolve();
        }
        if (state.catalogLoading) return state.catalogPromise || Promise.resolve();

        const api = catalogApi();
        if (!api) {
            if (refs.gsCatalogCount) refs.gsCatalogCount.textContent = "No se pudo cargar el catálogo.";
            if (refs.gsCatalogEmpty) refs.gsCatalogEmpty.hidden = true;
            return Promise.resolve();
        }

        state.catalogLoading = true;
        renderCatalogSkeleton();

        state.catalogPromise = (typeof api.loadGestion === "function" ? api.loadGestion() : api.load()).then(function () {
            state.catalogReady = true;
            state.catalogLoading = false;
            renderCatalogCategories();
            renderCatalogPdfScope();
            renderCatalogProducts();
            adjustSavedPrices();
        }).catch(function () {
            state.catalogLoading = false;
            if (refs.gsCatalogCount) refs.gsCatalogCount.textContent = "No se pudo cargar el catálogo.";
            if (refs.gsCatalogEmpty) refs.gsCatalogEmpty.hidden = true;
        });

        return state.catalogPromise;
    }

    function findCatalogProduct(productId) {
        const api = catalogApi();
        if (!api || typeof api.getP !== "function") return null;
        return api.getP().find(function (product) { return String(product.id) === String(productId); }) || null;
    }

    function productImage(product, width, height, format) {
        const api = catalogApi();
        const images = api && typeof api.ft === "function" ? api.ft(product) : [];
        return images && images[0] && api && typeof api.imgUrl === "function"
            ? api.imgUrl(images[0], { w: width, h: height, format: format || "webp", quality: 84 })
            : "";
    }

    function commissionCopy(line) {
        if (line.mode === "sin_comision") {
            return { title: "No trae comisión fija", detail: "La subida suma a tu comisión: " + money(line.markup) + " por unidad." };
        }
        return { title: "Comisión fija: " + money(line.commission), detail: "Por unidad." };
    }

    function priceWarning(line, value) {
        const price = value == null ? line.salePrice : Number(value);
        if (!Number.isFinite(price) || price <= 0) {
            return "⚠️ Escribe un precio de venta válido.";
        }
        if (price < line.base) {
            return "⚠️ El precio no puede ser inferior al precio VOLXEN.";
        }
        return "⚠️ Este precio supera el límite permitido. Si no estás de acuerdo con el límite, comunícate con nuestras operadoras. " +
            operatorLinksHtml(operatorMessage());
    }

    function cartLineHtml(line) {
        const product = line.product;
        const image = productImage(product, 160, 160);
        const copy = commissionCopy(line);
        const flexible = line.mode === "sin_comision";
        const selected = isCartSelected(product.id);
        const invalid = flexible && (line.salePrice < line.base || line.salePrice > line.maxPrice);
        const warning = invalid ? priceWarning(line) : "";
        const priceControl = flexible
            ? '<label class="gs-cart-price-field">' +
                    "<span>Precio de venta</span>" +
                    '<input type="number" min="' + escapeHtml(line.base.toFixed(2)) + '" max="' + escapeHtml(line.maxPrice.toFixed(2)) + '" step="0.01" inputmode="decimal" value="' + escapeHtml(line.salePrice.toFixed(2)) + '" data-cart-price="' + escapeHtml(product.id) + '" aria-label="Precio de venta para ' + escapeHtml(product.nombre || "producto") + '"' + (invalid ? ' class="is-invalid" aria-invalid="true"' : "") + ">" +
                "</label>" +
                '<small class="gs-cart-limit">Máx. ' + escapeHtml(money(line.maxPrice)) + " · Precio VOLXEN " + escapeHtml(money(line.base)) + "</small>"
            : '<span class="gs-cart-fixed-price">' + escapeHtml(money(line.base)) + " · precio fijo</span>";

        return '<article class="gs-cart-item' + (selected ? "" : " is-unselected") + '" role="listitem" data-cart-item="' + escapeHtml(product.id) + '">' +
            '<div class="gs-cart-thumb">' +
                (image ? '<img src="' + escapeHtml(image) + '" alt="' + escapeHtml(product.nombre || "Producto") + '" loading="lazy">' : '<i class="fa-solid fa-box" aria-hidden="true"></i>') +
            "</div>" +
            '<div class="gs-cart-item-body">' +
                '<div class="gs-cart-item-head">' +
                    '<div class="gs-cart-title">' +
                        '<input class="gs-cart-check" type="checkbox" data-cart-select="' + escapeHtml(product.id) + '"' + (selected ? " checked" : "") + ' aria-label="Incluir ' + escapeHtml(product.nombre || "producto") + ' en el vale">' +
                        "<div><strong>" + escapeHtml(product.nombre || "Producto") + "</strong><small>" + escapeHtml(copy.title) + "</small></div>" +
                    "</div>" +
                    '<button type="button" class="gs-cart-remove" data-cart-remove="' + escapeHtml(product.id) + '" aria-label="Quitar ' + escapeHtml(product.nombre || "producto") + '"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>' +
                "</div>" +
                '<p class="gs-cart-mode ' + (flexible ? "is-gain" : "is-commission") + '">' + escapeHtml(copy.detail) + "</p>" +
                '<div class="gs-cart-controls">' +
                    '<div class="gs-cart-qty" role="group" aria-label="Cantidad de ' + escapeHtml(product.nombre || "producto") + '">' +
                        '<button type="button" data-cart-minus="' + escapeHtml(product.id) + '" aria-label="Menos">−</button>' +
                        "<span>" + escapeHtml(count(line.qty)) + "</span>" +
                        '<button type="button" data-cart-plus="' + escapeHtml(product.id) + '" aria-label="Más">+</button>' +
                    "</div>" +
                    priceControl +
                    '<button type="button" class="gs-cart-solo" data-cart-solo="' + escapeHtml(product.id) + '">Vale solo este</button>' +
                "</div>" +
                '<p class="gs-cart-limit-warning" data-cart-warning="' + escapeHtml(product.id) + '"' + (warning ? "" : " hidden") + '>' + warning + "</p>" +
            "</div>" +
            '<div class="gs-cart-line-total"><span>Total línea</span><strong>' + escapeHtml(money(linePrice(line) * line.qty)) + "</strong><small>" + escapeHtml(commissionMoney(lineGain(line) * line.qty)) + " de comisión</small></div>" +
        "</article>";
    }

    function cartInvalidLine(lines) {
        return lines.find(function (line) {
            return line.mode === "sin_comision" && (line.salePrice < line.base || line.salePrice > line.maxPrice);
        }) || null;
    }

    function resetCartClear() {
        window.clearTimeout(cartClearTimer);
        cartClearTimer = 0;
        if (!refs.gsCartClear) return;
        refs.gsCartClear.classList.remove("is-confirming");
        refs.gsCartClear.textContent = "Vaciar carrito";
    }

    function renderCart() {
        if (!refs.gsCartItems) return;

        const api = catalogApi();
        if (api && typeof api.gcBadge === "function") api.gcBadge();
        const lines = cartLines();
        pruneCartSelection(lines);
        const selected = selectedCartLines();
        const totals = cartTotals(selected);
        const invalid = cartInvalidLine(selected);
        if (!lines.length) resetCartClear();

        refs.gsCartItems.innerHTML = lines.map(cartLineHtml).join("");
        if (refs.gsCartEmpty) refs.gsCartEmpty.hidden = lines.length > 0;
        if (refs.gsCartUnits) refs.gsCartUnits.textContent = count(totals.units) + " uds.";
        if (refs.gsCartTotal) refs.gsCartTotal.textContent = money(totals.total);
        if (refs.gsCartCommission) refs.gsCartCommission.textContent = money(totals.commission);
        if (refs.gsCartMarkup) refs.gsCartMarkup.textContent = money(totals.markup);
        if (refs.gsCartGain) refs.gsCartGain.textContent = money(totals.gain);
        if (refs.gsCartClear) refs.gsCartClear.disabled = lines.length === 0;
        if (refs.gsCartContinue) refs.gsCartContinue.disabled = selected.length === 0 || Boolean(invalid);

        if (refs.gsCartSelectAll) {
            refs.gsCartSelectAll.disabled = lines.length === 0;
            refs.gsCartSelectAll.checked = lines.length > 0 && selected.length === lines.length;
            refs.gsCartSelectAll.indeterminate = selected.length > 0 && selected.length < lines.length;
        }

        if (refs.gsCartError) {
            refs.gsCartError.textContent = invalid
                ? "El precio de " + (invalid.product.nombre || "un producto") + " debe estar entre " + money(invalid.base) + " y " + money(invalid.maxPrice) + "."
                : "";
            refs.gsCartError.hidden = !invalid;
        }

        if (refs.gsCartHint) {
            refs.gsCartHint.textContent = lines.length
                ? (selected.length
                    ? count(selected.length) + " de " + count(lines.length) + " productos seleccionados para este vale."
                    : "Marca al menos un producto para continuar con el vale.")
                : "Agrega un producto para calcular tu comisión.";
        }
    }

    function renderCheckoutSummary() {
        const lines = checkoutLines();
        const totals = cartTotals(lines);
        if (refs.gsCheckoutItems) {
            refs.gsCheckoutItems.innerHTML = lines.map(function (line) {
                return '<div class="gs-checkout-item"><span>' + escapeHtml(count(line.qty)) + "× " + escapeHtml(line.product.nombre || "Producto") + "</span><strong>" + escapeHtml(money(linePrice(line) * line.qty)) + "</strong></div>";
            }).join("");
        }
        if (refs.gsCheckoutUnits) refs.gsCheckoutUnits.textContent = count(totals.units) + " uds.";
        if (refs.gsCheckoutTotal) refs.gsCheckoutTotal.textContent = money(totals.total);
        if (refs.gsCheckoutCommission) refs.gsCheckoutCommission.textContent = money(totals.commission);
        if (refs.gsCheckoutMarkup) refs.gsCheckoutMarkup.textContent = money(totals.markup);
        if (refs.gsCheckoutGain) refs.gsCheckoutGain.textContent = money(totals.gain);
    }

    function setCheckoutError(message) {
        if (!refs.gsCheckoutError) return;
        refs.gsCheckoutError.textContent = message || "";
        refs.gsCheckoutError.hidden = !message;
    }

    function fillManagerName() {
        if (!refs.gsManagerName || refs.gsManagerName.value.trim()) return;
        const user = state.session && state.session.user ? state.session.user : {};
        refs.gsManagerName.value = String(user.nombre || "").trim();
    }

    function renderCheckoutReview() {
        if (!refs.gsCheckoutReview) return;
        const name = refs.gsClientName ? refs.gsClientName.value.trim() : "";
        const phone = refs.gsClientPhone ? refs.gsClientPhone.value.trim() : "";
        const address = refs.gsDeliveryAddress ? refs.gsDeliveryAddress.value.trim() : "";
        const municipality = refs.gsDeliveryMunicipality ? refs.gsDeliveryMunicipality.value : "";
        const managerName = refs.gsManagerName ? refs.gsManagerName.value.trim() : "";
        const managerPhone = refs.gsManagerPhone ? refs.gsManagerPhone.value.trim() : "";

        refs.gsCheckoutReview.innerHTML = '<div class="gs-review-grid">' +
            "<div><span>Cliente</span><strong>" + escapeHtml(name || "Sin nombre") + "</strong><small>" + escapeHtml(phone || "Sin teléfono") + "</small></div>" +
            "<div><span>Entrega</span><strong>" + escapeHtml(municipality || "Sin municipio") + "</strong><small>" + escapeHtml(address || "Sin dirección") + "</small></div>" +
            "<div><span>Gestor</span><strong>" + escapeHtml(managerName || "Sin nombre") + "</strong><small>" + escapeHtml(managerPhone || "Sin teléfono") + "</small></div>" +
        "</div>";
    }

    function setCheckoutStep(step) {
        const next = Math.max(1, Math.min(3, Number(step) || 1));
        state.checkoutStep = next;

        document.querySelectorAll("[data-gs-step-panel]").forEach(function (panel) {
            panel.hidden = Number(panel.getAttribute("data-gs-step-panel")) !== next;
        });
        document.querySelectorAll("[data-gs-step-indicator]").forEach(function (indicator) {
            const index = Number(indicator.getAttribute("data-gs-step-indicator"));
            indicator.classList.toggle("is-active", index === next);
            indicator.classList.toggle("is-complete", index === 0 || index < next);
        });

        if (refs.gsCheckoutPrev) refs.gsCheckoutPrev.hidden = next === 1;
        if (refs.gsCheckoutNext) refs.gsCheckoutNext.hidden = next === 3;
        if (refs.gsCheckoutSubmit) refs.gsCheckoutSubmit.hidden = next !== 3;
        setCheckoutError("");
        if (next === 3) {
            fillManagerName();
            renderCheckoutReview();
        }
        renderCheckoutSummary();
    }

    function openCheckout() {
        if (state.checkoutComplete) resetCheckout();
        if (!checkoutLines().length) {
            state.directItem = null;
            setPanelView("cart");
            return;
        }
        state.checkoutStep = 1;
        if (refs.gsCheckoutTitle) {
            refs.gsCheckoutTitle.textContent = state.directItem ? "Vale de producto" : "Registrar compra";
        }
        if (refs.gsCheckoutForm) refs.gsCheckoutForm.hidden = false;
        if (refs.gsOrderSuccess) refs.gsOrderSuccess.hidden = true;
        const stepper = document.querySelector("#gsCheckoutView .gs-stepper");
        const summary = document.querySelector("#gsCheckoutView .gs-checkout-summary");
        if (stepper) stepper.hidden = false;
        if (summary) summary.hidden = false;
        fillManagerName();
        setCheckoutStep(1);
        navigatePanel("checkout");
    }

    function checkoutError(message) {
        setCheckoutError(message);
        return false;
    }

    function validEmail(value) {
        return !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    }

    function validateCheckoutStep(step) {
        if (step === 1) {
            if (!refs.gsClientName.value.trim()) {
                refs.gsClientName.focus({ preventScroll: true });
                return checkoutError("Escribe el nombre del cliente.");
            }
            if (!refs.gsClientPhone.value.trim()) {
                refs.gsClientPhone.focus({ preventScroll: true });
                return checkoutError("Escribe el teléfono del cliente.");
            }
            if (!validEmail(refs.gsClientEmail.value.trim())) {
                refs.gsClientEmail.focus({ preventScroll: true });
                return checkoutError("Revisa el correo electrónico del cliente.");
            }
        }
        if (step === 2) {
            if (!refs.gsDeliveryAddress.value.trim()) {
                refs.gsDeliveryAddress.focus({ preventScroll: true });
                return checkoutError("Escribe la dirección de entrega.");
            }
            if (!refs.gsDeliveryMunicipality.value) {
                refs.gsDeliveryMunicipality.focus({ preventScroll: true });
                return checkoutError("Selecciona el municipio de entrega.");
            }
        }
        if (step === 3) {
            if (!refs.gsManagerName.value.trim()) {
                refs.gsManagerName.focus({ preventScroll: true });
                return checkoutError("Escribe el nombre del gestor.");
            }
            if (!refs.gsManagerPhone.value.trim()) {
                refs.gsManagerPhone.focus({ preventScroll: true });
                return checkoutError("Escribe el teléfono del gestor.");
            }
        }
        setCheckoutError("");
        return true;
    }

    function validateAllCheckout() {
        for (let step = 1; step <= 3; step += 1) {
            if (!validateCheckoutStep(step)) {
                setCheckoutStep(step);
                validateCheckoutStep(step);
                return false;
            }
        }
        return true;
    }

    function nextCheckoutStep() {
        if (!validateCheckoutStep(state.checkoutStep)) return;
        setCheckoutStep(state.checkoutStep + 1);
    }

    function previousCheckoutStep() {
        setCheckoutStep(state.checkoutStep - 1);
    }

    function submitPayload() {
        return {
            p_nombre_cliente: refs.gsClientName.value.trim(),
            p_email: refs.gsClientEmail.value.trim(),
            p_telefono: refs.gsClientPhone.value.trim(),
            p_direccion: refs.gsDeliveryAddress.value.trim(),
            p_municipio: refs.gsDeliveryMunicipality.value,
            p_notas: refs.gsOrderNotes.value.trim(),
            p_items: checkoutLines().map(function (line) {
                const item = {
                    producto_id: line.product.id,
                    cantidad: line.qty
                };
                if (line.mode === "sin_comision") item.precio_unitario = line.salePrice.toFixed(2);
                return item;
            }),
            p_gestor_nombre: refs.gsManagerName.value.trim(),
            p_gestor_telefono: refs.gsManagerPhone.value.trim()
        };
    }

    async function submitOrder() {
        if (state.checkoutBusy) return;
        if (!validateAllCheckout()) return;
        const lines = checkoutLines();
        if (!lines.length) {
            setCheckoutError("No hay productos en este vale.");
            return;
        }
        const invalid = cartInvalidLine(lines);
        if (invalid) {
            setCheckoutError("Revisa el precio de " + (invalid.product.nombre || "un producto") + " antes de registrar.");
            return;
        }

        state.checkoutBusy = true;
        if (refs.gsCheckoutSubmit) {
            refs.gsCheckoutSubmit.disabled = true;
            refs.gsCheckoutSubmit.textContent = "Registrando…";
            refs.gsCheckoutSubmit.setAttribute("aria-busy", "true");
        }
        setCheckoutError("");

        try {
            const result = await VXAUTH.rest("/rpc/crear_pedido_gestor", {
                method: "POST",
                body: submitPayload()
            });
            const order = Array.isArray(result) ? result[0] : result;
            const api = catalogApi();
            lines.forEach(function (line) {
                if (api && typeof api.gcRemove === "function") api.gcRemove(line.product.id);
            });
            state.directItem = null;
            renderCart();
            showCheckoutSuccess(order || {});
            load({ silent: true, notice: "Pedido " + ((order && order.codigo) || "") + " registrado correctamente." });
        } catch (error) {
            setCheckoutError(error && error.message ? error.message : "No se pudo registrar el pedido. Inténtalo de nuevo.");
        } finally {
            state.checkoutBusy = false;
            if (refs.gsCheckoutSubmit) {
                refs.gsCheckoutSubmit.disabled = false;
                refs.gsCheckoutSubmit.textContent = "Registrar pedido";
                refs.gsCheckoutSubmit.removeAttribute("aria-busy");
            }
        }
    }

    function showCheckoutSuccess(order) {
        state.checkoutComplete = true;
        state.lastOrder = order || null;
        if (refs.gsCheckoutForm) refs.gsCheckoutForm.hidden = true;
        const stepper = document.querySelector("#gsCheckoutView .gs-stepper");
        const summary = document.querySelector("#gsCheckoutView .gs-checkout-summary");
        if (stepper) stepper.hidden = true;
        if (summary) summary.hidden = true;
        if (refs.gsOrderSuccess) refs.gsOrderSuccess.hidden = false;
        if (refs.gsOrderSuccessCode) refs.gsOrderSuccessCode.textContent = order.codigo || "Pedido registrado";
        if (refs.gsOrderSuccessTotal) refs.gsOrderSuccessTotal.textContent = money(order.total_usd);
        if (refs.gsOrderSuccessGain) refs.gsOrderSuccessGain.textContent = commissionMoney(order.comision_monto_usd);
        if (refs.gsOrderSuccessTracking) refs.gsOrderSuccessTracking.textContent = order.tracking_token || "No disponible";
        if (refs.gsOrderSuccessCatalog) {
            refs.gsOrderSuccessCatalog.textContent = cartLines().length ? "Continuar con el carrito" : "Seguir comprando";
        }
        if (refs.gsOrderSuccess) refs.gsOrderSuccess.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function resetCheckout() {
        if (refs.gsCheckoutForm) {
            refs.gsCheckoutForm.hidden = false;
            refs.gsCheckoutForm.reset();
        }
        const stepper = document.querySelector("#gsCheckoutView .gs-stepper");
        const summary = document.querySelector("#gsCheckoutView .gs-checkout-summary");
        if (stepper) stepper.hidden = false;
        if (summary) summary.hidden = false;
        if (refs.gsOrderSuccess) refs.gsOrderSuccess.hidden = true;
        setCheckoutError("");
        state.checkoutStep = 1;
        state.checkoutComplete = false;
    }

    function addToCart(productId, qty, price) {
        const api = catalogApi();
        const product = findCatalogProduct(productId);
        if (!api || !product || typeof api.gcAdd !== "function") return false;
        if (typeof api.ag === "function" && api.ag(product)) return false;

        const mode = productMode(product);
        const base = productBasePrice(product);
        const info = managerPriceInfo(product);
        if (mode === "sin_comision" && info.outdated) {
            openProductDialog(product.id);
            setNotice("Tu precio guardado ya no es válido. Actualízalo y guárdalo de nuevo.", true);
            return false;
        }
        const savedPrice = managerPriceForOutput(product);
        const explicitPrice = price != null && Number.isFinite(Number(price));
        const salePrice = mode === "sin_comision"
            ? (explicitPrice ? Number(price) : (savedPrice == null ? base : savedPrice))
            : base;
        api.gcAdd(product.id, Math.max(1, Number(qty) || 1), salePrice);
        state.deselectedIds = state.deselectedIds.filter(function (id) {
            return String(id) !== String(product.id);
        });
        renderCart();
        setNotice((product.nombre || "Producto") + " añadido al carrito.");
        return true;
    }

    function startDirectCheckout(productId, price, qty) {
        const product = findCatalogProduct(productId);
        if (!product) return false;
        const api = catalogApi();
        if (api && typeof api.ag === "function" && api.ag(product)) {
            setNotice("Este producto está agotado.", true);
            return false;
        }

        const mode = productMode(product);
        const base = productBasePrice(product);
        const maxPrice = productMaxPrice(product);
        const amount = Number(price);
        const salePrice = mode === "sin_comision"
            ? (Number.isFinite(amount) ? roundMoney(amount) : base)
            : base;

        if (mode === "sin_comision" && (salePrice < base || salePrice > maxPrice)) {
            setNotice("El precio de venta debe estar entre " + money(base) + " y " + money(maxPrice) + ".", true);
            return false;
        }

        state.directItem = {
            productId: product.id,
            qty: Math.max(1, Number(qty) || 1),
            price: salePrice
        };
        openCheckout();
        return true;
    }

    function directBuyProduct(productId) {
        const product = findCatalogProduct(productId);
        if (!product) return;
        if (productMode(product) === "sin_comision") {
            openProductDialog(productId);
            setNotice("Define tu precio de venta y pulsa Comprar ahora.");
            return;
        }
        startDirectCheckout(productId, productBasePrice(product), 1);
    }

    function startDirectFromCart(productId) {
        const line = cartLines().find(function (item) {
            return String(item.product.id) === String(productId);
        });
        if (!line) return;
        startDirectCheckout(line.product.id, line.salePrice, line.qty);
    }

    function changeCartQty(productId, delta) {
        const api = catalogApi();
        if (!api || typeof api.getG !== "function" || typeof api.gcSetQty !== "function") return;
        const entry = api.getG()[String(productId)];
        if (!entry) return;
        api.gcSetQty(productId, Number(entry.qty) + delta);
        renderCart();
    }

    function cartLineByProduct(productId) {
        return cartLines().find(function (item) {
            return String(item.product.id) === String(productId);
        }) || null;
    }

    function validateCartPriceInput(input) {
        const productId = input.getAttribute("data-cart-price");
        const line = cartLineByProduct(productId);
        if (!line) return true;
        const amount = Number(input.value);
        const invalid = line.mode === "sin_comision" && (!Number.isFinite(amount) || amount < line.base || amount > line.maxPrice);
        input.classList.toggle("is-invalid", invalid);
        input.setAttribute("aria-invalid", invalid ? "true" : "false");
        if (refs.gsCartItems) {
            const warning = refs.gsCartItems.querySelector('[data-cart-warning="' + productId + '"]');
            if (warning) {
                warning.hidden = !invalid;
                warning.innerHTML = invalid ? priceWarning(line, amount) : "";
            }
        }
        return !invalid;
    }

    function refreshCartContinue() {
        if (!refs.gsCartContinue) return;
        const selected = selectedCartLines();
        const invalid = selected.some(function (line) {
            const input = refs.gsCartItems
                ? refs.gsCartItems.querySelector('[data-cart-price="' + line.product.id + '"]')
                : null;
            if (!input) return line.mode === "sin_comision" && (line.salePrice < line.base || line.salePrice > line.maxPrice);
            const amount = Number(input.value);
            return !Number.isFinite(amount) || amount < line.base || amount > line.maxPrice;
        });
        refs.gsCartContinue.disabled = selected.length === 0 || invalid;
        if (refs.gsCartError && !invalid) {
            refs.gsCartError.textContent = "";
            refs.gsCartError.hidden = true;
        }
    }

    function setCartPrice(productId, value) {
        const api = catalogApi();
        const line = cartLineByProduct(productId);
        if (!api || !line || line.mode !== "sin_comision") return;
        const amount = Number(value);
        if (!Number.isFinite(amount) || amount < line.base || amount > line.maxPrice) {
            const input = refs.gsCartItems
                ? refs.gsCartItems.querySelector('[data-cart-price="' + productId + '"]')
                : null;
            if (input) validateCartPriceInput(input);
            refreshCartContinue();
            return;
        }
        api.gcSetPrice(productId, amount);
        renderCart();
    }

    function validateProductPriceInput() {
        const product = findCatalogProduct(state.catalogProductId);
        if (!product || !refs.gsProductSalePrice) return true;

        const mode = productMode(product);
        const base = productBasePrice(product);
        const maxPrice = productMaxPrice(product);
        const api = catalogApi();
        const soldOut = api && typeof api.ag === "function" ? api.ag(product) : false;
        const amount = Number(refs.gsProductSalePrice.value);
        const invalid = mode === "sin_comision" && (!Number.isFinite(amount) || amount < base || amount > maxPrice);

        refs.gsProductSalePrice.classList.toggle("is-invalid", invalid);
        refs.gsProductSalePrice.setAttribute("aria-invalid", invalid ? "true" : "false");
        if (refs.gsProductLimitWarning) {
            refs.gsProductLimitWarning.hidden = !invalid;
            refs.gsProductLimitWarning.innerHTML = invalid
                ? priceWarning({ base: base, maxPrice: maxPrice, salePrice: amount }, amount)
                : "";
        }
        if (refs.gsProductAdd) refs.gsProductAdd.disabled = soldOut || invalid;
        if (refs.gsProductBuy) refs.gsProductBuy.disabled = soldOut || invalid;
        return !invalid;
    }

    function renderProductSuggestions(product) {
        const api = catalogApi();
        if (!refs.gsProductSuggestions || !api || typeof api.rec !== "object") return;
        const recs = api.rec.forProduct(product, "gestor", 6);
        if (!recs.length) {
            refs.gsProductSuggestions.hidden = true;
            return;
        }
        const items = recs.map(function (rp) {
            const im = (rp.imagenes && rp.imagenes.length) ? rp.imagenes[0] : (rp.imagen_principal || "");
            const src = im ? api.imgUrl(im, { w: 220, h: 170, format: "webp", quality: 80 }) : "";
            const price = typeof api.pr === "function" ? api.pr(rp) : rp.precio_usd;
            const category = typeof api.cn === "function" ? api.cn(rp.categoria_id) : "Producto";
            return '<button class="gs-suggest-card" type="button" data-suggest-product="' + String(rp.id) + '">' +
                '<div class="gs-suggest-img">' + (src ? '<img src="' + escapeHtml(src) + '" alt="' + escapeHtml(rp.nombre) + '" loading="lazy">' : '<i class="fa-solid fa-box" aria-hidden="true"></i>') + '</div>' +
                '<div class="gs-suggest-body"><span class="gs-suggest-cat">' + escapeHtml(category) + '</span><div class="gs-suggest-title">' + escapeHtml(rp.nombre) + '</div><div class="gs-suggest-price"><strong>' + escapeHtml(money(price)) + "</strong></div></div>" +
                '</button>';
        }).join("");
        refs.gsProductSuggestions.innerHTML = '<div class="gs-suggest-head"><h3 class="gs-suggest-head-title">También te puede interesar</h3></div><div class="gs-suggest-track" role="list" aria-label="Productos sugeridos">' + items + '</div>';
        refs.gsProductSuggestions.hidden = false;
    }

    function openProductDialog(productId) {
        const api = catalogApi();
        const product = findCatalogProduct(productId);
        if (!api || !product || !refs.gsProductDialog) return;

        state.catalogProductId = String(product.id);
        const image = productImage(product, 900, 700);
        const category = typeof api.cn === "function" ? api.cn(product.categoria_id) : "Producto";
        const soldOut = typeof api.ag === "function" ? api.ag(product) : false;
        const base = productBasePrice(product);
        const mode = productMode(product);
        const commission = productCommissionInfo(product);
        const maxPrice = productMaxPrice(product);
        const margin = Number(product.margen_max_porcentaje);
        const marginPercent = Number.isFinite(margin) ? Math.max(0, Math.min(MAX_MARGIN_PERCENT, margin)) : MAX_MARGIN_PERCENT;

        refs.gsProductMedia.innerHTML = image
            ? '<button type="button" class="gs-product-media-zoom" data-product-zoom aria-haspopup="dialog" aria-label="Ampliar imagen de ' + escapeHtml(product.nombre || "Producto") + '">' +
                '<img src="' + escapeHtml(image) + '" alt="' + escapeHtml(product.nombre || "Producto") + '">' +
              '</button>'
            : '<span class="gs-product-dialog-placeholder" aria-hidden="true"><i class="fa-solid fa-box"></i></span>';
        refs.gsProductCategory.textContent = category;
        refs.gsProductTitle.textContent = product.nombre || "Producto";
        refs.gsProductDescription.textContent = product.descripcion || "Producto del catálogo VOLXEN.";
        refs.gsProductPrice.textContent = soldOut ? "Consultar disponibilidad" : money(base);
        refs.gsProductStock.textContent = soldOut ? "Agotado" : "Disponible";
        refs.gsProductStock.classList.toggle("is-out", soldOut);

        if (refs.gsProductCommission) {
            if (mode === "sin_comision") {
                refs.gsProductCommission.innerHTML = '<strong class="is-gain">No trae comisión</strong><small>La subida sobre el precio VOLXEN es tu ganancia.</small>';
            } else {
                refs.gsProductCommission.innerHTML = "<strong>Comisión fija: " + escapeHtml(money(commission.amount)) + "</strong><small>Por unidad</small>";
            }
            refs.gsProductCommission.classList.toggle("is-gain", mode === "sin_comision");
        }

        if (refs.gsProductModeNote) {
            refs.gsProductModeNote.textContent = mode === "sin_comision"
                ? "Define tu precio de venta. Puedes subir hasta " + money(maxPrice) + "."
                : "Precio fijo: no puedes subir el precio de este producto.";
        }

        const priceInfo = managerPriceInfo(product);
        if (refs.gsProductSaleWrap && refs.gsProductSalePrice) {
            refs.gsProductSaleWrap.hidden = mode !== "sin_comision";
            refs.gsProductSalePrice.disabled = soldOut;
            refs.gsProductSalePrice.min = base.toFixed(2);
            refs.gsProductSalePrice.max = maxPrice.toFixed(2);
            refs.gsProductSalePrice.value = (priceInfo.saved && priceInfo.storedPrice != null
                ? priceInfo.storedPrice
                : base).toFixed(2);
        }
        if (refs.gsProductPriceSave) refs.gsProductPriceSave.disabled = soldOut;
        if (refs.gsProductPriceBase) refs.gsProductPriceBase.disabled = soldOut;
        updateManagerPriceStatusFromInput();
        if (refs.gsProductMaxNote) {
            refs.gsProductMaxNote.textContent = mode === "sin_comision"
                ? "Máximo " + money(maxPrice) + " (" + Number(marginPercent).toLocaleString("es-ES", { maximumFractionDigits: 2 }) + "% sobre " + money(base) + ")."
                : "";
        }

        const features = Array.isArray(product.caracteristicas)
            ? product.caracteristicas.map(function (item) { return String(item || "").trim(); }).filter(Boolean)
            : [];
        if (refs.gsProductFeatures) {
            refs.gsProductFeatures.innerHTML = (features.length
                ? "<h3>Características</h3><ul>" + features.map(function (item) { return "<li>" + escapeHtml(item) + "</li>"; }).join("") + "</ul>"
                : "") +
                (product.garantia ? '<p><i class="fa-solid fa-shield-halved" aria-hidden="true"></i> Garantía: ' + escapeHtml(product.garantia) + "</p>" : "") +
                (product.transporte ? '<p><i class="fa-solid fa-truck-fast" aria-hidden="true"></i> Transporte: ' + escapeHtml(product.transporte) + "</p>" : "");
        }

        refs.gsProductAdd.disabled = soldOut;
        refs.gsProductAdd.setAttribute("data-product-id", String(product.id));
        if (refs.gsProductBuy) {
            refs.gsProductBuy.disabled = soldOut;
            refs.gsProductBuy.setAttribute("data-product-id", String(product.id));
        }
        if (refs.gsProductCart) refs.gsProductCart.disabled = false;
        validateProductPriceInput();

        if (typeof refs.gsProductDialog.showModal === "function") {
            refs.gsProductDialog.showModal();
        } else {
            refs.gsProductDialog.setAttribute("open", "");
        }
        const card = refs.gsProductDialog.querySelector(".gs-product-dialog-card");
        if (card) card.scrollTop = 0;
        if (refs.gsProductClose) refs.gsProductClose.focus({ preventScroll: true });
        if (refs.gsProductSuggestions) renderProductSuggestions(product);
    }

    function closeProductDialog() {
        if (refs.gsProductZoom && (refs.gsProductZoom.open || refs.gsProductZoom.hasAttribute("open"))) {
            closeProductZoom(true);
        }
        if (!refs.gsProductDialog) return;
        if (typeof refs.gsProductDialog.close === "function" && refs.gsProductDialog.open) {
            refs.gsProductDialog.close();
        } else {
            refs.gsProductDialog.removeAttribute("open");
        }
        state.catalogProductId = "";
    }

    function openProductZoom(src, alt) {
        if (!refs.gsProductZoom || !refs.gsProductZoomImg || !src) return;

        window.clearTimeout(productZoomTimer);
        refs.gsProductZoomImg.src = src;
        refs.gsProductZoomImg.alt = alt || "";

        if (typeof refs.gsProductZoom.showModal === "function") {
            if (!refs.gsProductZoom.open) refs.gsProductZoom.showModal();
        } else {
            refs.gsProductZoom.setAttribute("open", "");
        }

        window.requestAnimationFrame(function () {
            window.requestAnimationFrame(function () {
                refs.gsProductZoom.classList.add("is-open");
            });
        });

        if (refs.gsProductZoomClose) {
            refs.gsProductZoomClose.focus({ preventScroll: true });
        }
    }

    function closeProductZoom(immediate) {
        if (!refs.gsProductZoom) return;

        window.clearTimeout(productZoomTimer);
        refs.gsProductZoom.classList.remove("is-open");

        const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

        const finish = function () {
            if (typeof refs.gsProductZoom.close === "function" && refs.gsProductZoom.open) {
                refs.gsProductZoom.close();
            } else {
                refs.gsProductZoom.removeAttribute("open");
            }
            if (refs.gsProductZoomImg) {
                refs.gsProductZoomImg.removeAttribute("src");
                refs.gsProductZoomImg.alt = "";
            }
        };

        if (immediate || reduce) finish();
        else productZoomTimer = window.setTimeout(finish, 240);
    }

    function findOrderById(orderId) {
        return state.orders.find(function (order) {
            return String(order.id) === String(orderId);
        }) || null;
    }

    function setReceiptError(message) {
        if (!refs.gsReceiptError) return;
        refs.gsReceiptError.textContent = message || "";
        refs.gsReceiptError.hidden = !message;
    }

    function receiptOptions() {
        const delivered = state.receiptOrder && String(state.receiptOrder.estado || "") === "Entregado";
        return {
            address: Boolean(refs.gsReceiptAddress && refs.gsReceiptAddress.checked),
            phone: Boolean(refs.gsReceiptPhone && refs.gsReceiptPhone.checked),
            guaranteeToken: delivered
                ? state.receiptGuarantees[String(state.receiptOrder.id)] || ""
                : "",
            guaranteeExpiresAt: delivered
                ? state.receiptGuaranteeExpiry[String(state.receiptOrder.id)] || ""
                : ""
        };
    }

    async function loadReceiptGuarantee(order) {
        if (!order) return "";
        const key = String(order.id || "");
        if (String(order.estado || "") !== "Entregado") {
            delete state.receiptGuarantees[key];
            delete state.receiptGuaranteeExpiry[key];
            return "";
        }

        let token = "";
        let expiry = "";
        try {
            const data = await VXAUTH.rest("/rpc/promotor_garantia_pedido", {
                method: "POST",
                body: { p_pedido_id: key }
            });
            if (data && data.activo === true && data.token) {
                token = String(data.token);
                expiry = guaranteeExpiryLabel(data.garantia || order.garantia, data.activado_at);
            }
        } catch (error) {}

        state.receiptGuarantees[key] = token;
        state.receiptGuaranteeExpiry[key] = expiry;
        if (state.receiptOrder && String(state.receiptOrder.id) === key) renderReceiptPreview();
        return token;
    }

    function renderReceiptPreview() {
        const docs = docsApi();
        const order = state.receiptOrder;
        if (!docs || !order || !refs.gsReceiptPreview) return;
        refs.gsReceiptPreview.innerHTML = docs.receiptPreviewHtml(order, sessionManagerName(), receiptOptions());
    }

    function openReceipt(order) {
        const docs = docsApi();
        if (!docs || !order) {
            setNotice("No se pudo preparar el comprobante.", true);
            return;
        }

        const managerName = ensureManagerName();
        if (!managerName) return;

        state.receiptOrder = order;
        if (refs.gsReceiptAddress) refs.gsReceiptAddress.checked = false;
        if (refs.gsReceiptPhone) refs.gsReceiptPhone.checked = false;
        setReceiptError("");
        renderReceiptPreview();

        if (refs.gsReceiptDialog) {
            if (typeof refs.gsReceiptDialog.showModal === "function" && !refs.gsReceiptDialog.open) refs.gsReceiptDialog.showModal();
            else if (typeof refs.gsReceiptDialog.showModal !== "function") refs.gsReceiptDialog.setAttribute("open", "");
            if (refs.gsReceiptClose) refs.gsReceiptClose.focus({ preventScroll: true });
        }

        loadReceiptGuarantee(order);
    }

    function closeReceiptDialog() {
        if (!refs.gsReceiptDialog) return;
        if (typeof refs.gsReceiptDialog.close === "function" && refs.gsReceiptDialog.open) {
            refs.gsReceiptDialog.close();
        } else {
            refs.gsReceiptDialog.removeAttribute("open");
        }
        state.receiptOrder = null;
    }

    function setReceiptBusy(value) {
        [refs.gsReceiptShare, refs.gsReceiptDownload, refs.gsReceiptWhatsapp].forEach(function (button) {
            if (button) button.disabled = Boolean(value);
        });
    }

    async function shareReceipt() {
        const docs = docsApi();
        const order = state.receiptOrder;
        const managerName = ensureManagerName();
        if (!docs || !order || !managerName) return;

        setReceiptBusy(true);
        setReceiptError("");
        try {
            await loadReceiptGuarantee(order);
            const blob = await docs.receiptImageBlob(order, managerName, receiptOptions());
            const filename = "comprobante-" + safeFilename(order.codigo || order.id) + ".png";
            const result = await docs.shareFile(blob, filename, "Comprobante VOLXEN", "Comprobante del pedido " + (order.codigo || ""));

            if (result === "unsupported") {
                docs.downloadBlob(blob, filename);
                setNotice("Imagen descargada. Puedes adjuntarla en WhatsApp.");
            } else if (result === "error") {
                setReceiptError("No se pudo compartir la imagen. Descárgala o usa WhatsApp.");
            } else if (result === "shared") {
                setNotice("Comprobante compartido.");
                closeReceiptDialog();
            }
        } catch (error) {
            setReceiptError("No se pudo generar el comprobante. Inténtalo de nuevo.");
        } finally {
            setReceiptBusy(false);
        }
    }

    async function downloadReceipt() {
        const pdf = pdfApi();
        const order = state.receiptOrder;
        const managerName = ensureManagerName();
        if (!order || !managerName) return;
        if (!pdf) {
            setReceiptError("No se pudo cargar el generador de PDF. Recarga la página e inténtalo de nuevo.");
            return;
        }

        setReceiptBusy(true);
        setReceiptError("");
        try {
            await loadReceiptGuarantee(order);
            await pdf.downloadReceipt(order, managerName, receiptOptions());
            setNotice("Comprobante PDF descargado.");
        } catch (error) {
            setReceiptError("No se pudo generar el comprobante PDF. Inténtalo de nuevo.");
        } finally {
            setReceiptBusy(false);
        }
    }

    async function whatsappReceipt() {
        const docs = docsApi();
        const order = state.receiptOrder;
        const managerName = ensureManagerName();
        if (!docs || !order || !managerName) return;

        const text = "Hola, te comparto el comprobante del pedido " + (order.codigo || "") + ". Comercial VOLXEN: " + managerName + ".";
        setReceiptBusy(true);
        setReceiptError("");
        try {
            await loadReceiptGuarantee(order);
            const blob = await docs.receiptImageBlob(order, managerName, receiptOptions());
            const filename = "comprobante-" + safeFilename(order.codigo || order.id) + ".png";
            const result = await docs.shareFile(blob, filename, "Comprobante VOLXEN", text);

            if (result === "shared") {
                setNotice("Comprobante compartido.");
                closeReceiptDialog();
                return;
            }
            if (result === "cancelled") return;

            docs.downloadBlob(blob, filename);
            window.open(docs.whatsappUrl(text), "_blank", "noopener");
            setNotice("Imagen descargada. Adjúntala en WhatsApp para completar el envío.");
        } catch (error) {
            setReceiptError("No se pudo preparar el comprobante para WhatsApp. Inténtalo de nuevo.");
        } finally {
            setReceiptBusy(false);
        }
    }

    async function renderOperatorList() {
        if (!refs.gsOperatorList) return;
        const order = state.operatorOrder;
        const token = state.operatorToken;
        const message = operatorMessage(order);
        const merged = [];
        const seen = new Set();

        primaryOperators().forEach(function (operator) {
            const digits = fullWhatsapp(operator.whatsapp);
            if (!digits || seen.has(digits)) return;
            seen.add(digits);
            merged.push({ nombre: operator.nombre || "Atención principal", whatsapp: digits });
        });

        if (window.VX && typeof window.VX.loadOperadoras === "function") {
            try {
                const remote = await window.VX.loadOperadoras();
                (Array.isArray(remote) ? remote : []).forEach(function (operator) {
                    const digits = fullWhatsapp(operator.telefono || operator.whatsapp);
                    if (!digits || seen.has(digits)) return;
                    seen.add(digits);
                    merged.push({ nombre: operator.nombre || "Operadora VOLXEN", whatsapp: digits });
                });
            } catch (error) {}
        }

        if (token !== state.operatorToken || !refs.gsOperatorList) return;

        refs.gsOperatorList.innerHTML = merged.length
            ? merged.map(function (operator) {
                const href = operatorHref(operator.whatsapp, message);
                return '<a class="gs-operator-link" href="' + escapeHtml(href) + '" target="_blank" rel="noopener">' +
                    '<span><strong>' + escapeHtml(operator.nombre) + '</strong><small>' + escapeHtml(operatorPhoneLabel(operator.whatsapp)) + '</small></span>' +
                    '<i class="fa-brands fa-whatsapp" aria-hidden="true"></i>' +
                "</a>";
            }).join("")
            : '<p class="gs-search-state">No hay operadoras disponibles en este momento.</p>';
    }

    function openOperatorDialog(order) {
        const managerName = ensureManagerName();
        if (!order || !managerName) return;
        state.operatorOrder = order;
        state.operatorToken += 1;
        if (refs.gsOperatorOrder) {
            refs.gsOperatorOrder.textContent = "Pedido " + (order.codigo || "") + " · " + (order.estado || "Sin estado");
        }
        if (refs.gsOperatorList) refs.gsOperatorList.innerHTML = '<p class="gs-search-state">Cargando operadoras…</p>';
        if (refs.gsOperatorDialog) {
            if (typeof refs.gsOperatorDialog.showModal === "function" && !refs.gsOperatorDialog.open) refs.gsOperatorDialog.showModal();
            else if (typeof refs.gsOperatorDialog.showModal !== "function") refs.gsOperatorDialog.setAttribute("open", "");
            if (refs.gsOperatorClose) refs.gsOperatorClose.focus({ preventScroll: true });
        }
        renderOperatorList();
    }

    function closeOperatorDialog() {
        if (!refs.gsOperatorDialog) return;
        if (typeof refs.gsOperatorDialog.close === "function" && refs.gsOperatorDialog.open) {
            refs.gsOperatorDialog.close();
        } else {
            refs.gsOperatorDialog.removeAttribute("open");
        }
        state.operatorOrder = null;
        state.operatorToken += 1;
    }

    async function downloadCommissionReceipt(order) {
        const pdf = pdfApi();
        if (!pdf || typeof pdf.downloadCommissionReceipt !== "function") {
            setNotice("No se pudo cargar el generador de PDF. Recarga la página e inténtalo de nuevo.", true);
            return;
        }
        if (!order || (order.comision_estado || "pendiente") !== "pagada") {
            setNotice("Solo se puede descargar el comprobante de una comisión pagada.", true);
            return;
        }
        const managerName = sessionManagerName();
        if (!managerName) {
            setNotice("Tu cuenta no tiene nombre de comercial. Agrégalo en Mi cuenta antes de exportar.", true);
            return;
        }
        setNotice("");
        try {
            await pdf.downloadCommissionReceipt(order, {
                promoterName: managerName,
                issuedBy: "Administración VOLXEN"
            });
            setNotice("Comprobante de pago descargado.");
        } catch (error) {
            setNotice("No se pudo generar el comprobante de pago. " + (error && error.message ? error.message : "Inténtalo de nuevo."), true);
        }
    }

    function setReportBusy(value) {
        if (!refs.gsDownloadReport) return;
        refs.gsDownloadReport.disabled = Boolean(value);
        refs.gsDownloadReport.setAttribute("aria-busy", value ? "true" : "false");
    }

    async function downloadReport() {
        const pdf = pdfApi();
        const charts = chartsApi();
        const managerName = ensureManagerName();
        if (!charts || !managerName) return;
        if (!pdf) {
            setNotice("No se pudo cargar el generador de PDF. Recarga la página e inténtalo de nuevo.", true);
            return;
        }

        setReportBusy(true);
        setNotice("");
        try {
            await loadAllOrders({ silent: true });
            const days = Number(state.reportPeriod) || 30;
            const threshold = thresholdForDays(days);
            const orders = state.orders.filter(function (order) {
                return withinThreshold(order, threshold);
            });
            const monthly = charts.monthlyCommission(state.orders, 12);
            const status = charts.statusBreakdown(orders);
            const products = charts.topProducts(orders, 8);
            const evolution = charts.evolution(orders, days);

            await pdf.downloadReport({
                orders: orders,
                managerName: managerName,
                periodLabel: reportPeriodLabel(days),
                charts: [
                    { type: "bar", title: "Comisión ganada por mes", items: monthly, format: "money" },
                    { type: "line", title: "Evolución de pedidos", items: evolution, format: "count" },
                    { type: "horizontal", title: "Productos más pedidos", items: products, format: "count" },
                    { type: "horizontal", title: "Pedidos por estado", items: status, format: "count" }
                ]
            });
            setNotice("Reporte PDF descargado.");
        } catch (error) {
            setNotice("No se pudo generar el reporte PDF. " + (error && error.message ? error.message : "Inténtalo de nuevo."), true);
        } finally {
            setReportBusy(false);
        }
    }

    function setCatalogShareBusy(value) {
        if (!refs.gsCatalogShare) return;
        refs.gsCatalogShare.disabled = Boolean(value);
        refs.gsCatalogShare.setAttribute("aria-busy", value ? "true" : "false");
    }

    async function shareCatalog() {
        const pdf = pdfApi();
        const api = catalogApi();
        const managerName = ensureManagerName();
        if (!api || !managerName) return;
        if (!pdf) {
            setNotice("No se pudo cargar el generador de PDF. Recarga la página e inténtalo de nuevo.", true);
            return;
        }

        setCatalogShareBusy(true);
        setNotice("");

        var catalogPromise = (async function () {
            await ensureCatalog();
            if (!state.catalogReady) {
                setNotice("No se pudo cargar el catálogo. Inténtalo de nuevo.", true);
                return;
            }
            const scope = state.catalogPdfScope;
            const allCategories = typeof api.getCs === "function" ? api.getCs() : [];
            const categories = allCategories.filter(function (category) {
                return !scope || String(category.id) === scope;
            });
            const categoryNames = {};
            allCategories.forEach(function (category) {
                categoryNames[String(category.id || "")] = category.nombre || "";
            });
            let blockedMessage = "";
            const products = api.getP().filter(function (product) {
                if (scope && String(product.categoria_id || "") !== scope) return false;
                return typeof api.ag === "function" ? !api.ag(product) : true;
            }).map(function (product) {
                const output = managerOutputPrice(product);
                if (output.blocked) {
                    blockedMessage = blockedMessage || output.reason;
                    return null;
                }
                return {
                    name: product.nombre || "",
                    category: categoryNames[String(product.categoria_id || "")] || "",
                    categoryId: product.categoria_id || "",
                    price: output.price,
                    image: productImage(product, 900, 494),
                    description: product.descripcion || "",
                    delivery: product.transporte || "",
                    features: Array.isArray(product.caracteristicas) ? product.caracteristicas : [],
                    guarantee: product.garantia || "",
                    availability: product.disponibilidad || ""
                };
            }).filter(function (product) {
                return product && product.name;
            });
            if (blockedMessage) {
                setNotice(blockedMessage, true);
                return;
            }
            if (!products.length) {
                setNotice("No hay productos disponibles para el catálogo seleccionado.", true);
                return;
            }
            const contacts = primaryOperators().map(function (operator) {
                return {
                    name: operator.nombre || "Atención VOLXEN",
                    phone: fullWhatsapp(operator.whatsapp)
                };
            });
            const scopeCategory = categories.find(function (category) {
                return String(category.id) === scope;
            });

            await pdf.downloadCatalog({
                products: products,
                categories: categories,
                managerName: managerName,
                managerPhone: refs.gsManagerPhone ? refs.gsManagerPhone.value.trim() : "",
                contacts: contacts,
                scopeLabel: scopeCategory ? scopeCategory.nombre : ""
            });
            setNotice("Catálogo PDF descargado.");
        })();

        var timeout = new Promise(function (_, reject) {
            setTimeout(function () { reject(new Error("timeout")); }, 25000);
        });

        try {
            await Promise.race([catalogPromise, timeout]);
        } catch (error) {
            if (error.message === "timeout") {
                setNotice("El catálogo tardó demasiado en generarse. Inténtalo de nuevo.", true);
            } else {
                setNotice("No se pudo generar el catálogo PDF. Inténtalo de nuevo.", true);
            }
        } finally {
            setCatalogShareBusy(false);
        }
    }

    function setProductShareBusy(value) {
        if (!refs.gsProductShare) return;
        refs.gsProductShare.disabled = Boolean(value);
        refs.gsProductShare.setAttribute("aria-busy", value ? "true" : "false");
    }

    async function shareProductImage() {
        const docs = docsApi();
        const api = catalogApi();
        const product = findCatalogProduct(state.catalogProductId);
        const managerName = ensureManagerName();
        if (!docs || !api || !product || !managerName) return;

        const output = managerOutputPrice(product);
        if (output.blocked) {
            setNotice(output.reason, true);
            openProductDialog(product.id);
            return;
        }

        setProductShareBusy(true);
        setNotice("");
        try {
            const result = await docs.productImageBlob({
                name: product.nombre || "",
                category: typeof api.cn === "function" ? api.cn(product.categoria_id) : "Producto",
                price: output.price,
                description: product.descripcion || "",
                features: Array.isArray(product.caracteristicas) ? product.caracteristicas : [],
                guarantee: product.garantia || "",
                image: productImage(product, 1200, null, "webp")
            }, managerName);

            if (result.warning) {
                setNotice(result.warning, true);
                return;
            }

            const filename = "producto-" + safeFilename(product.nombre) + ".png";
            const shareResult = await docs.shareFile(result.blob, filename, "Producto VOLXEN", "Producto " + (product.nombre || "") + " · Precio " + money(output.price));

            if (shareResult === "unsupported") {
                docs.downloadBlob(result.blob, filename);
                setNotice("Imagen descargada. Puedes adjuntarla en WhatsApp.");
            } else if (shareResult === "error") {
                setNotice("No se pudo compartir la imagen. Descárgala e inténtalo de nuevo.", true);
            } else if (shareResult === "shared") {
                setNotice("Imagen del producto compartida.");
            }
        } catch (error) {
            setNotice(error && error.message ? error.message : "No se pudo generar la imagen del producto. Inténtalo de nuevo.", true);
        } finally {
            setProductShareBusy(false);
        }
    }

    function setPanelView(view, options) {
        const opts = options || {};
        const allowed = ["dashboard", "catalog", "cart", "checkout"];
        state.panelView = allowed.indexOf(view) !== -1 ? view : "dashboard";
        if (state.panelView !== "checkout") state.directItem = null;
        if (refs.gsDashboardView) refs.gsDashboardView.hidden = state.panelView !== "dashboard";
        if (refs.gsCatalogView) refs.gsCatalogView.hidden = state.panelView !== "catalog";
        if (refs.gsCartView) refs.gsCartView.hidden = state.panelView !== "cart";
        if (refs.gsCheckoutView) refs.gsCheckoutView.hidden = state.panelView !== "checkout";

        const searchWrap = refs.gsSearch ? refs.gsSearch.closest(".gs-search") : null;
        if (searchWrap) searchWrap.hidden = state.panelView === "cart" || state.panelView === "checkout";
        if (refs.gsSearch) refs.gsSearch.placeholder = "Buscar pedido, cliente, teléfono o producto";
        if (refs.gsSearchLabel) refs.gsSearchLabel.textContent = "Buscar pedidos y productos";
        hideSearchResults();

        if (state.panelView === "catalog") {
            ensureCatalog();
        } else if (state.panelView === "cart") {
            ensureCatalog().then(renderCart);
        } else if (state.panelView === "checkout") {
            ensureCatalog().then(function () {
                if (!checkoutLines().length) {
                    setPanelView("cart");
                    return;
                }
                if (opts.keepSuccess && refs.gsOrderSuccess && !refs.gsOrderSuccess.hidden) {
                    renderCheckoutSummary();
                    return;
                }
                if (state.checkoutComplete) resetCheckout();
                if (refs.gsOrderSuccess) refs.gsOrderSuccess.hidden = true;
                if (refs.gsCheckoutForm) refs.gsCheckoutForm.hidden = false;
                const stepper = document.querySelector("#gsCheckoutView .gs-stepper");
                const summary = document.querySelector("#gsCheckoutView .gs-checkout-summary");
                if (stepper) stepper.hidden = false;
                if (summary) summary.hidden = false;
                renderCheckoutSummary();
                setCheckoutStep(state.checkoutStep || 1);
            });
        } else if (refs.gsOrderSuccess) {
            refs.gsOrderSuccess.hidden = true;
        }
    }

    function panelHash(view) {
        if (view === "catalog") return "#gsCatalogView";
        if (view === "cart") return "#gsCartView";
        if (view === "checkout") return "#gsCheckoutView";
        return "#gsHome";
    }

    function setActiveNavForView(view) {
        if (!refs.gsSidebar) return;
        const section = view === "catalog" ? "catalogo" : view === "cart" || view === "checkout" ? "carrito" : "inicio";
        const link = refs.gsSidebar.querySelector('[data-gs-nav="' + section + '"]');
        if (link) setActiveNav(link);
    }

    function navigatePanel(view, options) {
        const opts = options || {};
        setPanelView(view, opts);
        setActiveNavForView(view);
        const hash = panelHash(view);
        try {
            if (opts.replace) {
                history.replaceState({ gsPanel: view }, "", hash);
            } else if (window.location.hash !== hash) {
                history.pushState({ gsPanel: view }, "", hash);
            }
        } catch (error) {}
        if (opts.scroll !== false) panelTop();
    }

    function syncPanelFromLocation() {
        const hash = window.location.hash;
        const view = hash === "#gsCatalogView"
            ? "catalog"
            : hash === "#gsCartView"
                ? "cart"
                : hash === "#gsCheckoutView"
                    ? "checkout"
                    : "dashboard";
        setPanelView(view, { fromHistory: true });
        setActiveNavForView(view);
    }

    function panelTop() {
        if (!refs.gsHome) return;
        refs.gsHome.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function renderClients() {
        if (!refs.gsClientsList) return;

        if (!state.clients.length) {
            refs.gsClientsList.innerHTML = '<p class="gs-empty"><strong>Todavía no hay clientes.</strong>Los clientes aparecen cuando tienes pedidos atribuidos.</p>';
            return;
        }

        refs.gsClientsList.innerHTML = state.clients.map(function (client) {
            const phone = client.telefono || "";
            const email = client.email || "";
            const wa = whatsappHref(phone);
            const contact = [];
            if (phone) contact.push('<a href="tel:' + escapeHtml(cleanPhone(phone)) + '">' + escapeHtml(phone) + "</a>");
            if (email) contact.push('<a href="mailto:' + encodeURIComponent(email) + '">' + escapeHtml(email) + "</a>");

            return '<article class="gs-client">' +
                '<div class="gs-client-head"><strong>' + escapeHtml(client.nombre || "Cliente") + "</strong><span>" + escapeHtml(count(client.pedidos)) + " pedido" + (Number(client.pedidos) === 1 ? "" : "s") + "</span></div>" +
                (contact.length ? '<p class="gs-client-contact">' + contact.join(" · ") + "</p>" : "") +
                '<p class="gs-client-address">' + escapeHtml(client.direccion || "Sin dirección") + (client.municipio ? " · " + escapeHtml(client.municipio) : "") + "</p>" +
                '<p class="gs-client-meta">Último pedido ' + escapeHtml(dateLabel(client.ultimo_pedido)) + "</p>" +
                '<div class="gs-client-actions">' +
                    (wa ? '<a href="' + wa + '" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> WhatsApp</a>' : "") +
                    (phone ? '<a href="tel:' + escapeHtml(cleanPhone(phone)) + '">Llamar</a>' : "") +
                "</div>" +
            "</article>";
        }).join("");
    }

    function renderAll() {
        renderHeader();
        renderProfile();
        renderActivity();
        renderSummary();
        renderNotifications();
        renderHistory();
        renderOrders();
        renderClients();
        renderReport();
        renderEvolution();
        renderSparklines();
        renderBubbles();
        renderGauge();
        renderStatus();
        if (state.panelView === "cart") renderCart();
        if (state.panelView === "checkout") {
            renderCheckoutSummary();
            if (state.checkoutStep === 3) renderCheckoutReview();
        }
    }

    async function load(options) {
        const opts = options || {};
        if (state.loading) return;

        state.ordersVersion += 1;
        setBusy(true);
        setNotice("");
        if (!opts.silent) setView("gsLoading");

        try {
            const uid = state.session && state.session.user ? state.session.user.id : "";
            const optional = uid
                ? Promise.all([
                    VXAUTH.rest("/user_roles?select=role,assigned_at&user_id=eq." + encodeURIComponent(uid)).catch(function () { return null; }),
                    VXAUTH.rest("/promotores?select=comision_porcentaje,activo,created_at&user_id=eq." + encodeURIComponent(uid)).catch(function () { return null; })
                ])
                : Promise.resolve([null, null]);

            await loadManagerPrices();

            const results = await Promise.all([
                VXAUTH.rest("/rpc/promotor_resumen", { method: "POST", body: {} }),
                VXAUTH.rest("/rpc/promotor_pedidos", { method: "POST", body: { p_limit: 100, p_offset: 0 } }),
                VXAUTH.rest("/rpc/promotor_clientes", { method: "POST", body: {} }),
                optional
            ]);

            state.summary = results[0] && typeof results[0] === "object" ? results[0] : {};
            state.orders = Array.isArray(results[1]) ? results[1] : [];
            state.clients = Array.isArray(results[2]) ? results[2] : [];
            state.roleRow = Array.isArray(results[3] && results[3][0]) ? results[3][0][0] : null;
            state.promoter = Array.isArray(results[3] && results[3][1]) ? results[3][1][0] : null;
            state.hasMore = state.orders.length >= 100;
            state.allOrdersLoaded = !state.hasMore;
            state.allOrdersPromise = null;

            setView("gsDashboard");
            renderAll();
            if (opts.notice) setNotice(opts.notice);
            if (!state.allOrdersLoaded) {
                loadAllOrders({ silent: true }).catch(function () {});
            }
        } catch (error) {
            if (state.summary || state.orders.length || state.clients.length) {
                setView("gsDashboard");
                setNotice("No se pudo actualizar el panel. " + (error && error.message ? error.message : "Inténtalo de nuevo."), true);
            } else {
                refs.gsErrorText.textContent = error && error.message
                    ? error.message
                    : "Revisa tu conexión e inténtalo de nuevo.";
                setView("gsError");
            }
        } finally {
            setBusy(false);
        }
    }

    async function loadAllOrders(options) {
        const opts = options || {};
        if (state.allOrdersLoaded) return state.orders;
        if (state.allOrdersPromise) return state.allOrdersPromise;

        const promise = (async function () {
            const version = state.ordersVersion;
            let offset = state.orders.length;
            let guard = 0;

            while (state.hasMore && guard < 100) {
                const rows = await VXAUTH.rest("/rpc/promotor_pedidos", {
                    method: "POST",
                    body: { p_limit: 100, p_offset: offset }
                });
                if (version !== state.ordersVersion) return state.orders;
                const page = Array.isArray(rows) ? rows : [];
                const known = new Set(state.orders.map(function (order) { return String(order.id); }));

                page.forEach(function (order) {
                    if (!known.has(String(order.id))) {
                        known.add(String(order.id));
                        state.orders.push(order);
                    }
                });

                offset += page.length;
                state.hasMore = page.length >= 100;
                guard += 1;
                if (!page.length) state.hasMore = false;
            }

            if (version !== state.ordersVersion) return state.orders;
            state.allOrdersLoaded = true;
            renderNotifications();
            renderHistory();
            renderOrders();
            renderReport();
            renderEvolution();
            renderSparklines();
            renderBubbles();
            renderStatus();
            return state.orders;
        })();
        state.allOrdersPromise = promise;

        try {
            return await promise;
        } catch (error) {
            state.allOrdersLoaded = false;
            if (!opts.silent) {
                setNotice("No se pudo cargar todo el historial. " + (error && error.message ? error.message : "Inténtalo de nuevo."), true);
            }
            throw error;
        } finally {
            if (state.allOrdersPromise === promise) state.allOrdersPromise = null;
        }
    }

    async function loadMore() {
        if (state.loading || !state.hasMore) return;

        setBusy(true);
        setNotice("");

        try {
            const more = await VXAUTH.rest("/rpc/promotor_pedidos", {
                method: "POST",
                body: { p_limit: 100, p_offset: state.orders.length }
            });
            const rows = Array.isArray(more) ? more : [];
            const known = new Set(state.orders.map(function (order) { return order.id; }));

            rows.forEach(function (order) {
                if (!known.has(order.id)) state.orders.push(order);
            });

            state.hasMore = rows.length >= 100;
            if (!state.hasMore) state.allOrdersLoaded = true;
            renderNotifications();
            renderHistory();
            renderOrders();
            renderReport();
            renderEvolution();
            renderSparklines();
            renderBubbles();
            renderStatus();
        } catch (error) {
            setNotice("No se pudieron cargar más pedidos. " + (error && error.message ? error.message : "Inténtalo de nuevo."), true);
        } finally {
            setBusy(false);
        }
    }

    function bindEvents() {
        if (refs.gsLogout) {
            refs.gsLogout.addEventListener("click", async function () {
                refs.gsLogout.disabled = true;
                const label = refs.gsLogout.querySelector(".gs-side-label");
                if (label) {
                    label.textContent = "Saliendo…";
                } else {
                    refs.gsLogout.textContent = "Saliendo…";
                }
                try {
                    await VXAUTH.signOut();
                } catch (error) {}
                window.location.href = "login.html?next=gestor.html";
            });
        }

        if (refs.gsProductChanges) {
            refs.gsProductChanges.addEventListener("click", function (event) {
                const button = event.target.closest("[data-change-read]");
                if (!button) return;
                button.disabled = true;
                markProductChangeRead(button.getAttribute("data-change-read"));
            });
        }

        if (refs.gsNotificationsReadAll) {
            refs.gsNotificationsReadAll.addEventListener("click", function () {
                refs.gsNotificationsReadAll.disabled = true;
                markAllProductChangesRead().finally(function () {
                    if (refs.gsNotificationsReadAll) refs.gsNotificationsReadAll.disabled = false;
                });
            });
        }

        if (refs.gsBellButton) {
            refs.gsBellButton.addEventListener("click", toggleNotifDrawer);
        }

        if (refs.gsNotifClose) {
            refs.gsNotifClose.addEventListener("click", closeNotifDrawer);
        }

        if (refs.gsNotifScrim) {
            refs.gsNotifScrim.addEventListener("click", closeNotifDrawer);
        }

        if (refs.gsNotifDrawerChanges) {
            refs.gsNotifDrawerChanges.addEventListener("click", function (event) {
                const button = event.target.closest("[data-change-dismiss]");
                if (!button) return;
                button.disabled = true;
                dismissProductChange(button.getAttribute("data-change-dismiss"));
            });
        }

        if (refs.gsNotifDrawerOffers) {
            refs.gsNotifDrawerOffers.addEventListener("click", function (event) {
                const button = event.target.closest("[data-offer-dismiss]");
                if (!button) return;
                button.disabled = true;
                dismissOffer(button.getAttribute("data-offer-dismiss"));
            });
        }

        if (refs.gsNotifClearAll) {
            refs.gsNotifClearAll.addEventListener("click", function () {
                refs.gsNotifClearAll.disabled = true;
                dismissAllProductChanges().finally(function () {
                    if (refs.gsNotifClearAll) refs.gsNotifClearAll.disabled = false;
                });
            });
        }

        if (refs.gsMenuToggle) {
            refs.gsMenuToggle.addEventListener("click", function () {
                if (refs.gsApp && refs.gsApp.classList.contains("is-nav-open")) {
                    closeNav();
                } else {
                    openNav();
                }
            });
        }

        if (refs.gsSidebarToggle) {
            refs.gsSidebarToggle.addEventListener("click", function () {
                if (!refs.gsApp) return;
                setSidebarCollapsed(!refs.gsApp.classList.contains("is-sidebar-collapsed"));
            });
        }

        if (refs.gsScrim) {
            refs.gsScrim.addEventListener("click", closeNav);
        }

        document.querySelectorAll(".gs-topbar-actions a[href^='#gs']").forEach(function (link) {
            if (link === refs.gsCartButton) return;
            link.addEventListener("click", function (event) {
                const target = document.querySelector(link.getAttribute("href"));
                if (!target) return;
                event.preventDefault();
                setPanelView("dashboard");
                setActiveNavForView("dashboard");
                window.requestAnimationFrame(function () {
                    target.scrollIntoView({ behavior: "smooth", block: "start" });
                });
            });
        });

        if (refs.gsCartButton) {
            refs.gsCartButton.addEventListener("click", function (event) {
                event.preventDefault();
                navigatePanel("cart");
            });
        }

        if (refs.gsSidebar) {
            refs.gsSidebar.addEventListener("click", function (event) {
                const navLink = event.target.closest("[data-gs-nav]");
                const anchor = event.target.closest("a");

                if (navLink) {
                    event.preventDefault();
                    const section = navLink.getAttribute("data-gs-nav");
                    if (section === "catalogo") {
                        navigatePanel("catalog");
                    } else if (section === "carrito") {
                        navigatePanel("cart");
                    } else if (section === "inicio") {
                        navigatePanel("dashboard");
                    } else {
                        setPanelView("dashboard");
                        setActiveNav(navLink);
                        const target = document.querySelector(navLink.getAttribute("href"));
                        if (target) {
                            window.requestAnimationFrame(function () {
                                target.scrollIntoView({ behavior: "smooth", block: "start" });
                            });
                        }
                    }
                }

                if (anchor && isMobileNav()) closeNav();
            });
        }

        window.addEventListener("popstate", syncPanelFromLocation);

        document.addEventListener("keydown", function (event) {
            if (event.key === "Escape") {
                closeNav();
                closeNotifDrawer();
                hideSearchResults();
            }
        });

        if (window.matchMedia) {
            const mobile = window.matchMedia("(max-width: 1024px)");
            const handleViewportChange = function (event) {
                if (event.matches) {
                    setSidebarCollapsed(false);
                } else {
                    closeNav();
                }
            };
            if (mobile.addEventListener) {
                mobile.addEventListener("change", handleViewportChange);
            } else if (mobile.addListener) {
                mobile.addListener(handleViewportChange);
            }
        }

        if (refs.gsRetry) {
            refs.gsRetry.addEventListener("click", function () {
                load();
            });
        }

        if (refs.gsMore) {
            refs.gsMore.addEventListener("click", function () {
                loadMore();
            });
        }

        if (refs.gsSearch) {
            refs.gsSearch.addEventListener("input", function (event) {
                const value = event.target.value;
                if (state.panelView === "dashboard") {
                    state.queryInput = value;
                    state.query = normalize(value.trim());
                    renderOrders();
                }

                window.clearTimeout(state.searchTimer);
                hideSearchResults();
                state.searchTimer = window.setTimeout(runSearch, 180);
            });

            refs.gsSearch.addEventListener("focus", function () {
                if (refs.gsSearch.value.trim()) runSearch();
            });
        }

        if (refs.gsSearchResults) {
            refs.gsSearchResults.addEventListener("click", function (event) {
                const orderButton = event.target.closest("[data-search-order]");
                if (orderButton) {
                    openOrderFromSearch(orderButton.getAttribute("data-search-order"));
                    return;
                }
                const productButton = event.target.closest("[data-search-product]");
                if (productButton) {
                    openProductFromSearch(productButton.getAttribute("data-search-product"));
                }
            });
        }

        document.addEventListener("click", function (event) {
            if (!refs.gsSearchResults || refs.gsSearchResults.hidden) return;
            const wrap = refs.gsSearch ? refs.gsSearch.closest(".gs-search") : null;
            if (wrap && wrap.contains(event.target)) return;
            if (refs.gsSearchResults.contains(event.target)) return;
            hideSearchResults();
        });

        if (refs.gsStatusFilter) {
            refs.gsStatusFilter.addEventListener("change", function (event) {
                state.status = event.target.value;
                renderOrders();
            });
        }

        if (refs.gsSort) {
            refs.gsSort.addEventListener("change", function (event) {
                state.sort = event.target.value;
                renderOrders();
            });
        }

        if (refs.gsPeriod) {
            refs.gsPeriod.addEventListener("change", function (event) {
                state.period = event.target.value;
                renderOrders();
            });
        }

        if (refs.gsReportPeriod) {
            refs.gsReportPeriod.addEventListener("change", function (event) {
                state.reportPeriod = event.target.value;
                renderReport();
                renderEvolution();
                renderSparklines();
            });
        }

        if (refs.gsCategoryPeriod) {
            refs.gsCategoryPeriod.addEventListener("change", function (event) {
                state.categoryPeriod = event.target.value;
                renderBubbles();
            });
        }

        if (refs.gsOrdersList) {
            refs.gsOrdersList.addEventListener("click", function (event) {
                const share = event.target.closest("[data-share-order]");
                if (share) {
                    const order = findOrderById(share.getAttribute("data-share-order"));
                    if (order) openReceipt(order);
                    return;
                }

                const guaranteeButton = event.target.closest("[data-guarantee-qr]");
                if (guaranteeButton) {
                    const order = findOrderById(guaranteeButton.getAttribute("data-guarantee-qr"));
                    if (order) openGuaranteeDialog(order);
                    return;
                }

                const commissionReceipt = event.target.closest("[data-commission-receipt]");
                if (commissionReceipt) {
                    const order = findOrderById(commissionReceipt.getAttribute("data-commission-receipt"));
                    if (order) downloadCommissionReceipt(order);
                    return;
                }

                const operator = event.target.closest("[data-operator-order]");
                if (operator) {
                    const order = findOrderById(operator.getAttribute("data-operator-order"));
                    if (order) openOperatorDialog(order);
                    return;
                }

                const clear = event.target.closest("[data-clear-filters]");
                if (clear) {
                    state.query = "";
                    state.queryInput = "";
                    state.status = "";
                    state.period = "30";
                    state.sort = "recent";
                    if (refs.gsSearch) refs.gsSearch.value = "";
                    if (refs.gsStatusFilter) refs.gsStatusFilter.value = "";
                    if (refs.gsPeriod) refs.gsPeriod.value = "30";
                    if (refs.gsSort) refs.gsSort.value = "recent";
                    renderOrders();
                    if (refs.gsSearch) refs.gsSearch.focus();
                    return;
                }

                const toggle = event.target.closest("[data-order-toggle]");
                if (!toggle) return;
                const body = document.getElementById(toggle.getAttribute("aria-controls"));
                if (!body) return;
                const expanded = toggle.getAttribute("aria-expanded") === "true";
                const nextExpanded = !expanded;
                const row = toggle.closest("tr");
                toggle.setAttribute("aria-expanded", nextExpanded ? "true" : "false");
                body.hidden = !nextExpanded;
                if (row) row.classList.toggle("is-expanded", nextExpanded);
                if (nextExpanded) loadOrderDetail(row, body);
            });
        }

        if (refs.gsCommissionHistory) {
            refs.gsCommissionHistory.addEventListener("click", function (event) {
                const button = event.target.closest("[data-commission-receipt]");
                if (!button) return;
                const order = findOrderById(button.getAttribute("data-commission-receipt"));
                if (order) downloadCommissionReceipt(order);
            });
        }

        if (refs.gsCatalogCategories) {
            refs.gsCatalogCategories.addEventListener("click", function (event) {
                const button = event.target.closest("[data-catalog-category]");
                if (!button) return;
                state.catalogCategory = button.getAttribute("data-catalog-category") || "";
                renderCatalogCategories();
                renderCatalogProducts();
            });
        }

        if (refs.gsCatalogSort) {
            refs.gsCatalogSort.addEventListener("change", function (event) {
                state.catalogSort = event.target.value;
                renderCatalogProducts();
            });
        }

        if (refs.gsCatalogPdfScope) {
            refs.gsCatalogPdfScope.addEventListener("change", function (event) {
                state.catalogPdfScope = event.target.value || "";
            });
        }

        if (refs.gsCatalogReset) {
            refs.gsCatalogReset.addEventListener("click", function () {
                state.catalogCategory = "";
                state.catalogQuery = "";
                state.catalogQueryInput = "";
                state.catalogSort = "featured";
                state.catalogPdfScope = "";
                if (refs.gsCatalogSort) refs.gsCatalogSort.value = "featured";
                if (refs.gsCatalogPdfScope) refs.gsCatalogPdfScope.value = "";
                renderCatalogCategories();
                renderCatalogProducts();
            });
        }

        if (refs.gsCatalogGrid) {
            refs.gsCatalogGrid.addEventListener("click", function (event) {
                const add = event.target.closest("[data-a='add1']");
                if (add) {
                    event.preventDefault();
                    event.stopPropagation();
                    addToCart(add.getAttribute("data-id"), 1);
                    return;
                }

                const buy = event.target.closest("[data-a='buy1']");
                if (buy) {
                    event.preventDefault();
                    event.stopPropagation();
                    directBuyProduct(buy.getAttribute("data-id"));
                    return;
                }

                const link = event.target.closest('a[href*="producto.html?id="]');
                if (!link) return;
                event.preventDefault();
                try {
                    const url = new URL(link.href, window.location.href);
                    openProductDialog(url.searchParams.get("id"));
                } catch (error) {}
            });
        }

        if (refs.gsProductClose) {
            refs.gsProductClose.addEventListener("click", closeProductDialog);
        }

        if (refs.gsProductMedia) {
            refs.gsProductMedia.addEventListener("click", function (event) {
                const trigger = event.target.closest("[data-product-zoom]");
                if (!trigger) return;
                const img = trigger.querySelector("img");
                if (!img) return;
                openProductZoom(img.currentSrc || img.src, img.alt);
            });
        }

        if (refs.gsProductZoomClose) {
            refs.gsProductZoomClose.addEventListener("click", function () {
                closeProductZoom();
            });
        }

        if (refs.gsProductZoom) {
            refs.gsProductZoom.addEventListener("click", function (event) {
                if (event.target === refs.gsProductZoom) closeProductZoom();
            });

            refs.gsProductZoom.addEventListener("cancel", function (event) {
                event.preventDefault();
                closeProductZoom();
            });

            refs.gsProductZoom.addEventListener("close", function () {
                refs.gsProductZoom.classList.remove("is-open");
            });
        }

        if (refs.gsProductAdd) {
            refs.gsProductAdd.addEventListener("click", function () {
                const productId = refs.gsProductAdd.getAttribute("data-product-id");
                const product = findCatalogProduct(productId);
                if (!productId || !product) return;
                if (!validateProductPriceInput()) {
                    if (refs.gsProductSalePrice) refs.gsProductSalePrice.focus({ preventScroll: true });
                    return;
                }
                const flexible = productMode(product) === "sin_comision";
                const price = flexible && refs.gsProductSalePrice
                    ? Number(refs.gsProductSalePrice.value)
                    : productBasePrice(product);
                if (addToCart(productId, 1, price)) closeProductDialog();
            });
        }

        if (refs.gsProductBuy) {
            refs.gsProductBuy.addEventListener("click", function () {
                const productId = refs.gsProductBuy.getAttribute("data-product-id") || state.catalogProductId;
                const product = findCatalogProduct(productId);
                if (!productId || !product) return;
                if (!validateProductPriceInput()) {
                    if (refs.gsProductSalePrice) refs.gsProductSalePrice.focus({ preventScroll: true });
                    return;
                }
                const flexible = productMode(product) === "sin_comision";
                const price = flexible && refs.gsProductSalePrice
                    ? Number(refs.gsProductSalePrice.value)
                    : productBasePrice(product);
                closeProductDialog();
                startDirectCheckout(productId, price, 1);
            });
        }

        if (refs.gsProductCart) {
            refs.gsProductCart.addEventListener("click", function () {
                closeProductDialog();
                navigatePanel("cart");
            });
        }

        if (refs.gsProductDialog) {
            refs.gsProductDialog.addEventListener("click", function (event) {
                if (event.target === refs.gsProductDialog) closeProductDialog();
            });

            if (refs.gsProductSuggestions) {
                refs.gsProductSuggestions.addEventListener("click", function (event) {
                    const btn = event.target.closest("[data-suggest-product]");
                    if (btn) {
                        event.preventDefault();
                        openProductDialog(btn.getAttribute("data-suggest-product"));
                    }
                });
            }
            refs.gsProductDialog.addEventListener("close", function () {
                state.catalogProductId = "";
            });
        }

        if (refs.gsProductSalePrice) {
            refs.gsProductSalePrice.addEventListener("input", function () {
                validateProductPriceInput();
                updateManagerPriceStatusFromInput();
            });
            refs.gsProductSalePrice.addEventListener("keydown", function (event) {
                if (event.key === "Enter") {
                    event.preventDefault();
                    if (refs.gsProductAdd) refs.gsProductAdd.click();
                }
            });
        }

        if (refs.gsProductPriceSave) {
            refs.gsProductPriceSave.addEventListener("click", async function () {
                if (!validateProductPriceInput()) {
                    if (refs.gsProductSalePrice) refs.gsProductSalePrice.focus({ preventScroll: true });
                    return;
                }
                const product = findCatalogProduct(state.catalogProductId);
                if (!product || !refs.gsProductSalePrice) return;
                const saved = await saveManagerPrice(product.id, refs.gsProductSalePrice.value);
                if (saved) setNotice("Precio guardado para " + (product.nombre || "el producto") + ".");
            });
        }

        if (refs.gsProductPriceBase) {
            refs.gsProductPriceBase.addEventListener("click", async function () {
                const product = findCatalogProduct(state.catalogProductId);
                if (!product || !refs.gsProductSalePrice) return;
                const base = productBasePrice(product);
                refs.gsProductSalePrice.value = base.toFixed(2);
                validateProductPriceInput();
                const saved = await saveManagerPrice(product.id, base);
                if (saved) setNotice("Precio base guardado para " + (product.nombre || "el producto") + ".");
            });
        }

        if (refs.gsDownloadReport) {
            refs.gsDownloadReport.addEventListener("click", downloadReport);
        }

        if (refs.gsCatalogShare) {
            refs.gsCatalogShare.addEventListener("click", shareCatalog);
        }

        if (refs.gsProductShare) {
            refs.gsProductShare.addEventListener("click", shareProductImage);
        }

        if (refs.gsOrderSuccessShare) {
            refs.gsOrderSuccessShare.addEventListener("click", function () {
                if (state.lastOrder) openReceipt(state.lastOrder);
                else setNotice("No se encontró el pedido recién creado.", true);
            });
        }

        if (refs.gsReceiptClose) {
            refs.gsReceiptClose.addEventListener("click", closeReceiptDialog);
        }

        [refs.gsReceiptAddress, refs.gsReceiptPhone].forEach(function (input) {
            if (!input) return;
            input.addEventListener("change", renderReceiptPreview);
        });

        if (refs.gsReceiptShare) refs.gsReceiptShare.addEventListener("click", shareReceipt);
        if (refs.gsReceiptDownload) refs.gsReceiptDownload.addEventListener("click", downloadReceipt);
        if (refs.gsReceiptWhatsapp) refs.gsReceiptWhatsapp.addEventListener("click", whatsappReceipt);

        if (refs.gsReceiptDialog) {
            refs.gsReceiptDialog.addEventListener("click", function (event) {
                if (event.target === refs.gsReceiptDialog) closeReceiptDialog();
            });
        }

        if (refs.gsOperatorClose) {
            refs.gsOperatorClose.addEventListener("click", closeOperatorDialog);
        }

        if (refs.gsOperatorDialog) {
            refs.gsOperatorDialog.addEventListener("click", function (event) {
                if (event.target === refs.gsOperatorDialog) closeOperatorDialog();
            });
        }

        [refs.gsManagerName, refs.gsManagerPhone].forEach(function (input) {
            if (!input) return;
            input.addEventListener("input", renderCheckoutReview);
        });

        if (refs.gsCartView) {
            refs.gsCartView.addEventListener("click", function (event) {
                const minus = event.target.closest("[data-cart-minus]");
                const plus = event.target.closest("[data-cart-plus]");
                const remove = event.target.closest("[data-cart-remove]");
                const solo = event.target.closest("[data-cart-solo]");
                if (minus) {
                    changeCartQty(minus.getAttribute("data-cart-minus"), -1);
                    return;
                }
                if (plus) {
                    changeCartQty(plus.getAttribute("data-cart-plus"), 1);
                    return;
                }
                if (remove) {
                    const productId = remove.getAttribute("data-cart-remove");
                    const api = catalogApi();
                    if (api && typeof api.gcRemove === "function") api.gcRemove(productId);
                    state.deselectedIds = state.deselectedIds.filter(function (id) {
                        return String(id) !== String(productId);
                    });
                    renderCart();
                    return;
                }
                if (solo) {
                    const productId = solo.getAttribute("data-cart-solo");
                    const input = refs.gsCartItems
                        ? refs.gsCartItems.querySelector('[data-cart-price="' + productId + '"]')
                        : null;
                    if (input && !validateCartPriceInput(input)) {
                        input.focus({ preventScroll: true });
                        return;
                    }
                    startDirectFromCart(productId);
                }
            });

            refs.gsCartView.addEventListener("change", function (event) {
                const select = event.target.closest("[data-cart-select]");
                if (select) {
                    const productId = String(select.getAttribute("data-cart-select"));
                    const deselected = new Set(state.deselectedIds.map(String));
                    if (select.checked) {
                        deselected.delete(productId);
                    } else {
                        deselected.add(productId);
                    }
                    state.deselectedIds = Array.from(deselected);
                    renderCart();
                    return;
                }

                const input = event.target.closest("[data-cart-price]");
                if (!input) return;
                setCartPrice(input.getAttribute("data-cart-price"), input.value);
            });

            refs.gsCartView.addEventListener("input", function (event) {
                const input = event.target.closest("[data-cart-price]");
                if (!input) return;
                validateCartPriceInput(input);
                refreshCartContinue();
            });
        }

        if (refs.gsCartSelectAll) {
            refs.gsCartSelectAll.addEventListener("change", function () {
                state.deselectedIds = refs.gsCartSelectAll.checked
                    ? []
                    : cartLines().map(function (line) { return String(line.product.id); });
                renderCart();
            });
        }

        if (refs.gsCartContinue) {
            refs.gsCartContinue.addEventListener("click", function () {
                const invalidInput = refs.gsCartItems
                    ? Array.from(refs.gsCartItems.querySelectorAll("[data-cart-price]")).find(function (input) {
                        return !validateCartPriceInput(input);
                    })
                    : null;
                if (invalidInput) {
                    invalidInput.focus({ preventScroll: true });
                    refreshCartContinue();
                    return;
                }
                state.directItem = null;
                openCheckout();
            });
        }

        if (refs.gsCartBrowse) {
            refs.gsCartBrowse.addEventListener("click", function () {
                navigatePanel("catalog");
            });
        }

        if (refs.gsCartClear) {
            refs.gsCartClear.addEventListener("click", function () {
                if (!refs.gsCartClear.classList.contains("is-confirming")) {
                    refs.gsCartClear.classList.add("is-confirming");
                    refs.gsCartClear.textContent = "¿Confirmar vaciado?";
                    window.clearTimeout(cartClearTimer);
                    cartClearTimer = window.setTimeout(resetCartClear, 4000);
                    return;
                }
                const api = catalogApi();
                if (api && typeof api.gcClear === "function") api.gcClear();
                resetCartClear();
                renderCart();
                setNotice("Carrito vacío.");
            });
        }

        if (refs.gsCheckoutBackToCart) {
            refs.gsCheckoutBackToCart.addEventListener("click", function () {
                state.directItem = null;
                navigatePanel("cart");
            });
        }

        if (refs.gsCheckoutNext) {
            refs.gsCheckoutNext.addEventListener("click", nextCheckoutStep);
        }

        if (refs.gsCheckoutPrev) {
            refs.gsCheckoutPrev.addEventListener("click", previousCheckoutStep);
        }

        if (refs.gsCheckoutForm) {
            refs.gsCheckoutForm.addEventListener("submit", function (event) {
                event.preventDefault();
                submitOrder();
            });
        }

        if (refs.gsOrderSuccessView) {
            refs.gsOrderSuccessView.addEventListener("click", function () {
                state.directItem = null;
                resetCheckout();
                navigatePanel("dashboard");
                load().then(function () {
                    const orders = document.getElementById("gsOrdersSection");
                    if (orders) orders.scrollIntoView({ behavior: "smooth", block: "start" });
                });
            });
        }

        if (refs.gsOrderSuccessCatalog) {
            refs.gsOrderSuccessCatalog.addEventListener("click", function () {
                const remaining = cartLines().length;
                state.directItem = null;
                resetCheckout();
                navigatePanel(remaining ? "cart" : "catalog");
            });
        }
    }

    function cacheElements() {
        [
            "gsGuest", "gsDenied", "gsLoading", "gsError", "gsDashboard", "gsDashboardView",
            "gsTitle", "gsNotice", "gsGreeting", "gsTopAvatar",
            "gsSales", "gsSalesSpark", "gsOrdersCount", "gsOrdersSpark", "gsClientsCount", "gsCommissionAvailable",
            "gsCommissionPaid", "gsCommissionPending", "gsCommissionReady", "gsCommissionDone",
            "gsProfileInitial", "gsProfileName", "gsProfileEmail", "gsProfileRole",
            "gsProfileCommission", "gsProfileState", "gsProfileSince", "gsActivity",
            "gsDeleteDataOpen", "gsDeleteDataDialog", "gsDeleteDataClose", "gsDeleteDataStatus",
            "gsDeleteDataConfirm", "gsDeleteDataCancel",
            "gsNotifications", "gsNotificationsCount", "gsNotificationsReadAll", "gsProductChanges", "gsCommissionHistory",
            "gsOrdersList", "gsClientsList", "gsSearch", "gsSearchLabel", "gsSearchResults", "gsStatusFilter", "gsMoreWrap", "gsMore",
            "gsLogout", "gsRetry", "gsErrorText", "gsApp", "gsSidebar", "gsSidebarToggle",
            "gsMenuToggle", "gsScrim", "gsDashboardScroll", "gsBellBadge", "gsSort", "gsPeriod",
            "gsBellButton", "gsNotifScrim", "gsNotifDrawer", "gsNotifClose", "gsNotifDrawerCount",
            "gsNotifClearAll", "gsNotifDrawerChanges", "gsNotifDrawerOffers", "gsNotifDrawerEvents",
            "gsReportPeriod", "gsReportTotal", "gsReportAverage", "gsReportCommission", "gsDownloadReport",
            "gsChart", "gsEvolutionChart", "gsEvolutionPeriod", "gsCategoryPeriod", "gsBubbleStage",
            "gsGauge", "gsGaugeProgress", "gsGaugeValue", "gsGaugeLabel",
            "gsGaugeBadge", "gsGaugeNote", "gsStatusTrack", "gsStatusBadge",
            "gsCatalogView", "gsCatalogCategories", "gsCatalogGrid", "gsCatalogEmpty",
            "gsCatalogCount", "gsCatalogSort", "gsCatalogPdfScope", "gsCatalogReset", "gsCatalogShare", "gsProductDialog",
            "gsProductClose", "gsProductMedia", "gsProductZoom", "gsProductZoomImg", "gsProductZoomClose", "gsProductSuggestions", "gsProductCategory", "gsProductTitle",
            "gsProductDescription", "gsProductPrice", "gsProductStock", "gsProductAdd",
            "gsProductCart", "gsProductBuy", "gsProductShare", "gsProductCommission", "gsProductModeNote", "gsProductSaleWrap",
            "gsProductSalePrice", "gsProductMaxNote", "gsProductLimitWarning", "gsProductFeatures",
            "gsProductPriceSave", "gsProductPriceBase", "gsProductPriceStatus",
            "gsCartButton", "gsCartCount", "gsSideCartCount", "gsCartView", "gsCartItems",
            "gsCartEmpty", "gsCartBrowse", "gsCartContinue", "gsCartClear", "gsCartUnits",
            "gsCartSelectAll", "gsCartTotal", "gsCartCommission", "gsCartMarkup", "gsCartGain", "gsCartHint",
            "gsCartError", "gsCheckoutView", "gsCheckoutTitle", "gsCheckoutBackToCart", "gsCheckoutForm",
            "gsClientName", "gsClientPhone", "gsClientEmail", "gsDeliveryAddress",
            "gsDeliveryMunicipality", "gsOrderNotes", "gsManagerName", "gsManagerPhone",
            "gsCheckoutReview", "gsCheckoutError", "gsCheckoutPrev", "gsCheckoutNext",
            "gsCheckoutSubmit", "gsCheckoutItems", "gsCheckoutUnits", "gsCheckoutTotal",
            "gsCheckoutCommission", "gsCheckoutMarkup", "gsCheckoutGain", "gsOrderSuccess",
            "gsOrderSuccessCode", "gsOrderSuccessTotal", "gsOrderSuccessGain",
            "gsOrderSuccessTracking", "gsOrderSuccessView", "gsOrderSuccessShare", "gsOrderSuccessCatalog",
            "gsReceiptDialog", "gsReceiptClose", "gsReceiptAddress", "gsReceiptPhone",
            "gsReceiptPreview", "gsReceiptError", "gsReceiptShare", "gsReceiptDownload", "gsReceiptWhatsapp",
            "gsOperatorDialog", "gsOperatorClose", "gsOperatorOrder", "gsOperatorList"
        ].forEach(function (key) {
            refs[key] = id(key);
        });

        refs.gsApp = refs.gsApp || refs.gsDashboard;
    }

    async function init() {
        cacheElements();
        if (window.VX && typeof window.VX.gcBadge === "function") window.VX.gcBadge();

        if (!window.VXAUTH) {
            refs.gsErrorText.textContent = "No se pudo cargar el sistema de cuentas.";
            setView("gsError");
            return;
        }

        bindEvents();
        bindDeletionEvents();

        let session = null;
        try {
            session = await VXAUTH.getSession();
        } catch (error) {
            refs.gsErrorText.textContent = "No se pudo comprobar tu sesión. Inténtalo de nuevo.";
            setView("gsError");
            return;
        }

        if (!session) {
            setView("gsGuest");
            return;
        }

        state.session = session;
        loadDismissedChanges();
        const role = session.user && session.user.role;

        if (role === "admin") {
            window.location.replace("admin.html");
            return;
        }

        if (role !== "gestor" && role !== "promotor") {
            setView("gsDenied");
            return;
        }

        document.body.dataset.role = role;
        setPanelView("dashboard");
        setView("gsLoading");
        await load();
        loadDeletionState();
        loadProductChanges();
        loadOffers();
        ensureCatalog().catch(function () {});
        syncPanelFromLocation();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
