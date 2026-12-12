const { CMS_COLLECTIONS, CMS_ERROR_CODES, DIRECTUS_TO_PB_FIELD_TYPE } = require('./constants.js');
const { createCmsError } = require('./errors.js');

function recordToObj(rec) {
    if (!rec) return null;
    if (typeof rec.publicExport === 'function') return rec.publicExport();
    return rec;
}

/**
 * List all collections (merging PocketBase collections with `cms_collections` metadata).
 * @param {any} [app]
 */
function listCollections(app) {
    const pb = app || $app;
    const pbCols = pb.findAllCollections() || [];
    const metaMap = {};

    try {
        const metaRecs = pb.findAllRecords(CMS_COLLECTIONS.COLLECTIONS) || [];
        for (let i = 0; i < metaRecs.length; i++) {
            const obj = recordToObj(metaRecs[i]);
            metaMap[obj.collection] = obj;
        }
    } catch (_) {}

    const result = [];
    for (let i = 0; i < pbCols.length; i++) {
        const c = pbCols[i];
        if (c.name.startsWith('_')) continue;
        const meta = metaMap[c.name] || {};
        result.push({
            collection: c.name,
            meta: {
                collection: c.name,
                icon: meta.icon || null,
                note: meta.note || null,
                display_template: meta.display_template || null,
                hidden: Boolean(meta.hidden),
                singleton: Boolean(meta.singleton),
                translations: meta.translations || null,
                archive_field: meta.archive_field || null,
                sort_field: meta.sort_field || null,
                accountability: meta.accountability || 'all',
                color: meta.color || null,
                group: meta.group || null,
            },
            schema: {
                name: c.name,
                type: typeof c.type === 'function' ? c.type() : c.type,
                system: Boolean(c.system),
            },
        });
    }

    return result;
}

/**
 * Create a new PocketBase collection and register its `cms_collections` + `cms_fields` metadata.
 * @param {Record<string, any>} payload
 * @param {any} [app]
 */
function createCollection(payload, app) {
    const pb = app || $app;
    const name = payload && payload.collection ? String(payload.collection).trim() : '';
    if (!name || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name)) {
        throw createCmsError(CMS_ERROR_CODES.INVALID_PAYLOAD, 'Invalid collection name', 400);
    }

    let existing = null;
    try {
        existing = pb.findCollectionByNameOrId(name);
    } catch (_) {}
    if (existing) {
        throw createCmsError(CMS_ERROR_CODES.RECORD_NOT_UNIQUE, `Collection "${name}" already exists`, 400);
    }

    const fieldsInput = Array.isArray(payload.fields) ? payload.fields : [];
    const pbFields = [];
    for (let i = 0; i < fieldsInput.length; i++) {
        const f = fieldsInput[i];
        if (!f || !f.field || f.field === 'id') continue;
        const pbType = DIRECTUS_TO_PB_FIELD_TYPE[f.type] || 'text';
        const def = { name: f.field, type: pbType, required: Boolean(f.meta && f.meta.required) };
        if (pbType === 'relation' && f.schema && f.schema.foreign_key_table) {
            const target = pb.findCollectionByNameOrId(f.schema.foreign_key_table);
            if (target) {
                def.collectionId = target.id;
                def.maxSelect = 1;
            }
        }
        pbFields.push(def);
    }

    pbFields.push({ name: 'created', type: 'autodate', onCreate: true, onUpdate: false });
    pbFields.push({ name: 'updated', type: 'autodate', onCreate: true, onUpdate: true });

    const newCol = new Collection({
        name,
        type: 'base',
        fields: pbFields,
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule: null,
        updateRule: null,
        deleteRule: null,
    });
    pb.save(newCol);

    // Save cms_collections metadata
    const metaCol = pb.findCollectionByNameOrId(CMS_COLLECTIONS.COLLECTIONS);
    if (metaCol) {
        const meta = payload.meta || {};
        const rec = new Record(metaCol);
        rec.set('collection', name);
        rec.set('icon', meta.icon || 'box');
        rec.set('note', meta.note || '');
        rec.set('hidden', Boolean(meta.hidden));
        rec.set('singleton', Boolean(meta.singleton));
        rec.set('accountability', meta.accountability || 'all');
        rec.set('color', meta.color || '');
        pb.save(rec);
    }

    // Save cms_fields metadata
    const fieldsMetaCol = pb.findCollectionByNameOrId(CMS_COLLECTIONS.FIELDS);
    if (fieldsMetaCol) {
        for (let i = 0; i < fieldsInput.length; i++) {
            const f = fieldsInput[i];
            if (!f || !f.field) continue;
            const rec = new Record(fieldsMetaCol);
            rec.set('collection', name);
            rec.set('field', f.field);
            rec.set('interface', (f.meta && f.meta.interface) || 'input');
            rec.set('display', (f.meta && f.meta.display) || 'raw');
            rec.set('required', Boolean(f.meta && f.meta.required));
            rec.set('readonly', Boolean(f.meta && f.meta.readonly));
            rec.set('hidden', Boolean(f.meta && f.meta.hidden));
            rec.set('sort', i + 1);
            pb.save(rec);
        }
    }

    return { collection: name, meta: payload.meta || {}, schema: { name, type: 'base' } };
}

/**
 * List fields for a collection (merging PocketBase schema fields with `cms_fields` metadata).
 * @param {string} collectionName
 * @param {any} [app]
 */
function listFields(collectionName, app) {
    const pb = app || $app;
    const col = pb.findCollectionByNameOrId(collectionName);
    if (!col) {
        throw createCmsError(CMS_ERROR_CODES.NOT_FOUND, `Collection "${collectionName}" not found`, 404);
    }

    const metaMap = {};
    try {
        const safeName = String(collectionName).replace(/'/g, "\\'");
        const recs = pb.findRecordsByFilter(CMS_COLLECTIONS.FIELDS, `collection = '${safeName}'`, 'sort', 500, 0) || [];
        for (let i = 0; i < recs.length; i++) {
            const obj = recordToObj(recs[i]);
            metaMap[obj.field] = obj;
        }
    } catch (_) {}

    const pbFields = col.fields || [];
    const out = [];
    for (let i = 0; i < pbFields.length; i++) {
        const f = pbFields[i];
        const meta = metaMap[f.name] || {};
        out.push({
            collection: collectionName,
            field: f.name,
            type: typeof f.type === 'function' ? f.type() : f.type,
            meta: {
                collection: collectionName,
                field: f.name,
                interface: meta.interface || null,
                options: meta.options || null,
                display: meta.display || null,
                display_options: meta.display_options || null,
                readonly: Boolean(meta.readonly),
                hidden: Boolean(meta.hidden),
                required: Boolean(meta.required || f.required),
                sort: meta.sort || i + 1,
                width: meta.width || 'full',
                note: meta.note || null,
                special: meta.special || null,
            },
            schema: {
                name: f.name,
                type: typeof f.type === 'function' ? f.type() : f.type,
                system: Boolean(f.system),
            },
        });
    }

    return out;
}

/**
 * Add a field to an existing PocketBase collection and `cms_fields`.
 */
function createField(collectionName, payload, app) {
    const pb = app || $app;
    const col = pb.findCollectionByNameOrId(collectionName);
    if (!col) {
        throw createCmsError(CMS_ERROR_CODES.NOT_FOUND, `Collection "${collectionName}" not found`, 404);
    }
    const fieldName = payload && payload.field ? String(payload.field).trim() : '';
    if (!fieldName || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(fieldName)) {
        throw createCmsError(CMS_ERROR_CODES.INVALID_PAYLOAD, 'Invalid field name', 400);
    }

    if (!col.fields.getByName(fieldName)) {
        const pbType = DIRECTUS_TO_PB_FIELD_TYPE[payload.type] || 'text';
        const def = { name: fieldName, type: pbType, required: Boolean(payload.meta && payload.meta.required) };
        if (pbType === 'relation' && payload.schema && payload.schema.foreign_key_table) {
            const target = pb.findCollectionByNameOrId(payload.schema.foreign_key_table);
            if (target) {
                def.collectionId = target.id;
                def.maxSelect = 1;
            }
        }
        col.fields.add(new Field(def));
        pb.save(col);
    }

    const fieldsMetaCol = pb.findCollectionByNameOrId(CMS_COLLECTIONS.FIELDS);
    if (fieldsMetaCol) {
        const meta = payload.meta || {};
        const rec = new Record(fieldsMetaCol);
        rec.set('collection', collectionName);
        rec.set('field', fieldName);
        rec.set('interface', meta.interface || 'input');
        rec.set('options', meta.options || null);
        rec.set('display', meta.display || 'raw');
        rec.set('display_options', meta.display_options || null);
        rec.set('readonly', Boolean(meta.readonly));
        rec.set('hidden', Boolean(meta.hidden));
        rec.set('required', Boolean(meta.required));
        rec.set('width', meta.width || 'full');
        rec.set('note', meta.note || '');
        pb.save(rec);
    }

    return { collection: collectionName, field: fieldName, type: payload.type || 'string', meta: payload.meta || {} };
}

/**
 * Snapshot all non-system collections and their fields (Directus `/schema/snapshot` equivalent).
 */
function snapshotSchema(app) {
    const pb = app || $app;
    const collections = listCollections(pb);
    const fields = [];
    for (let i = 0; i < collections.length; i++) {
        const colFields = listFields(collections[i].collection, pb);
        for (let j = 0; j < colFields.length; j++) {
            fields.push(colFields[j]);
        }
    }
    let relations = [];
    try {
        relations = (pb.findAllRecords(CMS_COLLECTIONS.RELATIONS) || []).map(recordToObj);
    } catch (_) {}

    return {
        version: 1,
        vendor: 'pocketbase-sqlite',
        collections,
        fields,
        relations,
    };
}

/**
 * Update a collection's `cms_collections` metadata.
 */
function updateCollection(collectionName, payload, app) {
    const pb = app || $app;
    const col = pb.findCollectionByNameOrId(collectionName);
    if (!col) {
        throw createCmsError(CMS_ERROR_CODES.NOT_FOUND, `Collection "${collectionName}" not found`, 404);
    }
    const metaCol = pb.findCollectionByNameOrId(CMS_COLLECTIONS.COLLECTIONS);
    if (!metaCol) return { collection: collectionName, meta: payload.meta || {} };

    const safeName = String(collectionName).replace(/'/g, "\\'");
    const existing = pb.findRecordsByFilter(CMS_COLLECTIONS.COLLECTIONS, `collection = '${safeName}'`, '', 1, 0) || [];
    const rec = existing.length > 0 ? existing[0] : new Record(metaCol);
    rec.set('collection', collectionName);

    const meta = payload && payload.meta ? payload.meta : payload || {};
    const keys = Object.keys(meta);
    for (let i = 0; i < keys.length; i++) {
        if (keys[i] === 'id' || keys[i] === 'collection') continue;
        rec.set(keys[i], meta[keys[i]]);
    }
    pb.save(rec);
    return { collection: collectionName, meta: recordToObj(rec) };
}

/**
 * Delete a PocketBase collection and its `cms_collections` / `cms_fields` metadata.
 */
function deleteCollection(collectionName, app) {
    const pb = app || $app;
    if (collectionName.startsWith('cms_') || collectionName === 'users') {
        throw createCmsError(CMS_ERROR_CODES.FORBIDDEN, 'Cannot delete system collection', 403);
    }
    const col = pb.findCollectionByNameOrId(collectionName);
    if (!col) {
        throw createCmsError(CMS_ERROR_CODES.NOT_FOUND, `Collection "${collectionName}" not found`, 404);
    }
    pb.delete(col);

    const safeName = String(collectionName).replace(/'/g, "\\'");
    try {
        const metas = pb.findRecordsByFilter(CMS_COLLECTIONS.COLLECTIONS, `collection = '${safeName}'`, '', 10, 0) || [];
        for (let i = 0; i < metas.length; i++) pb.delete(metas[i]);
        const flds = pb.findRecordsByFilter(CMS_COLLECTIONS.FIELDS, `collection = '${safeName}'`, '', 200, 0) || [];
        for (let i = 0; i < flds.length; i++) pb.delete(flds[i]);
    } catch (_) {}
    return true;
}

/**
 * Delete a field from a PocketBase collection and `cms_fields`.
 */
function deleteField(collectionName, fieldName, app) {
    const pb = app || $app;
    const col = pb.findCollectionByNameOrId(collectionName);
    if (!col) {
        throw createCmsError(CMS_ERROR_CODES.NOT_FOUND, `Collection "${collectionName}" not found`, 404);
    }
    const field = col.fields.getByName(fieldName);
    if (field) {
        col.fields.removeById(field.id);
        pb.save(col);
    }
    try {
        const safeCol = String(collectionName).replace(/'/g, "\\'");
        const safeFld = String(fieldName).replace(/'/g, "\\'");
        const recs = pb.findRecordsByFilter(CMS_COLLECTIONS.FIELDS, `collection = '${safeCol}' && field = '${safeFld}'`, '', 10, 0) || [];
        for (let i = 0; i < recs.length; i++) pb.delete(recs[i]);
    } catch (_) {}
    return true;
}

/**
 * Compute a simple diff between current schema snapshot and a target snapshot.
 */
function diffSchema(targetSnapshot, app) {
    const current = snapshotSchema(app);
    const currentColNames = {};
    for (let i = 0; i < current.collections.length; i++) {
        currentColNames[current.collections[i].collection] = true;
    }
    const targetCols = (targetSnapshot && targetSnapshot.collections) || [];
    const collectionsToCreate = targetCols.filter((c) => !currentColNames[c.collection]);
    return {
        hash: String(Date.now()),
        diff: {
            collections: collectionsToCreate.map((c) => ({ collection: c.collection, diff: [{ kind: 'N' }] })),
        },
    };
}

/**
 * Apply a schema snapshot (creating missing collections/fields).
 */
function applySchemaSnapshot(targetSnapshot, app) {
    const pb = app || $app;
    const current = snapshotSchema(pb);
    const existingCols = {};
    for (let i = 0; i < current.collections.length; i++) {
        existingCols[current.collections[i].collection] = true;
    }

    const targetCols = (targetSnapshot && targetSnapshot.collections) || [];
    const targetFields = (targetSnapshot && targetSnapshot.fields) || [];
    const applied = { collectionsCreated: [], fieldsCreated: [] };

    for (let i = 0; i < targetCols.length; i++) {
        const c = targetCols[i];
        if (!c || !c.collection || existingCols[c.collection] || c.collection.startsWith('_')) continue;
        const colFields = targetFields.filter((f) => f.collection === c.collection && f.field !== 'id');
        createCollection({ collection: c.collection, meta: c.meta || {}, fields: colFields }, pb);
        existingCols[c.collection] = true;
        applied.collectionsCreated.push(c.collection);
    }

    return applied;
}

module.exports = {
    listCollections,
    createCollection,
    updateCollection,
    deleteCollection,
    listFields,
    createField,
    deleteField,
    snapshotSchema,
    diffSchema,
    applySchemaSnapshot,
};
