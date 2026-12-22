(function () {
    "use strict";

    var nativeFetch = typeof window.fetch === "function" ? window.fetch.bind(window) : null;
    var TOKEN_KEY = "vx_bot_token";
    var tokenPromise = null;

    function config() {
        return window.VOLXEN_CONFIG || {};
    }

    function supabaseBase() {
        return String(config().SUPABASE_URL || "").replace(/\/+$/, "");
    }

    function nowSeconds() {
        return Math.floor(Date.now() / 1000);
    }

    function readStored() {
        try {
            var raw = window.sessionStorage.getItem(TOKEN_KEY);
            if (!raw) return null;
            var data = JSON.parse(raw);
            if (!data || !data.token || !data.expira) return null;
            if (Number(data.expira) <= nowSeconds() + 30) return null;
            return data;
        } catch (e) {
            return null;
        }
    }

    function saveStored(token, expira) {
        try {
            window.sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token: token, expira: Number(expira) || 0 }));
        } catch (e) {}
    }

    function clearStored() {
        try {
            window.sessionStorage.removeItem(TOKEN_KEY);
        } catch (e) {}
    }

    function toHex(buffer) {
        var bytes = new Uint8Array(buffer);
        var out = "";
        for (var i = 0; i < bytes.length; i += 1) {
            out += bytes[i].toString(16).padStart(2, "0");
        }
        return out;
    }

    async function solveChallenge(data) {
        if (!data || !data.nonce || !data.expira || !data.firma) return null;
        if (!window.crypto || !window.crypto.subtle || typeof TextEncoder === "undefined") return null;
        var difficulty = Math.max(1, Math.min(5, Number(data.dificultad) || 3));
        var prefix = "0".repeat(difficulty);
        var encoder = new TextEncoder();
        var base = String(data.nonce) + "." + String(data.expira) + ":";
        var max = 1 << 20;
        for (var answer = 0; answer < max; answer += 1) {
            var digest = await window.crypto.subtle.digest("SHA-256", encoder.encode(base + answer));
            if (toHex(digest).indexOf(prefix) === 0) {
                return {
                    token: String(data.nonce) + "." + String(data.expira) + "." + String(data.firma) + "." + answer,
                    expira: Number(data.expira)
                };
            }
        }
        return null;
    }

    async function fetchChallenge() {
        var base = supabaseBase();
        var key = String(config().SUPABASE_KEY || "");
        if (!nativeFetch || !base || !key) return null;
        var response = await nativeFetch(base + "/rest/v1/rpc/vx_bot_reto", {
            method: "POST",
            headers: {
                apikey: key,
                "Content-Type": "application/json",
                "Accept-Profile": "public",
                "Content-Profile": "public"
            },
            body: "{}"
        });
        if (!response.ok) return null;
        var data = await response.json();
        return solveChallenge(data);
    }

    function getToken(force) {
        if (!force) {
            var stored = readStored();
            if (stored) return Promise.resolve(stored.token);
        }
        if (tokenPromise) return tokenPromise;
        tokenPromise = fetchChallenge().then(function (result) {
            if (!result || !result.token) return null;
            saveStored(result.token, result.expira);
            return result.token;
        }).catch(function () {
            return null;
        }).finally(function () {
            tokenPromise = null;
        });
        return tokenPromise;
    }

    function methodOf(input, init) {
        if (init && init.method) return String(init.method).toUpperCase();
        if (typeof Request !== "undefined" && input instanceof Request) return String(input.method || "GET").toUpperCase();
        return "GET";
    }

    function urlOf(input) {
        if (typeof input === "string") return input;
        if (input && typeof input.url === "string") return input.url;
        return String(input || "");
    }

    function needsToken(input, init) {
        var method = methodOf(input, init);
        if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
        var url = urlOf(input);
        var base = supabaseBase();
        if (!base || url.indexOf(base + "/rest/v1/") !== 0) return false;
        if (url.indexOf("/rest/v1/rpc/vx_bot_reto") !== -1) return false;
        return true;
    }

    function mergedHeaders(input, init, token) {
        var headers = new Headers();
        var source = init && init.headers ? init.headers : (input && input.headers ? input.headers : null);
        if (source) {
            try {
                new Headers(source).forEach(function (value, key) {
                    headers.set(key, value);
                });
            } catch (e) {}
        }
        headers.set("x-vx-bot", token);
        return headers;
    }

    function sendWithToken(input, init, token) {
        var headers = mergedHeaders(input, init, token);
        if (typeof Request !== "undefined" && input instanceof Request) {
            var requestInit = Object.assign({}, init || {});
            requestInit.headers = headers;
            return nativeFetch(new Request(input, requestInit));
        }
        var options = Object.assign({}, init || {});
        options.headers = headers;
        return nativeFetch(input, options);
    }

    function antiBotError(response) {
        if (!response || response.status !== 400) return Promise.resolve(false);
        try {
            return response.clone().text().then(function (text) {
                return String(text || "").indexOf("Verificación anti-bot") !== -1;
            }).catch(function () {
                return false;
            });
        } catch (e) {
            return Promise.resolve(false);
        }
    }

    if (nativeFetch) {
        window.fetch = function (input, init) {
            if (!needsToken(input, init)) return nativeFetch(input, init);
            return getToken().then(function (token) {
                if (!token) return nativeFetch(input, init);
                return sendWithToken(input, init, token).then(function (response) {
                    return antiBotError(response).then(function (blocked) {
                        if (!blocked) return response;
                        clearStored();
                        return getToken(true).then(function (fresh) {
                            if (!fresh) return response;
                            return sendWithToken(input, init, fresh);
                        });
                    });
                });
            }).catch(function () {
                return nativeFetch(input, init);
            });
        };
    }

    function showBlockedMessage() {
        var text = "No pudimos verificar que seas una persona. Recarga la página e inténtalo de nuevo.";
        var box = document.createElement("div");
        box.setAttribute("role", "alert");
        box.textContent = text;
        box.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9999;max-width:min(92vw,420px);padding:12px 16px;border-radius:14px;background:#7f1d1d;color:#fff;font:600 14px/1.4 system-ui,sans-serif;box-shadow:0 12px 32px rgba(0,0,0,.35);";
        document.body.appendChild(box);
        window.setTimeout(function () {
            if (box.parentNode) box.parentNode.removeChild(box);
        }, 4500);
    }

    function attachForm(form) {
        if (!form || form.nodeType !== 1 || form.tagName !== "FORM") return;
        if (form.hasAttribute("data-vx-bot-ignore")) return;
        if (!form.hasAttribute("data-vx-bot-loaded")) {
            form.setAttribute("data-vx-bot-loaded", String(Date.now()));
        }
        if (!form.querySelector("[data-vx-honeypot]")) {
            var honeypot = document.createElement("input");
            honeypot.type = "text";
            honeypot.name = "vx_website";
            honeypot.setAttribute("data-vx-honeypot", "1");
            honeypot.setAttribute("tabindex", "-1");
            honeypot.setAttribute("autocomplete", "off");
            honeypot.setAttribute("aria-hidden", "true");
            honeypot.style.cssText = "position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;";
            form.appendChild(honeypot);
        }
    }

    function attachAll() {
        document.querySelectorAll("form").forEach(attachForm);
    }

    function blockedSubmit(form) {
        var honeypot = form.querySelector("[data-vx-honeypot]");
        if (honeypot && String(honeypot.value || "").trim() !== "") return true;
        var loaded = Number(form.getAttribute("data-vx-bot-loaded") || 0);
        if (loaded && Date.now() - loaded < 300) return true;
        return false;
    }

    document.addEventListener("submit", function (event) {
        var form = event.target;
        if (!form || form.tagName !== "FORM") return;
        attachForm(form);
        if (!blockedSubmit(form)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        showBlockedMessage();
    }, true);

    document.addEventListener("focusin", function (event) {
        var form = event.target && event.target.closest ? event.target.closest("form") : null;
        if (form) {
            attachForm(form);
            if (supabaseBase()) getToken();
        }
    });

    function boot() {
        attachAll();
        if (typeof MutationObserver === "function" && document.body) {
            var observer = new MutationObserver(function (mutations) {
                mutations.forEach(function (mutation) {
                    mutation.addedNodes.forEach(function (node) {
                        if (!node || node.nodeType !== 1) return;
                        if (node.tagName === "FORM") attachForm(node);
                        if (node.querySelectorAll) node.querySelectorAll("form").forEach(attachForm);
                    });
                });
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }
    }

    window.VXANTIBOT = {
        getToken: getToken,
        refresh: function () { return getToken(true); },
        attachForms: attachAll
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot);
    } else {
        boot();
    }
})();
