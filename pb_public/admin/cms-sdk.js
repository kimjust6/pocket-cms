(function (global) {
    'use strict';

    const STORAGE_KEY = 'pocket_cms_auth';

    function loadAuth() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : { token: '', user: null };
        } catch (_) {
            return { token: '', user: null };
        }
    }

    function saveAuth(auth) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(auth || { token: '', user: null }));
        } catch (_) { }
    }

    function createCmsClient(baseUrl) {
        const base = (baseUrl || '').replace(/\/+$/, '');
        let auth = loadAuth();

        async function request(path, options) {
            const opts = Object.assign({ method: 'GET', headers: {} }, options || {});
            const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers);
            if (auth.token) {
                headers.Authorization = `Bearer ${auth.token}`;
            }

            const res = await fetch(`${base}${path}`, Object.assign({}, opts, { headers }));
            if (res.status === 204) return null;
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                const msg =
                    (json.errors && json.errors[0] && json.errors[0].message) ||
                    json.message ||
                    `HTTP ${res.status}`;
                throw new Error(msg);
            }
            return json;
        }

        return {
            getAuth: () => auth,
            isAuthenticated: () => Boolean(auth && auth.token),

            async login(identity, password, asSuperuser, otp) {
                if (!asSuperuser && otp !== undefined) {
                    const res = await request('/api/cms/auth/login', {
                        method: 'POST',
                        body: JSON.stringify({ email: identity, password, otp }),
                    });
                    auth = { token: res.data.access_token, user: res.data.user };
                    saveAuth(auth);
                    return auth;
                }
                const endpoint = asSuperuser
                    ? '/api/collections/_superusers/auth-with-password'
                    : '/api/collections/users/auth-with-password';
                const res = await request(endpoint, {
                    method: 'POST',
                    body: JSON.stringify({ identity, password }),
                });
                auth = { token: res.token, user: res.record };
                saveAuth(auth);
                return auth;
            },

            async requestPasswordReset(email, resetUrl) {
                return (await request('/api/cms/auth/password/request', {
                    method: 'POST',
                    body: JSON.stringify({ email, reset_url: resetUrl }),
                })).data;
            },

            async resetPassword(token, password) {
                return (await request('/api/cms/auth/password/reset', {
                    method: 'POST',
                    body: JSON.stringify({ token, password }),
                })).data;
            },

            async acceptInvite(token, password, extra) {
                return (await request('/api/cms/users/invite/accept', {
                    method: 'POST',
                    body: JSON.stringify(Object.assign({ token, password }, extra || {})),
                })).data;
            },

            async register(email, password, extra) {
                const res = (await request('/api/cms/users/register', {
                    method: 'POST',
                    body: JSON.stringify(Object.assign({ email, password }, extra || {})),
                })).data;
                if (res && res.access_token) {
                    auth = { token: res.access_token, user: res.user };
                    saveAuth(auth);
                }
                return res;
            },

            async inviteUser(email, role) {
                return (await request('/api/cms/users/invite', {
                    method: 'POST',
                    body: JSON.stringify({ email, role }),
                })).data;
            },

            async tfaGenerate(password) {
                return (await request('/api/cms/users/me/tfa/generate', {
                    method: 'POST',
                    body: JSON.stringify({ password }),
                })).data;
            },

            async tfaEnable(secret, otp) {
                return (await request('/api/cms/users/me/tfa/enable', {
                    method: 'POST',
                    body: JSON.stringify({ secret, otp }),
                })).data;
            },

            async tfaDisable(otp) {
                return (await request('/api/cms/users/me/tfa/disable', {
                    method: 'POST',
                    body: JSON.stringify({ otp }),
                })).data;
            },

            async trackPage(lastPage) {
                return (await request('/api/cms/users/me/track/page', {
                    method: 'PATCH',
                    body: JSON.stringify({ last_page: lastPage }),
                })).data;
            },

            logout() {
                auth = { token: '', user: null };
                saveAuth(auth);
            },

            async me() {
                return (await request('/api/cms/users/me')).data;
            },

            async updateMe(payload) {
                return (await request('/api/cms/users/me', {
                    method: 'PATCH',
                    body: JSON.stringify(payload),
                })).data;
            },

            async serverInfo() {
                return (await request('/api/cms/server/info')).data;
            },

            async readCollections() {
                return (await request('/api/cms/collections')).data || [];
            },

            async createCollection(payload) {
                return (await request('/api/cms/collections', {
                    method: 'POST',
                    body: JSON.stringify(payload),
                })).data;
            },

            async updateCollection(collection, payload) {
                return (await request(`/api/cms/collections/${encodeURIComponent(collection)}`, {
                    method: 'PATCH',
                    body: JSON.stringify(payload),
                })).data;
            },

            async snapshotSchema() {
                return (await request('/api/cms/schema/snapshot')).data;
            },

            async clearCache() {
                return (await request('/api/cms/utils/cache/clear', {
                    method: 'POST',
                })).data;
            },

            async readFields(collection) {
                return (await request(`/api/cms/fields/${encodeURIComponent(collection)}`)).data || [];
            },

            async createField(collection, payload) {
                return (await request(`/api/cms/fields/${encodeURIComponent(collection)}`, {
                    method: 'POST',
                    body: JSON.stringify(payload),
                })).data;
            },

            async deleteField(collection, field) {
                return await request(`/api/cms/fields/${encodeURIComponent(collection)}/${encodeURIComponent(field)}`, {
                    method: 'DELETE',
                });
            },

            async readItems(collection, query) {
                const params = new URLSearchParams();
                if (query) {
                    if (query.limit) params.set('limit', String(query.limit));
                    if (query.page) params.set('page', String(query.page));
                    if (query.sort) params.set('sort', String(query.sort));
                    if (query.search) params.set('search', String(query.search));
                    if (query.fields) params.set('fields', Array.isArray(query.fields) ? query.fields.join(',') : String(query.fields));
                    if (query.meta) params.set('meta', Array.isArray(query.meta) ? query.meta.join(',') : String(query.meta));
                    if (query.filter) params.set('filter', JSON.stringify(query.filter));
                }
                const qs = params.toString();
                return await request(`/api/cms/items/${encodeURIComponent(collection)}${qs ? '?' + qs : ''}`);
            },

            async createItem(collection, payload) {
                return (await request(`/api/cms/items/${encodeURIComponent(collection)}`, {
                    method: 'POST',
                    body: JSON.stringify(payload),
                })).data;
            },

            async updateItem(collection, id, payload) {
                return (await request(`/api/cms/items/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`, {
                    method: 'PATCH',
                    body: JSON.stringify(payload),
                })).data;
            },

            async updateItems(collection, keys, data) {
                return (await request(`/api/cms/items/${encodeURIComponent(collection)}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ keys, data }),
                })).data;
            },

            async deleteItem(collection, id) {
                return await request(`/api/cms/items/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`, {
                    method: 'DELETE',
                });
            },

            async deleteItems(collection, keys) {
                return await request(`/api/cms/items/${encodeURIComponent(collection)}`, {
                    method: 'DELETE',
                    body: JSON.stringify({ keys }),
                });
            },

            async sortItems(collection, item, to) {
                return (await request(`/api/cms/utils/sort/${encodeURIComponent(collection)}`, {
                    method: 'POST',
                    body: JSON.stringify({ item, to }),
                })).data;
            },

            async revertRevision(revisionId) {
                return (await request(`/api/cms/utils/revert/${encodeURIComponent(revisionId)}`, {
                    method: 'POST',
                })).data;
            },

            async importFileFromUrl(url, data) {
                return (await request('/api/cms/files/import', {
                    method: 'POST',
                    body: JSON.stringify({ url, data }),
                })).data;
            },

            async saveVersion(versionId, delta) {
                return (await request(`/api/cms/versions/${encodeURIComponent(versionId)}/save`, {
                    method: 'POST',
                    body: JSON.stringify(delta),
                })).data;
            },

            async compareVersion(versionId) {
                return (await request(`/api/cms/versions/${encodeURIComponent(versionId)}/compare`)).data;
            },

            async promoteVersion(versionId) {
                return (await request(`/api/cms/versions/${encodeURIComponent(versionId)}/promote`, {
                    method: 'POST',
                })).data;
            },

            async readSettings() {
                return (await request('/api/cms/settings')).data || {};
            },

            async updateSettings(payload) {
                return (await request('/api/cms/settings', {
                    method: 'PATCH',
                    body: JSON.stringify(payload),
                })).data;
            },

            async triggerFlow(flowId, payload) {
                return (await request(`/api/cms/flows/trigger/${encodeURIComponent(flowId)}`, {
                    method: 'POST',
                    body: JSON.stringify(payload || {}),
                })).data;
            },

            async deleteCollection(collection) {
                return await request(`/api/cms/collections/${encodeURIComponent(collection)}`, {
                    method: 'DELETE',
                });
            },

            async importItems(collection, payload) {
                return (await request(`/api/cms/utils/import/${encodeURIComponent(collection)}`, {
                    method: 'POST',
                    body: JSON.stringify(payload),
                })).data;
            },

            getExportUrl(collection) {
                return `${base}/api/cms/utils/export/${encodeURIComponent(collection)}`;
            },

            async exportItems(collection) {
                return await request(`/api/cms/utils/export/${encodeURIComponent(collection)}`);
            },

            getAssetUrl(fileId, width, height) {
                const params = new URLSearchParams();
                if (width) params.set('width', String(width));
                if (height) params.set('height', String(height));
                const qs = params.toString();
                return `${base}/api/cms/assets/${encodeURIComponent(fileId)}${qs ? '?' + qs : ''}`;
            },

            async uploadFile(file, meta) {
                const form = new FormData();
                form.append('file', file);
                form.append('filename_download', file.name);
                form.append('title', (meta && meta.title) || file.name);
                form.append('type', file.type || 'application/octet-stream');
                form.append('filesize', String(file.size || 0));
                if (meta && meta.folder) form.append('folder', meta.folder);

                const headers = {};
                if (auth.token) headers.Authorization = `Bearer ${auth.token}`;
                const res = await fetch(`${base}/api/collections/cms_files/records`, {
                    method: 'POST',
                    headers,
                    body: form,
                });
                const json = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(json.message || `Upload failed (${res.status})`);
                return json;
            },

            async readAggregate(collection, aggregate, groupBy) {
                const params = new URLSearchParams();
                if (aggregate) params.set('aggregate', JSON.stringify(aggregate));
                if (groupBy && groupBy.length) params.set('groupBy', groupBy.join(','));
                return (await request(`/api/cms/items/${encodeURIComponent(collection)}?${params.toString()}`)).data || [];
            },

            /**
             * Subscribe to PocketBase SSE realtime updates for a collection.
             * Returns an unsubscribe function.
             */
            subscribe(collection, onEvent) {
                if (typeof EventSource === 'undefined') return () => { };
                const es = new EventSource(`${base}/api/realtime`);
                let clientId = '';

                es.addEventListener('PB_CONNECT', async (evt) => {
                    try {
                        const data = JSON.parse(evt.data);
                        clientId = data.clientId || '';
                        if (clientId) {
                            await request('/api/realtime', {
                                method: 'POST',
                                body: JSON.stringify({ clientId, subscriptions: [collection] }),
                            });
                        }
                    } catch (_) { }
                });

                es.addEventListener(collection, (evt) => {
                    try {
                        onEvent(JSON.parse(evt.data));
                    } catch (_) { }
                });

                return () => es.close();
            },
        };
    }

    global.PocketCmsSdk = { createCmsClient };
})(window);
