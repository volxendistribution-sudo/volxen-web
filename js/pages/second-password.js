(function () {
    "use strict";

    var mounted = typeof WeakSet === "function" ? new WeakSet() : null;

    function formatDate(value) {
        if (!value) return "";
        var date = new Date(value);
        if (!Number.isFinite(date.getTime())) return "";
        try {
            return date.toLocaleDateString("es-ES", { day: "2-digit", month: "long", year: "numeric" });
        } catch (e) {
            return date.toLocaleDateString("es-ES");
        }
    }

    function escapeHtml(value) {
        return String(value == null ? "" : value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function state() {
        return window.VXAUTH.rest("/rpc/vx_segunda_clave_estado", { method: "POST", body: {} });
    }

    function call(name, body) {
        return window.VXAUTH.rest("/rpc/" + name, { method: "POST", body: body || {} });
    }

    function setMessage(container, message, isError) {
        var box = container.querySelector("[data-vx-second-msg]");
        if (!box) return;
        box.textContent = message || "";
        box.hidden = !message;
        box.classList.toggle("is-error", Boolean(isError));
    }

    function setBusy(button, busy, label) {
        if (!button) return;
        button.disabled = busy;
        if (label) button.textContent = busy ? "Guardando…" : label;
        button.setAttribute("aria-busy", busy ? "true" : "false");
    }

    function render(container, active, updatedAt, options) {
        var opts = options || {};
        var title = opts.title || "Segunda contraseña";
        var intro = active
            ? "Tu cuenta pide una segunda contraseña después del acceso normal. Puedes cambiarla o desactivarla cuando quieras."
            : "Añade una segunda contraseña para proteger el acceso a tu cuenta, además de la contraseña principal.";
        var badge = active
            ? '<span class="vx-second-badge is-on">Activa</span>'
            : '<span class="vx-second-badge">Sin configurar</span>';
        var updated = active && updatedAt
            ? '<p class="vx-second-meta">Actualizada el ' + escapeHtml(formatDate(updatedAt)) + ".</p>"
            : "";
        var currentField = active
            ? '<label class="vx-second-field"><span>Segunda contraseña actual</span><input type="password" data-vx-second-current autocomplete="current-password" minlength="8" maxlength="72" required></label>'
            : "";
        var actions = active
            ? '<div class="vx-second-actions"><button type="submit" class="vx-second-primary">Cambiar segunda contraseña</button><button type="button" class="vx-second-ghost" data-vx-second-remove>Desactivar</button></div>'
            : '<div class="vx-second-actions"><button type="submit" class="vx-second-primary">Activar segunda contraseña</button></div>';

        container.innerHTML =
            '<div class="vx-second-head"><div><h4 class="vx-second-title">' + escapeHtml(title) + "</h4><p class=\"vx-second-copy\">" + escapeHtml(intro) + "</p>" + updated + "</div>" + badge + "</div>" +
            '<form class="vx-second-form" novalidate>' +
            currentField +
            '<div class="vx-second-grid"><label class="vx-second-field"><span>Nueva segunda contraseña</span><input type="password" data-vx-second-new autocomplete="new-password" minlength="8" maxlength="72" required></label><label class="vx-second-field"><span>Confirmar segunda contraseña</span><input type="password" data-vx-second-confirm autocomplete="new-password" minlength="8" maxlength="72" required></label></div>' +
            '<p class="vx-second-msg" data-vx-second-msg role="status" aria-live="polite" hidden></p>' +
            actions +
            "</form>";

        var form = container.querySelector("form");
        var current = container.querySelector("[data-vx-second-current]");
        var next = container.querySelector("[data-vx-second-new]");
        var confirmation = container.querySelector("[data-vx-second-confirm]");
        var submit = container.querySelector(".vx-second-primary");
        var remove = container.querySelector("[data-vx-second-remove]");

        form.addEventListener("submit", async function (event) {
            event.preventDefault();
            setMessage(container, "");
            var value = next ? next.value : "";
            var repeat = confirmation ? confirmation.value : "";
            if (value.length < 8 || value.length > 72) {
                setMessage(container, "La segunda contraseña debe tener entre 8 y 72 caracteres.", true);
                if (next) next.focus();
                return;
            }
            if (value !== repeat) {
                setMessage(container, "Las segundas contraseñas no coinciden.", true);
                if (confirmation) confirmation.focus();
                return;
            }
            if (active && current && !current.value) {
                setMessage(container, "Escribe tu segunda contraseña actual.", true);
                current.focus();
                return;
            }
            setBusy(submit, true, active ? "Cambiar segunda contraseña" : "Activar segunda contraseña");
            try {
                await call("vx_guardar_segunda_clave", {
                    p_clave: value,
                    p_actual: active && current ? current.value : null
                });
                await load(container, options);
                setMessage(container, active ? "Segunda contraseña actualizada." : "Segunda contraseña activada.");
            } catch (error) {
                setMessage(container, (error && error.message) || "No se pudo guardar la segunda contraseña.", true);
            } finally {
                setBusy(submit, false, active ? "Cambiar segunda contraseña" : "Activar segunda contraseña");
            }
        });

        if (remove) {
            remove.addEventListener("click", async function () {
                setMessage(container, "");
                if (current && !current.value) {
                    setMessage(container, "Escribe tu segunda contraseña actual para desactivarla.", true);
                    current.focus();
                    return;
                }
                if (!window.confirm("¿Desactivar la segunda contraseña de tu cuenta?")) return;
                remove.disabled = true;
                remove.textContent = "Desactivando…";
                try {
                    await call("vx_eliminar_segunda_clave", {
                        p_actual: current ? current.value : ""
                    });
                    await load(container, options);
                    setMessage(container, "Segunda contraseña desactivada.");
                } catch (error) {
                    setMessage(container, (error && error.message) || "No se pudo desactivar la segunda contraseña.", true);
                    remove.disabled = false;
                    remove.textContent = "Desactivar";
                }
            });
        }
    }

    async function load(container, options) {
        if (!container) return;
        if (!window.VXAUTH || typeof VXAUTH.rest !== "function") {
            container.innerHTML = '<p class="vx-second-msg is-error">No se pudo cargar la configuración de seguridad.</p>';
            return;
        }
        container.classList.add("vx-second");
        if (!container.querySelector("[data-vx-second-loading]")) {
            container.innerHTML = '<p class="vx-second-loading" data-vx-second-loading>Comprobando segunda contraseña…</p>';
        }
        try {
            var data = await state();
            render(container, Boolean(data && data.activa), data && data.actualizado_at, options);
        } catch (error) {
            container.innerHTML = '<p class="vx-second-msg is-error">' + escapeHtml((error && error.message) || "No se pudo comprobar la segunda contraseña.") + "</p>";
        }
    }

    function mount(container, options) {
        if (!container) return;
        if (mounted && mounted.has(container)) {
            if (container.getAttribute("data-vx-second-ready") !== "1") load(container, options);
            return;
        }
        if (mounted) mounted.add(container);
        container.setAttribute("data-vx-second-ready", "1");
        load(container, options);
    }

    function autoMount() {
        document.querySelectorAll("[data-vx-second]").forEach(function (container) {
            mount(container);
        });
    }

    window.VXSECOND = {
        mount: mount,
        refresh: function (container) {
            if (container) load(container);
        }
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", autoMount);
    } else {
        autoMount();
    }
})();
