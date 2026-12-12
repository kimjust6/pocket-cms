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

function parseQueryOptions(params, permFilter) {
    let filterObj = null;
    if (params && params.filter) {
        try {
            filterObj = typeof params.filter === 'string' ? JSON.parse(params.filter) : params.filter;
        } catch (_) {
            throw createCmsError(CMS_ERROR_CODES.INVALID_QUERY, 'Invalid JSON in filter parameter', 400);
        }
    }

    const userFilter = compileDirectusFilterToPb(filterObj);
    const combinedFilter = [permFilter, userFilter].filter(Boolean).join(' && ');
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
};
