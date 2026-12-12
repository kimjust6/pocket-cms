const { CMS_ERROR_CODES } = require('./constants.js');
const { createCmsError } = require('./errors.js');

const SAFE_IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const ALLOWED_AGG_OPS = {
    count: 'COUNT',
    countDistinct: 'COUNT(DISTINCT',
    sum: 'SUM',
    avg: 'AVG',
    min: 'MIN',
    max: 'MAX',
};

function assertSafeIdent(name, label) {
    if (!name || !SAFE_IDENT.test(name)) {
        throw createCmsError(CMS_ERROR_CODES.INVALID_QUERY, `Invalid ${label || 'identifier'}: ${name}`, 400);
    }
    return name;
}

/**
 * Build a safe SQLite aggregate / groupBy query for PocketBase `$app.db().newQuery(...)`.
 * @param {string} collection
 * @param {Record<string, any>} aggregateObj - e.g. `{ count: '*', sum: 'amount' }`
 * @param {string[]} groupByFields
 */
function buildSqlWhere(filterObj, binds, counter) {
    if (!filterObj || typeof filterObj !== 'object') return '';
    const state = counter || { n: 0 };
    const clauses = [];
    const keys = Object.keys(filterObj);
    for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k === '_and' && Array.isArray(filterObj[k])) {
            const parts = filterObj[k].map((sub) => buildSqlWhere(sub, binds, state)).filter(Boolean);
            if (parts.length) clauses.push(`(${parts.join(' AND ')})`);
            continue;
        }
        if (k === '_or' && Array.isArray(filterObj[k])) {
            const parts = filterObj[k].map((sub) => buildSqlWhere(sub, binds, state)).filter(Boolean);
            if (parts.length) clauses.push(`(${parts.join(' OR ')})`);
            continue;
        }
        const field = assertSafeIdent(k, 'filter field');
        const ops = filterObj[k];
        if (!ops || typeof ops !== 'object') continue;
        const opKeys = Object.keys(ops);
        for (let j = 0; j < opKeys.length; j++) {
            const op = opKeys[j];
            const val = ops[op];
            const param = `p${state.n++}`;
            if (op === '_eq') {
                binds[param] = val;
                clauses.push(`"${field}" = {:${param}}`);
            } else if (op === '_neq') {
                binds[param] = val;
                clauses.push(`"${field}" != {:${param}}`);
            } else if (op === '_lt') {
                binds[param] = val;
                clauses.push(`"${field}" < {:${param}}`);
            } else if (op === '_lte') {
                binds[param] = val;
                clauses.push(`"${field}" <= {:${param}}`);
            } else if (op === '_gt') {
                binds[param] = val;
                clauses.push(`"${field}" > {:${param}}`);
            } else if (op === '_gte') {
                binds[param] = val;
                clauses.push(`"${field}" >= {:${param}}`);
            } else if (op === '_null') {
                clauses.push(val ? `"${field}" IS NULL` : `"${field}" IS NOT NULL`);
            } else if (op === '_nnull') {
                clauses.push(val ? `"${field}" IS NOT NULL` : `"${field}" IS NULL`);
            } else if (op === '_contains') {
                binds[param] = `%${String(val)}%`;
                clauses.push(`"${field}" LIKE {:${param}}`);
            }
        }
    }
    return clauses.join(' AND ');
}

function buildAggregateSql(collection, aggregateObj, groupByFields, filterObj) {
    const safeCol = assertSafeIdent(collection, 'collection');
    const selectParts = [];
    const safeGroups = [];

    if (Array.isArray(groupByFields)) {
        for (let i = 0; i < groupByFields.length; i++) {
            const g = assertSafeIdent(groupByFields[i], 'groupBy field');
            safeGroups.push(g);
            selectParts.push(`"${g}"`);
        }
    }

    const aggKeys = Object.keys(aggregateObj || {});
    for (let i = 0; i < aggKeys.length; i++) {
        const op = aggKeys[i];
        if (!ALLOWED_AGG_OPS[op]) {
            throw createCmsError(CMS_ERROR_CODES.INVALID_QUERY, `Unsupported aggregate operation: ${op}`, 400);
        }
        const rawFields = aggregateObj[op];
        const fieldList = Array.isArray(rawFields) ? rawFields : [rawFields];
        for (let j = 0; j < fieldList.length; j++) {
            const f = String(fieldList[j] || '*');
            if (f !== '*') assertSafeIdent(f, 'aggregate field');
            const colExpr = f === '*' ? '*' : `"${f}"`;
            const alias = f === '*' ? op : `${op}_${f}`;
            if (op === 'countDistinct') {
                selectParts.push(`COUNT(DISTINCT ${colExpr}) AS "${alias}"`);
            } else {
                selectParts.push(`${ALLOWED_AGG_OPS[op]}(${colExpr}) AS "${alias}"`);
            }
        }
    }

    if (selectParts.length === 0) {
        selectParts.push('COUNT(*) AS "count"');
    }

    const binds = {};
    const whereSql = filterObj ? buildSqlWhere(filterObj, binds) : '';
    let sql = `SELECT ${selectParts.join(', ')} FROM "${safeCol}"`;
    if (whereSql) {
        sql += ` WHERE ${whereSql}`;
    }
    if (safeGroups.length > 0) {
        sql += ` GROUP BY ${safeGroups.map((g) => `"${g}"`).join(', ')}`;
    }
    return filterObj ? { sql, binds } : sql;
}

/**
 * Execute an aggregate query against `$app.db()`.
 */
function runAggregateQuery(collection, aggregateObj, groupByFields, app, filterObj) {
    const pb = app || $app;
    const built = buildAggregateSql(collection, aggregateObj, groupByFields, filterObj);
    const sql = typeof built === 'string' ? built : built.sql;
    const binds = typeof built === 'string' ? null : built.binds;

    const shape = {};
    if (Array.isArray(groupByFields)) {
        for (let i = 0; i < groupByFields.length; i++) {
            shape[groupByFields[i]] = '';
        }
    }
    const aggKeys = Object.keys(aggregateObj || {});
    for (let i = 0; i < aggKeys.length; i++) {
        const op = aggKeys[i];
        const rawFields = aggregateObj[op];
        const fieldList = Array.isArray(rawFields) ? rawFields : [rawFields];
        for (let j = 0; j < fieldList.length; j++) {
            const f = String(fieldList[j] || '*');
            const alias = f === '*' ? op : `${op}_${f}`;
            shape[alias] = 0;
        }
    }
    if (Object.keys(shape).length === 0) shape.count = 0;

    const rows =
        typeof arrayOf === 'function' && typeof DynamicModel === 'function'
            ? arrayOf(new DynamicModel(shape))
            : [];
    const q = pb.db().newQuery(sql);
    if (binds && Object.keys(binds).length > 0) q.bind(binds);
    q.all(rows);
    return rows;
}

/**
 * Parse a simple CSV string (with header row) into an array of objects.
 * @param {string} csvText
 */
function parseCsvToObjects(csvText) {
    if (!csvText || typeof csvText !== 'string') return [];
    const lines = csvText.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim().length > 0);
    if (lines.length < 2) return [];

    const parseLine = (line) => {
        const out = [];
        let cur = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') {
                if (inQuotes && line[i + 1] === '"') {
                    cur += '"';
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (ch === ',' && !inQuotes) {
                out.push(cur.trim());
                cur = '';
            } else {
                cur += ch;
            }
        }
        out.push(cur.trim());
        return out;
    };

    const headers = parseLine(lines[0]);
    const records = [];
    for (let i = 1; i < lines.length; i++) {
        const vals = parseLine(lines[i]);
        const obj = {};
        for (let j = 0; j < headers.length; j++) {
            if (headers[j]) obj[headers[j]] = vals[j] !== undefined ? vals[j] : '';
        }
        records.push(obj);
    }
    return records;
}

module.exports = {
    buildAggregateSql,
    runAggregateQuery,
    parseCsvToObjects,
};
