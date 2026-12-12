/**
 * Directus JSON filter AST compiler & in-memory evaluator.
 * Translates Directus filter syntax (`_eq`, `_neq`, `_lt`, `_lte`, `_gt`, `_gte`,
 * `_in`, `_nin`, `_null`, `_nnull`, `_contains`, `_ncontains`, `_starts_with`,
 * `_ends_with`, `_and`, `_or`) into PocketBase filter strings and evaluates rules
 * against plain record objects.
 *
 * Goja-safe CommonJS module.
 */

const SAFE_FIELD_REGEX = /^[a-zA-Z0-9_.]+$/;

/**
 * Resolve Directus dynamic filter variables (`$CURRENT_USER`, `$CURRENT_ROLE`, `$NOW`).
 * @param {any} value
 * @param {{ userId?: string|null, roleId?: string|null, now?: Date }} [ctx]
 */
function resolveDynamicValue(value, ctx) {
    if (typeof value !== 'string') return value;
    const context = ctx || {};
    if (value === '$CURRENT_USER') return context.userId || '';
    if (value === '$CURRENT_ROLE') return context.roleId || '';
    if (value === '$NOW') {
        const d = context.now instanceof Date ? context.now : new Date();
        return d.toISOString();
    }
    return value;
}

/**
 * Escape a literal value for PocketBase filter expressions.
 * @param {any} value
 */
function formatPbLiteral(value) {
    if (value === null || value === undefined) return 'null';
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    const str = String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    return `'${str}'`;
}

/**
 * Convert a Directus field path (dot-notation) to PocketBase field path.
 * @param {string} field
 */
function sanitizeFieldName(field) {
    if (!SAFE_FIELD_REGEX.test(field)) {
        throw new Error(`Invalid filter field name: ${field}`);
    }
    return field;
}

/**
 * Compile a single field operator object into a PocketBase filter expression.
 * @param {string} field
 * @param {Record<string, any>} ops
 * @param {object} [ctx]
 * @returns {string}
 */
function compileFieldOperators(field, ops, ctx) {
    const safeField = sanitizeFieldName(field);
    const parts = [];
    const keys = Object.keys(ops);

    for (let i = 0; i < keys.length; i++) {
        const op = keys[i];
        const rawVal = ops[op];
        const val = resolveDynamicValue(rawVal, ctx);

        switch (op) {
            case '_eq':
                parts.push(val === null ? `${safeField} = null` : `${safeField} = ${formatPbLiteral(val)}`);
                break;
            case '_neq':
                parts.push(val === null ? `${safeField} != null` : `${safeField} != ${formatPbLiteral(val)}`);
                break;
            case '_lt':
                parts.push(`${safeField} < ${formatPbLiteral(val)}`);
                break;
            case '_lte':
                parts.push(`${safeField} <= ${formatPbLiteral(val)}`);
                break;
            case '_gt':
                parts.push(`${safeField} > ${formatPbLiteral(val)}`);
                break;
            case '_gte':
                parts.push(`${safeField} >= ${formatPbLiteral(val)}`);
                break;
            case '_contains':
                parts.push(`${safeField} ~ ${formatPbLiteral(val)}`);
                break;
            case '_ncontains':
                parts.push(`${safeField} !~ ${formatPbLiteral(val)}`);
                break;
            case '_starts_with':
                parts.push(`${safeField} ~ ${formatPbLiteral(val)}`);
                break;
            case '_ends_with':
                parts.push(`${safeField} ~ ${formatPbLiteral(val)}`);
                break;
            case '_null':
                parts.push(val ? `${safeField} = null || ${safeField} = ''` : `${safeField} != null && ${safeField} != ''`);
                break;
            case '_nnull':
                parts.push(val ? `${safeField} != null && ${safeField} != ''` : `${safeField} = null || ${safeField} = ''`);
                break;
            case '_in': {
                const arr = Array.isArray(val) ? val : [val];
                if (arr.length === 0) {
                    parts.push('1 = 0');
                } else {
                    const orParts = arr.map((v) => `${safeField} = ${formatPbLiteral(resolveDynamicValue(v, ctx))}`);
                    parts.push(`(${orParts.join(' || ')})`);
                }
                break;
            }
            case '_nin': {
                const arr = Array.isArray(val) ? val : [val];
                if (arr.length > 0) {
                    const andParts = arr.map((v) => `${safeField} != ${formatPbLiteral(resolveDynamicValue(v, ctx))}`);
                    parts.push(`(${andParts.join(' && ')})`);
                }
                break;
            }
            default:
                // Nested relation field object, e.g. { author: { name: { _eq: 'x' } } }
                if (rawVal && typeof rawVal === 'object' && !Array.isArray(rawVal)) {
                    parts.push(compileFieldOperators(`${safeField}.${op}`, rawVal, ctx));
                }
                break;
        }
    }

    if (parts.length === 0) return '';
    return parts.length === 1 ? parts[0] : `(${parts.join(' && ')})`;
}

/**
 * Compile a Directus filter AST into a PocketBase filter string.
 * @param {Record<string, any>|null|undefined} filter
 * @param {{ userId?: string|null, roleId?: string|null, now?: Date }} [ctx]
 * @returns {string}
 */
function compileDirectusFilterToPb(filter, ctx) {
    if (!filter || typeof filter !== 'object') return '';

    const keys = Object.keys(filter);
    if (keys.length === 0) return '';

    const clauses = [];
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const val = filter[key];

        if (key === '_and' && Array.isArray(val)) {
            const sub = val.map((item) => compileDirectusFilterToPb(item, ctx)).filter(Boolean);
            if (sub.length > 0) clauses.push(`(${sub.join(' && ')})`);
        } else if (key === '_or' && Array.isArray(val)) {
            const sub = val.map((item) => compileDirectusFilterToPb(item, ctx)).filter(Boolean);
            if (sub.length > 0) clauses.push(`(${sub.join(' || ')})`);
        } else if (val && typeof val === 'object' && !Array.isArray(val)) {
            const expr = compileFieldOperators(key, val, ctx);
            if (expr) clauses.push(expr);
        } else {
            // Shorthand equality: { status: 'published' }
            const resolved = resolveDynamicValue(val, ctx);
            clauses.push(`${sanitizeFieldName(key)} = ${formatPbLiteral(resolved)}`);
        }
    }

    return clauses.join(' && ');
}

function getNestedValue(obj, path) {
    if (!obj || typeof obj !== 'object') return undefined;
    const parts = path.split('.');
    let cur = obj;
    for (let i = 0; i < parts.length; i++) {
        if (cur === null || cur === undefined) return undefined;
        cur = cur[parts[i]];
    }
    return cur;
}

/**
 * Evaluate a Directus filter AST against an in-memory record object.
 * Used for permission validation, field validation, and Flow condition nodes.
 * @param {Record<string, any>} record
 * @param {Record<string, any>|null|undefined} filter
 * @param {{ userId?: string|null, roleId?: string|null, now?: Date }} [ctx]
 * @returns {boolean}
 */
function evaluateDirectusFilter(record, filter, ctx) {
    if (!filter || typeof filter !== 'object') return true;
    const keys = Object.keys(filter);
    if (keys.length === 0) return true;

    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const val = filter[key];

        if (key === '_and' && Array.isArray(val)) {
            for (let j = 0; j < val.length; j++) {
                if (!evaluateDirectusFilter(record, val[j], ctx)) return false;
            }
            continue;
        }

        if (key === '_or' && Array.isArray(val)) {
            let anyTrue = false;
            for (let j = 0; j < val.length; j++) {
                if (evaluateDirectusFilter(record, val[j], ctx)) {
                    anyTrue = true;
                    break;
                }
            }
            if (!anyTrue) return false;
            continue;
        }

        const recVal = getNestedValue(record, key);

        if (val && typeof val === 'object' && !Array.isArray(val)) {
            const ops = Object.keys(val);
            for (let k = 0; k < ops.length; k++) {
                const op = ops[k];
                const expected = resolveDynamicValue(val[op], ctx);

                switch (op) {
                    case '_eq':
                        if (recVal !== expected) return false;
                        break;
                    case '_neq':
                        if (recVal === expected) return false;
                        break;
                    case '_lt':
                        if (!(recVal < expected)) return false;
                        break;
                    case '_lte':
                        if (!(recVal <= expected)) return false;
                        break;
                    case '_gt':
                        if (!(recVal > expected)) return false;
                        break;
                    case '_gte':
                        if (!(recVal >= expected)) return false;
                        break;
                    case '_contains':
                        if (typeof recVal !== 'string' || recVal.indexOf(String(expected)) === -1) return false;
                        break;
                    case '_ncontains':
                        if (typeof recVal === 'string' && recVal.indexOf(String(expected)) !== -1) return false;
                        break;
                    case '_starts_with':
                        if (typeof recVal !== 'string' || !recVal.startsWith(String(expected))) return false;
                        break;
                    case '_ends_with':
                        if (typeof recVal !== 'string' || !recVal.endsWith(String(expected))) return false;
                        break;
                    case '_null': {
                        const isNull = recVal === null || recVal === undefined || recVal === '';
                        if (Boolean(expected) !== isNull) return false;
                        break;
                    }
                    case '_nnull': {
                        const isNotNull = recVal !== null && recVal !== undefined && recVal !== '';
                        if (Boolean(expected) !== isNotNull) return false;
                        break;
                    }
                    case '_in': {
                        const arr = Array.isArray(expected) ? expected.map((x) => resolveDynamicValue(x, ctx)) : [expected];
                        if (arr.indexOf(recVal) === -1) return false;
                        break;
                    }
                    case '_nin': {
                        const arr = Array.isArray(expected) ? expected.map((x) => resolveDynamicValue(x, ctx)) : [expected];
                        if (arr.indexOf(recVal) !== -1) return false;
                        break;
                    }
                    default:
                        // Nested object filter
                        if (val[op] && typeof val[op] === 'object') {
                            if (!evaluateDirectusFilter({ [op]: recVal ? recVal[op] : undefined }, { [op]: val[op] }, ctx)) {
                                return false;
                            }
                        }
                        break;
                }
            }
        } else {
            const resolved = resolveDynamicValue(val, ctx);
            if (recVal !== resolved) return false;
        }
    }

    return true;
}

module.exports = {
    resolveDynamicValue,
    formatPbLiteral,
    compileDirectusFilterToPb,
    evaluateDirectusFilter,
};
