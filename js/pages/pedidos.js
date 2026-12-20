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
    var wantsTracking = Boolean(params.get("codigo") || params.get("seguimiento") || params.get("consulta") === "1");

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
        emailEl = VX.$("accountEmail"),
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
            return "profile";
        }

        function activate(name, updateHash) {
            var found = buttons.some(function (button) {
                return button.getAttribute("data-account-tab") === name;
            });
            if (!found) name = "profile";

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

    await loadDeletionState();
    return session;
}

function formatShortDate(value) {
    var date = value ? new Date(value) : null;
    if (!date || isNaN(date.getTime())) return "";
    return date.toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" });
}


window.initPedidos = initPedidos;
