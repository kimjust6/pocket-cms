const { CMS_COLLECTIONS, CMS_ERROR_CODES } = require('./constants.js');
const { createCmsError } = require('./errors.js');
const { evaluateDirectusFilter } = require('./filter.js');

function recordToObj(rec) {
    if (!rec) return null;
    if (typeof rec.publicExport === 'function') return rec.publicExport();
    return rec;
}

/**
 * Execute a single Flow operation node.
 */
function executeOperation(op, context, deps) {
    const pb = (deps && deps.app) || $app;
    const httpSend = (deps && deps.httpSend) || (typeof $http !== 'undefined' ? $http.send : null);
    const options = op.options || {};

    switch (op.type) {
        case 'log': {
            const msg = options.message || JSON.stringify(context.$last || {});
            if (pb && typeof pb.logger === 'function') {
                pb.logger().info(`[CMS Flow] ${msg}`);
            }
            return { branch: 'resolve', output: msg };
        }

        case 'condition': {
            const ok = evaluateDirectusFilter(context, options.filter || {}, {
                userId: context.$accountability && context.$accountability.user,
                roleId: context.$accountability && context.$accountability.role,
                now: new Date(),
            });
            return { branch: ok ? 'resolve' : 'reject', output: ok };
        }

        case 'transform': {
            return { branch: 'resolve', output: options.json !== undefined ? options.json : context.$last };
        }

        case 'item-read': {
            const col = options.collection;
            if (!col) throw createCmsError(CMS_ERROR_CODES.INVALID_PAYLOAD, 'item-read requires collection', 400);
            if (options.key) {
                const rec = pb.findRecordById(col, options.key);
                return { branch: 'resolve', output: recordToObj(rec) };
            }
            const recs = pb.findRecordsByFilter(col, options.filter || '', options.sort || '', options.limit || 100, 0) || [];
            return { branch: 'resolve', output: recs.map(recordToObj) };
        }

        case 'item-create': {
            const col = pb.findCollectionByNameOrId(options.collection);
            if (!col) throw createCmsError(CMS_ERROR_CODES.NOT_FOUND, `Collection ${options.collection} not found`, 404);
            const rec = new Record(col);
            const payload = options.payload || {};
            const keys = Object.keys(payload);
            for (let i = 0; i < keys.length; i++) rec.set(keys[i], payload[keys[i]]);
            pb.save(rec);
            return { branch: 'resolve', output: recordToObj(rec) };
        }

        case 'item-update': {
            const rec = pb.findRecordById(options.collection, options.key);
            if (!rec) throw createCmsError(CMS_ERROR_CODES.NOT_FOUND, 'Record not found', 404);
            const payload = options.payload || {};
            const keys = Object.keys(payload);
            for (let i = 0; i < keys.length; i++) rec.set(keys[i], payload[keys[i]]);
            pb.save(rec);
            return { branch: 'resolve', output: recordToObj(rec) };
        }

        case 'item-delete': {
            const rec = pb.findRecordById(options.collection, options.key);
            if (rec) pb.delete(rec);
            return { branch: 'resolve', output: options.key };
        }

        case 'request': {
            if (!httpSend) throw new Error('HTTP client unavailable');
            const res = httpSend({
                url: options.url,
                method: options.method || 'GET',
                headers: options.headers || {},
                body: options.body ? (typeof options.body === 'string' ? options.body : JSON.stringify(options.body)) : undefined,
                timeout: options.timeout || 15,
            });
            return {
                branch: res.statusCode >= 200 && res.statusCode < 400 ? 'resolve' : 'reject',
                output: { status: res.statusCode, data: res.json || res.raw },
            };
        }

        case 'notification': {
            const notifCol = pb.findCollectionByNameOrId(CMS_COLLECTIONS.NOTIFICATIONS);
            if (notifCol) {
                const rec = new Record(notifCol);
                rec.set('status', 'inbox');
                rec.set('recipient', options.recipient || (context.$accountability && context.$accountability.user) || '');
                rec.set('subject', options.subject || 'Flow Notification');
                rec.set('message', options.message || '');
                rec.set('collection', options.collection || '');
                rec.set('item', options.item || '');
                pb.save(rec);
                return { branch: 'resolve', output: recordToObj(rec) };
            }
            return { branch: 'resolve', output: null };
        }

        case 'mail': {
            if (pb && typeof pb.newMailClient === 'function') {
                const msg = new MailerMessage({
                    from: { address: options.from || 'noreply@pocketcms.local', name: 'PocketCMS' },
                    to: [{ address: options.to }],
                    subject: options.subject || 'Notification',
                    html: options.body || '',
                });
                pb.newMailClient().send(msg);
            }
            return { branch: 'resolve', output: true };
        }

        case 'trigger': {
            const nested = runFlow(options.flow, context.$last, context.$accountability, deps);
            return { branch: 'resolve', output: nested };
        }

        case 'throw-error': {
            throw createCmsError(options.code || CMS_ERROR_CODES.INTERNAL_SERVER_ERROR, options.message || 'Flow error', options.status || 400);
        }

        case 'json-web-token': {
            if (typeof $security !== 'undefined' && typeof $security.createJWT === 'function') {
                const token = $security.createJWT(
                    options.payload || {},
                    options.secret || 'pocketcms-secret',
                    Number(options.expiresIn || 3600)
                );
                return { branch: 'resolve', output: token };
            }
            return { branch: 'resolve', output: null };
        }

        case 'sleep': {
            const ms = Math.min(Math.max(Number(options.milliseconds || 0), 0), 5000);
            if (typeof sleep === 'function' && ms > 0) sleep(ms);
            return { branch: 'resolve', output: ms };
        }

        case 'ai-text': {
            if (!httpSend) throw new Error('HTTP client unavailable');
            const res = httpSend({
                url: options.endpoint || 'https://api.openai.com/v1/chat/completions',
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${options.apiKey || ''}`,
                },
                body: JSON.stringify({
                    model: options.model || 'gpt-4o-mini',
                    messages: [{ role: 'user', content: options.prompt || '' }],
                }),
                timeout: 30,
            });
            return {
                branch: res.statusCode >= 200 && res.statusCode < 300 ? 'resolve' : 'reject',
                output: res.json || res.raw,
            };
        }

        case 'ai-image': {
            if (!httpSend) throw new Error('HTTP client unavailable');
            const res = httpSend({
                url: options.endpoint || 'https://api.openai.com/v1/images/generations',
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${options.apiKey || ''}`,
                },
                body: JSON.stringify({
                    model: options.model || 'dall-e-3',
                    prompt: options.prompt || '',
                    size: options.size || '1024x1024',
                    n: 1,
                }),
                timeout: 60,
            });
            return {
                branch: res.statusCode >= 200 && res.statusCode < 300 ? 'resolve' : 'reject',
                output: res.json || res.raw,
            };
        }

        case 'exec': {
            const code = String(options.code || '');
            if (!code) return { branch: 'resolve', output: null };
            const fn = new Function('data', `"use strict"; ${code}`);
            const result = fn(context);
            return { branch: 'resolve', output: result };
        }

        default:
            return { branch: 'resolve', output: context.$last };
    }
}

/**
 * Run a `cms_flows` workflow by ID, walking its `cms_operations` chain.
 */
function runFlow(flowId, triggerPayload, accountability, deps) {
    const pb = (deps && deps.app) || $app;
    const flowRec = pb.findRecordById(CMS_COLLECTIONS.FLOWS, flowId);
    if (!flowRec) {
        throw createCmsError(CMS_ERROR_CODES.NOT_FOUND, `Flow "${flowId}" not found`, 404);
    }

    const flow = recordToObj(flowRec);
    if (flow.status !== 'active') {
        return { skipped: true, reason: 'inactive' };
    }

    const safeFlowId = String(flowId).replace(/'/g, "\\'");
    const opRecs = pb.findRecordsByFilter(CMS_COLLECTIONS.OPERATIONS, `flow = '${safeFlowId}'`, '', 200, 0) || [];
    const opMap = {};
    for (let i = 0; i < opRecs.length; i++) {
        const rec = opRecs[i];
        const o = recordToObj(rec);
        if (typeof rec.getString === 'function') {
            try {
                const rawOpts = rec.getString('options');
                if (rawOpts) o.options = JSON.parse(rawOpts);
            } catch (_) {}
        }
        opMap[o.id] = o;
    }

    const context = {
        $trigger: triggerPayload,
        $last: triggerPayload,
        $accountability: accountability || null,
    };

    let currentOpId = flow.operation;
    let steps = 0;
    const maxSteps = 50;

    while (currentOpId && opMap[currentOpId] && steps < maxSteps) {
        steps += 1;
        const op = opMap[currentOpId];
        const res = executeOperation(op, context, deps);
        context[op.key || op.id] = res.output;
        context.$last = res.output;
        currentOpId = res.branch === 'reject' ? op.reject : op.resolve;
    }

    return { flow: flowId, steps, result: context.$last };
}

/**
 * Trigger all active event flows matching `(scope, collection)`.
 */
function triggerFlowsForEvent(scope, collection, payload, accountability, deps) {
    const pb = (deps && deps.app) || $app;
    let flows = [];
    try {
        flows = pb.findRecordsByFilter(CMS_COLLECTIONS.FLOWS, "status = 'active' && trigger = 'event'", '', 100, 0) || [];
    } catch (_) {
        return [];
    }

    const results = [];
    for (let i = 0; i < flows.length; i++) {
        const f = recordToObj(flows[i]);
        const opts = f.options || {};
        const scopes = Array.isArray(opts.scope) ? opts.scope : [];
        const cols = Array.isArray(opts.collections) ? opts.collections : [];

        if (scopes.length > 0 && scopes.indexOf(scope) === -1) continue;
        if (cols.length > 0 && cols.indexOf(collection) === -1) continue;

        try {
            results.push(runFlow(f.id, payload, accountability, deps));
        } catch (err) {
            if (pb && typeof pb.logger === 'function') {
                pb.logger().error('[CMS Flow] Event flow failed', 'flow', f.id, 'error', err);
            }
        }
    }
    return results;
}

/**
 * Register cron jobs for all active `schedule` flows using PocketBase `cronAdd`.
 */
function registerScheduledFlows(app) {
    const pb = app || $app;
    if (typeof cronAdd !== 'function') return 0;

    let flows = [];
    try {
        flows = pb.findRecordsByFilter(CMS_COLLECTIONS.FLOWS, "status = 'active' && trigger = 'schedule'", '', 100, 0) || [];
    } catch (_) {
        return 0;
    }

    let registered = 0;
    for (let i = 0; i < flows.length; i++) {
        const f = recordToObj(flows[i]);
        const cronExpr = f.options && f.options.cron;
        if (!cronExpr) continue;
        cronAdd(`cms_flow_${f.id}`, String(cronExpr), () => {
            try {
                runFlow(f.id, { scheduled: true, timestamp: new Date().toISOString() }, null, { app: pb });
            } catch (err) {
                if (pb && typeof pb.logger === 'function') {
                    pb.logger().error('[CMS Flow] Scheduled flow failed', 'flow', f.id, 'error', err);
                }
            }
        });
        registered += 1;
    }
    return registered;
}

module.exports = {
    executeOperation,
    runFlow,
    triggerFlowsForEvent,
    registerScheduledFlows,
};
