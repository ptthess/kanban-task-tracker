#!/usr/bin/env node
/**
 * Fails if files look like they contain JWTs, live Supabase hosts, or real emails.
 * Run before commit: npm run check-secrets
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SKIP_PATH_RE =
    /(?:^|\/)(?:node_modules|dist|build|\.git)(?:\/|$)|(?:^|\/)MIGRATION_PLAN\.md$/;

const LOCAL_ONLY_RE = /(?:^|\/)(?:config\.js|BoardData\.json|\.env|\.env\.local)$/i;

const ALLOWLIST_RE = /check-secrets\.js$/;

const FORBIDDEN_NAMES = /(?:^|\/)(?:config\.js|BoardData\.json|\.env(?!\.example$)(?:\.[^/]+)?)$/i;

const PATTERNS = [
    { name: 'JWT-like token', re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
    { name: 'Supabase secret key', re: /\bsb_secret_[A-Za-z0-9_-]{10,}/ },
    { name: 'GitHub PAT', re: /\b(?:ghp_|github_pat_)[A-Za-z0-9_]{20,}/ },
    { name: 'live Supabase host', re: /https:\/\/(?!YOUR_PROJECT_REF\.supabase\.co)[a-z0-9]+\.supabase\.co/i },
    { name: 'service_role assignment', re: /SUPABASE_SERVICE_ROLE_KEY\s*=\s*(?!your-|process\.env)[^\s#'"]{12,}/ },
    {
        name: 'non-example email',
        re: /[A-Za-z0-9._%+-]+@(?!(?:example\.com)\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/
    }
];

function walk(dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, entry.name);
        const rel = path.relative(ROOT, abs).replace(/\\/g, '/');
        if (SKIP_PATH_RE.test(rel) || LOCAL_ONLY_RE.test(rel)) continue;
        if (entry.isDirectory()) {
            walk(abs, out);
            continue;
        }
        out.push(rel);
    }
    return out;
}

function listFiles() {
    try {
        execSync('git rev-parse --is-inside-work-tree', {
            cwd: ROOT,
            stdio: 'ignore'
        });
        return execSync('git ls-files', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
            .split(/\r?\n/)
            .filter(Boolean)
            .map((p) => p.replace(/\\/g, '/'));
    } catch {
        return walk(ROOT);
    }
}

const files = listFiles();
const hits = [];

for (const rel of files) {
    if (FORBIDDEN_NAMES.test(rel)) {
        hits.push({ file: rel, pattern: 'forbidden filename' });
        continue;
    }
    if (SKIP_PATH_RE.test(rel) || ALLOWLIST_RE.test(rel)) continue;
    const abs = path.join(ROOT, rel);
    let text;
    try {
        text = fs.readFileSync(abs, 'utf8');
    } catch {
        continue;
    }
    for (const { name, re } of PATTERNS) {
        if (re.test(text)) {
            hits.push({ file: rel, pattern: name });
            break;
        }
    }
}

if (hits.length > 0) {
    console.error('[check-secrets] Possible secrets or forbidden files:\n');
    for (const h of hits) {
        console.error(`  - ${h.file} (${h.pattern})`);
    }
    console.error('\nMove values to .env.local. Do not commit config.js or real data dumps.');
    process.exit(1);
}

console.log('[check-secrets] OK — no obvious secret patterns.');
