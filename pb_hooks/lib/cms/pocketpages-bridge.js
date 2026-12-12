const { CMS_ERROR_CODES } = require('./constants.js');
const { createCmsError, formatErrorResponse } = require('./errors.js');
const { compileDirectusFilterToPb } = require('./filter.js');

function recordToObj(rec) {
    if (!rec) return null;
    if (typeof rec.publicExport === 'function') return rec.publicExport();
    return rec;
}

function getMethod(request) {
    try {
        if (typeof request.method === 'function') return String(request.method()).toUpperCase();
        if (request.method) return String(request.method).toUpperCase();
    } catch (_) {}
    return 'GET';
}

function getAuth(request, authGlobal) {
    try {
        if (typeof authGlobal !== 'undefined' && authGlobal) return authGlobal;
        if (request && typeof request.auth === 'function') return request.auth();
        if (request && request.auth) return request.auth;
    } catch (_) {}
    return null;
}

function getBody(request) {
    try {
        if (request && typeof request.body === 'function') return request.body() || {};
        if (request && request.body) return request.body;
    } catch (_) {}
    return {};
}

function sendError(response, err) {
    const formatted = formatErrorResponse(err);
    return response.json(formatted.status, formatted.body);
}

function methodNotAllowed(response) {
    return sendError(response, createCmsError(CMS_ERROR_CODES.ROUTE_NOT_FOUND, 'Method not allowed', 405));
}

function buildSearchFilter(colName, searchTerm) {
    const term = String(searchTerm || '').trim();
    if (!term) return '';
    const escaped = term.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    let searchableFields = ['title', 'name', 'slug', 'description', 'email'];
    try {
        if (typeof $app !== 'undefined' && colName) {
            const col = $app.findCollectionByNameOrId(colName);
            if (col && col.fields) {
                const detected = [];
                for (let i = 0; i < col.fields.length; i++) {
                    const f = col.fields[i];
                    if (f && (f.type === 'text' || f.type === 'email' || f.type === 'url' || f.type === 'editor')) {
                        detected.push(f.name);
                    }
                }
                if (detected.length > 0) searchableFields = detected;
            }
        }
    } catch (_) {}
    return '(' + searchableFields.map((f) => `${f} ~ '${escaped}'`).join(' || ') + ')';
}

function expandRelationsOnItems(items, colName, fieldsParam) {
    if (!Array.isArray(items) || items.length === 0 || !fieldsParam || !fieldsParam.length) return items;
    const expandMap = {};
    for (let i = 0; i < fieldsParam.length; i++) {
        const f = fieldsParam[i];
        const dotIdx = f.indexOf('.');
        if (dotIdx > 0) {
            const relField = f.slice(0, dotIdx);
            const subField = f.slice(dotIdx + 1);
            if (!expandMap[relField]) expandMap[relField] = [];
            expandMap[relField].push(subField);
        }
    }
    const relFields = Object.keys(expandMap);
    if (relFields.length === 0 || typeof $app === 'undefined') return items;

    let col = null;
    try {
        col = $app.findCollectionByNameOrId(colName);
    } catch (_) {}
    if (!col || !col.fields) return items;

    const fieldTargetMap = {};
    for (let i = 0; i < col.fields.length; i++) {
        const cf = col.fields[i];
        if (cf && cf.type === 'relation' && cf.collectionId) {
            fieldTargetMap[cf.name] = cf.collectionId;
        }
    }

    return items.map((item) => {
        const out = Object.assign({}, item);
        for (let r = 0; r < relFields.length; r++) {
            const rf = relFields[r];
            const targetColId = fieldTargetMap[rf];
            const rawVal = out[rf];
            if (!targetColId || !rawVal) continue;
            const subFields = expandMap[rf];
            const includeAll = subFields.indexOf('*') !== -1;
            const resolveOne = (id) => {
                try {
                    const relRec = $app.findRecordById(targetColId, String(id));
                    if (!relRec) return id;
                    const relObj = recordToObj(relRec);
                    if (includeAll) return relObj;
                    const picked = { id: relObj.id };
                    for (let s = 0; s < subFields.length; s++) {
                        if (subFields[s] in relObj) picked[subFields[s]] = relObj[subFields[s]];
                    }
                    return picked;
                } catch (_) {
                    return id;
                }
            };
            out[rf] = Array.isArray(rawVal) ? rawVal.map(resolveOne) : resolveOne(rawVal);
        }
        return out;
    });
}

function parseQueryOptions(params, permFilter, colName) {
    let filterObj = null;
    if (params && params.filter) {
        try {
            filterObj = typeof params.filter === 'string' ? JSON.parse(params.filter) : params.filter;
        } catch (_) {
            throw createCmsError(CMS_ERROR_CODES.INVALID_QUERY, 'Invalid JSON in filter parameter', 400);
        }
    }

    const userFilter = compileDirectusFilterToPb(filterObj);
    const searchFilter = params && params.search ? buildSearchFilter(colName, params.search) : '';
    const combinedFilter = [permFilter, userFilter, searchFilter].filter(Boolean).join(' && ');
    const sort = params && params.sort ? String(params.sort) : '-created';

    const limitParam = parseInt((params && params.limit) || '100', 10);
    const limit = isNaN(limitParam) ? 100 : Math.min(Math.max(limitParam, 1), 1000);

    const pageParam = parseInt((params && params.page) || '1', 10);
    const offsetParam = parseInt((params && params.offset) || '', 10);
    const offset = !isNaN(offsetParam) ? Math.max(offsetParam, 0) : (Math.max(pageParam, 1) - 1) * limit;

    const fields =
        params && params.fields
            ? String(params.fields)
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
            : null;

    return { filter: combinedFilter, sort, limit, offset, fields };
}

module.exports = {
    recordToObj,
    getMethod,
    getAuth,
    getBody,
    sendError,
    methodNotAllowed,
    parseQueryOptions,
    buildSearchFilter,
    expandRelationsOnItems,
};
