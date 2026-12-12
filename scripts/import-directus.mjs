#!/usr/bin/env node
/**
 * Import a Directus schema snapshot and/or exported collection JSON data into PocketCMS (port 8090).
 *
 * Usage:
 *   node scripts/import-directus.mjs --url http://127.0.0.1:8090 --email admin@example.com --password secret --snapshot snapshot.json [--data items.json]
 */
import fs from 'node:fs';

function parseArgs(argv) {
    const out = {};
    for (let i = 2; i < argv.length; i += 2) {
        if (argv[i].startsWith('--')) {
            out[argv[i].slice(2)] = argv[i + 1];
        }
    }
    return out;
}

async function main() {
    const args = parseArgs(process.argv);
    const baseUrl = (args.url || 'http://127.0.0.1:8090').replace(/\/+$/, '');
    const email = args.email || process.env.PB_ADMIN_EMAIL;
    const password = args.password || process.env.PB_ADMIN_PASSWORD;

    if (!email || !password) {
        console.error('Missing --email / --password (or PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD).');
        process.exit(1);
    }

    const authRes = await fetch(`${baseUrl}/api/collections/_superusers/auth-with-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identity: email, password }),
    });
    if (!authRes.ok) {
        throw new Error(`Auth failed: ${authRes.status} ${await authRes.text()}`);
    }
    const { token } = await authRes.json();
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

    if (args.snapshot) {
        const snap = JSON.parse(fs.readFileSync(args.snapshot, 'utf8'));
        const res = await fetch(`${baseUrl}/api/cms/schema/apply`, {
            method: 'POST',
            headers,
            body: JSON.stringify(snap.data || snap),
        });
        console.log('Schema apply:', res.status, await res.text());
    }

    if (args.data) {
        const bundle = JSON.parse(fs.readFileSync(args.data, 'utf8'));
        for (const [collection, rows] of Object.entries(bundle)) {
            if (!Array.isArray(rows)) continue;
            const res = await fetch(`${baseUrl}/api/cms/utils/import/${encodeURIComponent(collection)}`, {
                method: 'POST',
                headers,
                body: JSON.stringify(rows),
            });
            console.log(`Imported ${collection}:`, res.status, await res.text());
        }
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
