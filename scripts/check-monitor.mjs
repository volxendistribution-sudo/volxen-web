#!/usr/bin/env node
import fs from "node:fs";
import process from "node:process";

export const DEFAULT_SITE_URL = "https://volxen-tienda.volxen-distribution.workers.dev";
export const MAX_BACKUP_AGE_HOURS = 26;
export const ALERTS = {
    site: { name: "Sitio web", title: "[Alerta] Sitio web VOLXEN" },
    backup: { name: "Backup Supabase", title: "[Alerta] Backup Supabase" }
};

const GITHUB_API_URL = String(process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/+$/, "");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function latestCompletedRun(runs) {
    return [...(Array.isArray(runs) ? runs : [])]
        .filter((run) => run && run.status === "completed")
        .sort((a, b) => Date.parse(b.updated_at || b.created_at || 0) - Date.parse(a.updated_at || a.created_at || 0))[0] || null;
}

export function evaluateBackup({ runs = [], artifacts = [], now = Date.now(), maxAgeHours = MAX_BACKUP_AGE_HOURS } = {}) {
    const latest = latestCompletedRun(runs);
    if (!latest) {
        return { ok: false, detail: "No hay ejecuciones completadas del backup." };
    }
    if (latest.conclusion !== "success") {
        return { ok: false, detail: `El último backup terminó con estado ${latest.conclusion || "desconocido"}.` };
    }
    const stamp = Date.parse(latest.updated_at || latest.created_at || "");
    if (!Number.isFinite(stamp)) {
        return { ok: false, detail: "El último backup no tiene una fecha válida." };
    }
    const ageHours = Math.max(0, (now - stamp) / 3600000);
    if (ageHours > maxAgeHours) {
        return { ok: false, detail: `El último backup correcto tiene ${ageHours.toFixed(1)} h (máximo ${maxAgeHours} h).` };
    }
    const liveArtifact = (Array.isArray(artifacts) ? artifacts : [])
        .find((artifact) => artifact && artifact.expired !== true && Number(artifact.size_in_bytes) > 0);
    if (!liveArtifact) {
        return { ok: false, detail: "El último backup correcto no tiene un artefacto vigente." };
    }
    return { ok: true, detail: `Último backup correcto hace ${ageHours.toFixed(1)} h.` };
}

function siteChecks() {
    return [
        {
            name: "inicio",
            path: "/",
            validate: async (response) => {
                if (response.status !== 200) return `HTTP ${response.status}`;
                const body = await response.text();
                return body.includes("<title>VOLXEN - Tecnología y Energía en Cuba</title>") ? null : "HTML inesperado";
            }
        },
        {
            name: "config.js",
            path: "/config.js",
            validate: async (response) => {
                if (response.status !== 200) return `HTTP ${response.status}`;
                const body = await response.text();
                return body.includes("TURNSTILE_SITE_KEY") && body.includes("SUPABASE_URL") ? null : "configuración inesperada";
            }
        },
        {
            name: "api/verify",
            path: "/api/turnstile/verify",
            validate: async (response) => {
                if (response.status !== 405) return `HTTP ${response.status}`;
                try {
                    const data = await response.json();
                    return data && data.success === false ? null : "respuesta inesperada";
                } catch {
                    return "JSON inesperado";
                }
            }
        }
    ];
}

export async function verifySite({
    baseUrl = DEFAULT_SITE_URL,
    fetchImpl = fetch,
    attempts = 3,
    delayMs = 2000,
    timeoutMs = 10000
} = {}) {
    const failures = [];
    for (const check of siteChecks()) {
        const url = new URL(check.path, baseUrl).href;
        let lastError = "sin respuesta";
        let ok = false;
        for (let attempt = 1; attempt <= attempts; attempt += 1) {
            try {
                const response = await fetchImpl(url, {
                    redirect: "follow",
                    headers: {
                        "Cache-Control": "no-cache",
                        "User-Agent": "volxen-monitor"
                    },
                    signal: AbortSignal.timeout(timeoutMs)
                });
                const problem = await check.validate(response);
                if (!problem) {
                    ok = true;
                    break;
                }
                lastError = problem;
            } catch (error) {
                lastError = error && error.name === "TimeoutError"
                    ? "tiempo agotado"
                    : (error && error.message ? error.message : "error de red");
            }
            if (attempt < attempts) await sleep(delayMs);
        }
        if (!ok) failures.push(`${check.name}: ${lastError}`);
    }
    if (failures.length) return { ok: false, detail: failures.join("; ") };
    return { ok: true, detail: "Inicio, config.js y /api/turnstile/verify responden correctamente." };
}

async function github(repo, token, path, options = {}) {
    const headers = {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "volxen-monitor"
    };
    if (options.body) headers["Content-Type"] = "application/json";
    const response = await fetch(`${GITHUB_API_URL}${path}`, { ...options, headers });
    if (!response.ok) {
        let message = "";
        try {
            const payload = await response.json();
            message = payload && payload.message ? `: ${payload.message}` : "";
        } catch {
            message = "";
        }
        throw new Error(`GitHub ${response.status}${message}`);
    }
    if (response.status === 204) return null;
    return response.json();
}

async function inspectBackup(repo, token, now) {
    try {
        const data = await github(repo, token, `/repos/${repo}/actions/workflows/backup.yml/runs?per_page=10`);
        const runs = Array.isArray(data.workflow_runs) ? data.workflow_runs : [];
        const latest = latestCompletedRun(runs);
        let artifacts = [];
        if (latest && latest.conclusion === "success") {
            const artifactData = await github(repo, token, `/repos/${repo}/actions/runs/${latest.id}/artifacts?per_page=100`);
            artifacts = Array.isArray(artifactData.artifacts) ? artifactData.artifacts : [];
        }
        return evaluateBackup({ runs, artifacts, now });
    } catch (error) {
        return { ok: false, detail: `No se pudo consultar el backup: ${error.message}` };
    }
}

async function openAlertIssues(repo, token) {
    const issues = await github(repo, token, `/repos/${repo}/issues?state=open&per_page=100`);
    return Array.isArray(issues) ? issues.filter((issue) => !issue.pull_request) : [];
}

function alertBody({ repo, alert, result, now, runUrl }) {
    const owner = String(repo || "").split("/")[0];
    return [
        owner ? `@${owner} la comprobación automática ha detectado un problema.` : "La comprobación automática ha detectado un problema.",
        "",
        `**Componente:** ${alert.name}`,
        `**Detalle:** ${result.detail}`,
        `**Comprobado:** ${new Date(now).toISOString()}`,
        runUrl ? `**Ejecución:** ${runUrl}` : "",
        "",
        "Este aviso se cerrará automáticamente cuando la próxima comprobación sea correcta."
    ].filter((line, index) => line !== "" || index > 0).join("\n");
}

async function syncAlert({ repo, token, alert, result, now, runUrl }) {
    const openIssues = await openAlertIssues(repo, token);
    const existing = openIssues.find((issue) => issue.title === alert.title);
    if (!result.ok) {
        if (!existing) {
            await github(repo, token, `/repos/${repo}/issues`, {
                method: "POST",
                body: JSON.stringify({ title: alert.title, body: alertBody({ repo, alert, result, now, runUrl }) })
            });
            console.log(`Aviso creado: ${alert.title}`);
        } else {
            console.log(`Aviso vigente: ${alert.title} (#${existing.number})`);
        }
        return;
    }
    if (existing) {
        await github(repo, token, `/repos/${repo}/issues/${existing.number}/comments`, {
            method: "POST",
            body: JSON.stringify({ body: `Recuperado: ${result.detail} (${new Date(now).toISOString()})` })
        });
        await github(repo, token, `/repos/${repo}/issues/${existing.number}`, {
            method: "PATCH",
            body: JSON.stringify({ state: "closed", state_reason: "completed" })
        });
        console.log(`Aviso cerrado: ${alert.title} (#${existing.number})`);
    }
}

async function main() {
    const now = Date.now();
    const token = String(process.env.GITHUB_TOKEN || "");
    const repo = String(process.env.GITHUB_REPOSITORY || "");
    const site = await verifySite({ baseUrl: String(process.env.SITE_URL || DEFAULT_SITE_URL) });
    const backup = repo && token
        ? await inspectBackup(repo, token, now)
        : { ok: false, detail: "Faltan GITHUB_TOKEN o GITHUB_REPOSITORY para comprobar el backup." };
    const serverUrl = String(process.env.GITHUB_SERVER_URL || "https://github.com").replace(/\/+$/, "");
    const runUrl = repo && process.env.GITHUB_RUN_ID ? `${serverUrl}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}` : "";
    const checks = [
        { key: "site", alert: ALERTS.site, result: site },
        { key: "backup", alert: ALERTS.backup, result: backup }
    ];

    const summary = ["## Monitor VOLXEN", ""];
    for (const check of checks) {
        console.log(`${check.result.ok ? "OK" : "FALLO"} ${check.alert.name}: ${check.result.detail}`);
        summary.push(`- **${check.alert.name}:** ${check.result.ok ? "OK" : "FALLO"} — ${check.result.detail}`);
        if (repo && token) {
            try {
                await syncAlert({ repo, token, alert: check.alert, result: check.result, now, runUrl });
            } catch (error) {
                console.error(`No se pudo actualizar el aviso de ${check.alert.name}: ${error.message}`);
                process.exitCode = 1;
            }
        } else if (!check.result.ok) {
            process.exitCode = 1;
        }
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
        fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join("\n")}\n`);
    }
    if (checks.some((check) => !check.result.ok)) {
        process.exitCode = 1;
    }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
    main().catch((error) => {
        console.error(`Monitor falló: ${error.message}`);
        process.exitCode = 1;
    });
}
