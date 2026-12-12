const { CMS_COLLECTIONS, CMS_ERROR_CODES } = require('./constants.js');
const { createCmsError, sendCmsError } = require('./errors.js');
const { compileDirectusFilterToPb } = require('./filter.js');
const { checkCollectionPermission, applyFieldAllowlist, validateRecordAgainstRule, resolveUserAccess } = require('./permissions.js');
const { listCollections, createCollection, updateCollection, deleteCollection, listFields, createField, deleteField, snapshotSchema, diffSchema } = require('./schema.js');
const { computeDelta, logActivityAndRevision, promoteVersion, notifyCommentMentions } = require('./activity.js');
const { runFlow, triggerFlowsForEvent, registerScheduledFlows } = require('./flows.js');
const { runAggregateQuery, parseCsvToObjects } = require('./aggregate.js');

function recordToObj(rec) {
    if (!rec) return null;
    if (typeof rec.publicExport === 'function') return rec.publicExport();
    return rec;
}

function getQuery(e, key) {
    try {
        const q = e.requestInfo().query;
        return q && q[key] !== undefined ? q[key] : undefined;
    } catch (_) {
        return undefined;
    }
}

function parseJsonBody(e) {
    try {
        return e.requestInfo().body || {};
    } catch (_) {
        return {};
    }
}

function parseQueryOptions(e, permFilter) {
    const rawFilter = getQuery(e, 'filter');
    let filterObj = null;
    if (rawFilter) {
        try {
            filterObj = typeof rawFilter === 'string' ? JSON.parse(rawFilter) : rawFilter;
        } catch (_) {
            throw createCmsError(CMS_ERROR_CODES.INVALID_QUERY, 'Invalid JSON in filter parameter', 400);
        }
    }

    const userFilter = compileDirectusFilterToPb(filterObj);
    const combinedFilter = [permFilter, userFilter].filter(Boolean).join(' && ');

    const sortParam = getQuery(e, 'sort');
    const sort = sortParam ? String(sortParam) : '-created';

    const limitParam = parseInt(getQuery(e, 'limit') || '100', 10);
    const limit = isNaN(limitParam) ? 100 : Math.min(Math.max(limitParam, 1), 1000);

    const pageParam = parseInt(getQuery(e, 'page') || '1', 10);
    const offsetParam = parseInt(getQuery(e, 'offset') || '', 10);
    const offset = !isNaN(offsetParam) ? Math.max(offsetParam, 0) : (Math.max(pageParam, 1) - 1) * limit;

    const fieldsParam = getQuery(e, 'fields');
    const fields = fieldsParam ? String(fieldsParam).split(',').map((s) => s.trim()).filter(Boolean) : null;

    return { filter: combinedFilter, sort, limit, offset, fields };
}

function registerCmsRoutes() {
    // Health & Server Info
    routerAdd('GET', '/api/cms/server/ping', (e) => e.string(200, 'pong'));

    routerAdd('GET', '/api/cms/server/health', (e) => {
        return e.json(200, { status: 'ok', engine: 'pocketbase' });
    });

    routerAdd('GET', '/api/cms/server/info', (e) => {
        let project = { project_name: 'PocketCMS', project_color: '#6644FF' };
        try {
            const recs = $app.findAllRecords(CMS_COLLECTIONS.SETTINGS) || [];
            if (recs.length > 0) project = recordToObj(recs[0]);
        } catch (_) {}
        return e.json(200, {
            data: {
                project,
                version: 'pocketbase-cms-1.0',
            },
        });
    });

    // Current User & Access
    routerAdd('GET', '/api/cms/users/me', (e) => {
        if (!e.auth) return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Authentication required', 401));
        const access = resolveUserAccess(e.auth);
        return e.json(200, {
            data: Object.assign({}, recordToObj(e.auth), {
                admin_access: access.adminAccess,
                app_access: access.appAccess,
                policies: access.policyIds,
            }),
        });
    });

    // Settings
    routerAdd('GET', '/api/cms/settings', (e) => {
        try {
            const recs = $app.findAllRecords(CMS_COLLECTIONS.SETTINGS) || [];
            return e.json(200, { data: recs.length > 0 ? recordToObj(recs[0]) : {} });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('PATCH', '/api/cms/settings', (e) => {
        try {
            const access = resolveUserAccess(e.auth);
            if (!access.adminAccess && !access.isSuperuser) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Admin access required', 403));
            }
            const body = parseJsonBody(e);
            const recs = $app.findAllRecords(CMS_COLLECTIONS.SETTINGS) || [];
            const col = $app.findCollectionByNameOrId(CMS_COLLECTIONS.SETTINGS);
            const rec = recs.length > 0 ? recs[0] : new Record(col);
            const keys = Object.keys(body);
            for (let i = 0; i < keys.length; i++) {
                if (keys[i] === 'id') continue;
                rec.set(keys[i], body[keys[i]]);
            }
            $app.save(rec);
            return e.json(200, { data: recordToObj(rec) });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    // Collections, Fields, Relations & Schema Snapshot
    routerAdd('GET', '/api/cms/collections', (e) => {
        if (!e.auth) return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Authentication required', 401));
        try {
            return e.json(200, { data: listCollections() });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('POST', '/api/cms/collections', (e) => {
        try {
            const access = resolveUserAccess(e.auth);
            if (!access.adminAccess && !access.isSuperuser) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Admin access required', 403));
            }
            const created = createCollection(parseJsonBody(e));
            return e.json(200, { data: created });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('GET', '/api/cms/fields/{collection}', (e) => {
        if (!e.auth) return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Authentication required', 401));
        try {
            const colName = e.request.pathValue('collection');
            return e.json(200, { data: listFields(colName) });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('POST', '/api/cms/fields/{collection}', (e) => {
        try {
            const access = resolveUserAccess(e.auth);
            if (!access.adminAccess && !access.isSuperuser) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Admin access required', 403));
            }
            const colName = e.request.pathValue('collection');
            const created = createField(colName, parseJsonBody(e));
            return e.json(200, { data: created });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('GET', '/api/cms/schema/snapshot', (e) => {
        try {
            const access = resolveUserAccess(e.auth);
            if (!access.adminAccess && !access.isSuperuser) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Admin access required', 403));
            }
            return e.json(200, { data: snapshotSchema() });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('PATCH', '/api/cms/collections/{collection}', (e) => {
        try {
            const access = resolveUserAccess(e.auth);
            if (!access.adminAccess && !access.isSuperuser) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Admin access required', 403));
            }
            const colName = e.request.pathValue('collection');
            return e.json(200, { data: updateCollection(colName, parseJsonBody(e)) });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('DELETE', '/api/cms/collections/{collection}', (e) => {
        try {
            const access = resolveUserAccess(e.auth);
            if (!access.adminAccess && !access.isSuperuser) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Admin access required', 403));
            }
            deleteCollection(e.request.pathValue('collection'));
            return e.noContent(204);
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('DELETE', '/api/cms/fields/{collection}/{field}', (e) => {
        try {
            const access = resolveUserAccess(e.auth);
            if (!access.adminAccess && !access.isSuperuser) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Admin access required', 403));
            }
            deleteField(e.request.pathValue('collection'), e.request.pathValue('field'));
            return e.noContent(204);
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('POST', '/api/cms/schema/diff', (e) => {
        try {
            const access = resolveUserAccess(e.auth);
            if (!access.adminAccess && !access.isSuperuser) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Admin access required', 403));
            }
            return e.json(200, { data: diffSchema(parseJsonBody(e)) });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    // Items CRUD (/api/cms/items/{collection})
    routerAdd('GET', '/api/cms/items/{collection}', (e) => {
        try {
            const colName = e.request.pathValue('collection');
            const perm = checkCollectionPermission(e.auth, colName, 'read');
            if (!perm.allowed) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Forbidden', 403));
            }

            const rawAgg = getQuery(e, 'aggregate');
            const rawGroupBy = getQuery(e, 'groupBy');
            if (rawAgg || rawGroupBy) {
                const aggObj = rawAgg ? (typeof rawAgg === 'string' ? JSON.parse(rawAgg) : rawAgg) : { count: '*' };
                const groupFields = rawGroupBy ? String(rawGroupBy).split(',').map((s) => s.trim()).filter(Boolean) : [];
                const rows = runAggregateQuery(colName, aggObj, groupFields);
                return e.json(200, { data: rows });
            }

            const opts = parseQueryOptions(e, perm.filterExpr);
            const recs = $app.findRecordsByFilter(colName, opts.filter, opts.sort, opts.limit, opts.offset) || [];
            const data = recs.map((r) => {
                let obj = applyFieldAllowlist(recordToObj(r), perm.fields);
                if (opts.fields) obj = applyFieldAllowlist(obj, opts.fields);
                return obj;
            });
            return e.json(200, { data, meta: { filter_count: data.length } });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('GET', '/api/cms/items/{collection}/{id}', (e) => {
        try {
            const colName = e.request.pathValue('collection');
            const id = e.request.pathValue('id');
            const perm = checkCollectionPermission(e.auth, colName, 'read');
            if (!perm.allowed) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Forbidden', 403));
            }
            const rec = $app.findRecordById(colName, id);
            if (!rec) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.NOT_FOUND, 'Item not found', 404));
            }
            const obj = applyFieldAllowlist(recordToObj(rec), perm.fields);
            return e.json(200, { data: obj });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('POST', '/api/cms/items/{collection}', (e) => {
        try {
            const colName = e.request.pathValue('collection');
            const perm = checkCollectionPermission(e.auth, colName, 'create');
            if (!perm.allowed) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Forbidden', 403));
            }
            const col = $app.findCollectionByNameOrId(colName);
            if (!col) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.NOT_FOUND, 'Collection not found', 404));
            }

            const body = parseJsonBody(e);
            const items = Array.isArray(body) ? body : [body];
            const created = [];

            for (let i = 0; i < items.length; i++) {
                const payload = Object.assign({}, perm.presets || {}, items[i]);
                validateRecordAgainstRule(payload, perm.validation, perm.access);
                const rec = new Record(col);
                const keys = Object.keys(payload);
                for (let j = 0; j < keys.length; j++) {
                    if (keys[j] === 'id') continue;
                    rec.set(keys[j], payload[keys[j]]);
                }
                $app.save(rec);
                created.push(applyFieldAllowlist(recordToObj(rec), perm.fields));
            }

            return e.json(200, { data: Array.isArray(body) ? created : created[0] });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('PATCH', '/api/cms/items/{collection}/{id}', (e) => {
        try {
            const colName = e.request.pathValue('collection');
            const id = e.request.pathValue('id');
            const perm = checkCollectionPermission(e.auth, colName, 'update');
            if (!perm.allowed) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Forbidden', 403));
            }
            const rec = $app.findRecordById(colName, id);
            if (!rec) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.NOT_FOUND, 'Item not found', 404));
            }

            const body = parseJsonBody(e);
            const merged = Object.assign({}, recordToObj(rec), body);
            validateRecordAgainstRule(merged, perm.validation, perm.access);

            const keys = Object.keys(body);
            for (let i = 0; i < keys.length; i++) {
                if (keys[i] === 'id') continue;
                rec.set(keys[i], body[keys[i]]);
            }
            $app.save(rec);
            return e.json(200, { data: applyFieldAllowlist(recordToObj(rec), perm.fields) });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('DELETE', '/api/cms/items/{collection}/{id}', (e) => {
        try {
            const colName = e.request.pathValue('collection');
            const id = e.request.pathValue('id');
            const perm = checkCollectionPermission(e.auth, colName, 'delete');
            if (!perm.allowed) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Forbidden', 403));
            }
            const rec = $app.findRecordById(colName, id);
            if (!rec) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.NOT_FOUND, 'Item not found', 404));
            }
            $app.delete(rec);
            return e.noContent(204);
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    // Flow Webhook Trigger & Version Promotion
    routerAdd('POST', '/api/cms/flows/trigger/{id}', (e) => {
        try {
            const flowId = e.request.pathValue('id');
            const payload = parseJsonBody(e);
            const accountability = e.auth ? { user: e.auth.id } : null;
            const result = runFlow(flowId, payload, accountability);
            return e.json(200, { data: result });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('POST', '/api/cms/versions/{id}/promote', (e) => {
        try {
            if (!e.auth) return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Authentication required', 401));
            const versionId = e.request.pathValue('id');
            const updated = promoteVersion(versionId);
            return e.json(200, { data: recordToObj(updated) });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    // JSON & CSV Import / Export
    routerAdd('GET', '/api/cms/utils/export/{collection}', (e) => {
        try {
            const colName = e.request.pathValue('collection');
            const perm = checkCollectionPermission(e.auth, colName, 'read');
            if (!perm.allowed) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Forbidden', 403));
            }
            const recs = $app.findRecordsByFilter(colName, perm.filterExpr, '-created', 1000, 0) || [];
            const data = recs.map((r) => applyFieldAllowlist(recordToObj(r), perm.fields));
            return e.json(200, data);
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    routerAdd('POST', '/api/cms/utils/import/{collection}', (e) => {
        try {
            const colName = e.request.pathValue('collection');
            const perm = checkCollectionPermission(e.auth, colName, 'create');
            if (!perm.allowed) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Forbidden', 403));
            }
            const col = $app.findCollectionByNameOrId(colName);
            if (!col) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.NOT_FOUND, 'Collection not found', 404));
            }

            const body = parseJsonBody(e);
            const rows = Array.isArray(body)
                ? body
                : typeof body.csv === 'string'
                  ? parseCsvToObjects(body.csv)
                  : Array.isArray(body.data)
                    ? body.data
                    : [];

            const imported = [];
            for (let i = 0; i < rows.length; i++) {
                const payload = Object.assign({}, perm.presets || {}, rows[i]);
                validateRecordAgainstRule(payload, perm.validation, perm.access);
                const rec = new Record(col);
                const keys = Object.keys(payload);
                for (let j = 0; j < keys.length; j++) {
                    if (keys[j] === 'id') continue;
                    rec.set(keys[j], payload[keys[j]]);
                }
                $app.save(rec);
                imported.push(rec.id);
            }
            return e.json(200, { data: { imported: imported.length, ids: imported } });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    // Assets Proxy (/api/cms/assets/{id} -> PocketBase /api/files/cms_files/{id}/{filename})
    routerAdd('GET', '/api/cms/assets/{id}', (e) => {
        try {
            const fileId = e.request.pathValue('id');
            const rec = $app.findRecordById(CMS_COLLECTIONS.FILES, fileId);
            if (!rec) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.NOT_FOUND, 'Asset not found', 404));
            }
            const filename = rec.get('file');
            if (!filename) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.NOT_FOUND, 'Asset file missing', 404));
            }
            const w = parseInt(getQuery(e, 'width') || '0', 10) || 0;
            const h = parseInt(getQuery(e, 'height') || '0', 10) || 0;
            const thumb = w > 0 || h > 0 ? `?thumb=${w}x${h}` : '';
            return e.redirect(302, `/api/files/${CMS_COLLECTIONS.FILES}/${rec.id}/${encodeURIComponent(filename)}${thumb}`);
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    // Public Share Info
    routerAdd('GET', '/api/cms/shares/info/{id}', (e) => {
        try {
            const rec = $app.findRecordById(CMS_COLLECTIONS.SHARES, e.request.pathValue('id'));
            if (!rec) {
                return sendCmsError(e, createCmsError(CMS_ERROR_CODES.NOT_FOUND, 'Share not found', 404));
            }
            const obj = recordToObj(rec);
            return e.json(200, {
                data: {
                    id: obj.id,
                    collection: obj.collection,
                    item: obj.item,
                    protected: Boolean(obj.password),
                    date_start: obj.date_start,
                    date_end: obj.date_end,
                },
            });
        } catch (err) {
            return sendCmsError(e, err);
        }
    });

    // Directus-style System Resource Aliases (/api/cms/{resource})
    const systemResources = [
        ['roles', CMS_COLLECTIONS.ROLES],
        ['policies', CMS_COLLECTIONS.POLICIES],
        ['access', CMS_COLLECTIONS.ACCESS],
        ['permissions', CMS_COLLECTIONS.PERMISSIONS],
        ['relations', CMS_COLLECTIONS.RELATIONS],
        ['files', CMS_COLLECTIONS.FILES],
        ['folders', CMS_COLLECTIONS.FOLDERS],
        ['activity', CMS_COLLECTIONS.ACTIVITY],
        ['revisions', CMS_COLLECTIONS.REVISIONS],
        ['versions', CMS_COLLECTIONS.VERSIONS],
        ['shares', CMS_COLLECTIONS.SHARES],
        ['presets', CMS_COLLECTIONS.PRESETS],
        ['dashboards', CMS_COLLECTIONS.DASHBOARDS],
        ['panels', CMS_COLLECTIONS.PANELS],
        ['flows', CMS_COLLECTIONS.FLOWS],
        ['operations', CMS_COLLECTIONS.OPERATIONS],
        ['notifications', CMS_COLLECTIONS.NOTIFICATIONS],
        ['comments', CMS_COLLECTIONS.COMMENTS],
        ['translations', CMS_COLLECTIONS.TRANSLATIONS],
        ['users', CMS_COLLECTIONS.USERS],
    ];

    for (let i = 0; i < systemResources.length; i++) {
        const [routeSlug, colName] = systemResources[i];

        routerAdd('GET', `/api/cms/${routeSlug}`, (e) => {
            try {
                const perm = checkCollectionPermission(e.auth, colName, 'read');
                if (!perm.allowed) return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Forbidden', 403));
                const opts = parseQueryOptions(e, perm.filterExpr);
                const recs = $app.findRecordsByFilter(colName, opts.filter, opts.sort, opts.limit, opts.offset) || [];
                return e.json(200, { data: recs.map((r) => applyFieldAllowlist(recordToObj(r), perm.fields)) });
            } catch (err) {
                return sendCmsError(e, err);
            }
        });

        routerAdd('POST', `/api/cms/${routeSlug}`, (e) => {
            try {
                const perm = checkCollectionPermission(e.auth, colName, 'create');
                if (!perm.allowed) return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Forbidden', 403));
                const col = $app.findCollectionByNameOrId(colName);
                const body = parseJsonBody(e);
                const rec = new Record(col);
                const keys = Object.keys(body);
                for (let k = 0; k < keys.length; k++) {
                    if (keys[k] === 'id') continue;
                    rec.set(keys[k], body[keys[k]]);
                }
                $app.save(rec);
                return e.json(200, { data: recordToObj(rec) });
            } catch (err) {
                return sendCmsError(e, err);
            }
        });

        routerAdd('PATCH', `/api/cms/${routeSlug}/{id}`, (e) => {
            try {
                const perm = checkCollectionPermission(e.auth, colName, 'update');
                if (!perm.allowed) return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Forbidden', 403));
                const rec = $app.findRecordById(colName, e.request.pathValue('id'));
                if (!rec) return sendCmsError(e, createCmsError(CMS_ERROR_CODES.NOT_FOUND, 'Not found', 404));
                const body = parseJsonBody(e);
                const keys = Object.keys(body);
                for (let k = 0; k < keys.length; k++) {
                    if (keys[k] === 'id') continue;
                    rec.set(keys[k], body[keys[k]]);
                }
                $app.save(rec);
                return e.json(200, { data: recordToObj(rec) });
            } catch (err) {
                return sendCmsError(e, err);
            }
        });

        routerAdd('DELETE', `/api/cms/${routeSlug}/{id}`, (e) => {
            try {
                const perm = checkCollectionPermission(e.auth, colName, 'delete');
                if (!perm.allowed) return sendCmsError(e, createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Forbidden', 403));
                const rec = $app.findRecordById(colName, e.request.pathValue('id'));
                if (!rec) return sendCmsError(e, createCmsError(CMS_ERROR_CODES.NOT_FOUND, 'Not found', 404));
                $app.delete(rec);
                return e.noContent(204);
            } catch (err) {
                return sendCmsError(e, err);
            }
        });
    }
}

function registerCmsHooks() {
    if (typeof onBootstrap === 'function') {
        onBootstrap((e) => {
            e.next();
            try {
                registerScheduledFlows();
            } catch (_) {}
        });
    }

    onRecordAfterCreateSuccess((e) => {
        try {
            const colName = e.record.collection().name;
            if (colName.startsWith('_')) return;
            const data = recordToObj(e.record);
            logActivityAndRevision({
                action: 'create',
                collection: colName,
                item: e.record.id,
                data,
                delta: data,
            });
            if (colName === CMS_COLLECTIONS.COMMENTS) {
                notifyCommentMentions(data);
            }
            triggerFlowsForEvent('items.create', colName, { collection: colName, key: e.record.id, payload: data }, null);
        } catch (_) {}
    });

    onRecordAfterUpdateSuccess((e) => {
        try {
            const colName = e.record.collection().name;
            if (colName.startsWith('_')) return;
            const next = recordToObj(e.record);
            const prev = e.record.original ? recordToObj(e.record.original()) : null;
            const delta = computeDelta(prev, next);
            logActivityAndRevision({
                action: 'update',
                collection: colName,
                item: e.record.id,
                data: next,
                delta,
            });
            triggerFlowsForEvent('items.update', colName, { collection: colName, key: e.record.id, payload: delta }, null);
        } catch (_) {}
    });

    onRecordAfterDeleteSuccess((e) => {
        try {
            const colName = e.record.collection().name;
            if (colName.startsWith('_')) return;
            logActivityAndRevision({
                action: 'delete',
                collection: colName,
                item: e.record.id,
            });
            triggerFlowsForEvent('items.delete', colName, { collection: colName, key: e.record.id }, null);
        } catch (_) {}
    });
}

module.exports = {
    registerCmsRoutes,
    registerCmsHooks,
};
