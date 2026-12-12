/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const ensureCollection = (def) => {
    let existing = null;
    try {
      existing = app.findCollectionByNameOrId(def.name);
    } catch (_) {}
    if (existing) return existing;
    const col = new Collection(def);
    app.save(col);
    return app.findCollectionByNameOrId(def.name);
  };

  const autodateFields = () => ([
    { name: "created", type: "autodate", onCreate: true, onUpdate: false },
    { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
  ]);

  // 1. cms_roles
  const rolesCol = ensureCollection({
    name: "cms_roles",
    type: "base",
    fields: [
      { name: "name", type: "text", required: true },
      { name: "icon", type: "text" },
      { name: "description", type: "text" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  // Add self-referential parent field on cms_roles
  if (!rolesCol.fields.getByName("parent")) {
    rolesCol.fields.add(new RelationField({
      name: "parent",
      collectionId: rolesCol.id,
      maxSelect: 1,
    }));
    app.save(rolesCol);
  }

  // 2. cms_policies
  const policiesCol = ensureCollection({
    name: "cms_policies",
    type: "base",
    fields: [
      { name: "name", type: "text", required: true },
      { name: "icon", type: "text" },
      { name: "description", type: "text" },
      { name: "ip_access", type: "text" },
      { name: "enforce_tfa", type: "bool" },
      { name: "admin_access", type: "bool" },
      { name: "app_access", type: "bool" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  // 3. Extend users auth collection with Directus profile & RBAC fields
  let usersCol = null;
  try {
    usersCol = app.findCollectionByNameOrId("users");
  } catch (_) {}
  if (usersCol) {
    const userFields = [
      { name: "first_name", type: "text" },
      { name: "last_name", type: "text" },
      { name: "location", type: "text" },
      { name: "title", type: "text" },
      { name: "description", type: "text" },
      { name: "tags", type: "json" },
      { name: "language", type: "text" },
      { name: "appearance", type: "text" },
      { name: "theme_light", type: "text" },
      { name: "theme_dark", type: "text" },
      { name: "status", type: "text" },
      { name: "last_access", type: "date" },
      { name: "last_page", type: "text" },
    ];
    let changed = false;
    for (const f of userFields) {
      if (!usersCol.fields.getByName(f.name)) {
        usersCol.fields.add(new Field(f));
        changed = true;
      }
    }
    if (!usersCol.fields.getByName("role")) {
      usersCol.fields.add(new RelationField({
        name: "role",
        collectionId: rolesCol.id,
        maxSelect: 1,
      }));
      changed = true;
    }
    if (changed) {
      app.save(usersCol);
    }
  }

  const usersId = usersCol ? usersCol.id : "";

  // 4. cms_access (junction: role / user -> policy)
  ensureCollection({
    name: "cms_access",
    type: "base",
    fields: [
      { name: "role", type: "relation", collectionId: rolesCol.id, maxSelect: 1 },
      ...(usersId ? [{ name: "user", type: "relation", collectionId: usersId, maxSelect: 1 }] : [{ name: "user", type: "text" }]),
      { name: "policy", type: "relation", collectionId: policiesCol.id, maxSelect: 1, required: true },
      { name: "sort", type: "number" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  // 5. cms_permissions
  ensureCollection({
    name: "cms_permissions",
    type: "base",
    fields: [
      { name: "policy", type: "relation", collectionId: policiesCol.id, maxSelect: 1, required: true },
      { name: "collection", type: "text", required: true },
      { name: "action", type: "select", maxSelect: 1, values: ["create", "read", "update", "delete", "share"], required: true },
      { name: "permissions", type: "json" },
      { name: "validation", type: "json" },
      { name: "presets", type: "json" },
      { name: "fields", type: "json" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  // 6. cms_collections, cms_fields, cms_relations
  ensureCollection({
    name: "cms_collections",
    type: "base",
    fields: [
      { name: "collection", type: "text", required: true },
      { name: "icon", type: "text" },
      { name: "note", type: "text" },
      { name: "display_template", type: "text" },
      { name: "hidden", type: "bool" },
      { name: "singleton", type: "bool" },
      { name: "translations", type: "json" },
      { name: "archive_field", type: "text" },
      { name: "archive_app_filter", type: "bool" },
      { name: "archive_value", type: "text" },
      { name: "unarchive_value", type: "text" },
      { name: "sort_field", type: "text" },
      { name: "accountability", type: "text" },
      { name: "color", type: "text" },
      { name: "item_duplication_fields", type: "json" },
      { name: "sort", type: "number" },
      { name: "group", type: "text" },
      { name: "collapse", type: "text" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  ensureCollection({
    name: "cms_fields",
    type: "base",
    fields: [
      { name: "collection", type: "text", required: true },
      { name: "field", type: "text", required: true },
      { name: "special", type: "json" },
      { name: "interface", type: "text" },
      { name: "options", type: "json" },
      { name: "display", type: "text" },
      { name: "display_options", type: "json" },
      { name: "readonly", type: "bool" },
      { name: "hidden", type: "bool" },
      { name: "sort", type: "number" },
      { name: "width", type: "text" },
      { name: "translations", type: "json" },
      { name: "note", type: "text" },
      { name: "conditions", type: "json" },
      { name: "required", type: "bool" },
      { name: "group", type: "text" },
      { name: "validation", type: "json" },
      { name: "validation_message", type: "text" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  ensureCollection({
    name: "cms_relations",
    type: "base",
    fields: [
      { name: "many_collection", type: "text", required: true },
      { name: "many_field", type: "text", required: true },
      { name: "one_collection", type: "text" },
      { name: "one_field", type: "text" },
      { name: "one_collection_field", type: "text" },
      { name: "one_allowed_collections", type: "json" },
      { name: "junction_field", type: "text" },
      { name: "sort_field", type: "text" },
      { name: "one_deselect_action", type: "text" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  // 7. cms_folders & cms_files
  const foldersCol = ensureCollection({
    name: "cms_folders",
    type: "base",
    fields: [
      { name: "name", type: "text", required: true },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });
  if (!foldersCol.fields.getByName("parent")) {
    foldersCol.fields.add(new RelationField({
      name: "parent",
      collectionId: foldersCol.id,
      maxSelect: 1,
    }));
    app.save(foldersCol);
  }

  ensureCollection({
    name: "cms_files",
    type: "base",
    fields: [
      { name: "file", type: "file", maxSelect: 1, maxSize: 52428800, thumbs: ["100x100", "400x400", "800x0"] },
      { name: "storage", type: "text" },
      { name: "filename_disk", type: "text" },
      { name: "filename_download", type: "text", required: true },
      { name: "title", type: "text" },
      { name: "type", type: "text" },
      { name: "folder", type: "relation", collectionId: foldersCol.id, maxSelect: 1 },
      { name: "uploaded_by", type: "text" },
      { name: "filesize", type: "number" },
      { name: "width", type: "number" },
      { name: "height", type: "number" },
      { name: "duration", type: "number" },
      { name: "description", type: "text" },
      { name: "location", type: "text" },
      { name: "tags", type: "json" },
      { name: "metadata", type: "json" },
      { name: "focal_point_x", type: "number" },
      { name: "focal_point_y", type: "number" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  // 8. cms_activity, cms_revisions, cms_versions, cms_shares
  const activityCol = ensureCollection({
    name: "cms_activity",
    type: "base",
    fields: [
      { name: "action", type: "text", required: true },
      { name: "user", type: "text" },
      { name: "ip", type: "text" },
      { name: "user_agent", type: "text" },
      { name: "collection", type: "text", required: true },
      { name: "item", type: "text", required: true },
      { name: "origin", type: "text" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  const versionsCol = ensureCollection({
    name: "cms_versions",
    type: "base",
    fields: [
      { name: "key", type: "text", required: true },
      { name: "name", type: "text" },
      { name: "collection", type: "text", required: true },
      { name: "item", type: "text", required: true },
      { name: "hash", type: "text" },
      { name: "user_created", type: "text" },
      { name: "user_updated", type: "text" },
      { name: "delta", type: "json" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  ensureCollection({
    name: "cms_revisions",
    type: "base",
    fields: [
      { name: "activity", type: "relation", collectionId: activityCol.id, maxSelect: 1 },
      { name: "collection", type: "text", required: true },
      { name: "item", type: "text", required: true },
      { name: "data", type: "json" },
      { name: "delta", type: "json" },
      { name: "version", type: "relation", collectionId: versionsCol.id, maxSelect: 1 },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  ensureCollection({
    name: "cms_shares",
    type: "base",
    fields: [
      { name: "name", type: "text" },
      { name: "collection", type: "text", required: true },
      { name: "item", type: "text", required: true },
      { name: "role", type: "relation", collectionId: rolesCol.id, maxSelect: 1 },
      { name: "user_created", type: "text" },
      { name: "date_start", type: "date" },
      { name: "date_end", type: "date" },
      { name: "times_used", type: "number" },
      { name: "max_uses", type: "number" },
      { name: "password", type: "text" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  // 9. cms_settings, cms_presets, cms_dashboards, cms_panels
  ensureCollection({
    name: "cms_settings",
    type: "base",
    fields: [
      { name: "project_name", type: "text" },
      { name: "project_url", type: "text" },
      { name: "project_color", type: "text" },
      { name: "project_logo", type: "text" },
      { name: "public_note", type: "text" },
      { name: "auth_login_attempts", type: "number" },
      { name: "auth_password_policy", type: "text" },
      { name: "custom_css", type: "text" },
      { name: "default_language", type: "text" },
      { name: "default_appearance", type: "text" },
      { name: "default_theme_light", type: "text" },
      { name: "default_theme_dark", type: "text" },
      { name: "module_bar", type: "json" },
      { name: "project_descriptor", type: "text" },
      { name: "storage_asset_presets", type: "json" },
      ...autodateFields(),
    ],
    listRule: "",
    viewRule: "",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  ensureCollection({
    name: "cms_presets",
    type: "base",
    fields: [
      { name: "bookmark", type: "text" },
      { name: "user", type: "text" },
      { name: "role", type: "relation", collectionId: rolesCol.id, maxSelect: 1 },
      { name: "collection", type: "text" },
      { name: "search", type: "text" },
      { name: "layout", type: "text" },
      { name: "layout_query", type: "json" },
      { name: "layout_options", type: "json" },
      { name: "refresh_interval", type: "number" },
      { name: "filter", type: "json" },
      { name: "icon", type: "text" },
      { name: "color", type: "text" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  const dashboardsCol = ensureCollection({
    name: "cms_dashboards",
    type: "base",
    fields: [
      { name: "name", type: "text", required: true },
      { name: "icon", type: "text" },
      { name: "note", type: "text" },
      { name: "color", type: "text" },
      { name: "user_created", type: "text" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  ensureCollection({
    name: "cms_panels",
    type: "base",
    fields: [
      { name: "dashboard", type: "relation", collectionId: dashboardsCol.id, maxSelect: 1, required: true },
      { name: "name", type: "text" },
      { name: "icon", type: "text" },
      { name: "color", type: "text" },
      { name: "show_header", type: "bool" },
      { name: "note", type: "text" },
      { name: "type", type: "text", required: true },
      { name: "position_x", type: "number" },
      { name: "position_y", type: "number" },
      { name: "width", type: "number" },
      { name: "height", type: "number" },
      { name: "options", type: "json" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  // 10. cms_flows & cms_operations
  const flowsCol = ensureCollection({
    name: "cms_flows",
    type: "base",
    fields: [
      { name: "name", type: "text", required: true },
      { name: "icon", type: "text" },
      { name: "color", type: "text" },
      { name: "description", type: "text" },
      { name: "status", type: "select", maxSelect: 1, values: ["active", "inactive"], required: true },
      { name: "trigger", type: "text" },
      { name: "accountability", type: "text" },
      { name: "options", type: "json" },
      { name: "operation", type: "text" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  ensureCollection({
    name: "cms_operations",
    type: "base",
    fields: [
      { name: "name", type: "text" },
      { name: "key", type: "text", required: true },
      { name: "type", type: "text", required: true },
      { name: "position_x", type: "number" },
      { name: "position_y", type: "number" },
      { name: "options", type: "json" },
      { name: "resolve", type: "text" },
      { name: "reject", type: "text" },
      { name: "flow", type: "relation", collectionId: flowsCol.id, maxSelect: 1, required: true },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  // 11. cms_notifications, cms_comments, cms_translations
  ensureCollection({
    name: "cms_notifications",
    type: "base",
    fields: [
      { name: "status", type: "select", maxSelect: 1, values: ["inbox", "archived"] },
      { name: "recipient", type: "text", required: true },
      { name: "sender", type: "text" },
      { name: "subject", type: "text", required: true },
      { name: "message", type: "text" },
      { name: "collection", type: "text" },
      { name: "item", type: "text" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  ensureCollection({
    name: "cms_comments",
    type: "base",
    fields: [
      { name: "collection", type: "text", required: true },
      { name: "item", type: "text", required: true },
      { name: "comment", type: "text", required: true },
      { name: "user_created", type: "text" },
      { name: "user_updated", type: "text" },
      ...autodateFields(),
    ],
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  ensureCollection({
    name: "cms_translations",
    type: "base",
    fields: [
      { name: "key", type: "text", required: true },
      { name: "language", type: "text", required: true },
      { name: "value", type: "text", required: true },
      ...autodateFields(),
    ],
    listRule: "",
    viewRule: "",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });

  // 12. Seed default cms_settings, Administrator role & policy if empty
  const settingsCol = app.findCollectionByNameOrId("cms_settings");
  if (settingsCol && app.findAllRecords("cms_settings").length === 0) {
    const s = new Record(settingsCol);
    s.set("project_name", "PocketCMS");
    s.set("project_color", "#6644FF");
    s.set("default_language", "en-US");
    s.set("default_appearance", "auto");
    s.set("auth_login_attempts", 25);
    app.save(s);
  }

  if (app.findAllRecords("cms_roles").length === 0) {
    const adminRole = new Record(rolesCol);
    adminRole.set("name", "Administrator");
    adminRole.set("icon", "verified_user");
    adminRole.set("description", "Full administrative access");
    app.save(adminRole);

    const adminPolicy = new Record(policiesCol);
    adminPolicy.set("name", "Administrator Policy");
    adminPolicy.set("icon", "verified_user");
    adminPolicy.set("admin_access", true);
    adminPolicy.set("app_access", true);
    app.save(adminPolicy);

    const accessCol = app.findCollectionByNameOrId("cms_access");
    const accessRec = new Record(accessCol);
    accessRec.set("role", adminRole.id);
    accessRec.set("policy", adminPolicy.id);
    accessRec.set("sort", 1);
    app.save(accessRec);
  }
}, (app) => {
  const names = [
    "cms_translations",
    "cms_comments",
    "cms_notifications",
    "cms_operations",
    "cms_flows",
    "cms_panels",
    "cms_dashboards",
    "cms_presets",
    "cms_settings",
    "cms_shares",
    "cms_revisions",
    "cms_versions",
    "cms_activity",
    "cms_files",
    "cms_folders",
    "cms_relations",
    "cms_fields",
    "cms_collections",
    "cms_permissions",
    "cms_access",
    "cms_policies",
    "cms_roles",
  ];
  for (const name of names) {
    try {
      const col = app.findCollectionByNameOrId(name);
      if (col) {
        app.delete(col);
      }
    } catch (_) {}
  }
});
