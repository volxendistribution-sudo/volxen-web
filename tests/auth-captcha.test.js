const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

test("el cliente envía el token Turnstile a Supabase Auth", () => {
    const auth = read("auth.js");
    const page = read("js/pages/auth-page.js");
    const recover = read("js/pages/auth-recover.js");
    const antiBot = read("js/anti-bot.js");
    const recoverHtml = read("recuperar.html");

    assert.doesNotThrow(() => new Function(auth));
    assert.doesNotThrow(() => new Function(antiBot));
    assert.match(auth, /gotrue_meta_security:\s*\{\s*captcha_token:\s*token\s*\}/);
    assert.match(auth, /function withCaptcha/);
    assert.match(auth, /withCaptcha\(\{\s*email:\s*email,\s*password:\s*password\s*\},\s*captchaToken\)/);
    assert.match(auth, /withCaptcha\(\{\s*email:\s*email\s*\},\s*captchaToken\)/);
    assert.match(auth, /captcha_failed/);
    assert.match(auth, /captcha protection/);

    assert.match(page, /getTurnstileToken/);
    assert.match(page, /signIn\(email,\s*password,\s*secondPassword,\s*captchaToken\)/);
    assert.match(page, /signUp\(email,\s*password,\s*redirect\.href,\s*captchaToken\)/);
    assert.doesNotMatch(page, /verifyTurnstile\(loginForm\)/);
    assert.doesNotMatch(page, /verifyTurnstile\(registerForm\)/);

    assert.match(antiBot, /getTurnstileToken/);
    assert.match(antiBot, /getTurnstileToken:\s*getTurnstileToken/);
    assert.match(antiBot, /setupStandaloneTurnstile/);
    assert.match(antiBot, /matches\("\[data-vx-turnstile\]"\)/);

    assert.match(recoverHtml, /id="recoverTurnstile"[^>]*data-vx-turnstile|data-vx-turnstile[^>]*id="recoverTurnstile"/);
    assert.match(recover, /getTurnstileToken/);
    assert.match(recover, /VXAUTH\.recover\(recoveryEmail,\s*recoveryRedirect\(\),\s*captchaToken\)/);
    assert.match(recover, /captcha_failed/);
});
