(function () {
    "use strict";

    var STORAGE_KEY = "volxen-prefs";
    var LEGACY_THEME_KEY = "volxen-gs-theme";
    var THEME_EFFECT = "circle";
    var root = document.documentElement;
    var listeners = [];
    var animating = false;
    var pending = null;
    var switchTimer = 0;
    var initialized = false;
    var userScope = "";
    var userPrefs = null;
    var syncTimer = 0;
    var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    var colorScheme = window.matchMedia("(prefers-color-scheme: dark)");

    var DEFAULTS = {
        theme: "light",
        font: "brand",
        textSize: "normal",
        lang: "es"
    };

    var VALID = {
        theme: ["light", "dark", "system"],
        font: ["brand", "system", "compact"],
        textSize: ["normal", "large", "xlarge"],
        lang: ["es"]
    };

    function surface() {
        return root.getAttribute("data-surface") === "gestor" ? "gestor" : "store";
    }

    function scopedKey(base) {
        return userScope && surface() !== "gestor" ? base + ":" + userScope : base;
    }

    function surfaceTheme() {
        return surface() === "gestor" ? "dark" : "light";
    }

    function readRaw() {
        try {
            return JSON.parse(localStorage.getItem(scopedKey(STORAGE_KEY)) || "null") || {};
        } catch (error) {
            return {};
        }
    }

    function readLegacyTheme() {
        try {
            var value = localStorage.getItem(scopedKey(LEGACY_THEME_KEY));
            return value === "light" || value === "dark" ? value : "";
        } catch (error) {
            return "";
        }
    }

    function normalize(raw) {
        var prefs = {};
        Object.keys(DEFAULTS).forEach(function (key) {
            prefs[key] = VALID[key].indexOf(raw[key]) !== -1 ? raw[key] : DEFAULTS[key];
        });

        if (VALID.theme.indexOf(raw.theme) === -1) {
            var legacy = readLegacyTheme();
            prefs.theme = legacy || surfaceTheme();
        }

        return prefs;
    }

    function read() {
        var raw = userPrefs && typeof userPrefs === "object" ? userPrefs : readRaw();
        return normalize(raw);
    }

    function write(prefs) {
        try {
            localStorage.setItem(scopedKey(STORAGE_KEY), JSON.stringify(prefs));
        } catch (error) {}
    }

    function writeLegacyTheme(theme) {
        try {
            if (theme === "light" || theme === "dark") {
                localStorage.setItem(scopedKey(LEGACY_THEME_KEY), theme);
            } else {
                localStorage.removeItem(scopedKey(LEGACY_THEME_KEY));
            }
        } catch (error) {}
    }

    function scheduleRemote(prefs) {
        if (!userScope || surface() === "gestor" || !window.VXAUTH || typeof VXAUTH.updateProfile !== "function") return;
        window.clearTimeout(syncTimer);
        syncTimer = window.setTimeout(function () {
            VXAUTH.updateProfile({ preferencias: prefs }).catch(function () {});
        }, 250);
    }

    function resolvedTheme(theme) {
        if (theme === "system") return colorScheme.matches ? "dark" : "light";
        return theme === "dark" ? "dark" : "light";
    }

    function updateMeta(theme) {
        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute("content", theme === "dark" ? "#12110F" : "#1F4036");
    }

    function updateThemeToggle(theme) {
        var button = document.getElementById("gsThemeToggle");
        if (!button) return;
        var dark = theme === "dark";
        button.setAttribute("aria-checked", dark ? "true" : "false");
        button.setAttribute("aria-label", dark ? "Cambiar a tema claro" : "Cambiar a tema oscuro");
        button.setAttribute("title", dark ? "Tema oscuro" : "Tema claro");
    }

    function apply(prefs) {
        var theme = resolvedTheme(prefs.theme);
        root.setAttribute("data-theme", theme);
        root.setAttribute("data-gs-theme", theme);
        root.setAttribute("data-font", prefs.font);
        root.setAttribute("data-text-size", prefs.textSize);
        root.setAttribute("data-lang", prefs.lang);
        root.setAttribute("lang", prefs.lang);
        updateMeta(theme);
        updateThemeToggle(theme);
    }

    function setThemeNow(theme) {
        root.setAttribute("data-theme", theme);
        root.setAttribute("data-gs-theme", theme);
        updateMeta(theme);
        updateThemeToggle(theme);
    }

    function notify(prefs) {
        listeners.slice().forEach(function (fn) {
            try {
                fn(prefs);
            } catch (error) {}
        });
        window.dispatchEvent(new CustomEvent("volxen:prefs", { detail: prefs }));
    }

    function beginSwitching() {
        root.classList.add("vx-theme-switching", "gs-theme-switching");
        window.clearTimeout(switchTimer);
        switchTimer = window.setTimeout(endSwitching, 1000);
    }

    function endSwitching() {
        window.clearTimeout(switchTimer);
        root.classList.remove(
            "vx-theme-switching",
            "vx-theme-vt",
            "vx-theme-fallback",
            "gs-theme-switching",
            "gs-theme-vt",
            "gs-theme-fallback"
        );
        root.style.removeProperty("--vx-theme-x");
        root.style.removeProperty("--vx-theme-y");
        root.style.removeProperty("--vx-theme-r");
    }

    function revealOrigin(origin) {
        var rect = origin && origin.getBoundingClientRect ? origin.getBoundingClientRect() : null;
        var x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
        var y = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
        var r = Math.hypot(
            Math.max(x, window.innerWidth - x),
            Math.max(y, window.innerHeight - y)
        );
        root.style.setProperty("--vx-theme-x", x + "px");
        root.style.setProperty("--vx-theme-y", y + "px");
        root.style.setProperty("--vx-theme-r", r + "px");
    }

    function canReveal() {
        return THEME_EFFECT === "circle" &&
            typeof document.startViewTransition === "function" &&
            typeof CSS !== "undefined" &&
            typeof CSS.supports === "function" &&
            CSS.supports("clip-path", "circle(1px at 50% 50%)");
    }

    function fadeColor(theme) {
        if (theme === "dark") return "#12110F";
        return surface() === "gestor" ? "#F8F7F4" : "#F7F2E8";
    }

    function fallbackFade(theme, done) {
        var overlay = document.createElement("div");
        overlay.className = "vx-theme-fade";
        overlay.setAttribute("aria-hidden", "true");
        overlay.style.backgroundColor = fadeColor(theme);
        document.body.appendChild(overlay);
        root.classList.add("vx-theme-fallback", "gs-theme-fallback");

        var half = 175;

        window.requestAnimationFrame(function () {
            overlay.style.transition = "opacity " + half + "ms ease";
            overlay.style.opacity = "1";
        });

        window.setTimeout(function () {
            setThemeNow(theme);
            overlay.style.opacity = "0";
        }, half);

        window.setTimeout(function () {
            overlay.remove();
            done();
        }, half * 2);
    }

    function startTransition(theme, origin) {
        animating = true;
        beginSwitching();

        function done() {
            animating = false;
            endSwitching();
            if (pending) {
                var queued = pending;
                pending = null;
                applyThemeWithTransition(queued.theme, queued.origin);
            }
        }

        if (canReveal()) {
            revealOrigin(origin);
            root.classList.add("vx-theme-vt", "gs-theme-vt");
            try {
                var transition = document.startViewTransition(function () {
                    setThemeNow(theme);
                });
                if (transition && transition.finished) {
                    transition.finished.then(done, done);
                } else {
                    done();
                }
                return;
            } catch (error) {
                root.classList.remove("vx-theme-vt", "gs-theme-vt");
            }
        }

        fallbackFade(theme, done);
    }

    function applyThemeWithTransition(theme, origin) {
        if (animating) {
            pending = { theme: theme, origin: origin };
            return;
        }

        if (theme === root.getAttribute("data-theme")) {
            setThemeNow(theme);
            return;
        }

        if (reducedMotion.matches) {
            setThemeNow(theme);
            return;
        }

        startTransition(theme, origin);
    }

    function set(key, value, options) {
        options = options || {};
        var prefs = read();
        if (!VALID[key] || VALID[key].indexOf(value) === -1) return prefs;

        prefs[key] = value;
        write(prefs);
        if (userScope && surface() !== "gestor") {
            userPrefs = prefs;
            scheduleRemote(prefs);
        }

        if (key === "theme") {
            writeLegacyTheme(value);
            applyThemeWithTransition(resolvedTheme(value), options.origin);
        } else {
            apply(prefs);
        }

        notify(prefs);
        return prefs;
    }

    function toggleTheme() {
        var prefs = read();
        var next = resolvedTheme(prefs.theme) === "dark" ? "light" : "dark";
        return set("theme", next, { origin: document.getElementById("gsThemeToggle") });
    }

    function reset() {
        try {
            localStorage.removeItem(scopedKey(STORAGE_KEY));
            localStorage.removeItem(scopedKey(LEGACY_THEME_KEY));
        } catch (error) {}
        userPrefs = null;
        var prefs = normalize({});
        write(prefs);
        if (userScope && surface() !== "gestor") {
            userPrefs = prefs;
            scheduleRemote(prefs);
        }
        apply(prefs);
        notify(prefs);
        return prefs;
    }

    function setUser(user) {
        if (surface() === "gestor") return read();
        var nextScope = user && user.id ? String(user.id) : "";
        var nextPrefs = user && user.preferences && typeof user.preferences === "object" ? user.preferences : null;
        var changed = nextScope !== userScope || JSON.stringify(nextPrefs) !== JSON.stringify(userPrefs);
        userScope = nextScope;
        userPrefs = nextPrefs;
        var prefs = read();
        if (changed) {
            if (userScope) write(prefs);
            apply(prefs);
            notify(prefs);
        }
        return prefs;
    }

    function subscribe(fn) {
        listeners.push(fn);
        return function () {
            var index = listeners.indexOf(fn);
            if (index >= 0) listeners.splice(index, 1);
        };
    }

    function option(label, value, title, description, sample) {
        return '<label class="vx-prefs-option">' +
            '<input type="radio" name="' + label + '" value="' + value + '" data-pref="' + label + '">' +
            '<span class="vx-prefs-option-body">' +
            sample +
            '<span><strong>' + title + '</strong><small>' + description + '</small></span>' +
            '</span></label>';
    }

    function template() {
        var gestor = surface() === "gestor";
        var staffExtras = gestor
            ? '<div class="vx-prefs-group"><p class="vx-prefs-group-title">Legal</p>' +
              '<ul class="vx-prefs-legal">' +
              '<li><a href="privacidad.html">Política de privacidad</a></li>' +
              '<li><a href="terminos.html">Términos y condiciones</a></li>' +
              '</ul></div>' +
              '<div class="vx-prefs-actions"><button type="button" class="vx-prefs-reset" data-prefs-reset>Restablecer preferencias</button></div>'
            : "";
        return '<div class="vx-prefs">' +
            '<div class="vx-prefs-head">' +
            '<div><p class="vx-prefs-eyebrow">' + (gestor ? "Panel" : "Mi cuenta") + '</p>' +
            '<h2 id="vxPrefsTitle" class="vx-prefs-title">Preferencias</h2>' +
            '<p class="vx-prefs-intro">' + (gestor
                ? "Personaliza cómo se ve el panel en este dispositivo."
                : "Elige cómo quieres ver el texto y la interfaz de tu cuenta.") + '</p></div>' +
            '<p class="vx-prefs-status" data-prefs-status role="status" aria-live="polite"></p>' +
            '</div>' +

            '<fieldset class="vx-prefs-group"><legend class="vx-prefs-group-title">Apariencia</legend>' +
            '<div class="vx-prefs-options">' +
            option("theme", "light", "Claro", "Fondo luminoso", '<span class="vx-prefs-swatch vx-prefs-swatch-light" aria-hidden="true"></span>') +
            option("theme", "dark", "Oscuro", "Fondo oscuro", '<span class="vx-prefs-swatch vx-prefs-swatch-dark" aria-hidden="true"></span>') +
            option("theme", "system", "Automático", "Según el sistema", '<span class="vx-prefs-swatch vx-prefs-swatch-system" aria-hidden="true"></span>') +
            '</div></fieldset>' +

            '<fieldset class="vx-prefs-group"><legend class="vx-prefs-group-title">Tipografía</legend>' +
            '<div class="vx-prefs-options">' +
            option("font", "brand", "Marca", "DM Sans + Inter Tight", '<span class="vx-prefs-font-sample vx-prefs-font-brand" aria-hidden="true">Aa</span>') +
            option("font", "system", "Sistema", "La fuente del dispositivo", '<span class="vx-prefs-font-sample vx-prefs-font-system" aria-hidden="true">Aa</span>') +
            option("font", "compact", "Compacta", "Inter Tight", '<span class="vx-prefs-font-sample vx-prefs-font-compact" aria-hidden="true">Aa</span>') +
            '</div></fieldset>' +

            '<fieldset class="vx-prefs-group"><legend class="vx-prefs-group-title">Tamaño de texto</legend>' +
            '<div class="vx-prefs-options">' +
            option("textSize", "normal", "Normal", "Tamaño estándar", '<span class="vx-prefs-font-sample" aria-hidden="true">Aa</span>') +
            option("textSize", "large", "Grande", "Un poco más grande", '<span class="vx-prefs-font-sample" aria-hidden="true">Aa</span>') +
            option("textSize", "xlarge", "Muy grande", "Máxima legibilidad", '<span class="vx-prefs-font-sample" aria-hidden="true">Aa</span>') +
            '</div>' +
            '<p class="vx-prefs-preview" aria-hidden="true">Así se verá el texto en ' + (gestor ? "el panel." : "VOLXEN.") + '</p></fieldset>' +

            '<fieldset class="vx-prefs-group"><legend class="vx-prefs-group-title">Idioma</legend>' +
            '<label class="vx-prefs-select"><span>Idioma de la interfaz</span>' +
            '<select data-pref="lang"><option value="es">Español</option><option value="en" disabled>English (próximamente)</option></select>' +
            '</label></fieldset>' +
            staffExtras +
            '</div>';
    }

    function syncControls(container, prefs) {
        container.querySelectorAll("input[data-pref]").forEach(function (input) {
            var key = input.getAttribute("data-pref");
            if (input.type === "radio") {
                input.checked = prefs[key] === input.value;
                var label = input.closest(".vx-prefs-option");
                if (label) label.classList.toggle("is-selected", input.checked);
            }
        });
        var select = container.querySelector('select[data-pref="lang"]');
        if (select) select.value = prefs.lang;
    }

    function showStatus(container, message) {
        var status = container.querySelector("[data-prefs-status]");
        if (!status) return;
        status.textContent = message;
        window.clearTimeout(status._vxTimer);
        status._vxTimer = window.setTimeout(function () {
            status.textContent = "";
        }, 2200);
    }

    function render(container) {
        if (!container) return;
        if (container.getAttribute("data-vx-prefs-ready") === "1") {
            syncControls(container, read());
            return;
        }
        container.setAttribute("data-vx-prefs-ready", "1");
        container.innerHTML = template();
        syncControls(container, read());

        container.addEventListener("change", function (event) {
            var input = event.target;
            var key = input.getAttribute ? input.getAttribute("data-pref") : null;
            if (!key) return;
            if (key === "lang" && input.value !== "es") {
                syncControls(container, read());
                return;
            }
            set(key, input.value, {
                origin: input.closest(".vx-prefs-option") || input,
                animate: key === "theme"
            });
            showStatus(container, "Preferencias guardadas");
            syncControls(container, read());
        });

        container.addEventListener("click", function (event) {
            var resetButton = event.target.closest ? event.target.closest("[data-prefs-reset]") : null;
            if (!resetButton) return;
            reset();
            showStatus(container, "Preferencias restablecidas");
            syncControls(container, read());
        });
    }

    function mountAll() {
        document.querySelectorAll("[data-vx-prefs]").forEach(render);
    }

    function bindDialog() {
        var open = document.getElementById("gsPreferencesOpen");
        var dialog = document.getElementById("gsPreferencesDialog");
        var close = document.getElementById("gsPreferencesClose");
        if (!dialog) return;

        function openDialog() {
            if (typeof dialog.showModal === "function") {
                if (!dialog.open) dialog.showModal();
            } else {
                dialog.setAttribute("open", "");
            }
        }

        function closeDialog() {
            if (typeof dialog.close === "function") {
                dialog.close();
            } else {
                dialog.removeAttribute("open");
            }
        }

        if (open) open.addEventListener("click", openDialog);
        if (close) close.addEventListener("click", closeDialog);
        dialog.addEventListener("click", function (event) {
            if (event.target === dialog) closeDialog();
        });
    }

    function listenMedia() {
        var handler = function () {
            var prefs = read();
            if (prefs.theme === "system") {
                apply(prefs);
                notify(prefs);
            }
        };
        if (typeof colorScheme.addEventListener === "function") {
            colorScheme.addEventListener("change", handler);
        } else if (typeof colorScheme.addListener === "function") {
            colorScheme.addListener(handler);
        }
    }

    function init() {
        if (initialized) return;
        initialized = true;
        apply(read());
        subscribe(function (prefs) {
            document.querySelectorAll("[data-vx-prefs]").forEach(function (container) {
                syncControls(container, prefs);
            });
        });
        mountAll();
        bindDialog();
        listenMedia();
        window.addEventListener("storage", function (event) {
            if (event.key !== scopedKey(STORAGE_KEY) && event.key !== scopedKey(LEGACY_THEME_KEY)) return;
            var prefs = read();
            apply(prefs);
            notify(prefs);
        });
    }

    apply(read());

    window.VXPREFS = {
        get: read,
        set: set,
        toggleTheme: toggleTheme,
        reset: reset,
        setUser: setUser,
        subscribe: subscribe,
        apply: apply,
        render: render,
        resolvedTheme: resolvedTheme
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
