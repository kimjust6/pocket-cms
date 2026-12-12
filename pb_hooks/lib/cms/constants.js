/**
 * Directus-compatible constants and system collection names for pocket-cms.
 * Goja-safe CommonJS module.
 */

const CMS_COLLECTIONS = {
    COLLECTIONS: 'cms_collections',
    FIELDS: 'cms_fields',
    RELATIONS: 'cms_relations',
    ROLES: 'cms_roles',
    POLICIES: 'cms_policies',
    ACCESS: 'cms_access',
    PERMISSIONS: 'cms_permissions',
    FOLDERS: 'cms_folders',
    FILES: 'cms_files',
    ACTIVITY: 'cms_activity',
    REVISIONS: 'cms_revisions',
    VERSIONS: 'cms_versions',
    SHARES: 'cms_shares',
    SETTINGS: 'cms_settings',
    PRESETS: 'cms_presets',
    DASHBOARDS: 'cms_dashboards',
    PANELS: 'cms_panels',
    FLOWS: 'cms_flows',
    OPERATIONS: 'cms_operations',
    NOTIFICATIONS: 'cms_notifications',
    COMMENTS: 'cms_comments',
    TRANSLATIONS: 'cms_translations',
    USERS: 'users',
};

const CMS_ACTIONS = ['create', 'read', 'update', 'delete', 'share'];

const CMS_ERROR_CODES = {
    INVALID_PAYLOAD: 'INVALID_PAYLOAD',
    INVALID_QUERY: 'INVALID_QUERY',
    INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
    TOKEN_EXPIRED: 'TOKEN_EXPIRED',
    INVALID_TOKEN: 'INVALID_TOKEN',
    INVALID_OTP: 'INVALID_OTP',
    FORBIDDEN: 'FORBIDDEN',
    RECORD_NOT_UNIQUE: 'RECORD_NOT_UNIQUE',
    ROUTE_NOT_FOUND: 'ROUTE_NOT_FOUND',
    NOT_FOUND: 'NOT_FOUND',
    FAILED_VALIDATION: 'FAILED_VALIDATION',
    UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
    REQUESTS_EXCEEDED: 'REQUESTS_EXCEEDED',
    INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
    SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
};

const DIRECTUS_TO_PB_FIELD_TYPE = {
    string: 'text',
    text: 'text',
    'rich-text': 'editor',
    integer: 'number',
    bigInteger: 'number',
    float: 'number',
    decimal: 'number',
    boolean: 'bool',
    date: 'date',
    dateTime: 'date',
    timestamp: 'date',
    time: 'text',
    json: 'json',
    csv: 'json',
    uuid: 'text',
    hash: 'text',
    email: 'email',
    url: 'url',
    file: 'file',
    files: 'file',
    m2o: 'relation',
    o2m: 'relation',
    m2m: 'relation',
};

module.exports = {
    CMS_COLLECTIONS,
    CMS_ACTIONS,
    CMS_ERROR_CODES,
    DIRECTUS_TO_PB_FIELD_TYPE,
};
