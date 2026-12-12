/**
 * Register PocketBase lifecycle hooks for CMS activity, revisions, mentions, and flows.
 * HTTP REST endpoints are served by PocketPages EJS under pb_hooks/pages/api/cms/.
 * Note: PocketBase Goja isolates hook handler scopes, so modules are required inside callbacks.
 */
function registerCmsHooks() {
    if (typeof onBootstrap === 'function') {
        onBootstrap((e) => {
            e.next();
            try {
                const { registerScheduledFlows } = require(`${__hooks}/lib/cms/flows.js`);
                registerScheduledFlows();
            } catch (_) {}
        });
    }

    onRecordAfterCreateSuccess((e) => {
        try {
            const { CMS_COLLECTIONS } = require(`${__hooks}/lib/cms/constants.js`);
            const { logActivityAndRevision, notifyCommentMentions } = require(`${__hooks}/lib/cms/activity.js`);
            const { triggerFlowsForEvent } = require(`${__hooks}/lib/cms/flows.js`);
            const colName = e.record.collection().name;
            if (!colName.startsWith('_')) {
                const data = typeof e.record.publicExport === 'function' ? e.record.publicExport() : e.record;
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
            }
        } catch (err) {
            try { $app.logger().error('[CMS] afterCreate hook error', 'error', String(err)); } catch (_) {}
        }
        e.next();
    });

    onRecordAfterUpdateSuccess((e) => {
        try {
            const { computeDelta, logActivityAndRevision } = require(`${__hooks}/lib/cms/activity.js`);
            const { triggerFlowsForEvent } = require(`${__hooks}/lib/cms/flows.js`);
            const colName = e.record.collection().name;
            if (!colName.startsWith('_')) {
                const next = typeof e.record.publicExport === 'function' ? e.record.publicExport() : e.record;
                const prev = e.record.original && typeof e.record.original().publicExport === 'function'
                    ? e.record.original().publicExport()
                    : null;
                const delta = computeDelta(prev, next);
                logActivityAndRevision({
                    action: 'update',
                    collection: colName,
                    item: e.record.id,
                    data: next,
                    delta,
                });
                triggerFlowsForEvent('items.update', colName, { collection: colName, key: e.record.id, payload: delta }, null);
            }
        } catch (err) {
            try { $app.logger().error('[CMS] afterUpdate hook error', 'error', String(err)); } catch (_) {}
        }
        e.next();
    });

    onRecordAfterDeleteSuccess((e) => {
        try {
            const { logActivityAndRevision } = require(`${__hooks}/lib/cms/activity.js`);
            const { triggerFlowsForEvent } = require(`${__hooks}/lib/cms/flows.js`);
            const colName = e.record.collection().name;
            if (!colName.startsWith('_')) {
                logActivityAndRevision({
                    action: 'delete',
                    collection: colName,
                    item: e.record.id,
                });
                triggerFlowsForEvent('items.delete', colName, { collection: colName, key: e.record.id }, null);
            }
        } catch (err) {
            try { $app.logger().error('[CMS] afterDelete hook error', 'error', String(err)); } catch (_) {}
        }
        e.next();
    });
}

module.exports = {
    registerCmsHooks,
};
