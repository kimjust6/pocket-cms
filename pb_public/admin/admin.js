(function () {
    'use strict';

    if (typeof Vue === 'undefined' || !window.PocketCmsSdk) return;

    const { createApp, ref, computed, onMounted, onBeforeUnmount } = Vue;
    const sdk = window.PocketCmsSdk.createCmsClient('');

    const SYSTEM_SKIP_FIELDS = { id: true, created: true, updated: true };

    const AdminApp = {
        setup() {
            const authenticated = ref(sdk.isAuthenticated());
            const activeModule = ref('content');
            const activeLayout = ref('tabular');
            const settingsTab = ref('data-model');
            const loading = ref(false);
            const errorMsg = ref('');

            // Login form
            const loginEmail = ref('');
            const loginPassword = ref('');
            const loginAsSuperuser = ref(true);

            // Data
            const initialEl = document.getElementById('cms-initial-data');
            const initialJson = initialEl ? JSON.parse(initialEl.textContent || '{}') : {};
            const collections = ref([]);
            const activeCollection = ref('');
            const fields = ref([]);
            const items = ref([]);
            const settings = ref(initialJson.settings || {});
            const searchQuery = ref('');

            // Modals
            const showItemModal = ref(false);
            const rawJsonMode = ref(false);
            const editingItem = ref(null);
            const itemForm = ref({});
            const itemJsonText = ref('{}');

            const showImportModal = ref(false);
            const importText = ref('');

            const newCollectionName = ref('');
            const newFieldName = ref('');
            const newFieldType = ref('string');
            const insightMetrics = ref([]);

            let unsubscribeRealtime = null;

            const userCollections = computed(() =>
                collections.value.filter((c) => !c.collection.startsWith('cms_') && !c.meta?.hidden)
            );
            const systemCollections = computed(() =>
                collections.value.filter((c) => c.collection.startsWith('cms_'))
            );
            const editableFields = computed(() =>
                fields.value.filter((f) => !SYSTEM_SKIP_FIELDS[f.field] && !f.meta?.readonly)
            );
            const filteredItems = computed(() => {
                const q = searchQuery.value.trim().toLowerCase();
                if (!q) return items.value;
                return items.value.filter((item) => JSON.stringify(item).toLowerCase().includes(q));
            });

            function stopRealtime() {
                if (typeof unsubscribeRealtime === 'function') {
                    unsubscribeRealtime();
                    unsubscribeRealtime = null;
                }
            }

            async function bootstrap() {
                if (!authenticated.value) return;
                loading.value = true;
                errorMsg.value = '';
                try {
                    const [cols, cfg] = await Promise.all([sdk.readCollections(), sdk.readSettings()]);
                    collections.value = cols;
                    settings.value = cfg;
                    if (!activeCollection.value && cols.length > 0) {
                        const firstUser = cols.find((c) => !c.collection.startsWith('cms_'));
                        activeCollection.value = (firstUser || cols[0]).collection;
                    }
                    if (activeCollection.value) {
                        await loadCollectionData(activeCollection.value);
                    }
                } catch (err) {
                    errorMsg.value = err.message || String(err);
                    if (/401|Authentication/i.test(errorMsg.value)) {
                        sdk.logout();
                        authenticated.value = false;
                    }
                } finally {
                    loading.value = false;
                }
            }

            async function loadCollectionData(colName) {
                activeCollection.value = colName;
                loading.value = true;
                errorMsg.value = '';
                stopRealtime();
                try {
                    const [flds, res] = await Promise.all([
                        sdk.readFields(colName),
                        sdk.readItems(colName, { limit: 100 }),
                    ]);
                    fields.value = flds;
                    items.value = res.data || [];
                    unsubscribeRealtime = sdk.subscribe(colName, () => {
                        sdk.readItems(colName, { limit: 100 }).then((r) => {
                            if (activeCollection.value === colName) items.value = r.data || [];
                        }).catch(() => {});
                    });
                } catch (err) {
                    errorMsg.value = err.message || String(err);
                    items.value = [];
                } finally {
                    loading.value = false;
                }
            }

            async function handleLogin() {
                errorMsg.value = '';
                loading.value = true;
                try {
                    await sdk.login(loginEmail.value, loginPassword.value, loginAsSuperuser.value);
                    authenticated.value = true;
                    await bootstrap();
                } catch (err) {
                    errorMsg.value = err.message || 'Login failed';
                } finally {
                    loading.value = false;
                }
            }

            function handleLogout() {
                stopRealtime();
                sdk.logout();
                authenticated.value = false;
            }

            function switchModule(mod) {
                activeModule.value = mod;
                if (mod === 'files') {
                    activeLayout.value = 'cards';
                    loadCollectionData('cms_files');
                } else if (mod === 'users') loadCollectionData('users');
                else if (mod === 'activity') loadCollectionData('cms_activity');
                else if (mod === 'flows') loadCollectionData('cms_flows');
                else if (mod === 'insights') loadInsights();
            }

            async function loadInsights() {
                await loadCollectionData('cms_panels');
                const cols = userCollections.value.slice(0, 4);
                const metrics = [];
                for (const c of cols) {
                    try {
                        const rows = await sdk.readAggregate(c.collection, { count: '*' });
                        metrics.push({ label: c.collection, value: rows[0] ? rows[0].count : 0 });
                    } catch (_) {}
                }
                insightMetrics.value = metrics;
            }

            async function handleFileUpload(evt) {
                const file = evt.target && evt.target.files && evt.target.files[0];
                if (!file) return;
                errorMsg.value = '';
                loading.value = true;
                try {
                    await sdk.uploadFile(file);
                    await loadCollectionData('cms_files');
                } catch (err) {
                    errorMsg.value = err.message || 'Upload failed';
                } finally {
                    loading.value = false;
                    evt.target.value = '';
                }
            }

            function openCreateItem() {
                editingItem.value = null;
                rawJsonMode.value = editableFields.value.length === 0;
                const blank = {};
                for (const f of editableFields.value) {
                    blank[f.field] = f.type === 'bool' ? false : '';
                }
                itemForm.value = blank;
                itemJsonText.value = JSON.stringify(blank, null, 2);
                showItemModal.value = true;
            }

            function openEditItem(item) {
                editingItem.value = item;
                rawJsonMode.value = editableFields.value.length === 0;
                const copy = Object.assign({}, item);
                delete copy.id;
                delete copy.created;
                delete copy.updated;
                itemForm.value = copy;
                itemJsonText.value = JSON.stringify(copy, null, 2);
                showItemModal.value = true;
            }

            function toggleRawJsonMode() {
                if (!rawJsonMode.value) {
                    itemJsonText.value = JSON.stringify(itemForm.value, null, 2);
                    rawJsonMode.value = true;
                } else {
                    try {
                        itemForm.value = JSON.parse(itemJsonText.value);
                        rawJsonMode.value = false;
                    } catch (err) {
                        errorMsg.value = 'Invalid JSON: ' + err.message;
                    }
                }
            }

            async function saveItem() {
                errorMsg.value = '';
                try {
                    const payload = rawJsonMode.value ? JSON.parse(itemJsonText.value) : Object.assign({}, itemForm.value);
                    for (const f of editableFields.value) {
                        if ((f.type === 'json') && typeof payload[f.field] === 'string' && payload[f.field].trim()) {
                            try { payload[f.field] = JSON.parse(payload[f.field]); } catch (_) {}
                        }
                    }
                    if (editingItem.value) {
                        await sdk.updateItem(activeCollection.value, editingItem.value.id, payload);
                    } else {
                        await sdk.createItem(activeCollection.value, payload);
                    }
                    showItemModal.value = false;
                    await loadCollectionData(activeCollection.value);
                } catch (err) {
                    errorMsg.value = err.message || 'Failed to save item';
                }
            }

            async function removeItem(id) {
                if (!confirm('Delete this item?')) return;
                try {
                    await sdk.deleteItem(activeCollection.value, id);
                    await loadCollectionData(activeCollection.value);
                } catch (err) {
                    errorMsg.value = err.message || 'Failed to delete item';
                }
            }

            async function runImport() {
                errorMsg.value = '';
                try {
                    const trimmed = importText.value.trim();
                    const payload = trimmed.startsWith('[') ? JSON.parse(trimmed) : { csv: trimmed };
                    await sdk.importItems(activeCollection.value, payload);
                    showImportModal.value = false;
                    importText.value = '';
                    await loadCollectionData(activeCollection.value);
                } catch (err) {
                    errorMsg.value = err.message || 'Import failed';
                }
            }

            async function createNewCollection() {
                if (!newCollectionName.value.trim()) return;
                try {
                    await sdk.createCollection({ collection: newCollectionName.value.trim(), fields: [] });
                    newCollectionName.value = '';
                    await bootstrap();
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function deleteActiveCollection() {
                if (!activeCollection.value) return;
                if (!confirm(`Delete collection "${activeCollection.value}" and all its data?`)) return;
                try {
                    await sdk.deleteCollection(activeCollection.value);
                    activeCollection.value = '';
                    await bootstrap();
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function addNewField() {
                if (!activeCollection.value || !newFieldName.value.trim()) return;
                try {
                    await sdk.createField(activeCollection.value, {
                        field: newFieldName.value.trim(),
                        type: newFieldType.value,
                    });
                    newFieldName.value = '';
                    await loadCollectionData(activeCollection.value);
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function saveProjectSettings() {
                try {
                    settings.value = await sdk.updateSettings({
                        project_name: settings.value.project_name,
                        project_color: settings.value.project_color,
                        default_language: settings.value.default_language,
                    });
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function runFlowNow(flowId) {
                try {
                    await sdk.triggerFlow(flowId, { manual: true });
                    alert('Flow triggered successfully');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            onMounted(bootstrap);
            onBeforeUnmount(stopRealtime);

            return {
                authenticated,
                activeModule,
                activeLayout,
                settingsTab,
                loading,
                errorMsg,
                loginEmail,
                loginPassword,
                loginAsSuperuser,
                collections,
                userCollections,
                systemCollections,
                activeCollection,
                fields,
                editableFields,
                items,
                filteredItems,
                searchQuery,
                settings,
                showItemModal,
                rawJsonMode,
                editingItem,
                itemForm,
                itemJsonText,
                showImportModal,
                importText,
                newCollectionName,
                newFieldName,
                newFieldType,
                insightMetrics,
                handleLogin,
                handleLogout,
                switchModule,
                handleFileUpload,
                loadCollectionData,
                openCreateItem,
                openEditItem,
                toggleRawJsonMode,
                saveItem,
                removeItem,
                runImport,
                createNewCollection,
                deleteActiveCollection,
                addNewField,
                saveProjectSettings,
                runFlowNow,
                sdk,
            };
        },
        template: `
        <div class="min-h-screen bg-base-200 text-base-content">
            <!-- Login Screen -->
            <div v-if="!authenticated" class="flex min-h-screen items-center justify-center p-4">
                <div class="card w-full max-w-md bg-base-100 shadow-xl">
                    <form class="card-body" @submit.prevent="handleLogin">
                        <h1 class="card-title text-2xl font-bold">{{ settings.project_name || 'PocketCMS' }} Admin</h1>
                        <p class="text-sm opacity-70">Sign in with your PocketBase account</p>
                        <div v-if="errorMsg" class="alert alert-error text-sm">{{ errorMsg }}</div>
                        <label class="form-control w-full">
                            <span class="label-text mb-1">Email</span>
                            <input v-model="loginEmail" type="email" required class="input input-bordered w-full" placeholder="admin@example.com" />
                        </label>
                        <label class="form-control w-full">
                            <span class="label-text mb-1">Password</span>
                            <input v-model="loginPassword" type="password" required class="input input-bordered w-full" />
                        </label>
                        <label class="label cursor-pointer justify-start gap-3">
                            <input v-model="loginAsSuperuser" type="checkbox" class="checkbox checkbox-sm" />
                            <span class="label-text">Sign in as PocketBase Superuser</span>
                        </label>
                        <button type="submit" class="btn btn-primary mt-2" :disabled="loading">
                            {{ loading ? 'Signing in...' : 'Sign In' }}
                        </button>
                    </form>
                </div>
            </div>

            <!-- Admin Panel Shell -->
            <div v-else class="flex min-h-screen">
                <!-- Module Bar -->
                <aside class="flex w-16 flex-col items-center justify-between bg-base-300 py-4">
                    <div class="flex flex-col gap-2">
                        <button v-for="m in ['content', 'files', 'users', 'activity', 'insights', 'flows', 'settings']" :key="m"
                            @click="switchModule(m)"
                            :class="['btn btn-sm btn-square capitalize', activeModule === m ? 'btn-primary' : 'btn-ghost']"
                            :title="m">
                            {{ m[0].toUpperCase() }}
                        </button>
                    </div>
                    <button @click="handleLogout" class="btn btn-ghost btn-sm text-xs" title="Logout">Exit</button>
                </aside>

                <!-- Collection Sidebar -->
                <aside v-if="activeModule === 'content' || activeModule === 'settings'" class="w-60 border-r border-base-300 bg-base-100 p-4">
                    <h2 class="mb-3 text-xs font-bold uppercase opacity-60">Collections</h2>
                    <ul class="menu menu-sm p-0">
                        <li v-for="c in userCollections" :key="c.collection">
                            <a :class="{ active: activeCollection === c.collection }" @click="loadCollectionData(c.collection)">
                                {{ c.collection }}
                            </a>
                        </li>
                    </ul>
                    <h2 class="mb-2 mt-6 text-xs font-bold uppercase opacity-60">System</h2>
                    <ul class="menu menu-sm p-0">
                        <li v-for="c in systemCollections" :key="c.collection">
                            <a :class="{ active: activeCollection === c.collection }" @click="loadCollectionData(c.collection)">
                                {{ c.collection }}
                            </a>
                        </li>
                    </ul>
                </aside>

                <!-- Main Workspace -->
                <main class="flex-1 p-6">
                    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h1 class="text-2xl font-bold capitalize">{{ activeModule }} <span v-if="activeCollection" class="text-base font-normal opacity-60">/ {{ activeCollection }}</span></h1>
                        </div>
                        <div class="flex flex-wrap items-center gap-2">
                            <input v-if="activeModule !== 'settings'" v-model="searchQuery" class="input input-bordered input-sm w-48" placeholder="Filter items..." />
                            <div v-if="activeModule !== 'settings' && activeModule !== 'insights'" class="join">
                                <button @click="activeLayout = 'tabular'" :class="['btn btn-sm join-item', activeLayout === 'tabular' ? 'btn-active' : 'btn-outline']">Table</button>
                                <button @click="activeLayout = 'cards'" :class="['btn btn-sm join-item', activeLayout === 'cards' ? 'btn-active' : 'btn-outline']">Cards</button>
                            </div>
                            <label v-if="activeModule === 'files'" class="btn btn-secondary btn-sm cursor-pointer">
                                Upload File
                                <input type="file" class="hidden" @change="handleFileUpload" />
                            </label>
                            <button v-if="activeCollection && activeModule !== 'settings'" @click="showImportModal = true" class="btn btn-outline btn-sm">Import</button>
                            <a v-if="activeCollection && activeModule !== 'settings'" :href="sdk.getExportUrl(activeCollection)" target="_blank" class="btn btn-outline btn-sm">Export JSON</a>
                            <button v-if="activeCollection && activeModule !== 'settings'" @click="openCreateItem" class="btn btn-primary btn-sm">+ Create Item</button>
                        </div>
                    </div>

                    <div v-if="errorMsg" class="alert alert-error mb-4 text-sm">{{ errorMsg }}</div>

                    <!-- Insights Module -->
                    <div v-if="activeModule === 'insights'" class="space-y-6">
                        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            <div v-for="m in insightMetrics" :key="m.label" class="stat rounded-lg bg-base-100 shadow">
                                <div class="stat-title capitalize">{{ m.label }}</div>
                                <div class="stat-value text-primary">{{ m.value }}</div>
                                <div class="stat-desc">Total records</div>
                            </div>
                        </div>
                        <div class="overflow-x-auto rounded-lg bg-base-100 shadow">
                            <table class="table table-zebra table-sm">
                                <thead><tr><th>Panel ID</th><th>Name</th><th>Type</th><th>Collection</th><th class="text-right">Actions</th></tr></thead>
                                <tbody>
                                    <tr v-for="p in filteredItems" :key="p.id">
                                        <td class="font-mono text-xs">{{ p.id }}</td>
                                        <td>{{ p.name }}</td>
                                        <td><span class="badge badge-sm">{{ p.type }}</span></td>
                                        <td>{{ p.options?.collection }}</td>
                                        <td class="text-right">
                                            <button @click="openEditItem(p)" class="btn btn-ghost btn-xs">Edit</button>
                                            <button @click="removeItem(p.id)" class="btn btn-ghost btn-xs text-error">Delete</button>
                                        </td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>

                    <!-- Settings Module -->
                    <div v-else-if="activeModule === 'settings'">
                        <div class="tabs tabs-boxed mb-6 w-fit">
                            <a :class="['tab', { 'tab-active': settingsTab === 'data-model' }]" @click="settingsTab = 'data-model'">Data Model</a>
                            <a :class="['tab', { 'tab-active': settingsTab === 'rbac' }]" @click="settingsTab = 'rbac'; loadCollectionData('cms_policies')">Roles & Policies</a>
                            <a :class="['tab', { 'tab-active': settingsTab === 'project' }]" @click="settingsTab = 'project'">Project Settings</a>
                        </div>

                        <div v-if="settingsTab === 'data-model'" class="card max-w-2xl bg-base-100 shadow">
                            <div class="card-body">
                                <h2 class="card-title">Data Model</h2>
                                <div class="join mb-4">
                                    <input v-model="newCollectionName" class="input input-bordered join-item input-sm flex-1" placeholder="New collection name" />
                                    <button @click="createNewCollection" class="btn btn-primary btn-sm join-item">Create</button>
                                </div>
                                <div v-if="activeCollection" class="divider">Add Field to {{ activeCollection }}</div>
                                <div v-if="activeCollection" class="flex gap-2">
                                    <input v-model="newFieldName" class="input input-bordered input-sm flex-1" placeholder="Field name" />
                                    <select v-model="newFieldType" class="select select-bordered select-sm">
                                        <option value="string">String</option>
                                        <option value="text">Text</option>
                                        <option value="rich-text">Rich Text</option>
                                        <option value="integer">Number</option>
                                        <option value="boolean">Boolean</option>
                                        <option value="dateTime">DateTime</option>
                                        <option value="json">JSON</option>
                                    </select>
                                    <button @click="addNewField" class="btn btn-secondary btn-sm">Add Field</button>
                                </div>
                                <div v-if="activeCollection && !activeCollection.startsWith('cms_') && activeCollection !== 'users'" class="mt-4">
                                    <button @click="deleteActiveCollection" class="btn btn-error btn-outline btn-xs">Delete Collection {{ activeCollection }}</button>
                                </div>
                            </div>
                        </div>

                        <div v-else-if="settingsTab === 'rbac'" class="space-y-4">
                            <div class="flex gap-2">
                                <button v-for="rc in ['cms_roles', 'cms_policies', 'cms_access', 'cms_permissions']" :key="rc"
                                    @click="loadCollectionData(rc)"
                                    :class="['btn btn-xs', activeCollection === rc ? 'btn-primary' : 'btn-outline']">
                                    {{ rc }}
                                </button>
                                <button @click="openCreateItem" class="btn btn-primary btn-xs ml-auto">+ Add {{ activeCollection }}</button>
                            </div>
                            <div class="overflow-x-auto rounded-lg bg-base-100 shadow">
                                <table class="table table-zebra table-sm">
                                    <thead>
                                        <tr>
                                            <th>ID</th>
                                            <th v-for="f in fields.slice(0, 5)" :key="f.field">{{ f.field }}</th>
                                            <th class="text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        <tr v-for="item in items" :key="item.id">
                                            <td class="font-mono text-xs">{{ item.id }}</td>
                                            <td v-for="f in fields.slice(0, 5)" :key="f.field" class="max-w-xs truncate">{{ item[f.field] }}</td>
                                            <td class="text-right">
                                                <button @click="openEditItem(item)" class="btn btn-ghost btn-xs">Edit</button>
                                                <button @click="removeItem(item.id)" class="btn btn-ghost btn-xs text-error">Delete</button>
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <div v-else class="card max-w-lg bg-base-100 shadow">
                            <div class="card-body">
                                <h2 class="card-title">Project Settings</h2>
                                <label class="form-control">
                                    <span class="label-text">Project Name</span>
                                    <input v-model="settings.project_name" class="input input-bordered input-sm" />
                                </label>
                                <label class="form-control mt-2">
                                    <span class="label-text">Project Color</span>
                                    <input v-model="settings.project_color" class="input input-bordered input-sm" />
                                </label>
                                <label class="form-control mt-2">
                                    <span class="label-text">Default Language</span>
                                    <input v-model="settings.default_language" class="input input-bordered input-sm" />
                                </label>
                                <button @click="saveProjectSettings" class="btn btn-primary btn-sm mt-4">Save Settings</button>
                            </div>
                        </div>
                    </div>

                    <!-- Cards Layout -->
                    <div v-else-if="activeLayout === 'cards'" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <div v-for="item in filteredItems" :key="item.id" class="card bg-base-100 shadow">
                            <figure v-if="activeCollection === 'cms_files' && item.type && item.type.startsWith('image/')" class="h-36 bg-base-300">
                                <img :src="sdk.getAssetUrl(item.id, 400, 400)" :alt="item.title || item.filename_download" class="h-full w-full object-cover" />
                            </figure>
                            <div class="card-body p-4">
                                <h3 class="card-title truncate text-sm">{{ item.title || item.name || item.filename_download || item.id }}</h3>
                                <p class="truncate text-xs opacity-60">{{ item.status || item.type || item.collection || item.id }}</p>
                                <div class="card-actions justify-end pt-2">
                                    <button @click="openEditItem(item)" class="btn btn-ghost btn-xs">Edit</button>
                                    <button @click="removeItem(item.id)" class="btn btn-ghost btn-xs text-error">Delete</button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Items Table -->
                    <div v-else class="overflow-x-auto rounded-lg bg-base-100 shadow">
                        <table class="table table-zebra table-sm">
                            <thead>
                                <tr>
                                    <th>ID</th>
                                    <th v-for="f in fields.slice(0, 5)" :key="f.field">{{ f.field }}</th>
                                    <th class="text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr v-for="item in filteredItems" :key="item.id">
                                    <td class="font-mono text-xs">{{ item.id }}</td>
                                    <td v-for="f in fields.slice(0, 5)" :key="f.field" class="max-w-xs truncate">
                                        {{ item[f.field] }}
                                    </td>
                                    <td class="text-right">
                                        <button v-if="activeCollection === 'cms_flows'" @click="runFlowNow(item.id)" class="btn btn-ghost btn-xs text-success">Run</button>
                                        <button @click="openEditItem(item)" class="btn btn-ghost btn-xs">Edit</button>
                                        <button @click="removeItem(item.id)" class="btn btn-ghost btn-xs text-error">Delete</button>
                                    </td>
                                </tr>
                                <tr v-if="!loading && filteredItems.length === 0">
                                    <td :colspan="fields.slice(0, 5).length + 2" class="py-8 text-center opacity-60">No items found</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </main>
            </div>

            <!-- Item Create/Edit Modal (Dynamic Form + Raw JSON toggle) -->
            <dialog :class="['modal', { 'modal-open': showItemModal }]">
                <div class="modal-box max-w-2xl">
                    <div class="flex items-center justify-between">
                        <h3 class="text-lg font-bold">{{ editingItem ? 'Edit Item' : 'Create Item' }} ({{ activeCollection }})</h3>
                        <button @click="toggleRawJsonMode" class="btn btn-ghost btn-xs">
                            {{ rawJsonMode ? 'Form View' : 'Raw JSON' }}
                        </button>
                    </div>
                    <textarea v-if="rawJsonMode" v-model="itemJsonText" rows="12" class="textarea textarea-bordered mt-4 w-full font-mono text-xs"></textarea>
                    <div v-else class="mt-4 max-h-96 space-y-3 overflow-y-auto pr-1">
                        <div v-for="f in editableFields" :key="f.field" class="form-control">
                            <label class="label py-1">
                                <span class="label-text font-medium">{{ f.field }} <span v-if="f.meta?.required" class="text-error">*</span></span>
                                <span class="label-text-alt opacity-60">{{ f.type }}</span>
                            </label>
                            <input v-if="f.type === 'bool'" v-model="itemForm[f.field]" type="checkbox" class="checkbox checkbox-sm" />
                            <input v-else-if="f.type === 'number'" v-model.number="itemForm[f.field]" type="number" class="input input-bordered input-sm w-full" />
                            <input v-else-if="f.type === 'date'" v-model="itemForm[f.field]" type="text" placeholder="YYYY-MM-DD HH:MM:SS" class="input input-bordered input-sm w-full" />
                            <textarea v-else-if="f.type === 'editor' || f.type === 'json'" v-model="itemForm[f.field]" rows="3" class="textarea textarea-bordered textarea-sm w-full font-mono text-xs"></textarea>
                            <input v-else v-model="itemForm[f.field]" type="text" class="input input-bordered input-sm w-full" />
                        </div>
                    </div>
                    <div class="modal-action">
                        <button @click="showItemModal = false" class="btn btn-ghost btn-sm">Cancel</button>
                        <button @click="saveItem" class="btn btn-primary btn-sm">Save</button>
                    </div>
                </div>
            </dialog>

            <!-- Import CSV / JSON Modal -->
            <dialog :class="['modal', { 'modal-open': showImportModal }]">
                <div class="modal-box max-w-xl">
                    <h3 class="text-lg font-bold">Import CSV or JSON into {{ activeCollection }}</h3>
                    <textarea v-model="importText" rows="10" class="textarea textarea-bordered mt-4 w-full font-mono text-xs" placeholder="Paste JSON array [...] or CSV with header row"></textarea>
                    <div class="modal-action">
                        <button @click="showImportModal = false" class="btn btn-ghost btn-sm">Cancel</button>
                        <button @click="runImport" class="btn btn-primary btn-sm">Import</button>
                    </div>
                </div>
            </dialog>
        </div>
        `,
    };

    createApp(AdminApp).mount('#cms-admin-app');
})();
