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

            // Login & Auth routes
            const authMode = ref('login'); // 'login' | 'forgot' | 'reset' | 'accept-invite' | 'register'
            const authNotice = ref('');
            const loginEmail = ref('');
            const loginPassword = ref('');
            const loginOtp = ref('');
            const loginAsSuperuser = ref(true);
            const authTokenParam = ref('');
            const authFirstName = ref('');
            const authLastName = ref('');

            // Data
            const initialEl = document.getElementById('cms-initial-data');
            const initialJson = initialEl ? JSON.parse(initialEl.textContent || '{}') : {};
            const collections = ref([]);
            const activeCollection = ref('');
            const fields = ref([]);
            const items = ref([]);
            const settings = ref(initialJson.settings || {});
            const searchQuery = ref('');
            const selectedIds = ref([]);
            const presets = ref([]);

            // Modals
            const showItemModal = ref(false);
            const rawJsonMode = ref(false);
            const editingItem = ref(null);
            const itemForm = ref({});
            const itemJsonText = ref('{}');

            const showImportModal = ref(false);
            const importText = ref('');
            const showUrlImportModal = ref(false);
            const importUrlInput = ref('');
            const importUrlTitle = ref('');
            const showInviteModal = ref(false);
            const inviteEmail = ref('');
            const inviteRole = ref('');
            const showTfaModal = ref(false);
            const tfaSecret = ref('');
            const tfaOtpAuthUrl = ref('');
            const tfaOtpCode = ref('');
            const showCommandPalette = ref(false);
            const commandQuery = ref('');
            const showNotifications = ref(false);
            const notifications = ref([]);
            const itemRevisions = ref([]);
            const itemVersions = ref([]);
            const newVersionName = ref('');
            const itemComments = ref([]);
            const newCommentText = ref('');
            const theme = ref(document.documentElement.getAttribute('data-theme') || 'dark');

            const newCollectionName = ref('');
            const newFieldName = ref('');
            const newFieldType = ref('string');
            const insightMetrics = ref([]);
            const dashboards = ref([]);
            const activeDashboardId = ref('');
            const newDashboardName = ref('');
            const panelDataMap = ref({});

            // Folders (Files module)
            const folders = ref([]);
            const activeFolderId = ref('');
            const newFolderName = ref('');
            const fileOptions = ref([]);
            const relationOptionsMap = ref({});
            const showProfileModal = ref(false);
            const profileForm = ref({ first_name: '', last_name: '', title: '', language: 'en-US', appearance: 'dark' });

            // Flow & Operation Builder
            const selectedFlow = ref(null);
            const flowOperations = ref([]);
            const newFlowName = ref('');
            const newFlowTrigger = ref('manual');
            const newOpType = ref('log');
            const newOpKey = ref('step_1');
            const newOpOptions = ref('{}');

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
                let list = items.value;
                if (activeModule.value === 'files' && activeFolderId.value) {
                    list = list.filter((item) => item.folder === activeFolderId.value);
                }
                if (!q) return list;
                return list.filter((item) => JSON.stringify(item).toLowerCase().includes(q));
            });

            const mapItems = computed(() =>
                filteredItems.value.map((item) => {
                    const lat = item.lat ?? item.latitude ?? item.location?.coordinates?.[1];
                    const lng = item.lng ?? item.longitude ?? item.location?.coordinates?.[0];
                    return Object.assign({}, item, { _lat: lat, _lng: lng });
                })
            );

            const dashboardPanels = computed(() => {
                if (!activeDashboardId.value) return filteredItems.value;
                return filteredItems.value.filter((p) => p.dashboard === activeDashboardId.value || !p.dashboard);
            });

            const kanbanColumns = computed(() => {
                const groups = {};
                const groupField = fields.value.find((f) => f.field === 'status' || f.field === 'action' || f.type === 'select')?.field || 'status';
                for (const item of filteredItems.value) {
                    const key = String(item[groupField] || 'Uncategorized');
                    if (!groups[key]) groups[key] = [];
                    groups[key].push(item);
                }
                return Object.keys(groups).map((name) => ({ name, items: groups[name] }));
            });

            const calendarGroups = computed(() => {
                const groups = {};
                const dateField = fields.value.find((f) => f.type === 'date' || f.field === 'created')?.field || 'created';
                for (const item of filteredItems.value) {
                    const raw = String(item[dateField] || '');
                    const day = raw ? raw.slice(0, 10) : 'Undated';
                    if (!groups[day]) groups[day] = [];
                    groups[day].push(item);
                }
                return Object.keys(groups).sort().reverse().map((date) => ({ date, items: groups[date] }));
            });

            const commandResults = computed(() => {
                const q = commandQuery.value.trim().toLowerCase();
                const entries = [
                    ...['content', 'files', 'users', 'activity', 'insights', 'flows', 'settings'].map((m) => ({
                        label: `Module: ${m}`,
                        kind: 'module',
                        value: m,
                    })),
                    ...collections.value.map((c) => ({
                        label: `Collection: ${c.collection}`,
                        kind: 'collection',
                        value: c.collection,
                    })),
                ];
                if (!q) return entries.slice(0, 12);
                return entries.filter((e) => e.label.toLowerCase().includes(q)).slice(0, 12);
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
                    try {
                        const pr = await sdk.readItems('cms_presets', { limit: 50 });
                        presets.value = pr.data || [];
                    } catch (_) { }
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
                        }).catch(() => { });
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
                authNotice.value = '';
                loading.value = true;
                try {
                    await sdk.login(
                        loginEmail.value,
                        loginPassword.value,
                        loginAsSuperuser.value,
                        !loginAsSuperuser.value && loginOtp.value ? loginOtp.value : undefined
                    );
                    authenticated.value = true;
                    await bootstrap();
                    loadNotifications();
                } catch (err) {
                    errorMsg.value = err.message || 'Login failed';
                } finally {
                    loading.value = false;
                }
            }

            async function handleForgotPassword() {
                errorMsg.value = '';
                authNotice.value = '';
                loading.value = true;
                try {
                    await sdk.requestPasswordReset(loginEmail.value, `${window.location.origin}/admin#/reset-password`);
                    authNotice.value = 'If an account exists for that email, a reset link has been sent.';
                } catch (err) {
                    errorMsg.value = err.message || 'Request failed';
                } finally {
                    loading.value = false;
                }
            }

            async function handleResetPassword() {
                errorMsg.value = '';
                authNotice.value = '';
                loading.value = true;
                try {
                    await sdk.resetPassword(authTokenParam.value, loginPassword.value);
                    authNotice.value = 'Password reset! You can now sign in.';
                    authMode.value = 'login';
                } catch (err) {
                    errorMsg.value = err.message || 'Reset failed';
                } finally {
                    loading.value = false;
                }
            }

            async function handleAcceptInvite() {
                errorMsg.value = '';
                authNotice.value = '';
                loading.value = true;
                try {
                    await sdk.acceptInvite(authTokenParam.value, loginPassword.value, {
                        first_name: authFirstName.value,
                        last_name: authLastName.value,
                    });
                    authNotice.value = 'Invitation accepted! You can now sign in.';
                    authMode.value = 'login';
                } catch (err) {
                    errorMsg.value = err.message || 'Failed to accept invite';
                } finally {
                    loading.value = false;
                }
            }

            async function handleRegister() {
                errorMsg.value = '';
                authNotice.value = '';
                loading.value = true;
                try {
                    await sdk.register(loginEmail.value, loginPassword.value, {
                        first_name: authFirstName.value,
                        last_name: authLastName.value,
                    });
                    authenticated.value = true;
                    await bootstrap();
                } catch (err) {
                    errorMsg.value = err.message || 'Registration failed';
                } finally {
                    loading.value = false;
                }
            }

            function handleLogout() {
                stopRealtime();
                sdk.logout();
                authenticated.value = false;
            }

            async function loadFolders() {
                try {
                    const res = await sdk.readItems('cms_folders', { limit: 100, sort: 'name' });
                    folders.value = res.data || [];
                } catch (_) { }
            }

            async function createFolder() {
                if (!newFolderName.value.trim()) return;
                try {
                    await sdk.createItem('cms_folders', { name: newFolderName.value.trim() });
                    newFolderName.value = '';
                    await loadFolders();
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function openFlowEditor(flow) {
                selectedFlow.value = flow;
                try {
                    const res = await sdk.readItems('cms_operations', {
                        filter: { flow: { _eq: flow.id } },
                        limit: 50,
                    });
                    flowOperations.value = res.data || [];
                } catch (_) {
                    flowOperations.value = [];
                }
            }

            async function createNewFlow() {
                if (!newFlowName.value.trim()) return;
                try {
                    const created = await sdk.createItem('cms_flows', {
                        name: newFlowName.value.trim(),
                        trigger: newFlowTrigger.value,
                        status: 'active',
                    });
                    newFlowName.value = '';
                    await loadCollectionData('cms_flows');
                    if (created) await openFlowEditor(created);
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function addFlowOperation() {
                if (!selectedFlow.value || !newOpKey.value.trim()) return;
                try {
                    let parsedOpts = {};
                    try {
                        parsedOpts = JSON.parse(newOpOptions.value || '{}');
                    } catch (_) { }
                    const created = await sdk.createItem('cms_operations', {
                        flow: selectedFlow.value.id,
                        key: newOpKey.value.trim(),
                        name: newOpKey.value.trim(),
                        type: newOpType.value,
                        options: parsedOpts,
                    });
                    if (created && !selectedFlow.value.operation) {
                        await sdk.updateItem('cms_flows', selectedFlow.value.id, { operation: created.id });
                        selectedFlow.value.operation = created.id;
                    }
                    newOpKey.value = `step_${flowOperations.value.length + 2}`;
                    newOpOptions.value = '{}';
                    await openFlowEditor(selectedFlow.value);
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function deleteFlowOperation(opId) {
                try {
                    await sdk.deleteItem('cms_operations', opId);
                    await openFlowEditor(selectedFlow.value);
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function createNewDashboard() {
                if (!newDashboardName.value.trim()) return;
                try {
                    const d = await sdk.createItem('cms_dashboards', { name: newDashboardName.value.trim() });
                    newDashboardName.value = '';
                    await loadInsights();
                    if (d && d.id) activeDashboardId.value = d.id;
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            function formatCellValue(item, f) {
                const val = item[f.field];
                if (val === null || val === undefined || val === '') return '';
                if (f.type === 'bool') return val ? '✔ Yes' : '✘ No';
                if (f.field === 'filesize' && typeof val === 'number') {
                    if (val < 1024) return `${val} B`;
                    if (val < 1024 * 1024) return `${(val / 1024).toFixed(1)} KB`;
                    return `${(val / (1024 * 1024)).toFixed(1)} MB`;
                }
                if (typeof val === 'object') return JSON.stringify(val);
                return val;
            }

            async function moveItemOrder(item, direction) {
                const list = filteredItems.value;
                const idx = list.findIndex((i) => i.id === item.id);
                const targetIdx = idx + direction;
                if (idx === -1 || targetIdx < 0 || targetIdx >= list.length) return;
                try {
                    await sdk.sortItems(activeCollection.value, item.id, list[targetIdx].id);
                    await loadCollectionData(activeCollection.value);
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            function switchModule(mod) {
                activeModule.value = mod;
                selectedFlow.value = null;
                if (mod === 'files') {
                    activeLayout.value = 'cards';
                    loadFolders();
                    loadCollectionData('cms_files');
                } else if (mod === 'users') loadCollectionData('users');
                else if (mod === 'activity') loadCollectionData('cms_activity');
                else if (mod === 'flows') loadCollectionData('cms_flows');
                else if (mod === 'insights') loadInsights();
            }

            async function loadInsights() {
                await loadCollectionData('cms_panels');
                try {
                    const dRes = await sdk.readItems('cms_dashboards', { limit: 50 });
                    dashboards.value = dRes.data || [];
                    if (!activeDashboardId.value && dashboards.value.length > 0) {
                        activeDashboardId.value = dashboards.value[0].id;
                    }
                } catch (_) { }

                const cols = userCollections.value.slice(0, 4);
                const metrics = [];
                for (const c of cols) {
                    try {
                        const rows = await sdk.readAggregate(c.collection, { count: '*' });
                        metrics.push({ label: c.collection, value: rows[0] ? rows[0].count : 0 });
                    } catch (_) { }
                }
                insightMetrics.value = metrics;

                const pMap = {};
                for (const p of items.value) {
                    if (p.options && p.options.collection) {
                        try {
                            if (p.type === 'bar-chart' && p.options.groupBy) {
                                pMap[p.id] = await sdk.readAggregate(p.options.collection, { count: '*' }, [p.options.groupBy]);
                            } else if (p.type === 'metric' || p.type === 'meter') {
                                const agg = await sdk.readAggregate(p.options.collection, { count: '*' });
                                pMap[p.id] = agg[0] ? agg[0].count : 0;
                            }
                        } catch (_) { }
                    }
                }
                panelDataMap.value = pMap;
            }

            async function handleFileUpload(evt) {
                const file = evt.target && evt.target.files && evt.target.files[0];
                if (!file) return;
                errorMsg.value = '';
                loading.value = true;
                try {
                    await sdk.uploadFile(file, activeFolderId.value ? { folder: activeFolderId.value } : undefined);
                    await loadCollectionData('cms_files');
                } catch (err) {
                    errorMsg.value = err.message || 'Upload failed';
                } finally {
                    loading.value = false;
                    evt.target.value = '';
                }
            }

            async function loadPickerOptions() {
                const hasFile = editableFields.value.some((f) => f.type === 'file' || f.meta?.interface === 'file' || f.meta?.interface === 'file-image');
                if (hasFile && fileOptions.value.length === 0) {
                    try {
                        const fRes = await sdk.readItems('cms_files', { limit: 100 });
                        fileOptions.value = fRes.data || [];
                    } catch (_) { }
                }
                const relFields = editableFields.value.filter((f) => f.type === 'relation' || f.meta?.interface === 'select-dropdown-m2o');
                if (relFields.length > 0) {
                    try {
                        const rRes = await sdk.readItems('cms_relations', {
                            filter: { many_collection: { _eq: activeCollection.value } },
                            limit: 50,
                        });
                        const rels = rRes.data || [];
                        const map = {};
                        for (const rf of relFields) {
                            const match = rels.find((r) => r.many_field === rf.field);
                            if (match && match.one_collection) {
                                const itemsRes = await sdk.readItems(match.one_collection, { limit: 100 });
                                map[rf.field] = itemsRes.data || [];
                            }
                        }
                        relationOptionsMap.value = map;
                    } catch (_) { }
                }
            }

            async function openProfileModal() {
                showProfileModal.value = true;
                try {
                    const me = await sdk.me();
                    profileForm.value = {
                        first_name: me.first_name || '',
                        last_name: me.last_name || '',
                        title: me.title || '',
                        language: me.language || 'en-US',
                        appearance: me.appearance || theme.value,
                    };
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function saveProfile() {
                try {
                    await sdk.updateMe(profileForm.value);
                    showProfileModal.value = false;
                } catch (err) {
                    errorMsg.value = err.message;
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
                loadPickerOptions();
            }

            async function openEditItem(item) {
                editingItem.value = item;
                rawJsonMode.value = editableFields.value.length === 0;
                const copy = Object.assign({}, item);
                delete copy.id;
                delete copy.created;
                delete copy.updated;
                itemForm.value = copy;
                itemJsonText.value = JSON.stringify(copy, null, 2);
                itemRevisions.value = [];
                itemVersions.value = [];
                itemComments.value = [];
                showItemModal.value = true;
                loadPickerOptions();

                try {
                    const [revs, cmts, vers] = await Promise.all([
                        sdk.readItems('cms_revisions', { filter: { collection: { _eq: activeCollection.value }, item: { _eq: item.id } }, limit: 10 }),
                        sdk.readItems('cms_comments', { filter: { collection: { _eq: activeCollection.value }, item: { _eq: item.id } }, limit: 20 }),
                        sdk.readItems('cms_versions', { filter: { collection: { _eq: activeCollection.value }, item: { _eq: item.id } }, limit: 10 }),
                    ]);
                    itemRevisions.value = revs.data || [];
                    itemComments.value = cmts.data || [];
                    itemVersions.value = vers.data || [];
                } catch (_) { }
            }

            async function revertToRevision(revId) {
                if (!confirm('Revert this item to the selected revision?')) return;
                try {
                    const updated = await sdk.revertRevision(revId);
                    showItemModal.value = false;
                    await loadCollectionData(activeCollection.value);
                    return updated;
                } catch (err) {
                    errorMsg.value = err.message || 'Failed to revert revision';
                }
            }

            async function createItemVersion() {
                if (!editingItem.value || !newVersionName.value.trim()) return;
                try {
                    const key = newVersionName.value.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
                    await sdk.createItem('cms_versions', {
                        key,
                        name: newVersionName.value.trim(),
                        collection: activeCollection.value,
                        item: editingItem.value.id,
                        delta: Object.assign({}, itemForm.value),
                    });
                    newVersionName.value = '';
                    const vers = await sdk.readItems('cms_versions', {
                        filter: { collection: { _eq: activeCollection.value }, item: { _eq: editingItem.value.id } },
                        limit: 10,
                    });
                    itemVersions.value = vers.data || [];
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function promoteItemVersion(versionId) {
                if (!confirm('Promote this version to main?')) return;
                try {
                    await sdk.promoteVersion(versionId);
                    showItemModal.value = false;
                    await loadCollectionData(activeCollection.value);
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            function toggleSelectAll(evt) {
                if (evt.target && evt.target.checked) {
                    selectedIds.value = filteredItems.value.map((i) => i.id);
                } else {
                    selectedIds.value = [];
                }
            }

            async function batchDeleteSelected() {
                if (selectedIds.value.length === 0) return;
                if (!confirm(`Delete ${selectedIds.value.length} selected items?`)) return;
                try {
                    await sdk.deleteItems(activeCollection.value, selectedIds.value);
                    selectedIds.value = [];
                    await loadCollectionData(activeCollection.value);
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function saveBookmark() {
                if (!activeCollection.value) return;
                const name = prompt('Bookmark name:', `${activeCollection.value} (${activeLayout.value})`);
                if (!name) return;
                try {
                    await sdk.createItem('cms_presets', {
                        bookmark: name,
                        collection: activeCollection.value,
                        layout: activeLayout.value,
                        filter: searchQuery.value ? { _search: searchQuery.value } : null,
                    });
                    const pr = await sdk.readItems('cms_presets', { limit: 50 });
                    presets.value = pr.data || [];
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            function loadPreset(preset) {
                if (!preset) return;
                activeModule.value = 'content';
                if (preset.layout) activeLayout.value = preset.layout;
                searchQuery.value = preset.filter && preset.filter._search ? preset.filter._search : '';
                if (preset.collection) loadCollectionData(preset.collection);
            }

            async function openTfaSetup() {
                tfaSecret.value = '';
                tfaOtpAuthUrl.value = '';
                tfaOtpCode.value = '';
                showTfaModal.value = true;
                try {
                    const res = await sdk.tfaGenerate();
                    tfaSecret.value = res.secret || '';
                    tfaOtpAuthUrl.value = res.otpauth_url || '';
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function confirmTfaEnable() {
                try {
                    await sdk.tfaEnable(tfaSecret.value, tfaOtpCode.value);
                    showTfaModal.value = false;
                    alert('2FA enabled successfully!');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function confirmTfaDisable() {
                try {
                    await sdk.tfaDisable(tfaOtpCode.value);
                    showTfaModal.value = false;
                    alert('2FA disabled.');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function runUrlImport() {
                if (!importUrlInput.value.trim()) return;
                try {
                    await sdk.importFileFromUrl(importUrlInput.value.trim(), { title: importUrlTitle.value.trim() || undefined });
                    showUrlImportModal.value = false;
                    importUrlInput.value = '';
                    importUrlTitle.value = '';
                    await loadCollectionData('cms_files');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function sendUserInvite() {
                if (!inviteEmail.value.trim()) return;
                try {
                    await sdk.inviteUser(inviteEmail.value.trim(), inviteRole.value.trim() || undefined);
                    showInviteModal.value = false;
                    inviteEmail.value = '';
                    inviteRole.value = '';
                    await loadCollectionData('users');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function duplicateItem(item) {
                const target = item || editingItem.value;
                if (!target) return;
                try {
                    const copy = Object.assign({}, target);
                    delete copy.id;
                    delete copy.created;
                    delete copy.updated;
                    await sdk.createItem(activeCollection.value, copy);
                    showItemModal.value = false;
                    await loadCollectionData(activeCollection.value);
                } catch (err) {
                    errorMsg.value = err.message || 'Duplicate failed';
                }
            }

            async function shareCurrentItem() {
                if (!editingItem.value) return;
                const password = prompt('Optional share password (leave blank for public):', '');
                if (password === null) return;
                try {
                    const created = await sdk.createItem('cms_shares', {
                        name: `${activeCollection.value}:${editingItem.value.id}`,
                        collection: activeCollection.value,
                        item: editingItem.value.id,
                        password: password || '',
                    });
                    const shareUrl = `${window.location.origin}/shared/${created.id}`;
                    prompt('Share link created (copy URL):', shareUrl);
                } catch (err) {
                    errorMsg.value = err.message || 'Failed to create share link';
                }
            }

            async function deleteExistingField(fieldName) {
                if (!activeCollection.value || !fieldName) return;
                if (!confirm(`Delete field "${fieldName}" from ${activeCollection.value}?`)) return;
                try {
                    await sdk.deleteField(activeCollection.value, fieldName);
                    await loadCollectionData(activeCollection.value);
                } catch (err) {
                    errorMsg.value = err.message || 'Failed to delete field';
                }
            }

            function runCommandItem(entry) {
                showCommandPalette.value = false;
                commandQuery.value = '';
                if (entry.kind === 'module') switchModule(entry.value);
                else if (entry.kind === 'collection') {
                    activeModule.value = 'content';
                    loadCollectionData(entry.value);
                }
            }

            async function postComment() {
                if (!editingItem.value || !newCommentText.value.trim()) return;
                try {
                    await sdk.createItem('cms_comments', {
                        collection: activeCollection.value,
                        item: editingItem.value.id,
                        comment: newCommentText.value.trim(),
                    });
                    newCommentText.value = '';
                    const cmts = await sdk.readItems('cms_comments', {
                        filter: { collection: { _eq: activeCollection.value }, item: { _eq: editingItem.value.id } },
                        limit: 20,
                    });
                    itemComments.value = cmts.data || [];
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function loadNotifications() {
                try {
                    const res = await sdk.readItems('cms_notifications', { filter: { status: { _eq: 'inbox' } }, limit: 20 });
                    notifications.value = res.data || [];
                } catch (_) { }
            }

            async function archiveNotification(id) {
                try {
                    await sdk.updateItem('cms_notifications', id, { status: 'archived' });
                    notifications.value = notifications.value.filter((n) => n.id !== id);
                } catch (_) { }
            }

            function toggleTheme() {
                theme.value = theme.value === 'dark' ? 'nord' : 'dark';
                document.documentElement.setAttribute('data-theme', theme.value);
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
                            try { payload[f.field] = JSON.parse(payload[f.field]); } catch (_) { }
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

            function onKeyDown(e) {
                if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                    e.preventDefault();
                    if (authenticated.value) showCommandPalette.value = !showCommandPalette.value;
                }
            }

            onMounted(() => {
                const hash = window.location.hash || '';
                const qIdx = hash.indexOf('?');
                const routePath = qIdx !== -1 ? hash.slice(0, qIdx) : hash;
                const qParams = qIdx !== -1 ? new URLSearchParams(hash.slice(qIdx + 1)) : null;
                if (qParams && qParams.get('token')) authTokenParam.value = qParams.get('token');
                if (routePath === '#/reset-password') authMode.value = 'reset';
                else if (routePath === '#/accept-invite') authMode.value = 'accept-invite';
                else if (routePath === '#/register') authMode.value = 'register';

                window.addEventListener('keydown', onKeyDown);
                bootstrap();
                if (authenticated.value) loadNotifications();
            });
            onBeforeUnmount(() => {
                window.removeEventListener('keydown', onKeyDown);
                stopRealtime();
            });

            return {
                authMode,
                authNotice,
                loginOtp,
                authTokenParam,
                authFirstName,
                authLastName,
                selectedIds,
                presets,
                showUrlImportModal,
                importUrlInput,
                importUrlTitle,
                showInviteModal,
                inviteEmail,
                inviteRole,
                showTfaModal,
                tfaSecret,
                tfaOtpAuthUrl,
                tfaOtpCode,
                showCommandPalette,
                commandQuery,
                commandResults,
                itemVersions,
                newVersionName,
                handleForgotPassword,
                handleResetPassword,
                handleAcceptInvite,
                handleRegister,
                revertToRevision,
                createItemVersion,
                promoteItemVersion,
                toggleSelectAll,
                batchDeleteSelected,
                saveBookmark,
                loadPreset,
                openTfaSetup,
                confirmTfaEnable,
                confirmTfaDisable,
                runUrlImport,
                sendUserInvite,
                runCommandItem,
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
                showNotifications,
                notifications,
                itemRevisions,
                itemComments,
                newCommentText,
                theme,
                kanbanColumns,
                calendarGroups,
                postComment,
                archiveNotification,
                toggleTheme,
                newCollectionName,
                newFieldName,
                newFieldType,
                insightMetrics,
                dashboards,
                activeDashboardId,
                newDashboardName,
                panelDataMap,
                dashboardPanels,
                mapItems,
                folders,
                activeFolderId,
                newFolderName,
                fileOptions,
                relationOptionsMap,
                showProfileModal,
                profileForm,
                openProfileModal,
                saveProfile,
                selectedFlow,
                flowOperations,
                newFlowName,
                newFlowTrigger,
                newOpType,
                newOpKey,
                newOpOptions,
                loadFolders,
                createFolder,
                openFlowEditor,
                createNewFlow,
                addFlowOperation,
                deleteFlowOperation,
                createNewDashboard,
                formatCellValue,
                moveItemOrder,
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
                duplicateItem,
                shareCurrentItem,
                deleteExistingField,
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
            <!-- Auth Screens (Login / Forgot / Reset / Accept Invite / Register) -->
            <div v-if="!authenticated" class="flex min-h-screen items-center justify-center p-4">
                <div class="card w-full max-w-md bg-base-100 shadow-xl">
                    <div class="card-body">
                        <h1 class="card-title text-2xl font-bold">{{ settings.project_name || 'PocketCMS' }} Admin</h1>
                        <div v-if="errorMsg" class="alert alert-error text-sm">{{ errorMsg }}</div>
                        <div v-if="authNotice" class="alert alert-success text-sm">{{ authNotice }}</div>

                        <form v-if="authMode === 'login'" @submit.prevent="handleLogin" class="space-y-3">
                            <p class="text-sm opacity-70">Sign in with your PocketBase account</p>
                            <label class="form-control w-full">
                                <span class="label-text mb-1">Email</span>
                                <input v-model="loginEmail" type="email" required class="input input-bordered w-full" placeholder="admin@example.com" />
                            </label>
                            <label class="form-control w-full">
                                <span class="label-text mb-1">Password</span>
                                <input v-model="loginPassword" type="password" required class="input input-bordered w-full" />
                            </label>
                            <label v-if="!loginAsSuperuser" class="form-control w-full">
                                <span class="label-text mb-1">2FA OTP Code (if enabled)</span>
                                <input v-model="loginOtp" type="text" class="input input-bordered w-full" placeholder="6-digit code" />
                            </label>
                            <label class="label cursor-pointer justify-start gap-3">
                                <input v-model="loginAsSuperuser" type="checkbox" class="checkbox checkbox-sm" />
                                <span class="label-text">Sign in as PocketBase Superuser</span>
                            </label>
                            <button type="submit" class="btn btn-primary w-full" :disabled="loading">
                                {{ loading ? 'Signing in...' : 'Sign In' }}
                            </button>
                            <div class="flex justify-between pt-2 text-xs">
                                <a class="link link-hover" @click="authMode = 'forgot'">Forgot password?</a>
                                <a class="link link-hover" @click="authMode = 'register'">Create account</a>
                            </div>
                        </form>

                        <form v-else-if="authMode === 'forgot'" @submit.prevent="handleForgotPassword" class="space-y-3">
                            <p class="text-sm opacity-70">Enter your email to receive a password reset link.</p>
                            <input v-model="loginEmail" type="email" required class="input input-bordered w-full" placeholder="you@example.com" />
                            <button type="submit" class="btn btn-primary w-full" :disabled="loading">Send Reset Link</button>
                            <a class="link link-hover block text-center text-xs" @click="authMode = 'login'">Back to Sign In</a>
                        </form>

                        <form v-else-if="authMode === 'reset'" @submit.prevent="handleResetPassword" class="space-y-3">
                            <p class="text-sm opacity-70">Set a new password.</p>
                            <input v-model="authTokenParam" type="text" required class="input input-bordered w-full" placeholder="Reset token" />
                            <input v-model="loginPassword" type="password" required class="input input-bordered w-full" placeholder="New password (min 8 chars)" />
                            <button type="submit" class="btn btn-primary w-full" :disabled="loading">Reset Password</button>
                            <a class="link link-hover block text-center text-xs" @click="authMode = 'login'">Back to Sign In</a>
                        </form>

                        <form v-else-if="authMode === 'accept-invite'" @submit.prevent="handleAcceptInvite" class="space-y-3">
                            <p class="text-sm opacity-70">Accept your invitation and set your password.</p>
                            <input v-model="authTokenParam" type="text" required class="input input-bordered w-full" placeholder="Invite token" />
                            <input v-model="authFirstName" type="text" class="input input-bordered w-full" placeholder="First name" />
                            <input v-model="authLastName" type="text" class="input input-bordered w-full" placeholder="Last name" />
                            <input v-model="loginPassword" type="password" required class="input input-bordered w-full" placeholder="Password (min 8 chars)" />
                            <button type="submit" class="btn btn-primary w-full" :disabled="loading">Activate Account</button>
                        </form>

                        <form v-else-if="authMode === 'register'" @submit.prevent="handleRegister" class="space-y-3">
                            <p class="text-sm opacity-70">Register a new user account.</p>
                            <input v-model="loginEmail" type="email" required class="input input-bordered w-full" placeholder="Email" />
                            <input v-model="authFirstName" type="text" class="input input-bordered w-full" placeholder="First name" />
                            <input v-model="authLastName" type="text" class="input input-bordered w-full" placeholder="Last name" />
                            <input v-model="loginPassword" type="password" required class="input input-bordered w-full" placeholder="Password (min 8 chars)" />
                            <button type="submit" class="btn btn-primary w-full" :disabled="loading">Register</button>
                            <a class="link link-hover block text-center text-xs" @click="authMode = 'login'">Back to Sign In</a>
                        </form>
                    </div>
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
                    <div class="flex flex-col items-center gap-2">
                        <button @click="showCommandPalette = true" class="btn btn-ghost btn-sm text-xs" title="Command Palette (Ctrl/Cmd+K)">⌘K</button>
                        <button @click="openProfileModal" class="btn btn-ghost btn-sm text-xs" title="My Profile">Me</button>
                        <button @click="openTfaSetup" class="btn btn-ghost btn-sm text-xs" title="2FA Setup">2FA</button>
                        <button @click="showNotifications = !showNotifications; loadNotifications()" class="btn btn-ghost btn-sm text-xs" title="Notifications">
                            🔔 {{ notifications.length || '' }}
                        </button>
                        <button @click="toggleTheme" class="btn btn-ghost btn-sm text-xs" title="Toggle Theme">
                            {{ theme === 'dark' ? '☀️' : '🌙' }}
                        </button>
                        <button @click="handleLogout" class="btn btn-ghost btn-sm text-xs" title="Logout">Exit</button>
                    </div>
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
                    <div v-if="presets.length > 0">
                        <h2 class="mb-2 mt-6 text-xs font-bold uppercase opacity-60">Bookmarks</h2>
                        <ul class="menu menu-sm p-0">
                            <li v-for="p in presets" :key="p.id">
                                <a @click="loadPreset(p)">🔖 {{ p.bookmark || p.collection }}</a>
                            </li>
                        </ul>
                    </div>
                </aside>

                <!-- Folder Tree Sidebar (Files Module) -->
                <aside v-else-if="activeModule === 'files'" class="w-60 border-r border-base-300 bg-base-100 p-4">
                    <h2 class="mb-3 text-xs font-bold uppercase opacity-60">Folders</h2>
                    <ul class="menu menu-sm p-0">
                        <li><a :class="{ active: !activeFolderId }" @click="activeFolderId = ''">📁 All Files</a></li>
                        <li v-for="fld in folders" :key="fld.id">
                            <a :class="{ active: activeFolderId === fld.id }" @click="activeFolderId = fld.id">📂 {{ fld.name }}</a>
                        </li>
                    </ul>
                    <div class="join mt-4 w-full">
                        <input v-model="newFolderName" class="input input-bordered input-xs join-item flex-1" placeholder="New folder..." />
                        <button @click="createFolder" class="btn btn-primary btn-xs join-item">+</button>
                    </div>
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
                                <button @click="activeLayout = 'kanban'" :class="['btn btn-sm join-item', activeLayout === 'kanban' ? 'btn-active' : 'btn-outline']">Kanban</button>
                                <button @click="activeLayout = 'calendar'" :class="['btn btn-sm join-item', activeLayout === 'calendar' ? 'btn-active' : 'btn-outline']">Calendar</button>
                                <button @click="activeLayout = 'map'" :class="['btn btn-sm join-item', activeLayout === 'map' ? 'btn-active' : 'btn-outline']">Map</button>
                            </div>
                            <label v-if="activeModule === 'files'" class="btn btn-secondary btn-sm cursor-pointer">
                                Upload File
                                <input type="file" class="hidden" @change="handleFileUpload" />
                            </label>
                            <button v-if="activeModule === 'files'" @click="showUrlImportModal = true" class="btn btn-outline btn-sm">Import URL</button>
                            <button v-if="activeModule === 'users'" @click="showInviteModal = true" class="btn btn-secondary btn-sm">Invite User</button>
                            <button v-if="selectedIds.length > 0 && activeModule !== 'settings'" @click="batchDeleteSelected" class="btn btn-error btn-sm">
                                Delete ({{ selectedIds.length }})
                            </button>
                            <button v-if="activeCollection && activeModule !== 'settings'" @click="saveBookmark" class="btn btn-ghost btn-sm" title="Save Bookmark">🔖</button>
                            <button v-if="activeCollection && activeModule !== 'settings'" @click="showImportModal = true" class="btn btn-outline btn-sm">Import</button>
                            <a v-if="activeCollection && activeModule !== 'settings'" :href="sdk.getExportUrl(activeCollection)" target="_blank" class="btn btn-outline btn-sm">Export JSON</a>
                            <button v-if="activeCollection && activeModule !== 'settings'" @click="openCreateItem" class="btn btn-primary btn-sm">+ Create Item</button>
                        </div>
                    </div>

                    <div v-if="errorMsg" class="alert alert-error mb-4 text-sm">{{ errorMsg }}</div>

                    <!-- Insights Module (Multi-Dashboard & Rich Panels) -->
                    <div v-if="activeModule === 'insights'" class="space-y-6">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <div class="tabs tabs-boxed">
                                <a v-for="d in dashboards" :key="d.id"
                                    :class="['tab tab-sm', { 'tab-active': activeDashboardId === d.id }]"
                                    @click="activeDashboardId = d.id">
                                    {{ d.name }}
                                </a>
                            </div>
                            <div class="join">
                                <input v-model="newDashboardName" class="input input-bordered input-xs join-item" placeholder="New dashboard..." />
                                <button @click="createNewDashboard" class="btn btn-primary btn-xs join-item">+ Dashboard</button>
                            </div>
                        </div>

                        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            <div v-for="m in insightMetrics" :key="m.label" class="stat rounded-lg bg-base-100 shadow">
                                <div class="stat-title capitalize">{{ m.label }}</div>
                                <div class="stat-value text-primary">{{ m.value }}</div>
                                <div class="stat-desc">Total records</div>
                            </div>
                        </div>

                        <!-- Configured Panels -->
                        <div v-if="dashboardPanels.length > 0" class="grid gap-4 md:grid-cols-2">
                            <div v-for="p in dashboardPanels" :key="p.id" class="card bg-base-100 shadow">
                                <div class="card-body p-4">
                                    <div class="flex items-center justify-between">
                                        <h3 class="card-title text-sm">{{ p.name || p.id }}</h3>
                                        <span class="badge badge-sm">{{ p.type }}</span>
                                    </div>
                                    <div v-if="p.type === 'metric'" class="text-3xl font-bold text-primary">{{ panelDataMap[p.id] ?? 0 }}</div>
                                    <div v-else-if="p.type === 'meter'" class="space-y-1">
                                        <progress class="progress progress-primary w-full" :value="panelDataMap[p.id] || 0" :max="p.options?.max || 100"></progress>
                                        <div class="text-xs opacity-60">{{ panelDataMap[p.id] || 0 }} / {{ p.options?.max || 100 }}</div>
                                    </div>
                                    <div v-else-if="p.type === 'bar-chart'" class="space-y-1">
                                        <div v-for="row in (panelDataMap[p.id] || [])" :key="JSON.stringify(row)" class="flex items-center gap-2 text-xs">
                                            <span class="w-24 truncate">{{ row[p.options?.groupBy] || 'Other' }}</span>
                                            <progress class="progress progress-secondary flex-1" :value="row.count" max="50"></progress>
                                            <span class="font-mono">{{ row.count }}</span>
                                        </div>
                                    </div>
                                    <div v-else-if="p.type === 'label'" class="text-sm opacity-80">{{ p.options?.text || p.note || p.name }}</div>
                                    <div class="card-actions justify-end">
                                        <button @click="openEditItem(p)" class="btn btn-ghost btn-xs">Edit</button>
                                        <button @click="removeItem(p.id)" class="btn btn-ghost btn-xs text-error">Delete</button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Flows & Operations Builder Module -->
                    <div v-else-if="activeModule === 'flows'" class="space-y-4">
                        <div class="flex flex-wrap items-center gap-2 rounded-lg bg-base-100 p-3 shadow">
                            <input v-model="newFlowName" class="input input-bordered input-sm flex-1" placeholder="New flow name..." />
                            <select v-model="newFlowTrigger" class="select select-bordered select-sm">
                                <option value="manual">Manual</option>
                                <option value="event">Event Hook</option>
                                <option value="schedule">Cron Schedule</option>
                                <option value="webhook">Webhook</option>
                            </select>
                            <button @click="createNewFlow" class="btn btn-primary btn-sm">+ Create Flow</button>
                        </div>

                        <div class="grid gap-4 md:grid-cols-3">
                            <div class="space-y-2 md:col-span-1">
                                <div v-for="fl in filteredItems" :key="fl.id"
                                    @click="openFlowEditor(fl)"
                                    :class="['cursor-pointer rounded-lg border p-3 shadow-sm', selectedFlow && selectedFlow.id === fl.id ? 'border-primary bg-base-100' : 'border-base-300 bg-base-100']">
                                    <div class="flex items-center justify-between">
                                        <span class="font-bold text-sm">{{ fl.name }}</span>
                                        <span class="badge badge-xs">{{ fl.trigger }}</span>
                                    </div>
                                    <div class="mt-2 flex gap-1">
                                        <button @click.stop="runFlowNow(fl.id)" class="btn btn-xs btn-success btn-outline">Run</button>
                                        <button @click.stop="openEditItem(fl)" class="btn btn-xs btn-ghost">Edit</button>
                                        <button @click.stop="removeItem(fl.id)" class="btn btn-xs btn-ghost text-error">Delete</button>
                                    </div>
                                </div>
                            </div>

                            <div class="rounded-lg bg-base-100 p-4 shadow md:col-span-2">
                                <div v-if="selectedFlow">
                                    <h3 class="font-bold">Operations for: {{ selectedFlow.name }}</h3>
                                    <div class="mt-3 space-y-2">
                                        <div v-for="op in flowOperations" :key="op.id" class="flex items-center justify-between rounded border border-base-300 bg-base-200 p-2 text-xs">
                                            <div>
                                                <span class="badge badge-primary badge-xs mr-2">{{ op.type }}</span>
                                                <span class="font-mono font-bold">{{ op.key }}</span>
                                                <span class="ml-2 opacity-60">{{ JSON.stringify(op.options || {}) }}</span>
                                            </div>
                                            <button @click="deleteFlowOperation(op.id)" class="btn btn-ghost btn-xs text-error">Remove</button>
                                        </div>
                                        <div v-if="flowOperations.length === 0" class="py-4 text-center text-xs opacity-60">No operations yet. Add one below.</div>
                                    </div>
                                    <div class="mt-4 grid gap-2 border-t border-base-300 pt-3 sm:grid-cols-3">
                                        <input v-model="newOpKey" class="input input-bordered input-xs" placeholder="Operation key" />
                                        <select v-model="newOpType" class="select select-bordered select-xs">
                                            <option value="log">log</option>
                                            <option value="condition">condition</option>
                                            <option value="transform">transform</option>
                                            <option value="item-read">item-read</option>
                                            <option value="item-create">item-create</option>
                                            <option value="item-update">item-update</option>
                                            <option value="item-delete">item-delete</option>
                                            <option value="request">request</option>
                                            <option value="mail">mail</option>
                                            <option value="notification">notification</option>
                                            <option value="exec">exec</option>
                                            <option value="ai-text">ai-text</option>
                                            <option value="ai-image">ai-image</option>
                                        </select>
                                        <button @click="addFlowOperation" class="btn btn-secondary btn-xs">+ Add Operation</button>
                                    </div>
                                    <textarea v-model="newOpOptions" rows="2" class="textarea textarea-bordered textarea-xs mt-2 w-full font-mono" placeholder='{"message": "Hello"}'></textarea>
                                </div>
                                <div v-else class="py-12 text-center text-sm opacity-60">Select a flow on the left to inspect or add operations.</div>
                            </div>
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
                                <div v-if="activeCollection && fields.length > 0" class="mt-4">
                                    <div class="text-xs font-bold uppercase opacity-60 mb-2">Fields in {{ activeCollection }}</div>
                                    <div class="flex flex-wrap gap-1.5">
                                        <span v-for="f in fields" :key="f.field" class="badge badge-outline badge-sm gap-1">
                                            {{ f.field }} <span class="opacity-60">({{ f.type }})</span>
                                            <button v-if="f.field !== 'id' && f.field !== 'created' && f.field !== 'updated'" @click="deleteExistingField(f.field)" class="text-error hover:font-bold" title="Delete field">×</button>
                                        </span>
                                    </div>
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

                    <!-- Kanban Layout -->
                    <div v-else-if="activeLayout === 'kanban'" class="flex gap-4 overflow-x-auto pb-4">
                        <div v-for="col in kanbanColumns" :key="col.name" class="w-72 shrink-0 rounded-lg bg-base-100 p-3 shadow">
                            <div class="mb-3 flex items-center justify-between">
                                <span class="font-bold text-sm">{{ col.name }}</span>
                                <span class="badge badge-sm">{{ col.items.length }}</span>
                            </div>
                            <div class="space-y-2">
                                <div v-for="item in col.items" :key="item.id" @click="openEditItem(item)" class="cursor-pointer rounded border border-base-300 bg-base-200 p-3 hover:border-primary">
                                    <div class="font-medium text-sm truncate">{{ item.title || item.name || item.id }}</div>
                                    <div class="text-xs opacity-60 font-mono truncate">{{ item.id }}</div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Calendar Layout -->
                    <div v-else-if="activeLayout === 'calendar'" class="space-y-4">
                        <div v-for="grp in calendarGroups" :key="grp.date" class="rounded-lg bg-base-100 p-4 shadow">
                            <h3 class="mb-2 font-bold text-sm">{{ grp.date }}</h3>
                            <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                <div v-for="item in grp.items" :key="item.id" @click="openEditItem(item)" class="cursor-pointer rounded bg-base-200 p-2 text-sm hover:bg-base-300">
                                    {{ item.title || item.name || item.id }}
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Map Layout -->
                    <div v-else-if="activeLayout === 'map'" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        <div v-for="item in mapItems" :key="item.id" class="card bg-base-100 shadow">
                            <div class="card-body p-4">
                                <h3 class="card-title text-sm truncate">{{ item.title || item.name || item.id }}</h3>
                                <p v-if="item._lat !== undefined && item._lng !== undefined" class="font-mono text-xs opacity-70">
                                    📍 {{ item._lat }}, {{ item._lng }}
                                </p>
                                <p v-else class="text-xs opacity-50">No lat/lng coordinates</p>
                                <div class="card-actions justify-end pt-2">
                                    <a v-if="item._lat !== undefined && item._lng !== undefined"
                                        :href="'https://www.openstreetmap.org/?mlat=' + item._lat + '&mlon=' + item._lng + '#map=14/' + item._lat + '/' + item._lng"
                                        target="_blank" class="btn btn-outline btn-xs">Open Map</a>
                                    <button @click="openEditItem(item)" class="btn btn-ghost btn-xs">Edit</button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Items Table -->
                    <div v-else class="overflow-x-auto rounded-lg bg-base-100 shadow">
                        <table class="table table-zebra table-sm">
                            <thead>
                                <tr>
                                    <th class="w-8"><input type="checkbox" class="checkbox checkbox-xs" @change="toggleSelectAll" :checked="selectedIds.length > 0 && selectedIds.length === filteredItems.length" /></th>
                                    <th>ID</th>
                                    <th v-for="f in fields.slice(0, 5)" :key="f.field">{{ f.field }}</th>
                                    <th class="text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr v-for="item in filteredItems" :key="item.id">
                                    <td><input type="checkbox" class="checkbox checkbox-xs" :value="item.id" v-model="selectedIds" /></td>
                                    <td class="font-mono text-xs">{{ item.id }}</td>
                                    <td v-for="f in fields.slice(0, 5)" :key="f.field" class="max-w-xs truncate">
                                        <span v-if="f.meta?.interface === 'select-color' && item[f.field]" class="inline-block h-3 w-3 rounded-full align-middle mr-1" :style="{ backgroundColor: item[f.field] }"></span>
                                        {{ formatCellValue(item, f) }}
                                    </td>
                                    <td class="text-right">
                                        <button @click="moveItemOrder(item, -1)" class="btn btn-ghost btn-xs" title="Move Up">↑</button>
                                        <button @click="moveItemOrder(item, 1)" class="btn btn-ghost btn-xs" title="Move Down">↓</button>
                                        <button v-if="activeCollection === 'cms_flows'" @click="runFlowNow(item.id)" class="btn btn-ghost btn-xs text-success">Run</button>
                                        <button @click="openEditItem(item)" class="btn btn-ghost btn-xs">Edit</button>
                                        <button @click="removeItem(item.id)" class="btn btn-ghost btn-xs text-error">Delete</button>
                                    </td>
                                </tr>
                                <tr v-if="!loading && filteredItems.length === 0">
                                    <td :colspan="fields.slice(0, 5).length + 3" class="py-8 text-center opacity-60">No items found</td>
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
                            <div v-if="f.meta?.interface === 'presentation-divider'" class="divider text-xs font-bold uppercase">{{ f.meta?.options?.title || f.field }}</div>
                            <div v-else-if="f.meta?.interface === 'presentation-notice'" class="alert alert-info text-xs py-2">{{ f.meta?.options?.text || f.meta?.note || f.field }}</div>
                            <template v-else>
                                <label class="label py-1">
                                    <span class="label-text font-medium">{{ f.field }} <span v-if="f.meta?.required" class="text-error">*</span></span>
                                    <span class="label-text-alt opacity-60">{{ f.type }}</span>
                                </label>
                                <input v-if="f.type === 'bool'" v-model="itemForm[f.field]" type="checkbox" class="checkbox checkbox-sm" />
                                <input v-else-if="f.type === 'number'" v-model.number="itemForm[f.field]" type="number" class="input input-bordered input-sm w-full" />
                                <input v-else-if="f.type === 'date'" v-model="itemForm[f.field]" type="text" placeholder="YYYY-MM-DD HH:MM:SS" class="input input-bordered input-sm w-full" />
                                <select v-else-if="(f.meta?.interface === 'select-dropdown' || f.meta?.interface === 'select-radio') && f.meta?.options?.choices" v-model="itemForm[f.field]" class="select select-bordered select-sm w-full">
                                    <option v-for="ch in f.meta.options.choices" :key="ch.value || ch" :value="ch.value || ch">{{ ch.text || ch.value || ch }}</option>
                                </select>
                                <div v-else-if="f.type === 'file' || f.meta?.interface === 'file' || f.meta?.interface === 'file-image'" class="space-y-2">
                                    <select v-model="itemForm[f.field]" class="select select-bordered select-sm w-full">
                                        <option value="">-- Select File --</option>
                                        <option v-for="fo in fileOptions" :key="fo.id" :value="fo.id">{{ fo.title || fo.filename_download || fo.id }}</option>
                                    </select>
                                    <img v-if="itemForm[f.field] && fileOptions.some((x) => x.id === itemForm[f.field])" :src="sdk.getAssetUrl(itemForm[f.field], 200, 200)" class="h-20 w-20 rounded object-cover" />
                                </div>
                                <select v-else-if="(f.type === 'relation' || f.meta?.interface === 'select-dropdown-m2o') && relationOptionsMap[f.field]" v-model="itemForm[f.field]" class="select select-bordered select-sm w-full">
                                    <option value="">-- Select Related Item --</option>
                                    <option v-for="ro in relationOptionsMap[f.field]" :key="ro.id" :value="ro.id">{{ ro.title || ro.name || ro.email || ro.id }}</option>
                                </select>
                                <textarea v-else-if="f.type === 'editor' || f.type === 'json' || f.meta?.interface === 'input-code'" v-model="itemForm[f.field]" rows="3" class="textarea textarea-bordered textarea-sm w-full font-mono text-xs"></textarea>
                                <input v-else-if="f.meta?.interface === 'select-color'" v-model="itemForm[f.field]" type="color" class="input input-bordered input-sm w-20 p-1" />
                                <input v-else-if="f.meta?.interface === 'slider'" v-model.number="itemForm[f.field]" type="range" class="range range-sm" />
                                <input v-else-if="f.meta?.interface === 'input-hash'" v-model="itemForm[f.field]" type="password" class="input input-bordered input-sm w-full" />
                                <input v-else-if="f.meta?.interface === 'tags'" v-model="itemForm[f.field]" type="text" placeholder="Comma-separated tags" class="input input-bordered input-sm w-full" />
                                <input v-else v-model="itemForm[f.field]" type="text" class="input input-bordered input-sm w-full" />
                            </template>
                        </div>
                    </div>

                    <!-- Revisions, Versions & Comments (when editing existing item) -->
                    <div v-if="editingItem" class="mt-4 border-t border-base-300 pt-3">
                        <div class="grid gap-4 md:grid-cols-2">
                            <div>
                                <h4 class="mb-1 text-xs font-bold uppercase opacity-60">Revisions ({{ itemRevisions.length }})</h4>
                                <div class="max-h-28 space-y-1 overflow-y-auto text-xs">
                                    <div v-for="rev in itemRevisions" :key="rev.id" class="flex items-center justify-between gap-2 rounded bg-base-200 p-1.5 font-mono">
                                        <span class="truncate">{{ rev.created }} — {{ Object.keys(rev.delta || {}).join(', ') || 'snapshot' }}</span>
                                        <button @click="revertToRevision(rev.id)" class="btn btn-ghost btn-xs text-warning">Revert</button>
                                    </div>
                                    <div v-if="itemRevisions.length === 0" class="opacity-50">No revisions</div>
                                </div>
                                <h4 class="mb-1 mt-3 text-xs font-bold uppercase opacity-60">Versions ({{ itemVersions.length }})</h4>
                                <div class="max-h-24 space-y-1 overflow-y-auto text-xs">
                                    <div v-for="v in itemVersions" :key="v.id" class="flex items-center justify-between gap-2 rounded bg-base-200 p-1.5">
                                        <span class="truncate font-medium">{{ v.name || v.key }}</span>
                                        <button @click="promoteItemVersion(v.id)" class="btn btn-ghost btn-xs text-primary">Promote</button>
                                    </div>
                                </div>
                                <div class="join mt-2 w-full">
                                    <input v-model="newVersionName" class="input input-bordered input-xs join-item flex-1" placeholder="New draft version name..." />
                                    <button @click="createItemVersion" class="btn btn-outline btn-xs join-item">Save Draft</button>
                                </div>
                            </div>
                            <div>
                                <h4 class="mb-1 text-xs font-bold uppercase opacity-60">Comments ({{ itemComments.length }})</h4>
                                <div class="max-h-24 space-y-1 overflow-y-auto text-xs">
                                    <div v-for="c in itemComments" :key="c.id" class="rounded bg-base-200 p-1.5">{{ c.comment }}</div>
                                </div>
                                <div class="join mt-2 w-full">
                                    <input v-model="newCommentText" class="input input-bordered input-xs join-item flex-1" placeholder="Add comment..." />
                                    <button @click="postComment" class="btn btn-secondary btn-xs join-item">Post</button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="modal-action">
                        <button v-if="editingItem" @click="shareCurrentItem" class="btn btn-outline btn-sm mr-auto">Share Link</button>
                        <button v-if="editingItem" @click="duplicateItem(editingItem)" class="btn btn-outline btn-sm">Duplicate</button>
                        <button @click="showItemModal = false" class="btn btn-ghost btn-sm">Cancel</button>
                        <button @click="saveItem" class="btn btn-primary btn-sm">Save</button>
                    </div>
                </div>
            </dialog>

            <!-- Notifications Drawer Modal -->
            <dialog :class="['modal', { 'modal-open': showNotifications }]">
                <div class="modal-box max-w-md">
                    <h3 class="text-lg font-bold">Notifications</h3>
                    <div class="mt-3 max-h-80 space-y-2 overflow-y-auto">
                        <div v-for="n in notifications" :key="n.id" class="flex items-start justify-between rounded bg-base-200 p-3 text-sm">
                            <div>
                                <div class="font-bold">{{ n.subject }}</div>
                                <div class="text-xs opacity-70">{{ n.message }}</div>
                            </div>
                            <button @click="archiveNotification(n.id)" class="btn btn-ghost btn-xs">Archive</button>
                        </div>
                        <div v-if="notifications.length === 0" class="py-6 text-center text-sm opacity-60">Inbox empty</div>
                    </div>
                    <div class="modal-action">
                        <button @click="showNotifications = false" class="btn btn-sm">Close</button>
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

            <!-- Command Palette Modal (Cmd/Ctrl+K) -->
            <dialog :class="['modal', { 'modal-open': showCommandPalette }]">
                <div class="modal-box max-w-lg">
                    <h3 class="text-sm font-bold uppercase opacity-60">Command Palette</h3>
                    <input v-model="commandQuery" autofocus class="input input-bordered mt-2 w-full" placeholder="Jump to module or collection..." />
                    <ul class="menu mt-3 max-h-64 overflow-y-auto rounded bg-base-200 p-2">
                        <li v-for="entry in commandResults" :key="entry.label">
                            <a @click="runCommandItem(entry)">{{ entry.label }}</a>
                        </li>
                    </ul>
                    <div class="modal-action">
                        <button @click="showCommandPalette = false" class="btn btn-sm">Close</button>
                    </div>
                </div>
            </dialog>

            <!-- 2FA / TFA Setup Modal -->
            <dialog :class="['modal', { 'modal-open': showTfaModal }]">
                <div class="modal-box max-w-md">
                    <h3 class="text-lg font-bold">Two-Factor Authentication (TOTP)</h3>
                    <div v-if="tfaSecret" class="mt-3 space-y-2 text-xs">
                        <p>Add this secret to your authenticator app:</p>
                        <div class="rounded bg-base-200 p-2 font-mono break-all">{{ tfaSecret }}</div>
                        <div class="rounded bg-base-200 p-2 font-mono break-all opacity-70">{{ tfaOtpAuthUrl }}</div>
                    </div>
                    <label class="form-control mt-3">
                        <span class="label-text text-xs">Verification OTP Code</span>
                        <input v-model="tfaOtpCode" class="input input-bordered input-sm" placeholder="6-digit code" />
                    </label>
                    <div class="modal-action">
                        <button @click="confirmTfaDisable" class="btn btn-outline btn-error btn-sm">Disable 2FA</button>
                        <button @click="confirmTfaEnable" class="btn btn-primary btn-sm">Enable 2FA</button>
                        <button @click="showTfaModal = false" class="btn btn-ghost btn-sm">Close</button>
                    </div>
                </div>
            </dialog>

            <!-- Import File from URL Modal -->
            <dialog :class="['modal', { 'modal-open': showUrlImportModal }]">
                <div class="modal-box max-w-md">
                    <h3 class="text-lg font-bold">Import File from URL</h3>
                    <input v-model="importUrlInput" class="input input-bordered input-sm mt-3 w-full" placeholder="https://example.com/image.png" />
                    <input v-model="importUrlTitle" class="input input-bordered input-sm mt-2 w-full" placeholder="Optional title" />
                    <div class="modal-action">
                        <button @click="showUrlImportModal = false" class="btn btn-ghost btn-sm">Cancel</button>
                        <button @click="runUrlImport" class="btn btn-primary btn-sm">Import</button>
                    </div>
                </div>
            </dialog>

            <!-- Invite User Modal -->
            <dialog :class="['modal', { 'modal-open': showInviteModal }]">
                <div class="modal-box max-w-md">
                    <h3 class="text-lg font-bold">Invite User</h3>
                    <input v-model="inviteEmail" type="email" class="input input-bordered input-sm mt-3 w-full" placeholder="user@example.com" />
                    <input v-model="inviteRole" class="input input-bordered input-sm mt-2 w-full" placeholder="Optional Role ID" />
                    <div class="modal-action">
                        <button @click="showInviteModal = false" class="btn btn-ghost btn-sm">Cancel</button>
                        <button @click="sendUserInvite" class="btn btn-primary btn-sm">Send Invite</button>
                    </div>
                </div>
            </dialog>

            <!-- User Profile Modal -->
            <dialog :class="['modal', { 'modal-open': showProfileModal }]">
                <div class="modal-box max-w-md">
                    <h3 class="text-lg font-bold">My Profile</h3>
                    <div class="mt-3 space-y-2">
                        <input v-model="profileForm.first_name" class="input input-bordered input-sm w-full" placeholder="First Name" />
                        <input v-model="profileForm.last_name" class="input input-bordered input-sm w-full" placeholder="Last Name" />
                        <input v-model="profileForm.title" class="input input-bordered input-sm w-full" placeholder="Title" />
                        <input v-model="profileForm.language" class="input input-bordered input-sm w-full" placeholder="Language (e.g. en-US)" />
                    </div>
                    <div class="modal-action">
                        <button @click="showProfileModal = false" class="btn btn-ghost btn-sm">Cancel</button>
                        <button @click="saveProfile" class="btn btn-primary btn-sm">Save Profile</button>
                    </div>
                </div>
            </dialog>
        </div>
        `,
    };

    createApp(AdminApp).mount('#cms-admin-app');
})();
