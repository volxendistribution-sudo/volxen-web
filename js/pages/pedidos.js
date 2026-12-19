/**
 * Pedidos page logic
 * Handles the order tracking form and result
 */

export async function initPedidos() {
    var form = VX.$("trackForm"), card = VX.$("trackCard"), result = VX.$("trackResult"),
        code = VX.$("tc"), token = VX.$("tt"), err = VX.$("te"), sub = VX.$("tsub"),
        pv = VX.$("pv");

    var params = new URLSearchParams(location.search);
    var session = await initAccount();
    var wantsTracking = Boolean(params.get("codigo") || params.get("seguimiento"));

    if (session) {
        if (card) card.hidden = !wantsTracking;
        if (wantsTracking) {
            var panel = VX.$("accountPanel");
            if (panel) panel.hidden = true;
        }
    } else if (card) {
        card.hidden = false;
    }

    if (params.get("codigo") && code) code.value = params.get("codigo");
    if (params.get("seguimiento") && token) token.value = params.get("seguimiento");
    if (card && !card.hidden && code && !code.value) code.focus();

    if (!form) return;

    form.addEventListener("submit", async function (e) {
        e.preventDefault();
        if (sub && sub.disabled) return;
        var c = code ? code.value.trim() : "", t = token ? token.value.trim() : "";
        if (!c || !t) {
            if (err) err.textContent = "Escriba el código del pedido y el código de seguimiento.";
            return;
        }
        if (err) err.textContent = "";
        if (sub) { sub.disabled = true; sub.textContent = "Consultando…"; }
        try {
            await VX.consultarPedido(c, t);
            if (card) card.classList.add("hidden");
            if (result) result.classList.remove("hidden");
            window.scrollTo({ top: 0, behavior: "smooth" });
        } catch (x) {
            if (err) err.textContent = (x && x.message) || "No se pudo consultar el pedido. Inténtelo de nuevo.";
            if (result) result.classList.add("hidden");
            if (card) card.classList.remove("hidden");
        } finally {
            if (sub) { sub.disabled = false; sub.textContent = "Consultar pedido"; }
        }
    });

    if (pv) pv.addEventListener("click", function (e) {
        if (!e.target.closest("#trackNew")) return;
        if (result) result.classList.add("hidden");
        if (card) card.classList.remove("hidden");
        if (form) form.reset();
        if (err) err.textContent = "";
        if (code) code.focus();
        window.scrollTo({ top: 0, behavior: "smooth" });
    });
}

async function initAccount() {
    var panel = VX.$("accountPanel"), guest = VX.$("accountGuest"),
        emailEl = VX.$("accountEmail"), list = VX.$("accountOrders"),
        logout = VX.$("accountLogout"), noticeEl = VX.$("accountNotice"),
        prefsSection = VX.$("preferences"), prefsPanel = VX.$("accountPreferencesPanel"),
        guestPrefs = VX.$("guestPreferences");

    if (!panel || !window.VXAUTH) return null;

    function mountPreferences(forGuest) {
        if (!prefsSection || !prefsPanel || !guestPrefs) return;
        var target = forGuest ? guestPrefs : prefsPanel;
        if (prefsSection.parentNode !== target) target.appendChild(prefsSection);
        guestPrefs.hidden = !forGuest;
    }

    function setStatus(element, message, isError) {
        if (!element) return;
        element.textContent = message || "";
        element.hidden = !message;
        element.classList.toggle("is-error", Boolean(isError));
    }

    function renderAvatar(user) {
        var avatarEl = VX.$("accountAvatar");
        if (!avatarEl || !VX.avatarHtml) return;
        var markup = VX.avatarHtml(user || {}, "account-avatar vx-avatar");
        avatarEl.outerHTML = markup.replace(/^<span /, '<span id="accountAvatar" ');
    }

    function renderIdentity(user) {
        user = user || {};
        var titleEl = VX.$("accountTitle");
        if (titleEl) titleEl.textContent = user.nombre ? String(user.nombre) : "Tu cuenta";
        if (emailEl) emailEl.textContent = user.email || "";
        renderAvatar(user);
    }

    function providerLabel(provider) {
        var value = String(provider || "").toLowerCase();
        if (!value || value === "email") return "Correo y contraseña";
        if (value === "google") return "Google";
        if (value === "facebook") return "Facebook";
        return String(provider);
    }

    function renderAccess(user) {
        user = user || {};
        var accessEmail = VX.$("accessEmail");
        var accessProvider = VX.$("accessProvider");
        var accessCreated = VX.$("accessCreated");
        var accessLast = VX.$("accessLast");
        if (accessEmail) accessEmail.textContent = user.email || "—";
        if (accessProvider) accessProvider.textContent = providerLabel(user.provider);
        if (accessCreated) accessCreated.textContent = formatShortDate(user.created_at) || "—";
        if (accessLast) accessLast.textContent = formatShortDate(user.last_sign_in_at) || "—";
    }

    function fillProfile(user) {
        user = user || {};
        var profileName = VX.$("profileName");
        var profileSurnames = VX.$("profileSurnames");
        var profilePhone = VX.$("profilePhone");
        if (profileName) profileName.value = user.nombre || "";
        if (profileSurnames) profileSurnames.value = user.apellidos || "";
        if (profilePhone) profilePhone.value = user.telefono || "";
    }

    function initTabs() {
        var buttons = Array.prototype.slice.call(panel.querySelectorAll("[data-account-tab]"));
        var sections = Array.prototype.slice.call(panel.querySelectorAll("[data-account-panel]"));
        if (!buttons.length || !sections.length) return;

        var hashes = {
            orders: "",
            profile: "#datos-personales",
            access: "#acceso",
            security: "#seguridad",
            preferences: "#preferences",
            settings: "#configuracion"
        };

        function tabFromHash() {
            var hash = String(location.hash || "").toLowerCase();
            if (hash === "#preferences" || hash === "#preferencias") return "preferences";
            if (hash === "#configuracion" || hash === "#configuración" || hash === "#settings") return "settings";
            if (hash === "#datos-personales" || hash === "#perfil") return "profile";
            if (hash === "#acceso") return "access";
            if (hash === "#seguridad") return "security";
            return "orders";
        }

        function activate(name, updateHash) {
            var found = buttons.some(function (button) {
                return button.getAttribute("data-account-tab") === name;
            });
            if (!found) name = "orders";

            buttons.forEach(function (button) {
                var active = button.getAttribute("data-account-tab") === name;
                button.classList.toggle("is-active", active);
                button.setAttribute("aria-selected", active ? "true" : "false");
                button.tabIndex = active ? 0 : -1;
            });
            sections.forEach(function (section) {
                section.hidden = section.getAttribute("data-account-panel") !== name;
            });

            if (updateHash && window.history && window.history.replaceState) {
                window.history.replaceState(null, "", location.pathname + location.search + (hashes[name] || ""));
            }
        }

        buttons.forEach(function (button, index) {
            button.addEventListener("click", function () {
                activate(button.getAttribute("data-account-tab"), true);
            });
            button.addEventListener("keydown", function (event) {
                var next = null;
                if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % buttons.length;
                else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + buttons.length) % buttons.length;
                else if (event.key === "Home") next = 0;
                else if (event.key === "End") next = buttons.length - 1;
                if (next === null) return;
                event.preventDefault();
                var target = buttons[next];
                activate(target.getAttribute("data-account-tab"), true);
                target.focus();
            });
        });
        window.addEventListener("hashchange", function () { activate(tabFromHash(), false); });
        activate(tabFromHash(), false);
    }

    var session = null;
    try {
        session = await VXAUTH.getSession();
    } catch (e) {}

    if (!session) {
        if (guest) guest.hidden = false;
        mountPreferences(true);
        if (window.VXPREFS && typeof VXPREFS.setUser === "function") VXPREFS.setUser(null);
        return null;
    }

    mountPreferences(false);
    panel.hidden = false;
    if (window.VXPREFS && typeof VXPREFS.setUser === "function") VXPREFS.setUser(session.user);
    renderIdentity(session.user);
    renderAccess(session.user);
    fillProfile(session.user);
    initTabs();

    if (logout) {
        logout.addEventListener("click", async function () {
            logout.disabled = true;
            logout.textContent = "Cerrando sesión…";
            try {
                await VXAUTH.signOut();
            } catch (e) {}
            if (window.VXPREFS && typeof VXPREFS.setUser === "function") VXPREFS.setUser(null);
            location.href = "login.html";
        });
    }

    function setNotice(message, isError) {
        if (!noticeEl) return;
        noticeEl.textContent = message || "";
        noticeEl.hidden = !message;
        noticeEl.classList.toggle("is-error", Boolean(isError));
    }

    var profileForm = VX.$("profileForm"), profileName = VX.$("profileName"),
        profileSurnames = VX.$("profileSurnames"), profilePhone = VX.$("profilePhone"),
        profileSave = VX.$("profileSave"), profileStatus = VX.$("profileStatus");

    if (profileForm) {
        profileForm.addEventListener("submit", async function (event) {
            event.preventDefault();
            if (profileSave && profileSave.disabled) return;
            var nombre = profileName ? profileName.value.trim() : "";
            var apellidos = profileSurnames ? profileSurnames.value.trim() : "";
            var telefono = profilePhone ? profilePhone.value.trim() : "";
            if (!nombre) {
                setStatus(profileStatus, "Escribe tu nombre.", true);
                if (profileName) profileName.focus();
                return;
            }
            setStatus(profileStatus, "");
            if (profileSave) {
                profileSave.disabled = true;
                profileSave.textContent = "Guardando…";
            }
            try {
                session.user = await VXAUTH.updateProfile({
                    nombre: nombre,
                    apellidos: apellidos,
                    telefono: telefono
                });
                renderIdentity(session.user);
                renderAccess(session.user);
                fillProfile(session.user);
                if (window.VXPREFS && typeof VXPREFS.setUser === "function") VXPREFS.setUser(session.user);
                if (window.VX && typeof VX.hydrateAccount === "function") VX.hydrateAccount();
                setStatus(profileStatus, "Datos personales guardados.");
            } catch (error) {
                setStatus(profileStatus, (error && error.message) || "No se pudieron guardar tus datos. Inténtalo de nuevo.", true);
            } finally {
                if (profileSave) {
                    profileSave.disabled = false;
                    profileSave.textContent = "Guardar datos personales";
                }
            }
        });
    }

    var passwordForm = VX.$("passwordForm"), newPassword = VX.$("newPassword"),
        confirmPassword = VX.$("confirmPassword"), passwordSave = VX.$("passwordSave"),
        passwordStatus = VX.$("passwordStatus");

    if (passwordForm) {
        passwordForm.addEventListener("submit", async function (event) {
            event.preventDefault();
            if (passwordSave && passwordSave.disabled) return;
            var password = newPassword ? newPassword.value : "";
            var confirmation = confirmPassword ? confirmPassword.value : "";
            if (password.length < 8) {
                setStatus(passwordStatus, "La contraseña debe tener al menos 8 caracteres.", true);
                if (newPassword) newPassword.focus();
                return;
            }
            if (password !== confirmation) {
                setStatus(passwordStatus, "Las contraseñas no coinciden.", true);
                if (confirmPassword) confirmPassword.focus();
                return;
            }
            setStatus(passwordStatus, "");
            if (passwordSave) {
                passwordSave.disabled = true;
                passwordSave.textContent = "Actualizando…";
            }
            try {
                await VXAUTH.updatePassword(password);
                passwordForm.reset();
                setStatus(passwordStatus, "Contraseña actualizada correctamente.");
            } catch (error) {
                setStatus(passwordStatus, (error && error.message) || "No se pudo cambiar la contraseña. Inténtalo de nuevo.", true);
            } finally {
                if (passwordSave) {
                    passwordSave.disabled = false;
                    passwordSave.textContent = "Cambiar contraseña";
                }
            }
        });
    }

    var prefsReset = VX.$("prefsReset"), settingsStatus = VX.$("settingsStatus");
    if (prefsReset) {
        prefsReset.addEventListener("click", function () {
            if (!window.VXPREFS) return;
            VXPREFS.reset();
            setStatus(settingsStatus, "Preferencias restablecidas.");
        });
    }

    var deleteOpen = VX.$("deleteDataOpen"), deleteDlg = VX.$("deleteDataDlg"),
        deleteConfirm = VX.$("deleteDataConfirm"), deleteKeep = VX.$("deleteDataKeep"),
        deleteStatus = VX.$("deleteDataStatus");

    function renderDeletionState(data) {
        if (!deleteOpen || !deleteStatus) return;
        deleteOpen.disabled = false;
        deleteOpen.textContent = "Solicitar eliminación de mis datos";
        if (!data) {
            deleteStatus.textContent = "No tienes solicitudes de eliminación activas.";
            return;
        }
        if (data.estado === "pendiente") {
            var until = formatShortDate(data.vence_at);
            var days = data.dias_restantes == null ? "" : " (" + data.dias_restantes + " días)";
            deleteStatus.textContent = "Solicitud registrada. Tus datos se eliminarán el " + until + days + ". Hasta entonces se conservan por seguridad antifraude.";
            deleteOpen.disabled = true;
            deleteOpen.textContent = "Solicitud en curso";
        } else if (data.estado === "procesada") {
            var done = data.procesado_at ? " el " + formatShortDate(data.procesado_at) : "";
            deleteStatus.textContent = "Tus datos personales ya fueron eliminados" + done + ".";
            deleteOpen.disabled = true;
            deleteOpen.textContent = "Datos eliminados";
        } else {
            deleteStatus.textContent = "Tu última solicitud fue cancelada. Puedes volver a solicitarlo.";
        }
    }

    function loadDeletionState() {
        if (!deleteStatus || !window.VXAUTH || typeof VXAUTH.rest !== "function") return Promise.resolve();
        return VXAUTH.rest("/rpc/mi_solicitud_eliminacion", { method: "POST", body: {} })
            .then(renderDeletionState)
            .catch(function () {
                deleteStatus.textContent = "No se pudo comprobar tu solicitud en este momento.";
            });
    }

    function requestDeletion() {
        if (!deleteConfirm) return;
        deleteConfirm.disabled = true;
        deleteConfirm.textContent = "Enviando…";
        VXAUTH.rest("/rpc/solicitar_eliminacion_datos", { method: "POST", body: { p_motivo: "" } })
            .then(function (data) {
                renderDeletionState(data);
                if (deleteDlg && deleteDlg.open) deleteDlg.close();
                setNotice("Tu solicitud de eliminación quedó registrada.");
            })
            .catch(function (error) {
                setNotice((error && error.message) || "No se pudo registrar la solicitud.", true);
            })
            .then(function () {
                deleteConfirm.disabled = false;
                deleteConfirm.textContent = "Sí, solicitar eliminación";
            });
    }

    if (deleteOpen && deleteDlg) {
        deleteOpen.addEventListener("click", function () {
            if (typeof deleteDlg.showModal === "function") deleteDlg.showModal();
            else if (window.confirm("¿Solicitar la eliminación de tus datos personales?")) requestDeletion();
        });
    }
    if (deleteKeep && deleteDlg) {
        deleteKeep.addEventListener("click", function () { deleteDlg.close(); });
    }
    if (deleteConfirm) {
        deleteConfirm.addEventListener("click", function () { requestDeletion(); });
    }

    function loadOrders() {
        if (!list) return Promise.resolve();
        list.innerHTML = '<p class="account-empty">Cargando tus pedidos…</p>';
        return VXAUTH.rest("/rpc/mis_pedidos", { method: "POST", body: {} }).then(function (orders) {
            if (!Array.isArray(orders) || !orders.length) {
                list.innerHTML = '<p class="account-empty">Todavía no tienes pedidos vinculados a tu cuenta. Los pedidos realizados sin iniciar sesión pueden consultarse con su código y código de seguimiento.</p>';
                return;
            }
            list.innerHTML = orders.map(renderOrder).join("");
            hydrateGuarantees(list);
        }).catch(function () {
            list.innerHTML = '<p class="account-empty" role="alert">No se pudieron cargar tus pedidos en este momento. Inténtalo de nuevo más tarde.</p>';
        });
    }

    async function cancelOrder(button) {
        var id = button.getAttribute("data-cancel-order");
        var code = button.getAttribute("data-order-code") || "";
        if (!id) return;
        if (!await askCancelOrder(code)) return;

        button.disabled = true;
        button.textContent = "Cancelando…";
        setNotice("");

        try {
            await VXAUTH.rest("/rpc/cancelar_pedido", { method: "POST", body: { p_pedido_id: id } });
            await loadOrders();
            setNotice("El pedido " + code + " fue cancelado correctamente.");
        } catch (error) {
            button.disabled = false;
            button.textContent = "Cancelar pedido";
            setNotice((error && error.message) || "No se pudo cancelar el pedido. Inténtalo de nuevo.", true);
        }
    }

    if (list) {
        list.addEventListener("click", function (event) {
            var button = event.target.closest("[data-cancel-order]");
            if (button) cancelOrder(button);
        });
    }

    window.addEventListener("vx:order-complete", function () {
        loadOrders();
    });

    await loadOrders();
    await loadDeletionState();
    return session;
}

function askCancelOrder(code) {
    var dialog = document.getElementById("cancelDlg");
    var message = document.getElementById("cancelMessage");
    var codeElement = document.getElementById("cancelCode");
    var keep = document.getElementById("cancelKeep");
    var confirmButton = document.getElementById("cancelConfirm");

    if (!dialog || typeof dialog.showModal !== "function" || !keep || !confirmButton) {
        return Promise.resolve(window.confirm("¿Cancelar el pedido " + code + "? Esta acción no se puede deshacer."));
    }

    if (message) message.textContent = "Vas a cancelar este pedido. Esta acción no se puede deshacer y el equipo de VOLXEN verá que lo cancelaste.";
    if (codeElement) codeElement.textContent = code || "";
    confirmButton.disabled = false;

    return new Promise(function (resolve) {
        var settled = false;

        function cleanup(value) {
            if (settled) return;
            settled = true;
            keep.removeEventListener("click", onKeep);
            confirmButton.removeEventListener("click", onConfirm);
            dialog.removeEventListener("cancel", onCancel);
            dialog.removeEventListener("close", onClose);
            if (dialog.open) dialog.close();
            resolve(value);
        }

        function onKeep() { cleanup(false); }
        function onConfirm() { cleanup(true); }
        function onCancel(event) { event.preventDefault(); cleanup(false); }
        function onClose() { cleanup(false); }

        keep.addEventListener("click", onKeep);
        confirmButton.addEventListener("click", onConfirm);
        dialog.addEventListener("cancel", onCancel);
        dialog.addEventListener("close", onClose);
        dialog.showModal();
    });
}

function stateClass(estado) {
    var value = String(estado || "").toLowerCase();
    if (/cancel|rechaz/.test(value)) return "is-cancelled";
    if (/entreg|complet/.test(value)) return "is-delivered";
    if (/camino|ruta|envi|transp|despach/.test(value)) return "is-shipping";
    if (/prepar|proces|aprob|list/.test(value)) return "is-preparing";
    return "is-pending";
}

function formatShortDate(value) {
    var date = value ? new Date(value) : null;
    if (!date || isNaN(date.getTime())) return "";
    return date.toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" });
}

function formatDateTime(value) {
    var date = value ? new Date(value) : null;
    if (!date || isNaN(date.getTime())) return "";
    return date.toLocaleString("es", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

var TRACKING_STATES = [
    "Pedido recibido",
    "Confirmando pedido",
    "Preparando pedido",
    "En camino",
    "Entregado"
];

function renderTimeline(order) {
    var history = Array.isArray(order.historial) ? order.historial : [];
    var byState = {};
    history.slice().sort(function (a, b) {
        return String(a.created_at).localeCompare(String(b.created_at));
    }).forEach(function (item) {
        if (item && item.estado) byState[VX.estadoLargo(item.estado)] = item;
    });

    var current = VX.estadoLargo(order.estado);
    var isCancelled = /cancel|rechaz/i.test(String(order.estado || ""));
    var states = TRACKING_STATES.slice();

    if (isCancelled) {
        states = history.map(function (item) { return VX.estadoLargo(item.estado); }).filter(function (state, index, all) {
            return state && all.indexOf(state) === index;
        });
        if (states.indexOf("Cancelado") === -1) states.push("Cancelado");
    } else if (!states.includes(current)) {
        states.push(current);
    }

    var currentIndex = states.indexOf(current);
    var steps = states.map(function (state, index) {
        var entry = byState[state];
        var reached = Boolean(entry) || state === current;
        var done = reached && (currentIndex === -1 || index <= currentIndex);
        var isCurrent = state === current;
        var date = entry && entry.created_at ? formatDateTime(entry.created_at) : "";
        var comment = entry && entry.comentario ? String(entry.comentario).trim() : "";

        return '<li class="account-timeline-step ' +
            (done ? "is-done " : "is-pending ") +
            (isCurrent ? "is-current" : "") + '"' +
            (isCurrent ? ' aria-current="step"' : "") + '>' +
            '<span class="account-timeline-dot" aria-hidden="true"></span>' +
            '<div class="account-timeline-copy">' +
                '<p class="account-timeline-state">' + esc(VX.estadoLargo(state)) + '</p>' +
                '<p class="account-timeline-date">' + esc(date || (isCurrent ? "En curso" : "Pendiente")) + '</p>' +
                (comment ? '<p class="account-timeline-comment">' + esc(comment) + '</p>' : '') +
            '</div>' +
        '</li>';
    }).join("");

    return '<ol class="account-timeline">' + steps + '</ol>';
}

function hydrateGuarantees(list) {
    if (!list || !window.VXGarantia || typeof window.VXGarantia.renderInline !== "function") return;
    list.querySelectorAll("[data-guarantee-order]").forEach(function (host) {
        var id = host.getAttribute("data-guarantee-order");
        if (!id) return;

        VXAUTH.rest("/rpc/mi_garantia", { method: "POST", body: { p_pedido_id: id } }).then(function (data) {
            if (!data || data.activo !== true || !data.token) {
                host.innerHTML = '<p class="account-order-empty">No incluye garantía documentada.</p>';
                return;
            }
            window.VXGarantia.renderInline(host, data.token, {
                code: host.getAttribute("data-guarantee-code") || "Pedido VOLXEN",
                managerName: data.comercial || host.getAttribute("data-guarantee-manager") || "VOLXEN",
                showLink: false
            });
        }).catch(function () {
            host.remove();
        });
    });
}

function renderOrder(order) {
    var items = Array.isArray(order.items) ? order.items : [];
    var units = items.reduce(function (total, item) {
        return total + (Number(item.cantidad) || 0);
    }, 0);
    var fecha = formatShortDate(order.created_at);
    var total = Number(order.total_usd) || 0;
    var estado = VX.estadoLargo(order.estado);
    var cancelable = order.puede_cancelar === true && !/cancel|rechaz|entreg/.test(String(order.estado || "").toLowerCase());
    var whatsapp = whatsappFor(order);
    var delivered = /entreg|complet/.test(String(order.estado || "").toLowerCase());

    var itemsHtml = items.map(function (item) {
        var quantity = Number(item.cantidad) || 0;
        return '<li><span>' + esc(item.producto_nombre || "Producto") + '</span><span>×' + quantity + '</span><span>' +
            VX.fm(Number(item.subtotal) || 0) + '</span></li>';
    }).join("");

    return '<details class="account-order-card">' +
        '<summary class="account-order-summary">' +
            '<span class="account-order-main">' +
                '<span class="account-order-code">' + esc(order.codigo) + '</span>' +
                '<span class="account-order-meta">' +
                    (fecha ? esc(fecha) + ' · ' : '') +
                    (units ? units + (units === 1 ? ' unidad' : ' unidades') : 'Sin productos') +
                '</span>' +
                '<span class="account-order-state ' + stateClass(order.estado) + '">' + esc(estado) + '</span>' +
            '</span>' +
            '<span class="account-order-total">' + VX.fm(total) + '</span>' +
            '<span class="account-order-chevron" aria-hidden="true"><i class="fa-solid fa-chevron-down"></i></span>' +
        '</summary>' +
        '<div class="account-order-body">' +
            (order.cancelado_por_cliente ? '<p class="account-order-cancel-note">Cancelaste este pedido.</p>' : '') +
            '<p class="account-order-label">Productos</p>' +
            (itemsHtml ? '<ul class="account-order-items">' + itemsHtml + '</ul>' : '<p class="account-order-empty">Sin productos registrados.</p>') +
            '<p class="account-order-label">Seguimiento</p>' +
            renderTimeline(order) +
            (delivered
                ? '<div class="account-guarantee" data-guarantee-order="' + esc(order.id) + '" data-guarantee-code="' + esc(order.codigo) + '" data-guarantee-manager="' + esc(order.gestor_nombre || "VOLXEN") + '"></div>'
                : '') +
            '<div class="account-order-actions">' +
                (whatsapp ? '<a class="account-order-wa" href="' + whatsapp + '" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Consultar por WhatsApp</a>' : '') +
                (cancelable ? '<button type="button" class="account-order-cancel" data-cancel-order="' + esc(order.id) + '" data-order-code="' + esc(order.codigo) + '">Cancelar pedido</button>' : '') +
            '</div>' +
        '</div>' +
    '</details>';
}

function whatsappFor(order) {
    var number = String(((window.VOLXEN_CONFIG || {}).WHATSAPP) || "").replace(/\D/g, "");
    if (!number) return "";
    return "https://wa.me/" + number + "?text=" + encodeURIComponent("Hola, necesito ayuda con mi pedido " + (order.codigo || "") + ".");
}

function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"]/g, function (character) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[character];
    });
}

window.initPedidos = initPedidos;
