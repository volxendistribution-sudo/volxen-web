(function () {
    "use strict";

    var STORAGE_KEY = "volxen-prefs";
    var LEGACY_KEY = "volxen-gs-theme";
    var root = document.documentElement;
    var media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

    function readRaw() {
        try {
            var raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
            return raw && typeof raw === "object" ? raw : {};
        } catch (error) {
            return {};
        }
    }

    function readTheme() {
        var raw = readRaw();
        if (raw.theme === "light" || raw.theme === "dark" || raw.theme === "system") return raw.theme;
        try {
            var legacy = localStorage.getItem(LEGACY_KEY);
            if (legacy === "light" || legacy === "dark") return legacy;
        } catch (error) {}
        return "light";
    }

    function resolved(theme) {
        if (theme === "system") return media && media.matches ? "dark" : "light";
        return theme === "dark" ? "dark" : "light";
    }

    function updateMeta(theme) {
        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute("content", theme === "dark" ? "#12110F" : "#F8F7F4");
    }

    function updateControls(theme) {
        var dark = theme === "dark";
        document.querySelectorAll("[data-adm-theme-toggle]").forEach(function (button) {
            button.setAttribute("aria-checked", dark ? "true" : "false");
            button.setAttribute("aria-label", dark ? "Cambiar a tema claro" : "Cambiar a tema oscuro");
            button.setAttribute("title", dark ? "Tema oscuro" : "Tema claro");
        });
    }

    function apply(theme, persist) {
        var next = resolved(theme);
        root.setAttribute("data-theme", next);
        updateMeta(next);
        updateControls(next);
        if (!persist) return next;

        var raw = readRaw();
        raw.theme = theme;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
        } catch (error) {}
        try {
            if (theme === "light" || theme === "dark") localStorage.setItem(LEGACY_KEY, theme);
            else localStorage.removeItem(LEGACY_KEY);
        } catch (error) {}
        return next;
    }

    function toggle() {
        var current = root.getAttribute("data-theme") === "dark" ? "dark" : "light";
        return apply(current === "dark" ? "light" : "dark", true);
    }

    function bind() {
        updateControls(root.getAttribute("data-theme") === "dark" ? "dark" : "light");
        document.querySelectorAll("[data-adm-theme-toggle]").forEach(function (button) {
            if (button.getAttribute("data-adm-theme-bound") === "1") return;
            button.setAttribute("data-adm-theme-bound", "1");
            button.addEventListener("click", toggle);
        });
    }

    apply(readTheme(), false);

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", bind);
    } else {
        bind();
    }

    window.addEventListener("storage", function (event) {
        if (event.key !== STORAGE_KEY && event.key !== LEGACY_KEY) return;
        apply(readTheme(), false);
    });

    if (media) {
        var onSchemeChange = function () {
            if (readTheme() === "system") apply("system", false);
        };
        if (typeof media.addEventListener === "function") media.addEventListener("change", onSchemeChange);
        else if (typeof media.addListener === "function") media.addListener(onSchemeChange);
    }

    window.VXADMINTHEME = {
        get: function () {
            return root.getAttribute("data-theme") === "dark" ? "dark" : "light";
        },
        toggle: toggle,
        apply: apply
    };
})();
