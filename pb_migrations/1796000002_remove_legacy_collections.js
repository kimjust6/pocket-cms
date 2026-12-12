/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const legacyCollections = [
    "admin_settings",
    "blog_posts",
    "climbing_posts",
    "climbing_logs",
    "huggies",
    "zendesk_organizations",
    "zendesk_tickets",
    "zendeskuser_discorduser",
  ];

  // Clean up any CMS metadata records referencing legacy collections
  const cleanMetaRecords = (metaColName, fieldName, targetName) => {
    try {
      const records = app.findRecordsByFilter(
        metaColName,
        `${fieldName} = {:name}`,
        "",
        500,
        0,
        { name: targetName }
      );
      for (const rec of records) {
        app.delete(rec);
      }
    } catch (_) {}
  };

  for (const name of legacyCollections) {
    cleanMetaRecords("cms_fields", "collection", name);
    cleanMetaRecords("cms_relations", "many_collection", name);
    cleanMetaRecords("cms_relations", "one_collection", name);
    cleanMetaRecords("cms_collections", "collection", name);

    try {
      const col = app.findCollectionByNameOrId(name);
      if (col) {
        app.delete(col);
      }
    } catch (_) {}
  }
}, () => {
  // Legacy collections from pocket-blog are intentionally not recreated on rollback.
});
