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
function buildAggregateSql(collection, aggregateObj, groupByFields) {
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

    let sql = `SELECT ${selectParts.join(', ')} FROM "${safeCol}"`;
    if (safeGroups.length > 0) {
        sql += ` GROUP BY ${safeGroups.map((g) => `"${g}"`).join(', ')}`;
    }
    return sql;
}

/**
 * Execute an aggregate query against `$app.db()`.
 */
function runAggregateQuery(collection, aggregateObj, groupByFields, app) {
    const pb = app || $app;
    const sql = buildAggregateSql(collection, aggregateObj, groupByFields);
    const rows = [];
    pb.db().newQuery(sql).all(rows);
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
