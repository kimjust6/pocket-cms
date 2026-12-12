const { CMS_COLLECTIONS, CMS_ERROR_CODES } = require('./constants.js');
const { createCmsError } = require('./errors.js');
const { evaluateDirectusFilter, compileDirectusFilterToPb } = require('./filter.js');

function recordToObj(rec) {
    if (!rec) return null;
    if (typeof rec.publicExport === 'function') return rec.publicExport();
    return rec;
}

/**
 * Resolve all active policies for an authenticated PocketBase user or superuser.
 * @param {any} authRecord - PocketBase auth record (`e.auth`)
 * @param {any} [app] - `$app` override for testing
 */
function resolveUserAccess(authRecord, app) {
    const pb = app || $app;
    if (!authRecord) {
        return {
            userId: null,
            roleId: null,
            isSuperuser: false,
            adminAccess: false,
            appAccess: false,
            policyIds: [],
        };
    }

    const isSuperuser =
        (typeof authRecord.isSuperuser === 'function' && authRecord.isSuperuser()) ||
        (authRecord.collection && typeof authRecord.collection === 'function' && authRecord.collection().name === '_superusers');

    if (isSuperuser) {
        return {
            userId: authRecord.id,
            roleId: null,
            isSuperuser: true,
            adminAccess: true,
            appAccess: true,
            policyIds: [],
        };
    }

    const userId = authRecord.id;
    const roleId = typeof authRecord.get === 'function' ? authRecord.get('role') : authRecord.role || null;

    // Collect role chain (role + parent roles)
    const roleIds = [];
    let currentRoleId = roleId;
    const seenRoles = {};
    while (currentRoleId && !seenRoles[currentRoleId]) {
        seenRoles[currentRoleId] = true;
        roleIds.push(currentRoleId);
        try {
            const roleRec = pb.findRecordById(CMS_COLLECTIONS.ROLES, currentRoleId);
            currentRoleId = roleRec ? roleRec.get('parent') : null;
        } catch (_) {
            currentRoleId = null;
        }
    }

    // Query cms_access for direct user or role policies
    const filterParts = [`user = '${String(userId).replace(/'/g, "\\'")}'`];
    for (let i = 0; i < roleIds.length; i++) {
        filterParts.push(`role = '${String(roleIds[i]).replace(/'/g, "\\'")}'`);
    }

    let accessRecords = [];
    try {
        accessRecords = pb.findRecordsByFilter(CMS_COLLECTIONS.ACCESS, filterParts.join(' || '), 'sort', 200, 0) || [];
    } catch (_) {
        accessRecords = [];
    }

    const policyIds = [];
    const seenPolicies = {};
    let adminAccess = false;
    let appAccess = false;

    for (let i = 0; i < accessRecords.length; i++) {
        const acc = accessRecords[i];
        const pid = typeof acc.get === 'function' ? acc.get('policy') : acc.policy;
        if (!pid || seenPolicies[pid]) continue;
        seenPolicies[pid] = true;
        policyIds.push(pid);

        try {
            const pol = pb.findRecordById(CMS_COLLECTIONS.POLICIES, pid);
            if (pol) {
                if (pol.get('admin_access')) adminAccess = true;
                if (pol.get('app_access')) appAccess = true;
            }
        } catch (_) {}
    }

    return {
        userId,
        roleId,
        isSuperuser: false,
        adminAccess,
        appAccess,
        policyIds,
    };
}

/**
 * Check if a user has permission to perform `action` on `collection`.
 * Returns `{ allowed, admin, filterExpr, fields, permissions, validation, presets }`.
 */
function checkCollectionPermission(authRecord, collection, action, app) {
    const pb = app || $app;
    const access = resolveUserAccess(authRecord, pb);

    if (access.isSuperuser || access.adminAccess) {
        return {
            allowed: true,
            admin: true,
            access,
            filterExpr: '',
            fields: ['*'],
            permissions: null,
            validation: null,
            presets: null,
        };
    }

    if (!access.userId || access.policyIds.length === 0) {
        return { allowed: false, admin: false, access };
    }

    const safeCol = String(collection).replace(/'/g, "\\'");
    const safeAct = String(action).replace(/'/g, "\\'");
    const policyFilter = access.policyIds.map((id) => `policy = '${String(id).replace(/'/g, "\\'")}'`).join(' || ');

    let permRecords = [];
    try {
        permRecords = pb.findRecordsByFilter(
            CMS_COLLECTIONS.PERMISSIONS,
            `collection = '${safeCol}' && action = '${safeAct}' && (${policyFilter})`,
            '',
            50,
            0
        ) || [];
    } catch (_) {
        permRecords = [];
    }

    if (permRecords.length === 0) {
        return { allowed: false, admin: false, access };
    }

    // Merge permissions from matching policies
    const ctx = { userId: access.userId, roleId: access.roleId, now: new Date() };
    const filterClauses = [];
    let allFields = false;
    const fieldSet = {};
    let mergedPresets = null;
    const validations = [];

    for (let i = 0; i < permRecords.length; i++) {
        const p = recordToObj(permRecords[i]);
        if (p.permissions && typeof p.permissions === 'object' && Object.keys(p.permissions).length > 0) {
            const compiled = compileDirectusFilterToPb(p.permissions, ctx);
            if (compiled) filterClauses.push(`(${compiled})`);
        }
        if (Array.isArray(p.fields)) {
            for (let j = 0; j < p.fields.length; j++) {
                if (p.fields[j] === '*') allFields = true;
                else fieldSet[p.fields[j]] = true;
            }
        } else {
            allFields = true;
        }
        if (p.presets && typeof p.presets === 'object') {
            mergedPresets = Object.assign(mergedPresets || {}, p.presets);
        }
        if (p.validation && typeof p.validation === 'object' && Object.keys(p.validation).length > 0) {
            validations.push(p.validation);
        }
    }

    const filterExpr =
        filterClauses.length === 0
            ? ''
            : filterClauses.length === 1
              ? filterClauses[0]
              : `(${filterClauses.join(' || ')})`;

    return {
        allowed: true,
        admin: false,
        access,
        filterExpr,
        fields: allFields ? ['*'] : Object.keys(fieldSet),
        permissions: permRecords.map((r) => recordToObj(r).permissions).filter(Boolean),
        validation: validations.length > 0 ? { _or: validations } : null,
        presets: mergedPresets,
    };
}

/**
 * Filter an object's keys to only allowed fields.
 */
function applyFieldAllowlist(recordObj, allowedFields) {
    if (!recordObj || !Array.isArray(allowedFields) || allowedFields.indexOf('*') !== -1) {
        return recordObj;
    }
    const out = { id: recordObj.id };
    for (let i = 0; i < allowedFields.length; i++) {
        const f = allowedFields[i];
        if (Object.prototype.hasOwnProperty.call(recordObj, f)) {
            out[f] = recordObj[f];
        }
    }
    return out;
}

/**
 * Validate a payload against a Directus permission `validation` rule.
 */
function validateRecordAgainstRule(payload, validationRule, access) {
    if (!validationRule) return true;
    const ctx = {
        userId: access ? access.userId : null,
        roleId: access ? access.roleId : null,
        now: new Date(),
    };
    const ok = evaluateDirectusFilter(payload, validationRule, ctx);
    if (!ok) {
        throw createCmsError(CMS_ERROR_CODES.FAILED_VALIDATION, 'Validation failed against permission rule', 400);
    }
    return true;
}

module.exports = {
    resolveUserAccess,
    checkCollectionPermission,
    applyFieldAllowlist,
    validateRecordAgainstRule,
};
