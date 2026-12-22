(function () {
    "use strict";

    var body = document.body;
    var sidebar = document.getElementById("admSidebar");
    var scrim = document.getElementById("admSidebarScrim");
    var menuBtn = document.getElementById("admMenuBtn");
    var closeBtn = document.getElementById("admSidebarClose");
    var nav = document.querySelector(".t");
    var view = document.getElementById("v");
    var dashboard = document.getElementById("admResumen");
    var searchInput = document.getElementById("admSearchInput");
    var searchEmpty = document.getElementById("admSearchEmpty");
    var bell = document.getElementById("admBell");
    var bellCount = document.getElementById("admBellCount");
    var avatar = document.getElementById("admAvatar");
    var accountMenu = document.getElementById("admAccountMenu");
    var userName = document.getElementById("admUserName");
    var greeting = document.getElementById("admGreeting");
    var userEmail = document.getElementById("admUserEmail");
    var userInitial = document.getElementById("admAvatarInitial");
    var dateEl = document.getElementById("admDate");
    var ad = document.getElementById("ad");
    var main = document.querySelector(".adm-main");
    var periodSelect = document.getElementById("admPeriod");
    var exportBtn = document.getElementById("admExport");
    var chartEl = document.getElementById("admChart");
    var chartSubtitle = document.getElementById("admChartSubtitle");
    var donutEl = document.getElementById("admDonut");
    var donutLegend = document.getElementById("admDonutLegend");
    var dashError = document.getElementById("admDashError");
    var dashErrorText = document.getElementById("admDashErrorText");
    var dashRetry = document.getElementById("admDashRetry");
    var salesValue = document.getElementById("admKpiSales");
    var salesCountValue = document.getElementById("admKpiSalesCount");
    var salesTrend = document.getElementById("admKpiSalesTrend");
    var ordersValue = document.getElementById("admKpiOrders");
    var ordersTrend = document.getElementById("admKpiOrdersTrend");
    var queriesValue = document.getElementById("admKpiQueries");
    var queriesTrend = document.getElementById("admKpiQueriesTrend");
    var currentKey = "home";
    var hiddenCards = [];
    var lastFocus = null;
    var dashOrders = [];
    var dashConsultas = [];
    var dashCategories = [];
    var dashProducts = [];
    var dashErrors = [];
    var dashLoaded = false;
    var dashLoading = false;
    var dashModel = null;
    var openingPanel = !!(ad && ad.style.display !== "none" && view && !view.hasChildNodes());

    function normalize(value) {
        return String(value || "")
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "");
    }

    function escapeHtml(value) {
        return String(value == null ? "" : value).replace(/[&<>"]/g, function (char) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[char];
        });
    }

    function setDate() {
        if (!dateEl) return;
        try {
            var text = new Intl.DateTimeFormat("es-ES", {
                weekday: "long",
                day: "numeric",
                month: "long"
            }).format(new Date());
            dateEl.textContent = text.charAt(0).toUpperCase() + text.slice(1);
        } catch (e) {
            dateEl.textContent = "Panel administrativo";
        }
    }

    function renderUser(user) {
        if (!user) return;
        var meta = user.metadata || user.user_metadata || {};
        var email = user.email || "";
        var name = [user.nombre, user.apellidos].filter(Boolean).join(" ").trim();
        if (!name) name = [meta.nombre, meta.apellidos].filter(Boolean).join(" ").trim();
        if (!name && email) name = email.split("@")[0];
        name = name || "Administrador";

        if (userName) userName.textContent = name;
        if (greeting) greeting.textContent = "Hola, " + (name.split(/\s+/)[0] || "administrador");
        if (userEmail) userEmail.textContent = email || "Sesión activa";
        if (userInitial) userInitial.textContent = name.charAt(0).toUpperCase();
        if (avatar) avatar.setAttribute("aria-label", "Sesión de " + name);
    }

    function closeAccountMenu(restoreFocus) {
        if (!accountMenu) return;
        var wasOpen = !accountMenu.hidden;
        accountMenu.hidden = true;
        if (avatar) {
            avatar.setAttribute("aria-expanded", "false");
            if (restoreFocus && wasOpen) avatar.focus();
        }
    }

    function openAccountMenu() {
        if (!accountMenu) return;
        accountMenu.hidden = false;
        if (avatar) avatar.setAttribute("aria-expanded", "true");
    }

    function focusableIn(root) {
        if (!root || typeof root.querySelectorAll !== "function") return [];
        var selector = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
        return Array.prototype.filter.call(root.querySelectorAll(selector), function (el) {
            if (!el || el.hidden || el.getAttribute("aria-hidden") === "true") return false;
            var hiddenParent = typeof el.closest === "function" ? el.closest("[hidden]") : null;
            return !hiddenParent;
        });
    }

    function trapSidebarFocus(event) {
        if (event.key !== "Tab" || !sidebar || !sidebar.classList.contains("is-open")) return;
        var items = focusableIn(sidebar);
        if (!items.length) {
            event.preventDefault();
            return;
        }
        var first = items[0];
        var last = items[items.length - 1];
        var active = document.activeElement;
        if (event.shiftKey) {
            if (active === first || !sidebar.contains(active)) {
                event.preventDefault();
                last.focus();
            }
        } else if (active === last || !sidebar.contains(active)) {
            event.preventDefault();
            first.focus();
        }
    }

    function openSidebar() {
        if (!sidebar || sidebar.classList.contains("is-open")) return;
        lastFocus = document.activeElement;
        sidebar.classList.add("is-open");
        sidebar.setAttribute("role", "dialog");
        sidebar.setAttribute("aria-modal", "true");
        if (scrim) scrim.hidden = false;
        if (menuBtn) menuBtn.setAttribute("aria-expanded", "true");
        body.classList.add("adm-nav-open");
        if (closeBtn) closeBtn.focus();
        if (main) {
            main.inert = true;
            main.setAttribute("aria-hidden", "true");
        }
    }

    function closeSidebar() {
        if (!sidebar) return;
        var wasOpen = sidebar.classList.contains("is-open");
        sidebar.classList.remove("is-open");
        sidebar.removeAttribute("role");
        sidebar.removeAttribute("aria-modal");
        if (scrim) scrim.hidden = true;
        if (menuBtn) menuBtn.setAttribute("aria-expanded", "false");
        body.classList.remove("adm-nav-open");
        if (main) {
            main.inert = false;
            main.removeAttribute("aria-hidden");
        }
        if (wasOpen && lastFocus && typeof lastFocus.focus === "function") {
            lastFocus.focus();
        }
    }

    function setActive(key) {
        currentKey = key || currentKey;
        if (!nav) return;
        Array.prototype.forEach.call(nav.querySelectorAll("button"), function (btn) {
            var btnKey = btn.id === "tq" ? "q" : btn.getAttribute("data-adm-tab");
            var active = btnKey === currentKey;
            btn.classList.toggle("is-active", active);
            if (active) {
                btn.setAttribute("aria-current", "page");
            } else {
                btn.removeAttribute("aria-current");
            }
        });
    }

    function restoreSearchCards() {
        hiddenCards.forEach(function (card) {
            if (card && card.isConnected) card.hidden = false;
        });
        hiddenCards = [];
    }

    function clearSearch() {
        if (searchInput && searchInput.value) searchInput.value = "";
        restoreSearchCards();
        if (searchEmpty) searchEmpty.hidden = true;
    }

    function applySearch() {
        if (!searchInput || !view) return;
        restoreSearchCards();
        if (dashboard && !dashboard.hidden) {
            if (searchEmpty) searchEmpty.hidden = true;
            return;
        }
        var query = normalize(searchInput.value.trim());
        if (!query) {
            if (searchEmpty) searchEmpty.hidden = true;
            return;
        }

        var cards = Array.prototype.filter.call(view.querySelectorAll(".r"), function (el) {
            return !el.querySelector(".r") && !el.hidden;
        });
        var matches = 0;

        cards.forEach(function (card) {
            if (normalize(card.textContent).indexOf(query) !== -1) {
                matches += 1;
            } else {
                card.hidden = true;
                hiddenCards.push(card);
            }
        });

        if (searchEmpty) searchEmpty.hidden = cards.length === 0 || matches > 0;
    }

    function syncBell() {
        if (!bellCount || !bell) return;
        var tq = document.getElementById("tq");
        var count = 0;
        if (tq) {
            var match = String(tq.textContent || "").match(/\((\d+)\)/);
            if (match) count = parseInt(match[1], 10) || 0;
        }
        if (count > 0) {
            bellCount.textContent = count > 99 ? "99+" : String(count);
            bellCount.hidden = false;
            bell.setAttribute("aria-label", "Consultas: " + count + " nuevas");
        } else {
            bellCount.hidden = true;
            bell.setAttribute("aria-label", "Consultas");
        }
    }

    function parseDate(value) {
        var date = new Date(value);
        return isNaN(date.getTime()) ? null : date;
    }

    function startOfDay(date) {
        var copy = new Date(date.getTime());
        copy.setHours(0, 0, 0, 0);
        return copy;
    }

    function addDays(date, amount) {
        var copy = new Date(date.getTime());
        copy.setDate(copy.getDate() + amount);
        return copy;
    }

    function dayNumber(date) {
        return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
    }

    function isCanceledOrder(order) {
        return !!order && (order.cancelado_por_cliente === true || normalize(order.estado).trim() === "cancelado");
    }

    function formatNumber(value) {
        var amount = Number(value) || 0;
        try {
            return new Intl.NumberFormat("es-ES").format(amount);
        } catch (e) {
            return String(amount);
        }
    }

    function formatMoney(value) {
        var amount = Number(value);
        if (!Number.isFinite(amount)) amount = 0;
        var decimals = Math.abs(amount % 1) > 0.004 ? 2 : 0;
        try {
            return "$" + new Intl.NumberFormat("es-ES", {
                minimumFractionDigits: decimals,
                maximumFractionDigits: decimals
            }).format(amount);
        } catch (e) {
            return "$" + (decimals ? amount.toFixed(2) : String(Math.round(amount)));
        }
    }

    function formatCompactMoney(value) {
        var amount = Number(value) || 0;
        if (amount >= 1000000) return "$" + (amount / 1000000).toFixed(1).replace(".", ",") + " M";
        if (amount >= 1000) return "$" + (amount / 1000).toFixed(amount >= 10000 ? 0 : 1).replace(".", ",") + " mil";
        return "$" + Math.round(amount);
    }

    function formatPercent(value) {
        return Math.abs(Number(value) || 0).toFixed(1).replace(".", ",") + " %";
    }

    function formatSalesCount(value) {
        var amount = Number(value) || 0;
        return amount === 1 ? "1 venta" : formatNumber(amount) + " ventas";
    }

    function formatShortDay(date) {
        return String(date.getDate()).padStart(2, "0") + "/" + String(date.getMonth() + 1).padStart(2, "0");
    }

    function formatIsoDay(date) {
        return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
    }

    function periodDays() {
        var days = parseInt(periodSelect && periodSelect.value, 10);
        return [7, 14, 30].indexOf(days) !== -1 ? days : 14;
    }

    function adminArray(name) {
        try {
            if (name === "K") return typeof K !== "undefined" && Array.isArray(K) ? K : [];
            if (name === "P") return typeof P !== "undefined" && Array.isArray(P) ? P : [];
            if (name === "O") return typeof O !== "undefined" && Array.isArray(O) ? O : [];
        } catch (e) {}
        return [];
    }

    function adminNotify(text, isError) {
        if (typeof msg === "function") {
            msg(text, !isError);
        } else if (window.VX && typeof window.VX.toast === "function") {
            window.VX.toast(text, isError ? "error" : "info");
        }
    }

    function ensureProductsPdfButton() {
        if (!view || view.querySelector("#admProductsPdf")) return;
        var head = view.querySelector(".adm-view-head");
        var button = makeNode("button", "adm-export adm-products-pdf");
        button.id = "admProductsPdf";
        button.type = "button";
        button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 20h16"/></svg><span>Descargar inventario PDF</span>';
        button.addEventListener("click", function () {
            var pdf = window.VXCATALOGO_PDF;
            if (!pdf || typeof pdf.downloadAdmin !== "function") {
                adminNotify("No se pudo cargar el generador de PDF. Recarga la página e inténtalo de nuevo.", true);
                return;
            }
            pdf.downloadAdmin(button, {
                products: adminArray("P"),
                categories: adminArray("K"),
                offers: adminArray("O"),
                managerName: "VOLXEN COMERCIALIZADORA"
            }, {
                notify: adminNotify
            });
        });
        if (head && head.parentNode === view) view.insertBefore(button, head.nextSibling);
        else view.insertBefore(button, view.firstChild);
    }

    function requestData(path, method, body) {
        if (typeof window.api !== "function") {
            return Promise.resolve({ data: null, error: new Error("API no disponible") });
        }
        try {
            return Promise.resolve(window.api(path, method, body)).then(function (data) {
                return { data: data, error: null };
            }, function (error) {
                return { data: null, error: error || new Error("Error de conexión") };
            });
        } catch (error) {
            return Promise.resolve({ data: null, error: error });
        }
    }

    function setDashboardLoading() {
        if (salesValue) salesValue.textContent = "—";
        if (salesCountValue) salesCountValue.textContent = "—";
        if (ordersValue) ordersValue.textContent = "—";
        if (queriesValue) queriesValue.textContent = "—";
        [salesTrend, ordersTrend, queriesTrend].forEach(function (el) {
            if (!el) return;
            el.className = "adm-trend is-flat";
            el.textContent = "Cargando";
        });
        if (chartEl) chartEl.innerHTML = '<div class="adm-loading-box">Cargando ventas…</div>';
        if (donutEl) donutEl.innerHTML = '<div class="adm-loading-box">Cargando categorías…</div>';
        if (donutLegend) donutLegend.innerHTML = "";
        if (dashError) dashError.hidden = true;
    }

    function updateTrend(el, current, previous) {
        if (!el) return;
        el.classList.remove("is-up", "is-down", "is-flat");
        if (!current && !previous) {
            el.classList.add("is-flat");
            el.textContent = "Sin actividad";
            return;
        }
        if (!previous) {
            el.classList.add("is-up");
            el.textContent = "↑ Nuevo";
            return;
        }
        var change = ((current - previous) / previous) * 100;
        if (change > 0) {
            el.classList.add("is-up");
            el.textContent = "↑ " + formatPercent(change);
        } else if (change < 0) {
            el.classList.add("is-down");
            el.textContent = "↓ " + formatPercent(change);
        } else {
            el.classList.add("is-flat");
            el.textContent = "0,0 %";
        }
    }

    function buildModel(days) {
        var today = startOfDay(new Date());
        var currentStart = addDays(today, -(days - 1));
        var previousStart = addDays(currentStart, -days);
        var currentStartNum = dayNumber(currentStart);
        var previousStartNum = dayNumber(previousStart);
        var todayNum = dayNumber(today);
        var buckets = [];

        for (var i = 0; i < days; i += 1) {
            buckets.push({ date: addDays(currentStart, i), current: 0, previous: 0 });
        }

        var salesCurrent = 0;
        var salesPrevious = 0;
        var salesCountCurrent = 0;
        var salesCountPrevious = 0;
        var ordersCurrent = 0;
        var ordersPrevious = 0;
        var queriesCurrent = 0;
        var queriesPrevious = 0;

        dashOrders.forEach(function (order) {
            if (!order) return;
            var date = parseDate(order.created_at);
            if (!date) return;
            var day = dayNumber(startOfDay(date));
            if (day < previousStartNum || day > todayNum) return;
            var canceled = isCanceledOrder(order);
            var amount = canceled ? 0 : (Number(order.total_usd) || 0);
            if (day >= currentStartNum) {
                ordersCurrent += 1;
                salesCurrent += amount;
                if (!canceled) salesCountCurrent += 1;
                var index = day - currentStartNum;
                if (buckets[index]) buckets[index].current += amount;
            } else {
                ordersPrevious += 1;
                salesPrevious += amount;
                if (!canceled) salesCountPrevious += 1;
                var previousIndex = day - previousStartNum;
                if (buckets[previousIndex]) buckets[previousIndex].previous += amount;
            }
        });

        dashConsultas.forEach(function (query) {
            if (!query || normalize(query.estado).trim() !== "nueva") return;
            var date = parseDate(query.created_at);
            if (!date) return;
            var day = dayNumber(startOfDay(date));
            if (day < previousStartNum || day > todayNum) return;
            if (day >= currentStartNum) queriesCurrent += 1;
            else queriesPrevious += 1;
        });

        return {
            days: days,
            buckets: buckets,
            sales: { current: salesCurrent, previous: salesPrevious, count: { current: salesCountCurrent, previous: salesCountPrevious } },
            orders: { current: ordersCurrent, previous: ordersPrevious },
            queries: { current: queriesCurrent, previous: queriesPrevious }
        };
    }

    function emptyState(title, copy, withIcon) {
        var icon = withIcon ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19V5"/><path d="M4 19h16"/><path d="m7 15 4-4 3 3 5-6"/></svg>' : "";
        return '<div class="adm-empty">' + icon + '<strong>' + escapeHtml(title) + '</strong><span>' + escapeHtml(copy) + '</span></div>';
    }

    function smoothPath(points, topLimit, bottomLimit) {
        if (!points.length) return "";
        if (points.length === 1) return "M " + fmtCoord(points[0].x) + " " + fmtCoord(points[0].y);
        var path = "M " + fmtCoord(points[0].x) + " " + fmtCoord(points[0].y);
        for (var i = 0; i < points.length - 1; i += 1) {
            var p0 = points[i - 1] || points[i];
            var p1 = points[i];
            var p2 = points[i + 1];
            var p3 = points[i + 2] || p2;
            var cp1y = p1.y + (p2.y - p0.y) / 6;
            var cp2y = p2.y - (p3.y - p1.y) / 6;
            cp1y = Math.max(topLimit, Math.min(bottomLimit, cp1y));
            cp2y = Math.max(topLimit, Math.min(bottomLimit, cp2y));
            path += " C " + fmtCoord(p1.x + (p2.x - p0.x) / 6) + " " + fmtCoord(cp1y) +
                " " + fmtCoord(p2.x - (p3.x - p1.x) / 6) + " " + fmtCoord(cp2y) +
                " " + fmtCoord(p2.x) + " " + fmtCoord(p2.y);
        }
        return path;
    }

    function fmtCoord(value) {
        return (Math.round(value * 100) / 100).toString();
    }

    function renderChart(model) {
        if (!chartEl) return;
        var buckets = model.buckets;
        var width = 720;
        var height = 280;
        var left = 58;
        var right = 18;
        var top = 18;
        var bottom = 38;
        var plotWidth = width - left - right;
        var plotHeight = height - top - bottom;
        var topY = top;
        var bottomY = top + plotHeight;
        var maxValue = 0;

        buckets.forEach(function (bucket) {
            maxValue = Math.max(maxValue, Number(bucket.current) || 0, Number(bucket.previous) || 0);
        });

        if (!buckets.length || maxValue === 0) {
            var copy = model.orders.current > 0
                ? "Los pedidos cancelados o sin importe no suman ventas. Prueba con otro periodo."
                : "Cuando se registren pedidos aparecerán aquí.";
            chartEl.innerHTML = emptyState("Sin ventas en este periodo", copy, true);
            return;
        }

        var yMax = maxValue * 1.12;
        var xAt = function (index) {
            return buckets.length === 1 ? left + plotWidth / 2 : left + (index / (buckets.length - 1)) * plotWidth;
        };
        var yAt = function (value) {
            return bottomY - (value / yMax) * plotHeight;
        };
        var currentPoints = buckets.map(function (bucket, index) {
            var value = Number(bucket.current) || 0;
            return { x: xAt(index), y: yAt(value), value: value, date: bucket.date };
        });
        var previousPoints = buckets.map(function (bucket, index) {
            var value = Number(bucket.previous) || 0;
            return { x: xAt(index), y: yAt(value), value: value, date: bucket.date };
        });

        var grid = "";
        var steps = 4;
        for (var g = 0; g <= steps; g += 1) {
            var tickValue = yMax * (g / steps);
            var y = yAt(tickValue);
            grid += '<line class="adm-chart-grid-line" x1="' + left + '" y1="' + fmtCoord(y) + '" x2="' + (width - right) + '" y2="' + fmtCoord(y) + '"></line>' +
                '<text class="adm-chart-axis-label" x="' + (left - 10) + '" y="' + fmtCoord(y + 4) + '" text-anchor="end">' + escapeHtml(formatCompactMoney(tickValue)) + '</text>';
        }

        var labelIndexes = [];
        var intervals = Math.min(4, Math.max(0, buckets.length - 1));
        for (var li = 0; li <= intervals; li += 1) {
            var labelIndex = intervals === 0 ? 0 : Math.round((li / intervals) * (buckets.length - 1));
            if (labelIndexes.indexOf(labelIndex) === -1) labelIndexes.push(labelIndex);
        }

        var xLabels = labelIndexes.map(function (index) {
            var anchor = index === 0 ? "start" : index === buckets.length - 1 ? "end" : "middle";
            return '<text class="adm-chart-axis-label" x="' + fmtCoord(xAt(index)) + '" y="' + (height - 10) + '" text-anchor="' + anchor + '">' + escapeHtml(formatShortDay(buckets[index].date)) + '</text>';
        }).join("");

        var dotStep = buckets.length > 14 ? 2 : 1;
        var dots = currentPoints.map(function (point, index) {
            if (dotStep > 1 && index % dotStep === 1 && index !== currentPoints.length - 1) return "";
            return '<circle class="adm-chart-dot" cx="' + fmtCoord(point.x) + '" cy="' + fmtCoord(point.y) + '" r="4"><title>' +
                escapeHtml(formatShortDay(point.date) + ": " + formatMoney(point.value)) + '</title></circle>';
        }).join("");

        var lastPoint = currentPoints[currentPoints.length - 1];
        var firstPoint = currentPoints[0];
        var areaPath = smoothPath(currentPoints, topY, bottomY) +
            " L " + fmtCoord(lastPoint.x) + " " + fmtCoord(bottomY) +
            " L " + fmtCoord(firstPoint.x) + " " + fmtCoord(bottomY) + " Z";

        chartEl.innerHTML = '<svg class="adm-chart-svg" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Ventas diarias del periodo comparadas con el periodo anterior">' +
            grid +
            '<path class="adm-chart-area" d="' + areaPath + '"></path>' +
            '<path class="adm-chart-line-previous" d="' + smoothPath(previousPoints, topY, bottomY) + '"></path>' +
            '<path class="adm-chart-line-current" d="' + smoothPath(currentPoints, topY, bottomY) + '"></path>' +
            dots +
            xLabels +
            '</svg>';
    }

    function renderDonut() {
        if (!donutEl) return;
        var categories = Array.isArray(dashCategories) ? dashCategories : [];
        var products = Array.isArray(dashProducts) ? dashProducts : [];
        var total = products.length;

        if (!total) {
            if (donutLegend) donutLegend.innerHTML = "";
            donutEl.innerHTML = emptyState("Sin productos", "Agrega productos para ver la distribución por categoría.", false);
            return;
        }

        var names = {};
        categories.forEach(function (category) {
            if (category && category.id != null) names[String(category.id)] = category.nombre || "Categoría";
        });

        var counts = {};
        var order = [];
        products.forEach(function (product) {
            var key = product && product.categoria_id != null ? String(product.categoria_id) : "__none";
            var label = key === "__none" ? "Sin categoría" : (names[key] || "Sin categoría");
            if (!counts[label]) {
                counts[label] = 0;
                order.push(label);
            }
            counts[label] += 1;
        });

        var slices = order.map(function (label) {
            return {
                name: label,
                count: counts[label]
            };
        }).filter(function (slice) {
            return slice.count > 0;
        }).sort(function (a, b) {
            return b.count - a.count;
        });

        var visible = slices.slice(0, 4);
        var remaining = slices.slice(4);
        if (remaining.length) {
            visible.push({
                name: remaining.length === 1 ? remaining[0].name : "Otras categorías",
                count: remaining.reduce(function (sum, slice) { return sum + slice.count; }, 0)
            });
        }

        var colors = ["var(--pf)", "var(--g)", "var(--gi)", "var(--ox)", "var(--fg)"];
        var gap = visible.length > 1 ? 1.6 : 0;
        var offset = 0;
        var circles = visible.map(function (slice, index) {
            var percent = (slice.count / total) * 100;
            var dash = Math.max(percent - gap, 0.4);
            var color = colors[index % colors.length];
            var circle = '<circle cx="100" cy="100" r="72" pathLength="100" class="adm-donut-slice" style="stroke:' + color + ';stroke-dasharray:' + dash.toFixed(2) + ' ' + (100 - dash).toFixed(2) + ';stroke-dashoffset:' + (-(offset + gap / 2)).toFixed(2) + '"><title>' +
                escapeHtml(slice.name + ": " + formatNumber(slice.count) + " (" + formatPercent(percent) + ")") + '</title></circle>';
            offset += percent;
            return circle;
        }).join("");

        var legend = visible.map(function (slice, index) {
            return '<div class="adm-donut-item">' +
                '<span class="adm-donut-dot" style="background:' + colors[index % colors.length] + '"></span>' +
                '<span class="adm-donut-name" title="' + escapeHtml(slice.name) + '">' + escapeHtml(slice.name) + '</span>' +
                '<strong>' + escapeHtml(formatNumber(slice.count)) + '</strong>' +
                '</div>';
        }).join("");

        donutEl.innerHTML = '<svg class="adm-donut-svg" viewBox="0 0 200 200" role="img" aria-label="Distribución de productos por categoría">' +
            '<circle cx="100" cy="100" r="72" class="adm-donut-track"></circle>' +
            '<g transform="rotate(-90 100 100)">' + circles + '</g>' +
            '</svg>' +
            '<div class="adm-donut-center"><strong>' + escapeHtml(formatNumber(total)) + '</strong><span>' + (total === 1 ? "producto" : "productos") + '</span></div>';

        if (donutLegend) donutLegend.innerHTML = legend;
    }

    function updateDashError() {
        if (!dashError) return;
        if (dashErrors.length) {
            if (dashErrorText) dashErrorText.textContent = dashErrors.join(" ");
            dashError.hidden = false;
        } else {
            dashError.hidden = true;
        }
    }

    function renderDashboard() {
        if (!dashLoaded) {
            if (!dashLoading) loadDashboard();
            return;
        }

        var days = periodDays();
        var model = buildModel(days);
        dashModel = model;

        if (salesValue) salesValue.textContent = formatMoney(model.sales.current);
        if (salesCountValue) salesCountValue.textContent = formatSalesCount(model.sales.count.current);
        if (ordersValue) ordersValue.textContent = formatNumber(model.orders.current);
        if (queriesValue) queriesValue.textContent = formatNumber(model.queries.current);
        updateTrend(salesTrend, model.sales.current, model.sales.previous);
        updateTrend(ordersTrend, model.orders.current, model.orders.previous);
        updateTrend(queriesTrend, model.queries.current, model.queries.previous);

        if (chartSubtitle) {
            chartSubtitle.textContent = "Últimos " + days + " días frente a los " + days + " anteriores";
        }

        renderChart(model);
        renderDonut();
        updateDashError();
    }

    function loadDashboard() {
        if (dashLoading) return;
        dashLoading = true;
        if (exportBtn) exportBtn.disabled = true;
        if (!dashLoaded) setDashboardLoading();
        else if (dashError) dashError.hidden = true;

        var ordersReq = requestData("pedidos?order=created_at.desc");
        var queriesReq = requestData("consultas?order=created_at.desc");
        var categories = adminArray("K");
        var products = adminArray("P");
        var categoriesReq = categories.length ? Promise.resolve({ data: categories, error: null }) : requestData("categorias?order=orden");
        var productsReq = products.length ? Promise.resolve({ data: products, error: null }) : requestData("rpc/vx_productos_gestion", "POST", {});

        Promise.all([ordersReq, queriesReq, categoriesReq, productsReq]).then(function (results) {
            var errors = [];
            var ordersResult = results[0];
            var queriesResult = results[1];
            var categoriesResult = results[2];
            var productsResult = results[3];

            if (ordersResult.error) errors.push("No se pudieron cargar los pedidos.");
            else dashOrders = Array.isArray(ordersResult.data) ? ordersResult.data : [];

            if (queriesResult.error) errors.push("No se pudieron cargar las consultas.");
            else dashConsultas = Array.isArray(queriesResult.data) ? queriesResult.data : [];

            if (categoriesResult.error) errors.push("No se pudieron cargar las categorías.");
            else dashCategories = Array.isArray(categoriesResult.data) ? categoriesResult.data : [];

            if (productsResult.error) errors.push("No se pudieron cargar los productos.");
            else dashProducts = Array.isArray(productsResult.data) ? productsResult.data : [];

            dashErrors = errors;
            dashLoaded = true;
        }, function () {
            dashErrors = ["No se pudo cargar el resumen."];
            dashLoaded = true;
        }).then(function () {
            try {
                renderDashboard();
            } finally {
                dashLoading = false;
                if (exportBtn) exportBtn.disabled = false;
            }
        });
    }

    function showHome() {
        if (dashboard) dashboard.hidden = false;
        if (view) view.hidden = true;
        if (searchEmpty) searchEmpty.hidden = true;
        setActive("home");
        loadDashboard();
    }

    function showView() {
        if (dashboard) dashboard.hidden = true;
        if (view) view.hidden = false;
    }

    var adminViewKinds = {
        p: "productos",
        c: "categorias",
        o: "ofertas",
        w: "operadoras",
        g: "promotores",
        m: "comisiones",
        d: "pedidos",
        e: "eliminaciones",
        q: "consultas"
    };

    function canEnhanceView() {
        return !!(view &&
            typeof view.insertBefore === "function" &&
            typeof view.querySelector === "function" &&
            typeof document.createElement === "function");
    }

    function makeNode(tag, className) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        return node;
    }

    function isElement(node, selector) {
        return !!(node && node.nodeType === 1 && typeof node.matches === "function" && node.matches(selector));
    }

    function directElements(root) {
        return Array.prototype.slice.call(root.children || []);
    }

    function setAriaLabel(node, label) {
        if (node && !node.getAttribute("aria-label")) node.setAttribute("aria-label", label);
    }

    function addViewHeader(title, subtitle) {
        if (view.querySelector(".adm-view-head")) return;
        var head = makeNode("header", "adm-view-head");
        var heading = makeNode("h2");
        heading.textContent = title;
        head.appendChild(heading);
        if (subtitle) {
            var copy = makeNode("p", "adm-view-sub");
            copy.textContent = subtitle;
            head.appendChild(copy);
        }
        view.insertBefore(head, view.firstChild);
    }

    function collectCardList() {
        var cards = directElements(view).filter(function (node) {
            return isElement(node, ".r");
        });
        if (!cards.length) return null;

        var list = makeNode("div", "adm-card-list");
        view.insertBefore(list, cards[0]);
        cards.forEach(function (card) {
            list.appendChild(card);
        });

        if (cards.length === 1 && !cards[0].querySelector("strong, button, img, select, input, a")) {
            cards[0].classList.add("adm-empty-card");
        }
        return list;
    }

    function setupDetailActions() {
        if (view.querySelector(".adm-detail-actions")) return;
        var buttons = directElements(view).filter(function (node) {
            return isElement(node, "button:not(.back)");
        });
        if (!buttons.length) return;
        var actions = makeNode("div", "adm-detail-actions");
        view.insertBefore(actions, buttons[0]);
        buttons.forEach(function (button) {
            actions.appendChild(button);
        });
    }

    function setStateKind(node, kind) {
        if (!node) return;
        node.classList.add("adm-state-card");
        node.classList.toggle("is-loading", kind === "loading");
        node.classList.toggle("is-empty", kind === "empty");
        node.classList.toggle("is-error", kind === "error");
        if (kind === "error") node.setAttribute("role", "alert");
        else if (kind === "loading") node.setAttribute("role", "status");
        else node.removeAttribute("role");
    }

    function styleStateCards() {
        var cards = view.querySelectorAll(".r");
        Array.prototype.forEach.call(cards, function (card) {
            if (card.querySelector("button, input, select, textarea, img, a, video, canvas")) return;
            var leadNode = card.querySelector("strong");
            var lead = normalize((leadNode ? leadNode.textContent : card.textContent) || "");
            if (!lead) return;
            if (/^cargando\b/.test(lead)) setStateKind(card, "loading");
            else if (/^(no hay|no existen|sin resultados|aun no)\b/.test(lead)) setStateKind(card, "empty");
            else if (/^(no se pudo|no se pudieron|error al|no se encontr)/.test(lead)) setStateKind(card, "error");
        });
    }

    function styleInlineStates() {
        directElements(view).forEach(function (node) {
            if (!isElement(node, "p") || node.classList.contains("adm-inline-state")) return;
            var text = normalize(node.textContent || "").trim();
            var kind = "";
            if (/^cargando\b/.test(text)) kind = "loading";
            else if (/^(no hay|no existen|sin resultados|aun no)\b/.test(text)) kind = "empty";
            else if (/^(no se pudo|no se pudieron|error al|no se encontr)/.test(text)) kind = "error";
            if (!kind) return;
            node.classList.add("adm-inline-state");
            node.classList.toggle("is-loading", kind === "loading");
            node.classList.toggle("is-empty", kind === "empty");
            node.classList.toggle("is-error", kind === "error");
            if (kind === "error") node.setAttribute("role", "alert");
            else if (kind === "loading") node.setAttribute("role", "status");
        });
    }

    function styleStateTags() {
        var tags = view.querySelectorAll(".estado");
        Array.prototype.forEach.call(tags, function (tag) {
            var text = normalize(tag.textContent || "");
            tag.classList.add("adm-state-tag");
            if (/cancelad|borrad|inactiv|rechazad/.test(text)) tag.classList.add("is-off");
            else if (/entregad|resuelt|pagad|procesad|activ|completad/.test(text)) tag.classList.add("is-on");
            else if (/pendiente|nueva|atencion|listo|disponible/.test(text)) tag.classList.add("is-gold");
        });
    }

    function labelControl(control, text, spanClass) {
        var field = makeNode("div", "adm-field" + (spanClass ? " " + spanClass : ""));
        var label = makeNode("label", "adm-field-label");
        label.setAttribute("for", control.id);
        label.textContent = text;
        field.appendChild(label);
        field.appendChild(control);
        return field;
    }

    function setupProductEditor() {
        if (view.querySelector(".adm-editor")) return;
        addViewHeader("Productos", "Catálogo, precios, comisiones y disponibilidad.");
        ensureProductsPdfButton();

        var nodes = directElements(view).filter(function (node) {
            return !isElement(node, ".adm-view-head, .adm-products-pdf, .r, .adm-card-list");
        });
        if (!nodes.length) return;

        var editor = makeNode("section", "adm-card adm-editor");
        view.insertBefore(editor, nodes[0]);
        nodes.forEach(function (node) {
            editor.appendChild(node);
        });

        var title = editor.querySelector("h3");
        if (title) title.classList.add("adm-editor-title");
        Array.prototype.forEach.call(editor.querySelectorAll("label"), function (label) {
            label.removeAttribute("style");
        });

        var items = directElements(editor).filter(function (node) {
            return node !== title;
        });
        var labels = {
            n: "Nombre del producto",
            k: "Categoría",
            pr: "Precio USD",
            d: "Disponibilidad",
            g: "Garantía",
            tr: "Transporte",
            de: "Descripción",
            ca: "Características",
            f: "Fotos del producto"
        };
        var index = 0;

        while (index < items.length) {
            var node = items[index];
            var next = items[index + 1];

            if (isElement(node, 'label[for="pm"]') && next && next.id === "pm") {
                var priceField = makeNode("div", "adm-field adm-span-2");
                priceField.appendChild(node);
                priceField.appendChild(next);
                editor.appendChild(priceField);
                index += 2;
                continue;
            }

            if (isElement(node, 'label[for="st"]') && next && next.id === "st") {
                var shippingField = makeNode("div", "adm-field adm-span-2");
                shippingField.appendChild(node);
                shippingField.appendChild(next);
                editor.appendChild(shippingField);
                index += 2;
                continue;
            }

            if (node.id === "pcfw" || node.id === "pmmw" || node.id === "scw") {
                node.classList.add("adm-field", "adm-span-2");
                editor.appendChild(node);
                index += 1;
                continue;
            }

            if (node.tagName === "P" && next && next.id === "th") {
                var photoField = makeNode("div", "adm-field adm-span-2");
                photoField.appendChild(node);
                photoField.appendChild(next);
                if (items[index + 2] && items[index + 2].id === "f") {
                    photoField.appendChild(items[index + 2]);
                    index += 3;
                } else {
                    index += 2;
                }
                editor.appendChild(photoField);
                continue;
            }

            if (node.tagName === "LABEL" && node.querySelector('input[type="checkbox"]')) {
                node.classList.add("adm-field", "adm-check-field", "adm-span-2");
                editor.appendChild(node);
                index += 1;
                continue;
            }

            if (node.tagName === "BUTTON") {
                var actions = makeNode("div", "adm-field adm-editor-actions adm-span-2");
                var buttonIndex = 0;
                while (index < items.length && items[index].tagName === "BUTTON") {
                    var button = items[index];
                    button.classList.add(buttonIndex === 0 ? "adm-btn-primary" : "adm-btn-secondary");
                    if (buttonIndex > 0) button.removeAttribute("style");
                    actions.appendChild(button);
                    buttonIndex += 1;
                    index += 1;
                }
                editor.appendChild(actions);
                continue;
            }

            if (node.id && labels[node.id]) {
                var span = (node.id === "k" || node.id === "pr" || node.id === "d" || node.id === "g") ? "adm-span-1" : "adm-span-2";
                editor.appendChild(labelControl(node, labels[node.id], span));
                index += 1;
                continue;
            }

            node.classList.add("adm-field", "adm-span-2");
            editor.appendChild(node);
            index += 1;
        }
    }

    function setupCategoryEditor() {
        if (view.querySelector(".adm-editor")) return;
        addViewHeader("Categorías", "Organiza el catálogo por categorías.");

        var nodes = directElements(view).filter(function (node) {
            return !isElement(node, ".adm-view-head, .r, .adm-card-list");
        });
        if (!nodes.length) return;

        var editor = makeNode("section", "adm-card adm-editor adm-editor-compact");
        view.insertBefore(editor, nodes[0]);
        var title = makeNode("h3", "adm-editor-title");
        title.textContent = "Nueva categoría";
        editor.appendChild(title);

        var index = 0;
        while (index < nodes.length) {
            var node = nodes[index];
            var next = nodes[index + 1];

            if (node.id === "cn") {
                editor.appendChild(labelControl(node, "Nombre", "adm-span-1"));
                index += 1;
                continue;
            }

            if (isElement(node, 'label[for="cf"]') && next && next.id === "cf") {
                var fileField = makeNode("div", "adm-field adm-span-1");
                fileField.appendChild(node);
                fileField.appendChild(next);
                editor.appendChild(fileField);
                index += 2;
                continue;
            }

            if (node.tagName === "BUTTON") {
                var actions = makeNode("div", "adm-field adm-editor-actions adm-span-2");
                node.classList.add("adm-btn-primary");
                actions.appendChild(node);
                editor.appendChild(actions);
                index += 1;
                continue;
            }

            editor.appendChild(node);
            index += 1;
        }
    }

    function setupOfferEditor() {
        if (view.querySelector(".adm-editor")) return;
        addViewHeader("Ofertas", "Precios promocionales del catálogo.");

        var nodes = directElements(view).filter(function (node) {
            return !isElement(node, ".adm-view-head, .r, .adm-card-list");
        });
        if (!nodes.length) return;

        var editor = makeNode("section", "adm-card adm-editor adm-editor-compact adm-offer-editor");
        view.insertBefore(editor, nodes[0]);
        var title = makeNode("h3", "adm-editor-title");
        title.textContent = "Nueva oferta";
        editor.appendChild(title);

        var index = 0;
        while (index < nodes.length) {
            var node = nodes[index];

            if (node.id === "op") {
                editor.appendChild(labelControl(node, "Producto", "adm-span-1"));
                index += 1;
                continue;
            }

            if (node.id === "oq") {
                editor.appendChild(labelControl(node, "Precio de oferta (USD)", "adm-span-1"));
                index += 1;
                continue;
            }

            if (node.tagName === "BUTTON") {
                var actions = makeNode("div", "adm-field adm-editor-actions adm-span-2");
                node.classList.add("adm-btn-primary");
                actions.appendChild(node);
                editor.appendChild(actions);
                index += 1;
                continue;
            }

            editor.appendChild(node);
            index += 1;
        }
    }

    function setupQueryToolbar() {
        var list = view.querySelector("#ql");
        if (list) list.classList.add("adm-card-list", "adm-query-list");
        if (view.querySelector(".adm-toolbar")) return;

        var controls = ["qt", "qe", "qs"].map(function (id) {
            return view.querySelector("#" + id);
        }).filter(Boolean);
        if (!controls.length) return;

        var toolbar = makeNode("div", "adm-card adm-toolbar adm-toolbar-3");
        view.insertBefore(toolbar, controls[0]);
        controls.forEach(function (control) {
            toolbar.appendChild(control);
        });
        setAriaLabel(view.querySelector("#qt"), "Filtrar consultas por tipo");
        setAriaLabel(view.querySelector("#qe"), "Filtrar consultas por estado");
        setAriaLabel(view.querySelector("#qs"), "Buscar consultas");
    }

    function enhanceView() {
        if (!canEnhanceView() || !view || view.hidden) return;

        var kind = adminViewKinds[currentKey] || "";
        view.classList.add("adm-view");
        view.classList.remove("adm-detail-view", "adm-order-detail", "adm-query-detail");
        Object.keys(adminViewKinds).forEach(function (key) {
            view.classList.remove("adm-view-" + adminViewKinds[key]);
        });

        if (kind === "productos" && view.querySelector("#n")) setupProductEditor();
        if (kind === "categorias" && view.querySelector("#cn")) setupCategoryEditor();
        if (kind === "ofertas" && view.querySelector("#op") && view.querySelector("#oq")) setupOfferEditor();
        if (kind === "consultas") setupQueryToolbar();
        if (kind === "comisiones") {
            var commissions = view.querySelector("#cml");
            if (commissions) commissions.classList.add("adm-card-list", "adm-commission-list");
            setAriaLabel(view.querySelector("#cms"), "Buscar comisiones");
            setAriaLabel(view.querySelector("#cmf"), "Filtrar comisiones por estado");
        }
        if (kind === "pedidos") {
            var orders = view.querySelector("#dl");
            if (orders) orders.classList.add("adm-card-list", "adm-order-list");
            else if (view.querySelector(".back")) view.classList.add("adm-detail-view", "adm-order-detail");
            setAriaLabel(view.querySelector("#ds"), "Buscar pedidos");
            setAriaLabel(view.querySelector("#ds2"), "Estado del pedido");
        }
        if (kind === "consultas" && !view.querySelector("#ql") && view.querySelector(".back")) {
            view.classList.add("adm-detail-view", "adm-query-detail");
        }
        if (kind) view.classList.add("adm-view-" + kind);

        var resetFormButton = view.querySelector('button[onclick="form()"]');
        if (resetFormButton) {
            resetFormButton.onclick = function (event) {
                if (event) event.preventDefault();
                if (typeof window.form === "function") window.form();
            };
        }

        if (kind !== "consultas" || view.querySelector("#ql") === null) collectCardList();
        if (view.classList.contains("adm-detail-view")) setupDetailActions();
        styleStateTags();
        styleStateCards();
        styleInlineStates();
    }

    function csvCell(value) {
        var text = String(value == null ? "" : value);
        return /[;"\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }

    function exportCsvFallback(model, days) {
        if (typeof Blob !== "function" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return;
        var rows = [["Fecha", "Ventas periodo actual (USD)", "Ventas periodo anterior (USD)"]];
        model.buckets.forEach(function (bucket) {
            rows.push([
                formatIsoDay(bucket.date),
                (Number(bucket.current) || 0).toFixed(2),
                (Number(bucket.previous) || 0).toFixed(2)
            ]);
        });
        var csv = "\uFEFF" + rows.map(function (row) {
            return row.map(csvCell).join(";");
        }).join("\r\n");
        var blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        var url = URL.createObjectURL(blob);
        var link = document.createElement("a");
        link.href = url;
        link.download = "volxen-resumen-" + days + "-dias.csv";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 500);
    }

    function generatedDateLabel() {
        try {
            return new Intl.DateTimeFormat("es-ES", {
                day: "2-digit",
                month: "long",
                year: "numeric"
            }).format(new Date());
        } catch (e) {
            return new Date().toLocaleDateString();
        }
    }

    function variationText(current, previous) {
        var currentValue = Number(current) || 0;
        var previousValue = Number(previous) || 0;
        if (!currentValue && !previousValue) return "Sin actividad";
        if (!previousValue) return currentValue ? "Nuevo" : "0,0 %";
        var change = ((currentValue - previousValue) / previousValue) * 100;
        return (change > 0 ? "+" : "") + change.toFixed(1).replace(".", ",") + " %";
    }

    function categorySlices() {
        var categories = Array.isArray(dashCategories) ? dashCategories : [];
        var products = Array.isArray(dashProducts) ? dashProducts : [];
        var names = {};
        categories.forEach(function (category) {
            if (category && category.id != null) names[String(category.id)] = category.nombre || "Categoría";
        });
        var counts = {};
        var order = [];
        products.forEach(function (product) {
            if (!product) return;
            var key = product.categoria_id != null ? String(product.categoria_id) : "__none";
            var label = key === "__none" ? "Sin categoría" : (names[key] || "Sin categoría");
            if (!counts[label]) {
                counts[label] = 0;
                order.push(label);
            }
            counts[label] += 1;
        });
        return order.map(function (name) {
            return { name: name, count: counts[name] };
        }).filter(function (slice) {
            return slice.count > 0;
        }).sort(function (a, b) {
            return b.count - a.count || String(a.name).localeCompare(String(b.name), "es");
        });
    }

    function buildSummarySheet(model) {
        var rows = [];
        var merges = [];
        var days = model.days;

        function addMergedRow(text, style, height) {
            var rowNumber = rows.length + 1;
            var cells = [{ v: text, s: style }];
            for (var i = 1; i < 4; i += 1) cells.push({ s: style });
            rows.push({ height: height || 20, cells: cells });
            merges.push("A" + rowNumber + ":D" + rowNumber);
        }

        addMergedRow("VOLXEN · Resumen de operaciones", "title", 36);
        addMergedRow(
            "Periodo: últimos " + days + " días · Generado el " + generatedDateLabel() +
                " · Ventas realizadas: " + formatSalesCount(model.sales.count.current) +
                " · Variación de ventas: " + variationText(model.sales.current, model.sales.previous),
            "subtitle",
            22
        );
        rows.push({ height: 8, cells: [] });

        rows.push({
            height: 18,
            cells: [
                { v: "Ventas actuales", s: "kpiLabel" },
                { v: "Ventas periodo anterior", s: "kpiLabel" },
                { v: "Pedidos", s: "kpiLabel" },
                { v: "Consultas nuevas", s: "kpiLabel" }
            ]
        });
        rows.push({
            height: 28,
            cells: [
                { v: model.sales.current, s: "kpiMoney" },
                { v: model.sales.previous, s: "kpiMoney" },
                { v: model.orders.current, s: "kpiInt" },
                { v: model.queries.current, s: "kpiInt" }
            ]
        });
        rows.push({ height: 12, cells: [] });

        addMergedRow("Ventas por día", "section", 24);
        var dailyHeaderRow = rows.length + 1;
        rows.push({
            height: 22,
            cells: [
                { v: "Fecha", s: "tableHeader" },
                { v: "Ventas actual (USD)", s: "tableHeader" },
                { v: "Ventas anteriores (USD)", s: "tableHeader" },
                { v: "Diferencia (USD)", s: "tableHeader" }
            ]
        });
        model.buckets.forEach(function (bucket) {
            var current = Number(bucket.current) || 0;
            var previous = Number(bucket.previous) || 0;
            rows.push({
                height: 20,
                cells: [
                    { v: formatIsoDay(bucket.date), s: "center" },
                    { v: current, s: "money" },
                    { v: previous, s: "money" },
                    { v: current - previous, s: "diff" }
                ]
            });
        });
        var dailyLastRow = rows.length;

        var categories = categorySlices();
        if (categories.length) {
            rows.push({ height: 14, cells: [] });
            addMergedRow("Productos por categoría", "section", 24);
            var categoryHeaderRow = rows.length + 1;
            rows.push({
                height: 22,
                cells: [
                    { v: "Categoría", s: "tableHeader" },
                    { s: "tableHeader" },
                    { v: "Productos", s: "tableHeader" },
                    { s: "tableHeader" }
                ]
            });
            merges.push("A" + categoryHeaderRow + ":B" + categoryHeaderRow);
            merges.push("C" + categoryHeaderRow + ":D" + categoryHeaderRow);
            categories.forEach(function (slice) {
                var rowNumber = rows.length + 1;
                rows.push({
                    height: 20,
                    cells: [
                        { v: slice.name, s: "text" },
                        { s: "text" },
                        { v: slice.count, s: "center" },
                        { s: "center" }
                    ]
                });
                merges.push("A" + rowNumber + ":B" + rowNumber);
                merges.push("C" + rowNumber + ":D" + rowNumber);
            });
        }

        rows.push({ height: 14, cells: [] });
        addMergedRow("Documento generado automáticamente por el panel administrativo de VOLXEN.", "footer", 20);

        return {
            name: "Resumen",
            cols: [18, 22, 24, 20],
            rows: rows,
            merges: merges,
            autoFilter: "A" + dailyHeaderRow + ":D" + dailyLastRow
        };
    }

    function exportData() {
        if (!dashLoaded) return;
        var days = periodDays();
        var model = buildModel(days);
        if (window.VXXLSX && typeof window.VXXLSX.download === "function") {
            window.VXXLSX.download("volxen-resumen-" + days + "-dias.xlsx", buildSummarySheet(model));
            return;
        }
        exportCsvFallback(model, days);
    }

    setDate();
    setActive(currentKey);
    syncBell();
    if (!openingPanel) enhanceView();

    if (typeof window.tab === "function") {
        var nativeTab = window.tab;
        window.tab = function (key) {
            if (key === "home") {
                openingPanel = false;
                clearSearch();
                closeSidebar();
                showHome();
                return;
            }
            if (key === "p" && openingPanel) {
                openingPanel = false;
                clearSearch();
                closeSidebar();
                showHome();
                return;
            }
            if (key !== "p") openingPanel = false;
            var result;
            try {
                result = nativeTab.apply(this, arguments);
            } finally {
                showView();
                setActive(key);
                clearSearch();
                enhanceView();
                closeSidebar();
            }
            return result;
        };
    }

    if (typeof window.abrirPanel === "function") {
        var nativeOpenPanel = window.abrirPanel;
        window.abrirPanel = function (session) {
            if (session && session.user) renderUser(session.user);
            openingPanel = true;
            var result = nativeOpenPanel.apply(this, arguments);
            if (result && typeof result.then === "function") {
                return result.then(function (value) {
                    openingPanel = false;
                    if (currentKey === "home") showHome();
                    return value;
                }, function (error) {
                    openingPanel = false;
                    throw error;
                });
            }
            openingPanel = false;
            showHome();
            return result;
        };
    }

    if (ad && ad.style.display !== "none" && window.VXAUTH && typeof window.VXAUTH.getSession === "function") {
        window.VXAUTH.getSession().then(function (session) {
            if (session && session.user) renderUser(session.user);
        }).catch(function () {});
    }

    if (ad && ad.style.display !== "none") showHome();

    if (menuBtn) {
        menuBtn.addEventListener("click", function () {
            if (sidebar && sidebar.classList.contains("is-open")) closeSidebar();
            else openSidebar();
            closeAccountMenu();
        });
    }

    if (closeBtn) closeBtn.addEventListener("click", closeSidebar);
    if (scrim) scrim.addEventListener("click", closeSidebar);

    if (nav) {
        nav.addEventListener("click", function (event) {
            var btn = event.target.closest("button");
            if (!btn || !nav.contains(btn)) return;
            var key = btn.id === "tq" ? "q" : btn.getAttribute("data-adm-tab");
            if (key) {
                setActive(key);
                clearSearch();
            }
            closeSidebar();
        });
    }

    if (avatar && accountMenu) {
        avatar.setAttribute("aria-controls", "admAccountMenu");
        accountMenu.setAttribute("role", "menu");
        Array.prototype.forEach.call(accountMenu.querySelectorAll("button"), function (btn) {
            btn.setAttribute("role", "menuitem");
        });
        avatar.addEventListener("click", function (event) {
            event.stopPropagation();
            var willOpen = accountMenu.hidden;
            if (willOpen) openAccountMenu();
            else closeAccountMenu();
            if (willOpen && event.detail === 0) {
                var first = accountMenu.querySelector("button:not([disabled])");
                if (first) first.focus();
            }
        });
        avatar.addEventListener("keydown", function (event) {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            event.preventDefault();
            if (accountMenu.hidden) openAccountMenu();
            var items = focusableIn(accountMenu);
            if (!items.length) return;
            (event.key === "ArrowDown" ? items[0] : items[items.length - 1]).focus();
        });
        accountMenu.addEventListener("keydown", function (event) {
            var items = focusableIn(accountMenu);
            if (!items.length) return;
            var index = items.indexOf(document.activeElement);
            if (event.key === "ArrowDown") {
                event.preventDefault();
                (items[index + 1] || items[0]).focus();
            } else if (event.key === "ArrowUp") {
                event.preventDefault();
                (items[index - 1] || items[items.length - 1]).focus();
            } else if (event.key === "Home") {
                event.preventDefault();
                items[0].focus();
            } else if (event.key === "End") {
                event.preventDefault();
                items[items.length - 1].focus();
            } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                closeAccountMenu(true);
            }
        });
        accountMenu.addEventListener("click", function (event) {
            var btn = event.target.closest("button");
            if (btn) closeAccountMenu();
        });
    }

    document.addEventListener("click", function (event) {
        if (!accountMenu || accountMenu.hidden) return;
        if (avatar && avatar.contains(event.target)) return;
        if (accountMenu.contains(event.target)) return;
        closeAccountMenu();
    });

    document.addEventListener("keydown", trapSidebarFocus);

    document.addEventListener("keydown", function (event) {
        if (event.key !== "Escape") return;
        if (accountMenu && !accountMenu.hidden && accountMenu.contains(document.activeElement)) {
            closeAccountMenu(true);
        } else {
            closeAccountMenu();
        }
        if (sidebar && sidebar.classList.contains("is-open")) closeSidebar();
        if (searchInput && document.activeElement === searchInput) clearSearch();
    });

    var logoutButtons = document.querySelectorAll(".adm-sidebar-logout, .adm-account-menu button");
    Array.prototype.forEach.call(logoutButtons, function (btn) {
        btn.addEventListener("click", function () {
            closeSidebar();
            closeAccountMenu();
        });
    });

    if (bell) {
        bell.addEventListener("click", function () {
            closeAccountMenu();
            closeSidebar();
            if (typeof window.tab === "function") window.tab("q");
        });
    }

    var qrDialog = document.getElementById("qrDlg");
    if (qrDialog) {
        qrDialog.addEventListener("click", function (event) {
            if (event.target !== qrDialog) return;
            if (typeof qrDialog.getBoundingClientRect === "function") {
                var rect = qrDialog.getBoundingClientRect();
                if (event.clientX >= rect.left && event.clientX <= rect.right &&
                    event.clientY >= rect.top && event.clientY <= rect.bottom) {
                    return;
                }
            }
            qrDialog.close();
        });
    }

    if (searchInput) {
        searchInput.addEventListener("input", applySearch);
        searchInput.addEventListener("keydown", function (event) {
            if (event.key === "Escape") clearSearch();
        });
    }

    if (periodSelect) {
        periodSelect.addEventListener("change", function () {
            if (dashLoaded) renderDashboard();
            else if (!dashLoading) loadDashboard();
        });
    }

    if (exportBtn) exportBtn.addEventListener("click", exportData);

    if (dashRetry) {
        dashRetry.addEventListener("click", function () {
            if (dashLoading) return;
            loadDashboard();
        });
    }

    if (view && typeof MutationObserver === "function") {
        new MutationObserver(function (mutations) {
            var directChange = mutations.some(function (mutation) {
                return mutation.target === view;
            });
            if (directChange) clearSearch();
            enhanceView();
        }).observe(view, { childList: true, subtree: true });
    }

    if (nav && typeof MutationObserver === "function") {
        new MutationObserver(function () {
            syncBell();
        }).observe(nav, { childList: true, subtree: true, characterData: true });
    }

    if (window.matchMedia) {
        var desktop = window.matchMedia("(min-width: 1024px)");
        var onDesktop = function (event) {
            if (event.matches) closeSidebar();
        };
        if (typeof desktop.addEventListener === "function") {
            desktop.addEventListener("change", onDesktop);
        } else if (typeof desktop.addListener === "function") {
            desktop.addListener(onDesktop);
        }
    }
})();
