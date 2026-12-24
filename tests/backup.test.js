const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

test("el script de backup cifra el volcado y genera checksum", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vx-backup-"));
    try {
        const bin = path.join(tmp, "bin");
        const out = path.join(tmp, "out");
        fs.mkdirSync(bin);
        const fakeDump = path.join(bin, "pg_dump");
        fs.writeFileSync(fakeDump, "#!/usr/bin/env bash\nprintf 'CREATE TABLE prueba(id int);\\n'\n", { mode: 0o755 });
        const env = {
            ...process.env,
            PATH: bin + path.delimiter + process.env.PATH,
            SUPABASE_DB_URL: "postgresql://user:pass@example.invalid/db",
            BACKUP_ENCRYPTION_KEY: "clave-de-prueba"
        };

        const run = spawnSync("bash", ["scripts/backup-supabase.sh", out], { cwd: ROOT, env, encoding: "utf8" });
        assert.equal(run.status, 0, run.stderr);

        const file = fs.readdirSync(out).find(name => name.endsWith(".sql.gz.enc"));
        assert.ok(file);
        const encrypted = path.join(out, file);
        const checksum = fs.readFileSync(encrypted + ".sha256", "utf8");
        const expected = crypto.createHash("sha256").update(fs.readFileSync(encrypted)).digest("hex");
        assert.match(checksum, new RegExp("^" + expected + "  "));

        const decrypted = spawnSync("openssl", [
            "enc", "-d", "-aes-256-cbc", "-pbkdf2",
            "-pass", "env:BACKUP_ENCRYPTION_KEY",
            "-in", encrypted
        ], { env, encoding: "buffer" });
        assert.equal(decrypted.status, 0, decrypted.stderr.toString());
        const plain = spawnSync("gzip", ["-dc"], { input: decrypted.stdout, encoding: "utf8" });
        assert.equal(plain.status, 0, plain.stderr);
        assert.equal(plain.stdout, "CREATE TABLE prueba(id int);\n");
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test("el workflow de backup programa respaldo diario cifrado con retención", () => {
    const workflow = read(".github/workflows/backup.yml");
    assert.match(workflow, /schedule:/);
    assert.match(workflow, /cron:\s*"17 3 \* \* \*"/);
    assert.match(workflow, /workflow_dispatch:/);
    assert.match(workflow, /secrets\.SUPABASE_DB_URL/);
    assert.match(workflow, /secrets\.BACKUP_ENCRYPTION_KEY/);
    assert.match(workflow, /upload-artifact@v4/);
    assert.match(workflow, /retention-days:\s*90/);

    const script = read("scripts/backup-supabase.sh");
    assert.match(script, /pg_dump --dbname="\$SUPABASE_DB_URL"/);
    assert.match(script, /openssl enc -aes-256-cbc/);
    assert.match(script, /sha256sum/);
});
