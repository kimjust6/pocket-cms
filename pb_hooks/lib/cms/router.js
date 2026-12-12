const { CMS_COLLECTIONS } = require('./constants.js');
const { computeDelta, logActivityAndRevision, notifyCommentMentions } = require('./activity.js');
const { triggerFlowsForEvent, registerScheduledFlows } = require('./flows.js');

function recordToObj(rec) {
    if (!rec) return null;
    if (typeof rec.publicExport === 'function') return rec.publicExport();
    return rec;
}

/**
 * Register PocketBase lifecycle hooks for CMS activity, revisions, mentions, and flows.
 * HTTP REST endpoints are served by PocketPages EJS under pb_hooks/pages/api/cms/.
 */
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
    registerCmsHooks,
};
