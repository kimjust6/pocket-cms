const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { compileDirectusFilterToPb, evaluateDirectusFilter } = require('../pb_hooks/lib/cms/filter.js');
const { createCmsError, formatErrorResponse } = require('../pb_hooks/lib/cms/errors.js');
const { CMS_ERROR_CODES } = require('../pb_hooks/lib/cms/constants.js');
const { checkCollectionPermission, applyFieldAllowlist, validateRecordAgainstRule } = require('../pb_hooks/lib/cms/permissions.js');
const { computeDelta, parseCommentMentions } = require('../pb_hooks/lib/cms/activity.js');
const { runFlow } = require('../pb_hooks/lib/cms/flows.js');
const { buildAggregateSql, parseCsvToObjects } = require('../pb_hooks/lib/cms/aggregate.js');
const { parseQueryOptions, getMethod, sendError, buildSearchFilter } = require('../pb_hooks/lib/cms/pocketpages-bridge.js');
const { generateTotpSecret, computeTotp, verifyTotp, buildOtpAuthUrl, generateHash, verifyHash, randomString } = require('../pb_hooks/lib/cms/auth.js');

describe('CMS Filter Engine', () => {
    it('compiles Directus filter AST with dynamic variables to PocketBase filter syntax', () => {
        const pbFilter = compileDirectusFilterToPb(
            {
                _and: [
                    { status: { _eq: 'published' } },
                    { author: { _eq: '$CURRENT_USER' } },
                    { views: { _gte: 10 } },
                ],
            },
            { userId: 'user_123', roleId: 'role_1' }
        );
        assert.equal(pbFilter, "(status = 'published' && author = 'user_123' && views >= 10)");
    });

    it('evaluates _or, _in, _contains, and _null operators in-memory', () => {
        const record = { id: '1', status: 'draft', title: 'Hello PocketCMS', deleted_at: null };
        assert.equal(
            evaluateDirectusFilter(record, {
                _or: [{ status: { _eq: 'published' } }, { title: { _contains: 'PocketCMS' } }],
                deleted_at: { _null: true },
                status: { _in: ['draft', 'archived'] },
            }),
            true
        );
        assert.equal(evaluateDirectusFilter(record, { status: { _eq: 'published' } }), false);
    });
});

describe('CMS Errors', () => {
    it('formats Directus-compatible error envelopes', () => {
        const err = createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Access denied', 403);
        const res = formatErrorResponse(err);
        assert.equal(res.status, 403);
        assert.deepEqual(res.body, {
            errors: [{ message: 'Access denied', extensions: { code: 'FORBIDDEN' } }],
        });
    });
});

describe('CMS Permissions & Field Allowlist', () => {
    it('resolves role policies, row filters, and field allowlists', () => {
        const mockApp = {
            findRecordById(col, id) {
                if (col === 'cms_roles' && id === 'role_editor') return { id: 'role_editor', get: () => null };
                if (col === 'cms_policies' && id === 'pol_editor') {
                    return { id: 'pol_editor', get: (k) => (k === 'app_access' ? true : false) };
                }
                return null;
            },
            findRecordsByFilter(col) {
                if (col === 'cms_access') {
                    return [{ id: 'acc_1', get: (k) => (k === 'policy' ? 'pol_editor' : null) }];
                }
                if (col === 'cms_permissions') {
                    return [
                        {
                            id: 'perm_1',
                            publicExport: () => ({
                                policy: 'pol_editor',
                                collection: 'posts',
                                action: 'read',
                                permissions: { author: { _eq: '$CURRENT_USER' } },
                                fields: ['id', 'title', 'status'],
                            }),
                        },
                    ];
                }
                return [];
            },
        };

        const authUser = { id: 'u_42', get: (k) => (k === 'role' ? 'role_editor' : null) };
        const perm = checkCollectionPermission(authUser, 'posts', 'read', mockApp);
        assert.equal(perm.allowed, true);
        assert.equal(perm.admin, false);
        assert.equal(perm.filterExpr, "(author = 'u_42')");
        assert.deepEqual(perm.fields, ['id', 'title', 'status']);

        const filtered = applyFieldAllowlist({ id: 'p1', title: 'Hi', status: 'draft', secret: 'xyz' }, perm.fields);
        assert.deepEqual(filtered, { id: 'p1', title: 'Hi', status: 'draft' });
    });

    it('throws FAILED_VALIDATION when payload violates permission validation rule', () => {
        assert.throws(
            () => validateRecordAgainstRule({ status: 'published' }, { status: { _eq: 'draft' } }, { userId: 'u1' }),
            (err) => err.code === CMS_ERROR_CODES.FAILED_VALIDATION && err.status === 400
        );
    });
});

describe('CMS Activity & Flows', () => {
    it('computes shallow JSON deltas excluding timestamps', () => {
        const delta = computeDelta(
            { id: '1', title: 'Old', status: 'draft', updated: 't1' },
            { id: '1', title: 'New', status: 'draft', updated: 't2' }
        );
        assert.deepEqual(delta, { title: 'New' });
    });

    it('executes a flow with condition branching and transform operations', () => {
        const mockApp = {
            findRecordById(col, id) {
                if (col === 'cms_flows' && id === 'flow_1') {
                    return {
                        id: 'flow_1',
                        publicExport: () => ({
                            id: 'flow_1',
                            status: 'active',
                            operation: 'op_cond',
                        }),
                    };
                }
                return null;
            },
            findRecordsByFilter(col) {
                if (col === 'cms_operations') {
                    return [
                        {
                            publicExport: () => ({
                                id: 'op_cond',
                                key: 'check',
                                type: 'condition',
                                options: { filter: { $trigger: { publish: { _eq: true } } } },
                                resolve: 'op_yes',
                                reject: 'op_no',
                            }),
                        },
                        {
                            publicExport: () => ({
                                id: 'op_yes',
                                key: 'out',
                                type: 'transform',
                                options: { json: { approved: true } },
                                resolve: null,
                            }),
                        },
                        {
                            publicExport: () => ({
                                id: 'op_no',
                                key: 'out',
                                type: 'transform',
                                options: { json: { approved: false } },
                                resolve: null,
                            }),
                        },
                    ];
                }
                return [];
            },
        };

        const res = runFlow('flow_1', { publish: true }, { user: 'u1' }, { app: mockApp });
        assert.equal(res.steps, 2);
        assert.deepEqual(res.result, { approved: true });
    });
});

describe('CMS Aggregate & CSV Import Helpers', () => {
    it('builds safe SQLite aggregate queries with groupBy and rejects unsafe identifiers', () => {
        const sql = buildAggregateSql('orders', { count: '*', sum: 'total' }, ['status']);
        assert.equal(sql, 'SELECT "status", COUNT(*) AS "count", SUM("total") AS "sum_total" FROM "orders" GROUP BY "status"');

        assert.throws(
            () => buildAggregateSql('orders; DROP TABLE users', { count: '*' }, []),
            (err) => err.code === CMS_ERROR_CODES.INVALID_QUERY
        );

        const filtered = buildAggregateSql('orders', { count: '*' }, ['status'], { status: { _eq: 'paid' }, total: { _gte: 50 } });
        assert.equal(filtered.sql, 'SELECT "status", COUNT(*) AS "count" FROM "orders" WHERE "status" = {:p0} AND "total" >= {:p1} GROUP BY "status"');
        assert.deepEqual(filtered.binds, { p0: 'paid', p1: 50 });
    });

    it('parses CSV strings with quoted commas into record objects', () => {
        const rows = parseCsvToObjects('title,tag\n"Hello, World",news\nSecond,blog');
        assert.deepEqual(rows, [
            { title: 'Hello, World', tag: 'news' },
            { title: 'Second', tag: 'blog' },
        ]);
    });
});

describe('PocketPages EJS Bridge', () => {
    it('parses Directus query params and combines with permission filter', () => {
        const opts = parseQueryOptions(
            { filter: JSON.stringify({ status: { _eq: 'published' } }), page: '2', limit: '25', sort: 'title' },
            "author = 'u1'"
        );
        assert.equal(opts.filter, "author = 'u1' && status = 'published'");
        assert.equal(opts.limit, 25);
        assert.equal(opts.offset, 25);
        assert.equal(opts.sort, 'title');
    });

    it('extracts request method and sends formatted error responses', () => {
        assert.equal(getMethod({ method: () => 'patch' }), 'PATCH');
        let captured = null;
        sendError(
            { json: (status, body) => { captured = { status, body }; } },
            createCmsError(CMS_ERROR_CODES.NOT_FOUND, 'Missing', 404)
        );
        assert.equal(captured.status, 404);
        assert.equal(captured.body.errors[0].extensions.code, 'NOT_FOUND');
    });

    it('builds search filter across default text fields', () => {
        const expr = buildSearchFilter('posts', "hello 'world'");
        assert.match(expr, /title ~ 'hello \\'world\\''/);
        assert.match(expr, /\|\|/);
    });
});

describe('CMS Auth, TOTP, Hash & Mentions', () => {
    it('generates and verifies RFC 6238 TOTP codes and otpauth URLs', () => {
        const secret = generateTotpSecret(20);
        assert.ok(secret.length >= 24);
        const now = 1700000000000;
        const code = computeTotp(secret, 30, now);
        assert.match(code, /^\d{6}$/);
        assert.equal(verifyTotp(secret, code, 1, now), true);
        assert.equal(verifyTotp(secret, '000000', 0, now + 9999999), false);
        const url = buildOtpAuthUrl(secret, 'alice@example.com', 'PocketCMS');
        assert.match(url, /^otpauth:\/\/totp\//);
    });

    it('generates and verifies salted hashes and random strings', () => {
        const h = generateHash('my-secret-value');
        assert.equal(verifyHash('my-secret-value', h), true);
        assert.equal(verifyHash('wrong-value', h), false);
        assert.equal(randomString(16).length, 16);
    });

    it('parses @mention user IDs from comment text without duplicates', () => {
        const ids = parseCommentMentions('Hello @[Alice](user:u1) and @[Bob](user:u2) and @[Alice](user:u1)');
        assert.deepEqual(ids, ['u1', 'u2']);
    });

    it('executes sandboxed exec operation in flows', () => {
        const mockApp = {
            findRecordById: () => ({
                id: 'flow_exec',
                publicExport: () => ({ id: 'flow_exec', status: 'active', operation: 'op_exec' }),
            }),
            findRecordsByFilter: () => [
                {
                    publicExport: () => ({
                        id: 'op_exec',
                        key: 'calc',
                        type: 'exec',
                        options: { code: 'return data.$trigger.a + data.$trigger.b;' },
                        resolve: null,
                    }),
                },
            ],
        };
        const res = runFlow('flow_exec', { a: 4, b: 6 }, null, { app: mockApp });
        assert.equal(res.result, 10);
    });
});
