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
    } catch (err) {
        try { pb.logger().error('[CMS] activity save error', 'error', String(err)); } catch (_) {}
    }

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
    } catch (err) {
        try { pb.logger().error('[CMS] revision save error', 'error', String(err)); } catch (_) {}
    }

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
    let delta = null;
    try {
        const rawStr = typeof version.getString === 'function' ? version.getString('delta') : null;
        if (rawStr) delta = JSON.parse(rawStr);
        else delta = version.get('delta');
    } catch (_) {
        delta = version.get('delta');
    }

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

function parseCommentMentions(text) {
    const str = String(text || '');
    const ids = [];
    const seen = {};
    // Match Directus mention format @[Name](user:id) or @userId / @email
    const bracketRe = /@\[[^\]]+\]\((?:user:)?([a-zA-Z0-9_-]+)\)/g;
    let m;
    while ((m = bracketRe.exec(str)) !== null) {
        if (!seen[m[1]]) {
            seen[m[1]] = true;
            ids.push(m[1]);
        }
    }
    return ids;
}

function notifyCommentMentions(commentData, app) {
    const pb = app || $app;
    if (!commentData || !commentData.comment) return [];
    const mentionedIds = parseCommentMentions(commentData.comment);
    if (mentionedIds.length === 0) return [];

    const created = [];
    try {
        const notifCol = pb.findCollectionByNameOrId(CMS_COLLECTIONS.NOTIFICATIONS);
        if (!notifCol) return [];
        for (let i = 0; i < mentionedIds.length; i++) {
            const rec = new Record(notifCol);
            rec.set('recipient', mentionedIds[i]);
            rec.set('sender', commentData.user_created || '');
            rec.set('subject', `Mentioned in ${commentData.collection || 'item'}`);
            rec.set('message', String(commentData.comment).slice(0, 300));
            rec.set('collection', commentData.collection || '');
            rec.set('item', String(commentData.item || ''));
            rec.set('status', 'inbox');
            pb.save(rec);
            created.push(rec.id);
        }
    } catch (_) {}
    return created;
}

module.exports = {
    computeDelta,
    logActivityAndRevision,
    promoteVersion,
    parseCommentMentions,
    notifyCommentMentions,
};
