const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const notice = $("authNotice");
const tabs = $("authTabs");
const loginView = $("loginView");
const registerView = $("registerView");
const successView = $("registerSuccess");
const views = { login: loginView, register: registerView };
const tabButtons = Array.prototype.slice.call(document.querySelectorAll("[data-auth-tab]"));

const loginForm = $("loginForm");
const loginButton = $("loginBtn");
const loginEmail = $("loginEmail");
const loginPassword = $("loginPassword");
const loginSecondField = $("loginSecondField");
const loginSecond = $("loginSecond");
const loginError = $("loginError");
const loginSwitchText = $("loginSwitchText");

const registerForm = $("registerForm");
const registerButton = $("registerBtn");
const registerEmail = $("registerEmail");
const registerPassword = $("registerPassword");
const registerConfirm = $("registerPasswordConfirm");
const registerError = $("registerError");
const registerConsent = $("registerConsent");

const socialConsentView = $("socialConsentView");
const socialConsentCheck = $("socialConsentCheck");
const socialConsentError = $("socialConsentError");
const socialConsentAccept = $("socialConsentAccept");
const socialConsentCancel = $("socialConsentCancel");
const OAUTH_CONSENT_KEY = "vx_oauth_consent_pending";

const reduceMotion = function () {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
};

let mode = params.get("modo") === "registro" || params.get("registro") === "1" ? "register" : "login";
let switching = false;
let secondStep = false;

async function turnstileTokenFor(form) {
    if (!window.VXANTIBOT || !window.VXANTIBOT.getTurnstileToken) return "";
    return await window.VXANTIBOT.getTurnstileToken(form);
}

function resetTurnstile(form) {
    if (window.VXANTIBOT && window.VXANTIBOT.resetTurnstile) {
        window.VXANTIBOT.resetTurnstile(form);
    }
}

function showSecondStep(message) {
    secondStep = true;
    if (loginView) loginView.hidden = false;
    if (registerView) registerView.hidden = true;
    if (successView) successView.hidden = true;
    if (tabs) tabs.hidden = true;
    if (loginSecondField) loginSecondField.hidden = false;
    if (loginButton) loginButton.textContent = "Verificar y entrar";
    if (loginSwitchText) loginSwitchText.hidden = true;
    document.querySelectorAll("#loginView .auth-social, #loginView .auth-sep").forEach(function (element) {
        element.hidden = true;
    });
    setError(loginError, message || "Escribe tu segunda contraseña para continuar.");
    if (loginSecond) {
        window.setTimeout(function () {
            loginSecond.focus();
        }, 80);
    }
}

function safeDestination() {
    const raw = VXAUTH.safeNext(params.get("next"));
    if (!raw) return "pedidos.html";
    if (/^(login|registro|recuperar)\.html(?:[?#]|$)/i.test(raw)) return "pedidos.html";
    return raw;
}

const next = safeDestination();
const socialEnabled = !(window.VOLXEN_CONFIG && window.VOLXEN_CONFIG.ENABLE_SOCIAL_LOGIN === false);

if (!socialEnabled) {
    document.querySelectorAll(".auth-social, .auth-sep").forEach(function (element) {
        element.hidden = true;
    });
}

function setNotice(message, type) {
    if (!notice) return;
    notice.textContent = message || "";
    notice.classList.toggle("is-error", type === "error");
    notice.hidden = !message;
}

function setError(element, message) {
    if (!element) return;
    element.textContent = message || "";
}

function setBusy(button, busy, idle, loading) {
    if (!button) return;
    button.disabled = busy;
    button.textContent = busy ? loading : idle;
    button.setAttribute("aria-busy", busy ? "true" : "false");
}

function markInvalid(input, invalid) {
    if (!input) return;
    if (invalid) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
}

function validEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

function activeError() {
    return mode === "register" ? registerError : loginError;
}

function setActiveTab(target) {
    tabButtons.forEach(function (button) {
        const active = button.getAttribute("data-auth-tab") === target;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-selected", active ? "true" : "false");
        button.tabIndex = active ? 0 : -1;
    });
}

function updateUrl(target) {
    try {
        const url = new URL(location.href);
        if (target === "register") url.searchParams.set("modo", "registro");
        else {
            url.searchParams.delete("modo");
            url.searchParams.delete("registro");
        }
        url.searchParams.delete("registered");
        url.searchParams.delete("reset");
        history.replaceState(null, document.title, url.pathname + (url.search ? url.search : ""));
    } catch (e) {}
}

function focusFirst(target) {
    const root = views[target];
    if (!root) return;
    const input = root.querySelector("input:not([type=hidden])");
    if (input) window.setTimeout(function () { input.focus(); }, 80);
}

function animate(element, frames) {
    if (!element || !element.animate || reduceMotion()) return Promise.resolve();
    try {
        return element.animate(frames, {
            duration: 220,
            easing: "cubic-bezier(.22,1,.36,1)",
            fill: "both"
        }).finished.catch(function () {});
    } catch (e) {
        return Promise.resolve();
    }
}

async function switchMode(target, options) {
    const opts = options || {};
    target = target === "register" ? "register" : "login";
    if (switching) return;
    if (!opts.force && mode === target && successView && successView.hidden) return;

    const from = successView && !successView.hidden ? successView : views[mode];
    const to = views[target];
    if (!to) return;

    switching = true;
    setError(loginError, "");
    setError(registerError, "");
    if (opts.clearNotice !== false) setNotice("");

    const direction = target === "register" ? 1 : -1;

    if (from && from !== to) {
        await animate(from, [
            { opacity: 1, transform: "translateX(0)" },
            { opacity: 0, transform: "translateX(" + (-18 * direction) + "px)" }
        ]);
        from.hidden = true;
    }

    if (successView && !successView.hidden) successView.hidden = true;
    if (tabs) tabs.hidden = false;
    to.hidden = false;

    if (!reduceMotion()) {
        await animate(to, [
            { opacity: 0, transform: "translateX(" + (18 * direction) + "px)" },
            { opacity: 1, transform: "translateX(0)" }
        ]);
    }

    mode = target;
    setActiveTab(target);
    updateUrl(target);
    switching = false;

    if (opts.focus !== false) focusFirst(target);
}

function showSuccess(message) {
    if (!successView) return;
    if (loginView) loginView.hidden = true;
    if (registerView) registerView.hidden = true;
    if (tabs) tabs.hidden = true;
    successView.hidden = false;
    setBusy(registerButton, false, "Crear cuenta", "Creando cuenta…");
    setError(loginError, "");
    setError(registerError, "");
    setNotice(message || "");
}

function rememberOAuthConsentPending(value) {
    try {
        if (value) window.localStorage.setItem(OAUTH_CONSENT_KEY, String(value));
        else window.localStorage.removeItem(OAUTH_CONSENT_KEY);
    } catch (e) {}
}

function pendingOAuthConsent() {
    try {
        return window.localStorage.getItem(OAUTH_CONSENT_KEY) || "";
    } catch (e) {
        return "";
    }
}

function socialConsentRequired(session) {
    if (!session || !session.user) return false;
    if (VXAUTH.hasPrivacyConsent(session)) return false;

    const provider = String(session.user.provider || "").toLowerCase();
    if (provider !== "google" && provider !== "facebook") return false;
    if (VXAUTH.isNewUser(session)) return true;
    return pendingOAuthConsent() === String(session.user.id || "");
}

function clearOAuthConsentPending(session) {
    const provider = String(session && session.user && session.user.provider || "").toLowerCase();
    if (provider === "google" || provider === "facebook") {
        rememberOAuthConsentPending("");
    }
}

function showSocialConsent(session) {
    if (session && session.user && session.user.id) {
        rememberOAuthConsentPending(session.user.id);
    }
    if (loginView) loginView.hidden = true;
    if (registerView) registerView.hidden = true;
    if (successView) successView.hidden = true;
    if (tabs) tabs.hidden = true;
    if (socialConsentView) socialConsentView.hidden = false;
    if (socialConsentCheck) socialConsentCheck.checked = false;
    setError(socialConsentError, "");
    if (socialConsentCheck) {
        window.setTimeout(function () {
            socialConsentCheck.focus();
        }, 80);
    }
}

function hideSocialConsent() {
    if (socialConsentView) socialConsentView.hidden = true;
    if (tabs) tabs.hidden = false;
    if (loginView) loginView.hidden = false;
    if (registerView) registerView.hidden = true;
    if (successView) successView.hidden = true;
    mode = "login";
    setActiveTab("login");
    updateUrl("login");
    focusFirst("login");
}

async function start() {
    try {
        const result = await VXAUTH.handleAuthRedirect();
        if (result && result.type === "recovery") {
            location.replace("recuperar.html?modo=actualizar");
            return;
        }
        if (result && result.secondRequired) {
            showSecondStep("Escribe tu segunda contraseña para terminar de entrar.");
            return;
        }
        if (result && result.type === "oauth") {
            if (socialConsentRequired(result.session)) {
                showSocialConsent(result.session);
                return;
            }
            clearOAuthConsentPending(result.session);
        }
    } catch (error) {
        setNotice(error.message, "error");
    }

    if (params.get("reset") === "1") {
        setNotice("Tu contraseña se actualizó correctamente. Inicia sesión con la nueva contraseña.");
    } else if (params.get("registered") === "1") {
        setNotice("Tu correo electrónico está confirmado. Ya puedes iniciar sesión.");
    }

    try {
        const session = await VXAUTH.getSession();
        if (session) {
            if (socialConsentRequired(session)) {
                showSocialConsent(session);
                return;
            }
            clearOAuthConsentPending(session);
            location.replace(next);
            return;
        }
    } catch (e) {}

    if (VXAUTH.hasPendingSecond()) {
        showSecondStep("Escribe tu segunda contraseña para terminar de entrar.");
        return;
    }

    if (mode === "register") {
        if (loginView) loginView.hidden = true;
        if (registerView) registerView.hidden = false;
    } else {
        if (loginView) loginView.hidden = false;
        if (registerView) registerView.hidden = true;
    }
    if (tabs) tabs.hidden = false;
    setActiveTab(mode);
    updateUrl(mode);
}

if (loginForm) {
    loginForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        setError(loginError, "");
        setNotice("");

        const email = loginEmail ? loginEmail.value.trim().toLowerCase() : "";
        const password = loginPassword ? loginPassword.value : "";
        let invalid = false;

        if (!validEmail(email)) {
            markInvalid(loginEmail, true);
            setError(loginError, "Escribe un correo electrónico válido.");
            invalid = true;
        } else {
            markInvalid(loginEmail, false);
        }

        if (!password) {
            markInvalid(loginPassword, true);
            if (!invalid) setError(loginError, "Escribe tu contraseña.");
            invalid = true;
        } else {
            markInvalid(loginPassword, false);
        }

        const secondPassword = loginSecond ? loginSecond.value : "";
        if (secondStep && !secondPassword) {
            if (loginSecond) {
                loginSecond.setAttribute("aria-invalid", "true");
                loginSecond.focus();
            }
            setError(loginError, "Escribe tu segunda contraseña.");
            return;
        }
        if (loginSecond) loginSecond.removeAttribute("aria-invalid");

        if (invalid) return;

        let captchaToken = "";
        if (!secondStep) {
            setBusy(loginButton, true, "Iniciar sesión", "Verificando…");
            try {
                captchaToken = await turnstileTokenFor(loginForm);
            } catch (error) {
                setError(loginError, error && error.message ? error.message : "No se pudo completar la verificación de seguridad. Inténtalo de nuevo.");
                setBusy(loginButton, false, "Iniciar sesión", "Verificando…");
                return;
            }
        }
        setBusy(loginButton, true, secondStep ? "Verificar y entrar" : "Iniciar sesión", secondStep ? "Verificando…" : "Iniciando sesión…");
        try {
            if (secondStep) {
                await VXAUTH.confirmSecond(secondPassword);
            } else {
                await VXAUTH.signIn(email, password, secondPassword, captchaToken);
            }
            location.replace(next);
        } catch (error) {
            if (error && error.code === "second_password_required") {
                showSecondStep(error.message);
                setBusy(loginButton, false, "Verificar y entrar", "Verificando…");
                return;
            }
            markInvalid(loginEmail, true);
            markInvalid(loginPassword, true);
            if (secondStep && loginSecond) {
                loginSecond.setAttribute("aria-invalid", "true");
            }
            setError(loginError, error.message);
            setBusy(loginButton, false, secondStep ? "Verificar y entrar" : "Iniciar sesión", secondStep ? "Verificando…" : "Iniciando sesión…");
        } finally {
            if (!secondStep) resetTurnstile(loginForm);
        }
    });
}

if (registerForm) {
    registerForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        setError(registerError, "");
        setNotice("");

        const email = registerEmail ? registerEmail.value.trim().toLowerCase() : "";
        const password = registerPassword ? registerPassword.value : "";
        const confirmation = registerConfirm ? registerConfirm.value : "";
        let invalid = false;

        if (!validEmail(email)) {
            markInvalid(registerEmail, true);
            setError(registerError, "Escribe un correo electrónico válido.");
            invalid = true;
        } else {
            markInvalid(registerEmail, false);
        }

        if (password.length < 8) {
            markInvalid(registerPassword, true);
            if (!invalid) setError(registerError, "La contraseña debe tener al menos 8 caracteres.");
            invalid = true;
        } else {
            markInvalid(registerPassword, false);
        }

        if (!confirmation || confirmation !== password) {
            markInvalid(registerConfirm, true);
            if (!invalid) setError(registerError, "Las contraseñas no coinciden.");
            invalid = true;
        } else {
            markInvalid(registerConfirm, false);
        }

        if (invalid) return;

        if (registerConsent && !registerConsent.checked) {
            setError(registerError, "Marca la casilla del aviso de privacidad para crear la cuenta.");
            registerConsent.focus();
            return;
        }

        setBusy(registerButton, true, "Crear cuenta", "Verificando…");
        let captchaToken = "";
        try {
            captchaToken = await turnstileTokenFor(registerForm);
        } catch (error) {
            setError(registerError, error && error.message ? error.message : "No se pudo completar la verificación de seguridad. Inténtalo de nuevo.");
            setBusy(registerButton, false, "Crear cuenta", "Creando cuenta…");
            return;
        }
        setBusy(registerButton, true, "Crear cuenta", "Creando cuenta…");
        try {
            const redirect = new URL("login.html", location.href);
            redirect.searchParams.set("registered", "1");
            if (next) redirect.searchParams.set("next", next);
            const result = await VXAUTH.signUp(email, password, redirect.href, captchaToken);
            if (result.needsConfirmation) {
                if (registerPassword) registerPassword.value = "";
                if (registerConfirm) registerConfirm.value = "";
                showSuccess();
            } else {
                location.replace(next);
            }
        } catch (error) {
            markInvalid(registerEmail, true);
            setError(registerError, error.message);
            setBusy(registerButton, false, "Crear cuenta", "Creando cuenta…");
        } finally {
            resetTurnstile(registerForm);
        }
    });
}

[loginEmail, loginPassword, loginSecond, registerEmail, registerPassword, registerConfirm].forEach(function (input) {
    if (!input) return;
    input.addEventListener("input", function () {
        markInvalid(input, false);
        const box = registerForm && registerForm.contains(input) ? registerError : loginError;
        if (box && box.textContent) setError(box, "");
    });
});

document.addEventListener("click", async function (event) {
    const switchButton = event.target.closest("[data-auth-switch]");
    if (switchButton) {
        event.preventDefault();
        await switchMode(switchButton.getAttribute("data-auth-switch"), { force: true });
        return;
    }

    const providerButton = event.target.closest("[data-provider]");
    if (!providerButton) return;

    const provider = providerButton.getAttribute("data-provider");
    const label = provider === "google" ? "Google" : "Facebook";
    const errorBox = activeError();
    setError(errorBox, "");
    setNotice("");

    const enabled = await VXAUTH.providerEnabled(provider);
    if (enabled === false) {
        setError(errorBox, "Todavía no está configurado el acceso con " + label + ". Puedes entrar con tu correo y contraseña.");
        return;
    }

    const original = providerButton.innerHTML;
    providerButton.disabled = true;
    providerButton.textContent = "Redirigiendo…";
    rememberOAuthConsentPending("1");
    try {
        await VXAUTH.signInWithOAuth(provider, { next: next });
    } catch (error) {
        providerButton.disabled = false;
        providerButton.innerHTML = original;
        setError(errorBox, error.message);
    }
});

if (socialConsentAccept) {
    socialConsentAccept.addEventListener("click", async function () {
        setError(socialConsentError, "");
        if (socialConsentCheck && !socialConsentCheck.checked) {
            setError(socialConsentError, "Marca la casilla para continuar.");
            socialConsentCheck.focus();
            return;
        }

        socialConsentAccept.disabled = true;
        socialConsentAccept.textContent = "Guardando…";
        try {
            await VXAUTH.acceptPrivacyConsent();
            rememberOAuthConsentPending("");
            location.replace(next);
        } catch (error) {
            socialConsentAccept.disabled = false;
            socialConsentAccept.textContent = "Aceptar y continuar";
            setError(socialConsentError, error.message);
        }
    });
}

if (socialConsentCancel) {
    socialConsentCancel.addEventListener("click", async function () {
        socialConsentCancel.disabled = true;
        try {
            await VXAUTH.signOut();
        } catch (e) {}
        socialConsentCancel.disabled = false;
        setNotice("No se creó la cuenta. Puedes volver a intentarlo cuando quieras.");
        hideSocialConsent();
    });
}

setActiveTab(mode);
start();
