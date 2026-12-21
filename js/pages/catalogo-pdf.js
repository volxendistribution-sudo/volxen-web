(function () {
    "use strict";

    var generatorPromise = null;

    function cleanText(value) {
        return String(value == null ? "" : value).trim();
    }

    function phoneDigits(value) {
        return String(value == null ? "" : value).replace(/\D/g, "");
    }

    function cubaPrefix(config) {
        return String((config && config.PREFIJO_CUBA) || "53").replace(/\D/g, "") || "53";
    }

    function fullPhone(value, config) {
        var digits = phoneDigits(value);
        if (!digits) return "";
        var prefix = cubaPrefix(config);
        if (digits.indexOf(prefix) === 0 && digits.length > prefix.length + 7) return digits;
        if (digits.length === 8) return prefix + digits;
        return digits;
    }

    function normalizeContacts(raw, config) {
        var list = Array.isArray(raw) ? raw : [];
        if (!list.length && config) {
            list = Array.isArray(config.OPERADORAS_PRINCIPALES) ? config.OPERADORAS_PRINCIPALES : [];
            if (!list.length && config.WHATSAPP) list = [{ nombre: "Atención VOLXEN", whatsapp: config.WHATSAPP }];
        }
        var contacts = [];
        list.forEach(function (item) {
            if (!item || item.activa === false) return;
            var rawPhone = item.whatsapp != null ? item.whatsapp : (item.telefono != null ? item.telefono : item.phone);
            var phone = fullPhone(rawPhone, config);
            if (!phone) return;
            contacts.push({
                name: cleanText(item.nombre || item.name) || "Atención VOLXEN",
                phone: phone
            });
        });
        return contacts;
    }

    function normalizeOffers(offers) {
        var map = {};
        if (Array.isArray(offers)) {
            offers.forEach(function (offer) {
                if (!offer || offer.activa === false) return;
                var id = offer.producto_id != null ? String(offer.producto_id) : (offer.id != null ? String(offer.id) : "");
                var price = Number(offer.precio_oferta_usd != null ? offer.precio_oferta_usd : offer.precio);
                if (id && Number.isFinite(price) && price > 0) map[id] = price;
            });
        } else if (offers && typeof offers === "object") {
            Object.keys(offers).forEach(function (id) {
                var price = Number(offers[id]);
                if (Number.isFinite(price) && price > 0) map[String(id)] = price;
            });
        }
        return map;
    }

    function productImages(product) {
        if (!product) return [];
        if (Array.isArray(product.imagenes) && product.imagenes.length) return product.imagenes;
        if (product.imagen_principal) return [product.imagen_principal];
        return [];
    }

    function buildPayload(data) {
        var source = data || {};
        var config = source.config || window.VOLXEN_CONFIG || {};
        var categories = Array.isArray(source.categories) ? source.categories : [];
        var categoryNames = {};
        categories.forEach(function (category) {
            if (!category || category.id == null) return;
            categoryNames[String(category.id)] = cleanText(category.nombre || category.name) || "Categoría";
        });

        var offers = normalizeOffers(source.offers);
        var contacts = normalizeContacts(source.contacts, config);
        var publishedOnly = source.publishedOnly !== false;
        var includeOffers = source.includeOffers !== false;
        var products = Array.isArray(source.products) ? source.products : [];
        var rows = [];

        products.forEach(function (product) {
            if (!product) return;
            if (publishedOnly && product.activo === false) return;
            if (source.skipOutOfStock && String(product.disponibilidad || "").toLowerCase() === "agotado") return;
            var name = cleanText(product.nombre || product.name);
            if (!name) return;
            var id = product.id != null ? String(product.id) : "";
            var categoryId = product.categoria_id != null ? String(product.categoria_id) : String(product.categoryId || "");
            var price = Number(product.precio_usd != null ? product.precio_usd : product.price);
            if (includeOffers && id && Object.prototype.hasOwnProperty.call(offers, id)) price = offers[id];
            var images = productImages(product);
            rows.push({
                name: name,
                category: categoryNames[categoryId] || cleanText(product.category || product.category_name),
                categoryId: categoryId,
                price: Number.isFinite(price) ? price : 0,
                image: (typeof product.image === "string" && product.image) ? product.image : (images[0] || ""),
                description: cleanText(product.descripcion || product.description),
                delivery: cleanText(product.transporte || product.delivery),
                features: Array.isArray(product.caracteristicas)
                    ? product.caracteristicas.slice()
                    : (Array.isArray(product.features) ? product.features.slice() : []),
                guarantee: cleanText(product.garantia || product.guarantee),
                availability: cleanText(product.disponibilidad || product.availability)
            });
        });

        var managerName = cleanText(source.managerName) || "VOLXEN COMERCIALIZADORA";
        var managerPhone = fullPhone(source.managerPhone, config) ||
            (contacts[0] && contacts[0].phone) ||
            fullPhone(config.WHATSAPP, config);

        return {
            products: rows,
            categories: categories,
            managerName: managerName,
            managerPhone: managerPhone,
            contacts: contacts,
            scopeLabel: cleanText(source.scopeLabel)
        };
    }

    function storePayload() {
        var VX = window.VX;
        if (!VX) return null;
        var config = window.VOLXEN_CONFIG || {};
        var products = typeof VX.getP === "function" ? VX.getP() : [];
        var categories = typeof VX.getCs === "function" ? VX.getCs() : [];
        var offers = typeof VX.getO === "function" ? VX.getO() : {};
        var operators = typeof VX.getOps === "function" ? VX.getOps() : [];
        var contacts = Array.isArray(operators)
            ? operators.filter(function (operator) { return operator && operator.activa !== false; }).map(function (operator) {
                return {
                    nombre: operator.nombre,
                    whatsapp: operator.whatsapp != null ? operator.whatsapp : operator.telefono
                };
            })
            : [];
        return buildPayload({
            products: products,
            categories: categories,
            offers: offers,
            contacts: contacts.length ? contacts : null,
            config: config,
            managerName: config.CATALOG_NAME || "VOLXEN COMERCIALIZADORA",
            managerPhone: config.WHATSAPP,
            publishedOnly: true,
            includeOffers: true
        });
    }

    function loadScript(src, ready) {
        return new Promise(function (resolve, reject) {
            if (typeof ready === "function" && ready()) {
                resolve();
                return;
            }
            var existing = typeof document.querySelector === "function" ? document.querySelector('script[src="' + src + '"]') : null;
            if (existing) {
                var done = function () {
                    if (typeof ready !== "function" || ready()) resolve();
                    else reject(new Error("No se pudo cargar " + src));
                };
                if (existing.dataset && existing.dataset.vxLoaded === "1") {
                    done();
                    return;
                }
                existing.addEventListener("load", done, { once: true });
                existing.addEventListener("error", function () { reject(new Error("No se pudo cargar " + src)); }, { once: true });
                return;
            }
            var script = document.createElement("script");
            script.src = src;
            script.onload = function () {
                script.dataset.vxLoaded = "1";
                if (typeof ready !== "function" || ready()) resolve();
                else reject(new Error("No se pudo cargar " + src));
            };
            script.onerror = function () { reject(new Error("No se pudo cargar " + src)); };
            (document.head || document.documentElement).appendChild(script);
        });
    }

    function ensureGenerator() {
        if (window.VXGESTOR_PDF && typeof window.VXGESTOR_PDF.downloadCatalog === "function") {
            return Promise.resolve(window.VXGESTOR_PDF);
        }
        if (generatorPromise) return generatorPromise;

        generatorPromise = loadScript("js/vendor/jspdf.umd.min.js", function () {
            return !!(window.jspdf && typeof window.jspdf.jsPDF === "function");
        }).then(function () {
            return loadScript("js/vendor/qrcode-generator.js", function () {
                return typeof window.QRCode === "function";
            }).then(function () {
                return loadScript("js/pages/garantia-qr.js", function () {
                    return !!(window.VXGarantia && typeof window.VXGarantia.qrDataUrl === "function");
                });
            }).catch(function () { return null; });
        }).then(function () {
            return loadScript("js/pages/gestor-pdf.js", function () {
                return !!(window.VXGESTOR_PDF && typeof window.VXGESTOR_PDF.downloadCatalog === "function");
            });
        }).then(function () {
            return window.VXGESTOR_PDF;
        }).catch(function (error) {
            generatorPromise = null;
            throw error;
        });

        return generatorPromise;
    }

    function setBusy(button, busy, label) {
        if (!button) return;
        if (busy) {
            if (!button.dataset.vxPdfLabel) button.dataset.vxPdfLabel = button.innerHTML;
            button.disabled = true;
            button.setAttribute("aria-busy", "true");
            button.textContent = label || "Generando PDF…";
            return;
        }
        if (button.dataset.vxPdfLabel) {
            button.innerHTML = button.dataset.vxPdfLabel;
            delete button.dataset.vxPdfLabel;
        }
        button.disabled = false;
        button.removeAttribute("aria-busy");
    }

    function defaultNotify(text, isError) {
        if (window.VX && typeof window.VX.toast === "function") {
            window.VX.toast(text, isError ? "error" : "info");
        }
    }

    function withTimeout(promise, milliseconds) {
        return new Promise(function (resolve, reject) {
            var timer = setTimeout(function () { reject(new Error("timeout")); }, milliseconds);
            Promise.resolve(promise).then(function (value) {
                clearTimeout(timer);
                resolve(value);
            }, function (error) {
                clearTimeout(timer);
                reject(error);
            });
        });
    }

    function downloadPayload(payload, options) {
        var opts = options || {};
        var notify = typeof opts.notify === "function" ? opts.notify : defaultNotify;
        var button = opts.button || null;
        if (!payload || !Array.isArray(payload.products) || !payload.products.length) {
            notify("No hay productos publicados para incluir en el PDF.", true);
            return Promise.resolve("");
        }
        setBusy(button, true, opts.busyLabel || "Generando PDF…");
        return ensureGenerator().then(function (generator) {
            return withTimeout(generator.downloadCatalog(payload), opts.timeoutMs || 60000);
        }).then(function (filename) {
            notify("Catálogo PDF descargado.", false);
            return filename;
        }).catch(function (error) {
            notify(
                error && error.message === "timeout"
                    ? "El PDF tardó demasiado en generarse. Inténtalo de nuevo."
                    : "No se pudo generar el PDF. Inténtalo de nuevo.",
                true
            );
            return "";
        }).then(function (result) {
            setBusy(button, false);
            return result;
        });
    }

    function downloadPublic(button, options) {
        var opts = Object.assign({}, options || {}, { button: button || (options && options.button) || null });
        return downloadPayload(storePayload(), opts);
    }

    function downloadAdmin(button, data, options) {
        var source = data || {};
        var payload = buildPayload({
            products: source.products,
            categories: source.categories,
            offers: source.offers,
            config: window.VOLXEN_CONFIG || {},
            contacts: source.contacts,
            managerName: source.managerName || "VOLXEN COMERCIALIZADORA",
            managerPhone: source.managerPhone,
            publishedOnly: source.publishedOnly !== false,
            includeOffers: source.includeOffers !== false
        });
        var opts = Object.assign({}, options || {}, { button: button || (options && options.button) || null });
        return downloadPayload(payload, opts);
    }

    window.VXCATALOGO_PDF = {
        ensureGenerator: ensureGenerator,
        buildPayload: buildPayload,
        storePayload: storePayload,
        downloadPayload: downloadPayload,
        downloadPublic: downloadPublic,
        downloadAdmin: downloadAdmin
    };
})();
