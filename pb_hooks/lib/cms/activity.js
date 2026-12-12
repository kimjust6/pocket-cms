const { CMS_COLLECTIONS, CMS_ERROR_CODES } = require('./constants.js');
const { createCmsError } = require('./errors.js');

/**
 * Compute shallow JSON delta between previous and next record objects.
 * @param {Record<string, any>|null} prev
 * @param {Record<string, any>} next
 */
function computeDelta(prev, next) {
    if (!prev) return next;
    const delta = {};
    const keys = Object.keys(next || {});
    for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k === 'updated' || k === 'created') continue;
        const a = JSON.stringify(prev[k]);
        const b = JSON.stringify(next[k]);
        if (a !== b) {
            delta[k] = next[k];
        }
    }
    return delta;
}

/**
 * Log an activity entry and corresponding revision snapshot.
 */
function logActivityAndRevision(params, app) {
    const pb = app || $app;
    const { action, user, ip, userAgent, collection, item, data, delta, origin } = params;

    // Avoid infinite recursion on activity/revisions themselves
    if (collection === CMS_COLLECTIONS.ACTIVITY || collection === CMS_COLLECTIONS.REVISIONS) {
        return null;
    }

    let activityRec = null;
    try {
        const actCol = pb.findCollectionByNameOrId(CMS_COLLECTIONS.ACTIVITY);
        if (actCol) {
            activityRec = new Record(actCol);
            activityRec.set('action', action);
            activityRec.set('user', user || '');
            activityRec.set('ip', ip || '');
            activityRec.set('user_agent', userAgent || '');
            activityRec.set('collection', collection);
            activityRec.set('item', String(item));
            activityRec.set('origin', origin || '');
            pb.save(activityRec);
        }
    } catch (_) {}

    try {
        const revCol = pb.findCollectionByNameOrId(CMS_COLLECTIONS.REVISIONS);
        if (revCol && (data || delta)) {
            const revRec = new Record(revCol);
            if (activityRec) revRec.set('activity', activityRec.id);
            revRec.set('collection', collection);
            revRec.set('item', String(item));
            if (data) revRec.set('data', data);
            if (delta) revRec.set('delta', delta);
            pb.save(revRec);
        }
    } catch (_) {}

    return activityRec;
}

/**
 * Promote a `cms_versions` delta onto the target item record.
 */
function promoteVersion(versionId, app) {
    const pb = app || $app;
    const version = pb.findRecordById(CMS_COLLECTIONS.VERSIONS, versionId);
    if (!version) {
        throw createCmsError(CMS_ERROR_CODES.NOT_FOUND, 'Version not found', 404);
    }

    const collection = version.get('collection');
    const itemId = version.get('item');
    const delta = version.get('delta');

    const target = pb.findRecordById(collection, itemId);
    if (!target) {
        throw createCmsError(CMS_ERROR_CODES.NOT_FOUND, 'Target item not found', 404);
    }

    if (delta && typeof delta === 'object') {
        const keys = Object.keys(delta);
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (k === 'id' || k === 'created' || k === 'updated') continue;
            target.set(k, delta[k]);
        }
        pb.save(target);
    }

    return target;
}

module.exports = {
    computeDelta,
    logActivityAndRevision,
    promoteVersion,
};
