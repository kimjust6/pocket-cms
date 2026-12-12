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

            // Pagination, Sorting & Column Visibility
            const currentPage = ref(1);
            const pageSize = ref(25);
            const totalCount = ref(0);
            const filterCount = ref(0);
            const sortField = ref('');
            const visibleColumnsMap = ref({});
            const showColumnPicker = ref(false);
            let searchDebounceTimer = null;

            // Toasts
            const toasts = ref([]);
            function notify(message, type) {
                const id = Date.now() + Math.random();
                toasts.value.push({ id, message, type: type || 'success' });
                setTimeout(() => {
                    toasts.value = toasts.value.filter((t) => t.id !== id);
                }, 3500);
            }

            // Modals
            const showItemModal = ref(false);
            const rawJsonMode = ref(false);
            const editingItem = ref(null);
            const itemForm = ref({});
            const itemJsonText = ref('{}');
            const editorPreviewMap = ref({});

            const showBatchEditModal = ref(false);
            const batchEditField = ref('');
            const batchEditValue = ref('');

            const showShareModal = ref(false);
            const sharePassword = ref('');
            const shareCreatedUrl = ref('');

            const showVersionCompareModal = ref(false);
            const versionCompareData = ref(null);

            const previewFileItem = ref(null);
            const isDraggingFile = ref(false);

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
            const newFieldRequired = ref(false);
            const newFieldNote = ref('');
            const newFieldInterface = ref('');
            const newFieldChoices = ref('');
            const collectionMetaForm = ref({ icon: '', note: '', singleton: false, hidden: false, sort_field: '', archive_field: '' });
            const collectionRelations = ref([]);
            const showPermissionMatrix = ref(false);
            const rbacPolicyList = ref([]);
            const rbacSelectedPolicy = ref('');
            const rbacPermissions = ref([]);
            const o2mRelatedList = ref([]);
            const newRelManyField = ref('');
            const newRelOneCollection = ref('');
            const serverInfoData = ref(null);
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
            const visibleFields = computed(() => {
                const selected = visibleColumnsMap.value[activeCollection.value];
                if (selected && selected.length > 0) {
                    return fields.value.filter((f) => selected.includes(f.field));
                }
                const nonSys = fields.value.filter((f) => !SYSTEM_SKIP_FIELDS[f.field] && !f.meta?.hidden);
                return (nonSys.length > 0 ? nonSys : fields.value).slice(0, 6);
            });
            const totalPages = computed(() => Math.max(1, Math.ceil((filterCount.value || items.value.length || 1) / pageSize.value)));
            const filteredItems = computed(() => {
                let list = items.value;
                if (activeModule.value === 'files' && activeFolderId.value) {
                    list = list.filter((item) => item.folder === activeFolderId.value);
                }
                return list;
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

            function buildItemQuery() {
                const q = {
                    limit: pageSize.value,
                    page: currentPage.value,
                    meta: ['total_count', 'filter_count'],
                };
                if (sortField.value) q.sort = sortField.value;
                if (searchQuery.value.trim()) q.search = searchQuery.value.trim();
                return q;
            }

            async function loadCollectionData(colName, resetPage) {
                if (activeCollection.value !== colName || resetPage) {
                    currentPage.value = 1;
                    selectedIds.value = [];
                }
                activeCollection.value = colName;
                const colMeta = collections.value.find((c) => c.collection === colName)?.meta || {};
                collectionMetaForm.value = {
                    icon: colMeta.icon || '',
                    note: colMeta.note || '',
                    singleton: Boolean(colMeta.singleton),
                    hidden: Boolean(colMeta.hidden),
                    sort_field: colMeta.sort_field || '',
                    archive_field: colMeta.archive_field || '',
                };
                loading.value = true;
                errorMsg.value = '';
                stopRealtime();
                try {
                    const query = buildItemQuery();
                    const [flds, res] = await Promise.all([
                        sdk.readFields(colName),
                        sdk.readItems(colName, query),
                    ]);
                    fields.value = flds;
                    items.value = res.data || [];
                    totalCount.value = res.meta?.total_count ?? items.value.length;
                    filterCount.value = res.meta?.filter_count ?? items.value.length;
                    if (activeModule.value === 'settings' && settingsTab.value === 'data-model') {
                        loadCollectionRelations(colName);
                    }
                    unsubscribeRealtime = sdk.subscribe(colName, () => {
                        sdk.readItems(colName, buildItemQuery()).then((r) => {
                            if (activeCollection.value === colName) {
                                items.value = r.data || [];
                                totalCount.value = r.meta?.total_count ?? items.value.length;
                                filterCount.value = r.meta?.filter_count ?? items.value.length;
                            }
                        }).catch(() => { });
                    });
                } catch (err) {
                    errorMsg.value = err.message || String(err);
                    items.value = [];
                } finally {
                    loading.value = false;
                }
            }

            async function loadCollectionRelations(colName) {
                try {
                    const res = await sdk.readItems('cms_relations', {
                        filter: { many_collection: { _eq: colName } },
                        limit: 50,
                    });
                    collectionRelations.value = res.data || [];
                } catch (_) {
                    collectionRelations.value = [];
                }
            }

            function toggleSort(fieldName) {
                if (sortField.value === fieldName) sortField.value = '-' + fieldName;
                else if (sortField.value === '-' + fieldName) sortField.value = '';
                else sortField.value = fieldName;
                currentPage.value = 1;
                if (activeCollection.value) loadCollectionData(activeCollection.value);
            }

            function onSearchInput() {
                if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
                searchDebounceTimer = setTimeout(() => {
                    currentPage.value = 1;
                    if (activeCollection.value) loadCollectionData(activeCollection.value);
                }, 300);
            }

            function goToPage(page) {
                const target = Math.max(1, Math.min(totalPages.value, page));
                if (target === currentPage.value) return;
                currentPage.value = target;
                if (activeCollection.value) loadCollectionData(activeCollection.value);
            }

            function changePageSize() {
                currentPage.value = 1;
                if (activeCollection.value) loadCollectionData(activeCollection.value);
            }

            function toggleColumnVisibility(fieldName) {
                const col = activeCollection.value;
                if (!col) return;
                const current = visibleColumnsMap.value[col]
                    ? visibleColumnsMap.value[col].slice()
                    : visibleFields.value.map((f) => f.field);
                const idx = current.indexOf(fieldName);
                if (idx >= 0) {
                    if (current.length > 1) current.splice(idx, 1);
                } else {
                    current.push(fieldName);
                }
                visibleColumnsMap.value = Object.assign({}, visibleColumnsMap.value, { [col]: current });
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
                    notify('Folder created');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function deleteFolder(folderId) {
                if (!confirm('Delete this folder?')) return;
                try {
                    await sdk.deleteItem('cms_folders', folderId);
                    if (activeFolderId.value === folderId) activeFolderId.value = '';
                    await loadFolders();
                    notify('Folder deleted');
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

            async function uploadFilesList(fileList) {
                if (!fileList || fileList.length === 0) return;
                errorMsg.value = '';
                loading.value = true;
                try {
                    for (let i = 0; i < fileList.length; i++) {
                        await sdk.uploadFile(fileList[i], activeFolderId.value ? { folder: activeFolderId.value } : undefined);
                    }
                    await loadCollectionData('cms_files');
                    notify(`Uploaded ${fileList.length} file(s)`);
                } catch (err) {
                    errorMsg.value = err.message || 'Upload failed';
                } finally {
                    loading.value = false;
                }
            }

            async function handleFileUpload(evt) {
                const files = evt.target && evt.target.files;
                await uploadFilesList(files);
                if (evt.target) evt.target.value = '';
            }

            async function handleFileDrop(evt) {
                isDraggingFile.value = false;
                const files = evt.dataTransfer && evt.dataTransfer.files;
                await uploadFilesList(files);
            }

            async function inlineFileUpload(fieldName, evt) {
                const file = evt.target && evt.target.files && evt.target.files[0];
                if (!file) return;
                try {
                    const uploaded = await sdk.uploadFile(file);
                    const fRes = await sdk.readItems('cms_files', { limit: 100 });
                    fileOptions.value = fRes.data || [];
                    if (uploaded && uploaded.id) itemForm.value[fieldName] = uploaded.id;
                    notify('File uploaded and selected');
                } catch (err) {
                    errorMsg.value = err.message || 'Upload failed';
                } finally {
                    evt.target.value = '';
                }
            }

            async function loadRbacMatrix() {
                showPermissionMatrix.value = true;
                try {
                    const [polRes, permRes] = await Promise.all([
                        sdk.readItems('cms_policies', { limit: 100 }),
                        sdk.readItems('cms_permissions', { limit: 500 }),
                    ]);
                    rbacPolicyList.value = polRes.data || [];
                    rbacPermissions.value = permRes.data || [];
                    if (!rbacSelectedPolicy.value && rbacPolicyList.value.length > 0) {
                        rbacSelectedPolicy.value = rbacPolicyList.value[0].id;
                    }
                } catch (err) {
                    notify(err.message, 'error');
                }
            }

            function findPolicyPerm(colName, action) {
                return rbacPermissions.value.find(
                    (p) => p.policy === rbacSelectedPolicy.value && p.collection === colName && p.action === action
                );
            }

            async function togglePolicyPerm(colName, action) {
                if (!rbacSelectedPolicy.value) return;
                const existing = findPolicyPerm(colName, action);
                try {
                    if (existing) {
                        await sdk.deleteItem('cms_permissions', existing.id);
                        rbacPermissions.value = rbacPermissions.value.filter((p) => p.id !== existing.id);
                    } else {
                        const created = await sdk.createItem('cms_permissions', {
                            policy: rbacSelectedPolicy.value,
                            collection: colName,
                            action,
                            fields: ['*'],
                        });
                        rbacPermissions.value.push(created);
                    }
                } catch (err) {
                    notify(err.message, 'error');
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
                o2mRelatedList.value = [];
                showItemModal.value = true;
                loadPickerOptions();
                try {
                    const o2mRes = await sdk.readItems('cms_relations', {
                        filter: { one_collection: { _eq: activeCollection.value } },
                        limit: 20,
                    });
                    const o2mRels = o2mRes.data || [];
                    const relGroups = [];
                    for (const rel of o2mRels) {
                        if (!rel.many_collection || !rel.many_field) continue;
                        const childRes = await sdk.readItems(rel.many_collection, {
                            filter: { [rel.many_field]: { _eq: item.id } },
                            limit: 20,
                        });
                        relGroups.push({
                            collection: rel.many_collection,
                            field: rel.many_field,
                            items: childRes.data || [],
                        });
                    }
                    o2mRelatedList.value = relGroups;
                } catch (_) {}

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
                    notify('Version promoted to main');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function saveToItemVersion(versionId) {
                try {
                    await sdk.saveVersion(versionId, Object.assign({}, itemForm.value));
                    notify('Saved current form to version');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function compareItemVersion(versionId) {
                try {
                    versionCompareData.value = await sdk.compareVersion(versionId);
                    showVersionCompareModal.value = true;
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
                    notify('Selected items deleted');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            function openBatchEdit() {
                if (selectedIds.value.length === 0) return;
                batchEditField.value = editableFields.value[0] ? editableFields.value[0].field : '';
                batchEditValue.value = '';
                showBatchEditModal.value = true;
            }

            async function runBatchEdit() {
                if (!batchEditField.value || selectedIds.value.length === 0) return;
                try {
                    let val = batchEditValue.value;
                    const fMeta = editableFields.value.find((f) => f.field === batchEditField.value);
                    if (fMeta && fMeta.type === 'bool') val = val === 'true' || val === true;
                    else if (fMeta && (fMeta.type === 'number' || fMeta.type === 'integer')) val = Number(val);
                    await sdk.updateItems(activeCollection.value, selectedIds.value, { [batchEditField.value]: val });
                    showBatchEditModal.value = false;
                    selectedIds.value = [];
                    await loadCollectionData(activeCollection.value);
                    notify('Batch update applied');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function exportData(format) {
                if (!activeCollection.value) return;
                try {
                    const rows = await sdk.exportItems(activeCollection.value);
                    const list = Array.isArray(rows) ? rows : (rows && rows.data ? rows.data : []);
                    let content = '';
                    let mime = 'application/json';
                    let ext = 'json';
                    if (format === 'csv') {
                        const headers = list.length > 0 ? Object.keys(list[0]) : fields.value.map((f) => f.field);
                        const esc = (v) => {
                            const s = v === null || v === undefined ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v));
                            return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
                        };
                        content = [headers.join(','), ...list.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
                        mime = 'text/csv;charset=utf-8';
                        ext = 'csv';
                    } else {
                        content = JSON.stringify(list, null, 2);
                    }
                    const blob = new Blob([content], { type: mime });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${activeCollection.value}.${ext}`;
                    a.click();
                    URL.revokeObjectURL(url);
                    notify(`Exported ${list.length} items as ${ext.toUpperCase()}`);
                } catch (err) {
                    errorMsg.value = err.message || 'Export failed';
                }
            }

            async function deleteBookmark(id) {
                try {
                    await sdk.deleteItem('cms_presets', id);
                    presets.value = presets.value.filter((p) => p.id !== id);
                    notify('Bookmark removed');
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
                    notify('2FA enabled successfully!');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function confirmTfaDisable() {
                try {
                    await sdk.tfaDisable(tfaOtpCode.value);
                    showTfaModal.value = false;
                    notify('2FA disabled.');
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

            function openShareModal() {
                if (!editingItem.value) return;
                sharePassword.value = '';
                shareCreatedUrl.value = '';
                showShareModal.value = true;
            }

            async function createShareLink() {
                if (!editingItem.value) return;
                try {
                    const created = await sdk.createItem('cms_shares', {
                        name: `${activeCollection.value}:${editingItem.value.id}`,
                        collection: activeCollection.value,
                        item: editingItem.value.id,
                        password: sharePassword.value || '',
                    });
                    shareCreatedUrl.value = `${window.location.origin}/shared/${created.id}`;
                    notify('Share link created');
                } catch (err) {
                    errorMsg.value = err.message || 'Failed to create share link';
                }
            }

            async function copyText(text) {
                try {
                    await navigator.clipboard.writeText(text);
                    notify('Copied to clipboard');
                } catch (_) {
                    notify('Copy failed — select and copy manually', 'warning');
                }
            }

            function insertMarkdown(fieldName, before, after) {
                const cur = String(itemForm.value[fieldName] || '');
                itemForm.value[fieldName] = `${cur}${cur && !cur.endsWith('\n') ? '\n' : ''}${before}text${after || ''}`;
            }

            function renderSimpleMarkdown(text) {
                const esc = String(text || '')
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;');
                return esc
                    .replace(/^### (.+)$/gm, '<h3 class="text-base font-bold">$1</h3>')
                    .replace(/^## (.+)$/gm, '<h2 class="text-lg font-bold">$1</h2>')
                    .replace(/^# (.+)$/gm, '<h1 class="text-xl font-bold">$1</h1>')
                    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
                    .replace(/\*(.+?)\*/g, '<em>$1</em>')
                    .replace(/`([^`]+)`/g, '<code class="rounded bg-base-300 px-1 font-mono text-xs">$1</code>')
                    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" class="link link-primary">$1</a>')
                    .replace(/\n/g, '<br />');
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
                    const meta = {
                        required: Boolean(newFieldRequired.value),
                        note: newFieldNote.value.trim() || undefined,
                        interface: newFieldInterface.value || undefined,
                    };
                    if (newFieldChoices.value.trim()) {
                        meta.options = {
                            choices: newFieldChoices.value.split(',').map((s) => s.trim()).filter(Boolean).map((v) => ({ text: v, value: v })),
                        };
                        if (!meta.interface) meta.interface = 'select-dropdown';
                    }
                    await sdk.createField(activeCollection.value, {
                        field: newFieldName.value.trim(),
                        type: newFieldType.value,
                        meta,
                    });
                    newFieldName.value = '';
                    newFieldRequired.value = false;
                    newFieldNote.value = '';
                    newFieldInterface.value = '';
                    newFieldChoices.value = '';
                    await loadCollectionData(activeCollection.value);
                    notify('Field added');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function saveCollectionMeta() {
                if (!activeCollection.value) return;
                try {
                    await sdk.updateCollection(activeCollection.value, { meta: Object.assign({}, collectionMetaForm.value) });
                    await bootstrap();
                    notify('Collection metadata updated');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function createNewRelation() {
                if (!activeCollection.value || !newRelManyField.value.trim() || !newRelOneCollection.value.trim()) return;
                try {
                    await sdk.createItem('cms_relations', {
                        many_collection: activeCollection.value,
                        many_field: newRelManyField.value.trim(),
                        one_collection: newRelOneCollection.value.trim(),
                    });
                    newRelManyField.value = '';
                    newRelOneCollection.value = '';
                    await loadCollectionRelations(activeCollection.value);
                    notify('Relation created');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function deleteRelation(id) {
                try {
                    await sdk.deleteItem('cms_relations', id);
                    await loadCollectionRelations(activeCollection.value);
                    notify('Relation deleted');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function downloadSchemaSnapshot() {
                try {
                    const snap = await sdk.snapshotSchema();
                    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'pocket-cms-schema-snapshot.json';
                    a.click();
                    URL.revokeObjectURL(url);
                    notify('Schema snapshot downloaded');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function saveProjectSettings() {
                try {
                    settings.value = await sdk.updateSettings({
                        project_name: settings.value.project_name,
                        project_color: settings.value.project_color,
                        project_url: settings.value.project_url,
                        public_note: settings.value.public_note,
                        default_language: settings.value.default_language,
                        default_appearance: settings.value.default_appearance,
                        auth_login_attempts: Number(settings.value.auth_login_attempts || 25),
                        custom_css: settings.value.custom_css || '',
                    });
                    notify('Project settings saved');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function loadServerInfo() {
                try {
                    serverInfoData.value = await sdk.serverInfo();
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function runClearCache() {
                try {
                    await sdk.clearCache();
                    notify('Server cache cleared');
                } catch (err) {
                    errorMsg.value = err.message;
                }
            }

            async function runFlowNow(flowId) {
                try {
                    await sdk.triggerFlow(flowId, { manual: true });
                    notify('Flow triggered successfully');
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
                openShareModal,
                createShareLink,
                copyText,
                showShareModal,
                sharePassword,
                shareCreatedUrl,
                toasts,
                notify,
                currentPage,
                pageSize,
                totalCount,
                filterCount,
                totalPages,
                sortField,
                visibleFields,
                visibleColumnsMap,
                showColumnPicker,
                toggleSort,
                onSearchInput,
                goToPage,
                changePageSize,
                toggleColumnVisibility,
                showBatchEditModal,
                batchEditField,
                batchEditValue,
                openBatchEdit,
                runBatchEdit,
                exportData,
                deleteBookmark,
                deleteFolder,
                handleFileDrop,
                inlineFileUpload,
                previewFileItem,
                isDraggingFile,
                editorPreviewMap,
                insertMarkdown,
                renderSimpleMarkdown,
                saveToItemVersion,
                compareItemVersion,
                showVersionCompareModal,
                versionCompareData,
                newFieldRequired,
                newFieldNote,
                newFieldInterface,
                newFieldChoices,
                collectionMetaForm,
                collectionRelations,
                showPermissionMatrix,
                rbacPolicyList,
                rbacSelectedPolicy,
                rbacPermissions,
                o2mRelatedList,
                loadRbacMatrix,
                findPolicyPerm,
                togglePolicyPerm,
                newRelManyField,
                newRelOneCollection,
                saveCollectionMeta,
                createNewRelation,
                deleteRelation,
                downloadSchemaSnapshot,
                serverInfoData,
                loadServerInfo,
                runClearCache,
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
                            <li v-for="p in presets" :key="p.id" class="flex-row items-center justify-between">
                                <a class="flex-1 truncate" @click="loadPreset(p)">🔖 {{ p.bookmark || p.collection }}</a>
                                <button @click.stop="deleteBookmark(p.id)" class="btn btn-ghost btn-xs text-error px-1" title="Delete bookmark">×</button>
                            </li>
                        </ul>
                    </div>
                </aside>

                <!-- Folder Tree Sidebar (Files Module) -->
                <aside v-else-if="activeModule === 'files'" class="w-60 border-r border-base-300 bg-base-100 p-4">
                    <h2 class="mb-3 text-xs font-bold uppercase opacity-60">Folders</h2>
                    <ul class="menu menu-sm p-0">
                        <li><a :class="{ active: !activeFolderId }" @click="activeFolderId = ''">📁 All Files</a></li>
                        <li v-for="fld in folders" :key="fld.id" class="flex-row items-center justify-between">
                            <a class="flex-1 truncate" :class="{ active: activeFolderId === fld.id }" @click="activeFolderId = fld.id">📂 {{ fld.name }}</a>
                            <button @click.stop="deleteFolder(fld.id)" class="btn btn-ghost btn-xs text-error px-1" title="Delete folder">×</button>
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
                            <input v-if="activeModule !== 'settings'" v-model="searchQuery" @input="onSearchInput" class="input input-bordered input-sm w-48" placeholder="Search items..." />
                            <div v-if="activeModule !== 'settings' && activeModule !== 'insights'" class="join">
                                <button @click="activeLayout = 'tabular'" :class="['btn btn-sm join-item', activeLayout === 'tabular' ? 'btn-active' : 'btn-outline']">Table</button>
                                <button @click="activeLayout = 'cards'" :class="['btn btn-sm join-item', activeLayout === 'cards' ? 'btn-active' : 'btn-outline']">Cards</button>
                                <button @click="activeLayout = 'kanban'" :class="['btn btn-sm join-item', activeLayout === 'kanban' ? 'btn-active' : 'btn-outline']">Kanban</button>
                                <button @click="activeLayout = 'calendar'" :class="['btn btn-sm join-item', activeLayout === 'calendar' ? 'btn-active' : 'btn-outline']">Calendar</button>
                                <button @click="activeLayout = 'map'" :class="['btn btn-sm join-item', activeLayout === 'map' ? 'btn-active' : 'btn-outline']">Map</button>
                            </div>
                            <div v-if="activeLayout === 'tabular' && activeModule !== 'settings' && activeModule !== 'insights' && fields.length > 0" class="relative">
                                <button @click="showColumnPicker = !showColumnPicker" class="btn btn-outline btn-sm">Columns ({{ visibleFields.length }})</button>
                                <div v-if="showColumnPicker" class="absolute right-0 z-30 mt-1 w-56 rounded-lg border border-base-300 bg-base-100 p-3 shadow-xl">
                                    <div class="mb-2 flex items-center justify-between text-xs font-bold uppercase opacity-60">
                                        <span>Visible Columns</span>
                                        <button @click="showColumnPicker = false" class="btn btn-ghost btn-xs">✕</button>
                                    </div>
                                    <div class="max-h-52 space-y-1 overflow-y-auto">
                                        <label v-for="f in fields" :key="f.field" class="flex cursor-pointer items-center gap-2 text-xs">
                                            <input type="checkbox" class="checkbox checkbox-xs" :checked="visibleFields.some((vf) => vf.field === f.field)" @change="toggleColumnVisibility(f.field)" />
                                            <span class="truncate">{{ f.field }}</span>
                                        </label>
                                    </div>
                                </div>
                            </div>
                            <label v-if="activeModule === 'files'" class="btn btn-secondary btn-sm cursor-pointer">
                                Upload File
                                <input type="file" multiple class="hidden" @change="handleFileUpload" />
                            </label>
                            <button v-if="activeModule === 'files'" @click="showUrlImportModal = true" class="btn btn-outline btn-sm">Import URL</button>
                            <button v-if="activeModule === 'users'" @click="showInviteModal = true" class="btn btn-secondary btn-sm">Invite User</button>
                            <button v-if="selectedIds.length > 0 && activeModule !== 'settings'" @click="openBatchEdit" class="btn btn-warning btn-sm">
                                Edit ({{ selectedIds.length }})
                            </button>
                            <button v-if="selectedIds.length > 0 && activeModule !== 'settings'" @click="batchDeleteSelected" class="btn btn-error btn-sm">
                                Delete ({{ selectedIds.length }})
                            </button>
                            <button v-if="activeCollection && activeModule !== 'settings'" @click="saveBookmark" class="btn btn-ghost btn-sm" title="Save Bookmark">🔖</button>
                            <button v-if="activeCollection && activeModule !== 'settings'" @click="showImportModal = true" class="btn btn-outline btn-sm">Import</button>
                            <div v-if="activeCollection && activeModule !== 'settings'" class="join">
                                <button @click="exportData('json')" class="btn btn-outline btn-sm join-item">Export JSON</button>
                                <button @click="exportData('csv')" class="btn btn-outline btn-sm join-item">CSV</button>
                            </div>
                            <button v-if="activeCollection && activeModule !== 'settings'" @click="openCreateItem" class="btn btn-primary btn-sm">+ Create Item</button>
                        </div>
                    </div>

                    <!-- Drag & Drop Upload Zone (Files Module) -->
                    <div v-if="activeModule === 'files'"
                        @dragover.prevent="isDraggingFile = true"
                        @dragleave.prevent="isDraggingFile = false"
                        @drop.prevent="handleFileDrop"
                        :class="['mb-4 rounded-lg border-2 border-dashed p-4 text-center text-xs transition-colors', isDraggingFile ? 'border-primary bg-primary/10' : 'border-base-300 opacity-70']">
                        Drag &amp; drop files here to upload to {{ activeFolderId ? 'selected folder' : 'All Files' }}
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
                            <a :class="['tab', { 'tab-active': settingsTab === 'system' }]" @click="settingsTab = 'system'; loadServerInfo()">System</a>
                        </div>

                        <div v-if="settingsTab === 'data-model'" class="grid gap-6 lg:grid-cols-2">
                            <div class="card bg-base-100 shadow">
                                <div class="card-body">
                                    <div class="flex items-center justify-between">
                                        <h2 class="card-title">Data Model</h2>
                                        <button @click="downloadSchemaSnapshot" class="btn btn-outline btn-xs">Snapshot JSON</button>
                                    </div>
                                    <div class="join mb-2">
                                        <input v-model="newCollectionName" class="input input-bordered join-item input-sm flex-1" placeholder="New collection name" />
                                        <button @click="createNewCollection" class="btn btn-primary btn-sm join-item">Create</button>
                                    </div>
                                    <div v-if="activeCollection" class="divider">Add Field to {{ activeCollection }}</div>
                                    <div v-if="activeCollection" class="space-y-2">
                                        <div class="flex gap-2">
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
                                        <div class="grid gap-2 sm:grid-cols-3">
                                            <select v-model="newFieldInterface" class="select select-bordered select-xs">
                                                <option value="">Default Interface</option>
                                                <option value="select-dropdown">Select Dropdown</option>
                                                <option value="select-radio">Radio Group</option>
                                                <option value="select-color">Color Picker</option>
                                                <option value="slider">Slider</option>
                                                <option value="tags">Tags</option>
                                                <option value="input-code">Code Editor</option>
                                                <option value="input-hash">Password / Hash</option>
                                                <option value="file">File</option>
                                                <option value="file-image">Image</option>
                                            </select>
                                            <input v-model="newFieldNote" class="input input-bordered input-xs" placeholder="Field note / hint" />
                                            <label class="flex cursor-pointer items-center gap-2 text-xs">
                                                <input v-model="newFieldRequired" type="checkbox" class="checkbox checkbox-xs" />
                                                <span>Required</span>
                                            </label>
                                        </div>
                                        <input v-model="newFieldChoices" class="input input-bordered input-xs w-full" placeholder="Optional comma-separated choices (e.g. draft, published, archived)" />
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

                            <div v-if="activeCollection" class="space-y-4">
                                <div class="card bg-base-100 shadow">
                                    <div class="card-body">
                                        <h3 class="card-title text-base">Collection Settings ({{ activeCollection }})</h3>
                                        <div class="grid gap-2 sm:grid-cols-2">
                                            <input v-model="collectionMetaForm.icon" class="input input-bordered input-xs" placeholder="Icon (e.g. article)" />
                                            <input v-model="collectionMetaForm.sort_field" class="input input-bordered input-xs" placeholder="Sort field (e.g. sort)" />
                                            <input v-model="collectionMetaForm.archive_field" class="input input-bordered input-xs" placeholder="Archive field (e.g. status)" />
                                            <input v-model="collectionMetaForm.note" class="input input-bordered input-xs" placeholder="Collection note" />
                                        </div>
                                        <div class="mt-2 flex gap-4 text-xs">
                                            <label class="flex cursor-pointer items-center gap-2">
                                                <input v-model="collectionMetaForm.singleton" type="checkbox" class="checkbox checkbox-xs" />
                                                <span>Singleton</span>
                                            </label>
                                            <label class="flex cursor-pointer items-center gap-2">
                                                <input v-model="collectionMetaForm.hidden" type="checkbox" class="checkbox checkbox-xs" />
                                                <span>Hidden</span>
                                            </label>
                                        </div>
                                        <div class="card-actions justify-end pt-2">
                                            <button @click="saveCollectionMeta" class="btn btn-primary btn-xs">Save Metadata</button>
                                        </div>
                                    </div>
                                </div>

                                <div class="card bg-base-100 shadow">
                                    <div class="card-body">
                                        <h3 class="card-title text-base">Relations ({{ collectionRelations.length }})</h3>
                                        <div class="space-y-1 text-xs">
                                            <div v-for="rel in collectionRelations" :key="rel.id" class="flex items-center justify-between rounded bg-base-200 p-2">
                                                <span class="font-mono">{{ rel.many_collection }}.{{ rel.many_field }} → {{ rel.one_collection }}</span>
                                                <button @click="deleteRelation(rel.id)" class="btn btn-ghost btn-xs text-error">Remove</button>
                                            </div>
                                            <div v-if="collectionRelations.length === 0" class="opacity-60">No relations configured.</div>
                                        </div>
                                        <div class="mt-2 flex gap-2">
                                            <input v-model="newRelManyField" class="input input-bordered input-xs flex-1" placeholder="Field (e.g. author)" />
                                            <input v-model="newRelOneCollection" class="input input-bordered input-xs flex-1" placeholder="Target collection (e.g. users)" />
                                            <button @click="createNewRelation" class="btn btn-secondary btn-xs">+ Relation</button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div v-else-if="settingsTab === 'rbac'" class="space-y-4">
                            <div class="flex flex-wrap gap-2">
                                <button v-for="rc in ['cms_roles', 'cms_policies', 'cms_access', 'cms_permissions']" :key="rc"
                                    @click="showPermissionMatrix = false; loadCollectionData(rc)"
                                    :class="['btn btn-xs', !showPermissionMatrix && activeCollection === rc ? 'btn-primary' : 'btn-outline']">
                                    {{ rc }}
                                </button>
                                <button @click="loadRbacMatrix" :class="['btn btn-xs', showPermissionMatrix ? 'btn-primary' : 'btn-outline']">Permission Matrix</button>
                                <button v-if="!showPermissionMatrix" @click="openCreateItem" class="btn btn-primary btn-xs ml-auto">+ Add {{ activeCollection }}</button>
                            </div>
                            <div v-if="showPermissionMatrix" class="space-y-3 rounded-lg bg-base-100 p-4 shadow">
                                <div class="flex items-center gap-3">
                                    <span class="text-xs font-bold uppercase opacity-60">Policy:</span>
                                    <select v-model="rbacSelectedPolicy" class="select select-bordered select-xs">
                                        <option v-for="pol in rbacPolicyList" :key="pol.id" :value="pol.id">{{ pol.name || pol.id }}</option>
                                    </select>
                                </div>
                                <div class="overflow-x-auto">
                                    <table class="table table-xs">
                                        <thead>
                                            <tr><th>Collection</th><th>Create</th><th>Read</th><th>Update</th><th>Delete</th><th>Share</th></tr>
                                        </thead>
                                        <tbody>
                                            <tr v-for="c in collections" :key="c.collection">
                                                <td class="font-mono">{{ c.collection }}</td>
                                                <td v-for="act in ['create', 'read', 'update', 'delete', 'share']" :key="act">
                                                    <input type="checkbox" class="checkbox checkbox-xs"
                                                        :checked="Boolean(findPolicyPerm(c.collection, act))"
                                                        @change="togglePolicyPerm(c.collection, act)" />
                                                </td>
                                            </tr>
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                            <div v-else class="overflow-x-auto rounded-lg bg-base-100 shadow">
                                <table class="table table-zebra table-sm">
                                    <thead>
                                        <tr>
                                            <th>ID</th>
                                            <th v-for="f in visibleFields" :key="f.field">{{ f.field }}</th>
                                            <th class="text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        <tr v-for="item in items" :key="item.id">
                                            <td class="font-mono text-xs">{{ item.id }}</td>
                                            <td v-for="f in visibleFields" :key="f.field" class="max-w-xs truncate">{{ item[f.field] }}</td>
                                            <td class="text-right">
                                                <button @click="openEditItem(item)" class="btn btn-ghost btn-xs">Edit</button>
                                                <button @click="removeItem(item.id)" class="btn btn-ghost btn-xs text-error">Delete</button>
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <div v-else-if="settingsTab === 'project'" class="card max-w-xl bg-base-100 shadow">
                            <div class="card-body">
                                <h2 class="card-title">Project Settings</h2>
                                <div class="grid gap-3 sm:grid-cols-2">
                                    <label class="form-control">
                                        <span class="label-text text-xs">Project Name</span>
                                        <input v-model="settings.project_name" class="input input-bordered input-sm" />
                                    </label>
                                    <label class="form-control">
                                        <span class="label-text text-xs">Project Color</span>
                                        <input v-model="settings.project_color" class="input input-bordered input-sm" />
                                    </label>
                                    <label class="form-control">
                                        <span class="label-text text-xs">Project URL</span>
                                        <input v-model="settings.project_url" class="input input-bordered input-sm" placeholder="https://example.com" />
                                    </label>
                                    <label class="form-control">
                                        <span class="label-text text-xs">Default Language</span>
                                        <input v-model="settings.default_language" class="input input-bordered input-sm" />
                                    </label>
                                    <label class="form-control">
                                        <span class="label-text text-xs">Default Appearance</span>
                                        <select v-model="settings.default_appearance" class="select select-bordered select-sm">
                                            <option value="dark">Dark</option>
                                            <option value="light">Light (Nord)</option>
                                        </select>
                                    </label>
                                    <label class="form-control">
                                        <span class="label-text text-xs">Max Login Attempts</span>
                                        <input v-model.number="settings.auth_login_attempts" type="number" class="input input-bordered input-sm" />
                                    </label>
                                </div>
                                <label class="form-control mt-2">
                                    <span class="label-text text-xs">Public Note</span>
                                    <input v-model="settings.public_note" class="input input-bordered input-sm" />
                                </label>
                                <label class="form-control mt-2">
                                    <span class="label-text text-xs">Custom CSS</span>
                                    <textarea v-model="settings.custom_css" rows="3" class="textarea textarea-bordered textarea-xs font-mono"></textarea>
                                </label>
                                <button @click="saveProjectSettings" class="btn btn-primary btn-sm mt-4">Save Settings</button>
                            </div>
                        </div>

                        <div v-else class="card max-w-xl bg-base-100 shadow">
                            <div class="card-body space-y-4">
                                <h2 class="card-title">System &amp; API Diagnostics</h2>
                                <div v-if="serverInfoData" class="rounded bg-base-200 p-3 font-mono text-xs">
                                    <div>Version: {{ serverInfoData.version }}</div>
                                    <div>Project: {{ serverInfoData.project?.project_name }}</div>
                                </div>
                                <div class="flex flex-wrap gap-2">
                                    <button @click="runClearCache" class="btn btn-warning btn-sm">Clear Server Cache</button>
                                    <a href="/api/cms/server/specs/oas" target="_blank" class="btn btn-outline btn-sm">OpenAPI 3.0 Spec</a>
                                    <a href="/api/cms/server/health" target="_blank" class="btn btn-outline btn-sm">Health Check</a>
                                    <button @click="downloadSchemaSnapshot" class="btn btn-outline btn-sm">Download Schema Snapshot</button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Cards Layout -->
                    <div v-else-if="activeLayout === 'cards'" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <div v-for="item in filteredItems" :key="item.id" class="card bg-base-100 shadow">
                            <figure v-if="activeCollection === 'cms_files' && item.type && item.type.startsWith('image/')" @click="previewFileItem = item" class="h-36 cursor-pointer bg-base-300">
                                <img :src="sdk.getAssetUrl(item.id, 400, 400)" :alt="item.title || item.filename_download" class="h-full w-full object-cover" />
                            </figure>
                            <div class="card-body p-4">
                                <h3 class="card-title truncate text-sm">{{ item.title || item.name || item.filename_download || item.id }}</h3>
                                <p class="truncate text-xs opacity-60">{{ item.status || item.type || item.collection || item.id }}</p>
                                <div class="card-actions justify-end pt-2">
                                    <button v-if="activeCollection === 'cms_files'" @click="previewFileItem = item" class="btn btn-ghost btn-xs">Preview</button>
                                    <button v-if="activeCollection === 'cms_files'" @click="copyText(sdk.getAssetUrl(item.id))" class="btn btn-ghost btn-xs">Copy URL</button>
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
                                    <th class="cursor-pointer select-none" @click="toggleSort('id')">
                                        ID <span v-if="sortField === 'id'">↑</span><span v-else-if="sortField === '-id'">↓</span>
                                    </th>
                                    <th v-for="f in visibleFields" :key="f.field" class="cursor-pointer select-none" @click="toggleSort(f.field)">
                                        {{ f.field }}
                                        <span v-if="sortField === f.field">↑</span>
                                        <span v-else-if="sortField === '-' + f.field">↓</span>
                                    </th>
                                    <th class="text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr v-for="item in filteredItems" :key="item.id">
                                    <td><input type="checkbox" class="checkbox checkbox-xs" :value="item.id" v-model="selectedIds" /></td>
                                    <td class="font-mono text-xs">{{ item.id }}</td>
                                    <td v-for="f in visibleFields" :key="f.field" class="max-w-xs truncate">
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
                                    <td :colspan="visibleFields.length + 3" class="py-8 text-center opacity-60">No items found</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>

                    <!-- Pagination Footer -->
                    <div v-if="activeModule !== 'settings' && activeModule !== 'insights' && activeCollection" class="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs opacity-80">
                        <div>
                            Showing {{ filteredItems.length }} of {{ filterCount || totalCount }} items (Page {{ currentPage }} of {{ totalPages }})
                        </div>
                        <div class="flex items-center gap-2">
                            <select v-model.number="pageSize" @change="changePageSize" class="select select-bordered select-xs">
                                <option :value="25">25 / page</option>
                                <option :value="50">50 / page</option>
                                <option :value="100">100 / page</option>
                            </select>
                            <div class="join">
                                <button @click="goToPage(currentPage - 1)" :disabled="currentPage <= 1" class="btn btn-outline btn-xs join-item">Prev</button>
                                <button @click="goToPage(currentPage + 1)" :disabled="currentPage >= totalPages" class="btn btn-outline btn-xs join-item">Next</button>
                            </div>
                        </div>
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
                                    <div class="flex gap-2">
                                        <select v-model="itemForm[f.field]" class="select select-bordered select-sm flex-1">
                                            <option value="">-- Select File --</option>
                                            <option v-for="fo in fileOptions" :key="fo.id" :value="fo.id">{{ fo.title || fo.filename_download || fo.id }}</option>
                                        </select>
                                        <label class="btn btn-outline btn-sm cursor-pointer">
                                            Upload
                                            <input type="file" class="hidden" @change="inlineFileUpload(f.field, $event)" />
                                        </label>
                                    </div>
                                    <img v-if="itemForm[f.field] && fileOptions.some((x) => x.id === itemForm[f.field])" :src="sdk.getAssetUrl(itemForm[f.field], 200, 200)" class="h-20 w-20 rounded object-cover" />
                                </div>
                                <select v-else-if="(f.type === 'relation' || f.meta?.interface === 'select-dropdown-m2o') && relationOptionsMap[f.field]" v-model="itemForm[f.field]" class="select select-bordered select-sm w-full">
                                    <option value="">-- Select Related Item --</option>
                                    <option v-for="ro in relationOptionsMap[f.field]" :key="ro.id" :value="ro.id">{{ ro.title || ro.name || ro.email || ro.id }}</option>
                                </select>
                                <div v-else-if="f.type === 'editor' || f.meta?.interface === 'input-rich-text-md'" class="space-y-1">
                                    <div class="flex flex-wrap items-center gap-1 rounded-t border border-base-300 bg-base-200 p-1">
                                        <button type="button" @click="insertMarkdown(f.field, '**', '**')" class="btn btn-ghost btn-xs font-bold">B</button>
                                        <button type="button" @click="insertMarkdown(f.field, '*', '*')" class="btn btn-ghost btn-xs italic">I</button>
                                        <button type="button" @click="insertMarkdown(f.field, '## ', '')" class="btn btn-ghost btn-xs">H2</button>
                                        <button type="button" @click="insertMarkdown(f.field, '- ', '')" class="btn btn-ghost btn-xs">List</button>
                                        <button type="button" @click="insertMarkdown(f.field, '\`', '\`')" class="btn btn-ghost btn-xs font-mono">Code</button>
                                        <button type="button" @click="insertMarkdown(f.field, '[', '](https://)')" class="btn btn-ghost btn-xs">Link</button>
                                        <button type="button" @click="editorPreviewMap[f.field] = !editorPreviewMap[f.field]" class="btn btn-outline btn-xs ml-auto">
                                            {{ editorPreviewMap[f.field] ? 'Write' : 'Preview' }}
                                        </button>
                                    </div>
                                    <div v-if="editorPreviewMap[f.field]" class="prose prose-sm max-w-none rounded-b border border-t-0 border-base-300 bg-base-100 p-3 text-sm" v-html="renderSimpleMarkdown(itemForm[f.field])"></div>
                                    <textarea v-else v-model="itemForm[f.field]" rows="5" class="textarea textarea-bordered textarea-sm w-full rounded-t-none font-mono text-xs"></textarea>
                                </div>
                                <textarea v-else-if="f.type === 'json' || f.meta?.interface === 'input-code'" v-model="itemForm[f.field]" rows="3" class="textarea textarea-bordered textarea-sm w-full font-mono text-xs"></textarea>
                                <input v-else-if="f.meta?.interface === 'select-color'" v-model="itemForm[f.field]" type="color" class="input input-bordered input-sm w-20 p-1" />
                                <input v-else-if="f.meta?.interface === 'slider'" v-model.number="itemForm[f.field]" type="range" class="range range-sm" />
                                <input v-else-if="f.meta?.interface === 'input-hash'" v-model="itemForm[f.field]" type="password" class="input input-bordered input-sm w-full" />
                                <input v-else-if="f.meta?.interface === 'tags'" v-model="itemForm[f.field]" type="text" placeholder="Comma-separated tags" class="input input-bordered input-sm w-full" />
                                <input v-else v-model="itemForm[f.field]" type="text" class="input input-bordered input-sm w-full" />
                            </template>
                        </div>
                    </div>

                    <!-- O2M Related Items (when editing existing item) -->
                    <div v-if="editingItem && o2mRelatedList.length > 0" class="mt-4 border-t border-base-300 pt-3">
                        <h4 class="mb-2 text-xs font-bold uppercase opacity-60">Related Items (O2M)</h4>
                        <div class="space-y-2">
                            <div v-for="grp in o2mRelatedList" :key="grp.collection + grp.field" class="rounded bg-base-200 p-2 text-xs">
                                <div class="font-bold mb-1">{{ grp.collection }} ({{ grp.items.length }})</div>
                                <div class="flex flex-wrap gap-1">
                                    <span v-for="ci in grp.items" :key="ci.id" class="badge badge-sm badge-outline">{{ ci.title || ci.name || ci.id }}</span>
                                </div>
                            </div>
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
                                    <div v-for="v in itemVersions" :key="v.id" class="flex items-center justify-between gap-1 rounded bg-base-200 p-1.5">
                                        <span class="truncate font-medium">{{ v.name || v.key }}</span>
                                        <div class="flex shrink-0 gap-1">
                                            <button @click="saveToItemVersion(v.id)" class="btn btn-ghost btn-xs" title="Save current form to version">Save</button>
                                            <button @click="compareItemVersion(v.id)" class="btn btn-ghost btn-xs" title="Compare with main">Diff</button>
                                            <button @click="promoteItemVersion(v.id)" class="btn btn-ghost btn-xs text-primary">Promote</button>
                                        </div>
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
                        <button v-if="editingItem" @click="openShareModal" class="btn btn-outline btn-sm mr-auto">Share Link</button>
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

            <!-- Batch Edit Modal -->
            <dialog :class="['modal', { 'modal-open': showBatchEditModal }]">
                <div class="modal-box max-w-md">
                    <h3 class="text-lg font-bold">Batch Edit ({{ selectedIds.length }} items)</h3>
                    <div class="mt-3 space-y-3">
                        <label class="form-control">
                            <span class="label-text text-xs">Field to update</span>
                            <select v-model="batchEditField" class="select select-bordered select-sm w-full">
                                <option v-for="f in editableFields" :key="f.field" :value="f.field">{{ f.field }} ({{ f.type }})</option>
                            </select>
                        </label>
                        <label class="form-control">
                            <span class="label-text text-xs">New Value</span>
                            <input v-model="batchEditValue" class="input input-bordered input-sm w-full" placeholder="Enter value..." />
                        </label>
                    </div>
                    <div class="modal-action">
                        <button @click="showBatchEditModal = false" class="btn btn-ghost btn-sm">Cancel</button>
                        <button @click="runBatchEdit" class="btn btn-primary btn-sm">Apply to {{ selectedIds.length }} items</button>
                    </div>
                </div>
            </dialog>

            <!-- Share Link Modal -->
            <dialog :class="['modal', { 'modal-open': showShareModal }]">
                <div class="modal-box max-w-md">
                    <h3 class="text-lg font-bold">Share Item</h3>
                    <div v-if="!shareCreatedUrl" class="mt-3 space-y-3">
                        <label class="form-control">
                            <span class="label-text text-xs">Optional Password</span>
                            <input v-model="sharePassword" type="password" class="input input-bordered input-sm w-full" placeholder="Leave blank for public" />
                        </label>
                        <div class="modal-action">
                            <button @click="showShareModal = false" class="btn btn-ghost btn-sm">Cancel</button>
                            <button @click="createShareLink" class="btn btn-primary btn-sm">Create Share Link</button>
                        </div>
                    </div>
                    <div v-else class="mt-3 space-y-3">
                        <div class="join w-full">
                            <input :value="shareCreatedUrl" readonly class="input input-bordered input-sm join-item flex-1 font-mono text-xs" />
                            <button @click="copyText(shareCreatedUrl)" class="btn btn-primary btn-sm join-item">Copy</button>
                        </div>
                        <div class="modal-action">
                            <button @click="showShareModal = false" class="btn btn-sm">Done</button>
                        </div>
                    </div>
                </div>
            </dialog>

            <!-- Version Compare Modal -->
            <dialog :class="['modal', { 'modal-open': showVersionCompareModal }]">
                <div class="modal-box max-w-2xl">
                    <h3 class="text-lg font-bold">Version Comparison</h3>
                    <div v-if="versionCompareData" class="mt-3 space-y-3 text-xs">
                        <div v-if="versionCompareData.outdated" class="alert alert-warning py-2">Main item was updated after this version was created.</div>
                        <div class="grid gap-3 md:grid-cols-2">
                            <div>
                                <div class="mb-1 font-bold uppercase opacity-60">Main</div>
                                <pre class="max-h-64 overflow-auto rounded bg-base-200 p-2 font-mono">{{ JSON.stringify(versionCompareData.main, null, 2) }}</pre>
                            </div>
                            <div>
                                <div class="mb-1 font-bold uppercase opacity-60">Version Delta</div>
                                <pre class="max-h-64 overflow-auto rounded bg-base-200 p-2 font-mono">{{ JSON.stringify(versionCompareData.delta, null, 2) }}</pre>
                            </div>
                        </div>
                    </div>
                    <div class="modal-action">
                        <button @click="showVersionCompareModal = false" class="btn btn-sm">Close</button>
                    </div>
                </div>
            </dialog>

            <!-- File Preview Modal -->
            <dialog :class="['modal', { 'modal-open': Boolean(previewFileItem) }]">
                <div v-if="previewFileItem" class="modal-box max-w-2xl">
                    <h3 class="text-lg font-bold truncate">{{ previewFileItem.title || previewFileItem.filename_download || previewFileItem.id }}</h3>
                    <div class="mt-3 flex flex-col items-center gap-3">
                        <img v-if="previewFileItem.type && previewFileItem.type.startsWith('image/')" :src="sdk.getAssetUrl(previewFileItem.id)" class="max-h-80 rounded object-contain" />
                        <video v-else-if="previewFileItem.type && previewFileItem.type.startsWith('video/')" :src="sdk.getAssetUrl(previewFileItem.id)" controls class="max-h-80 w-full rounded"></video>
                        <audio v-else-if="previewFileItem.type && previewFileItem.type.startsWith('audio/')" :src="sdk.getAssetUrl(previewFileItem.id)" controls class="w-full"></audio>
                        <div v-else class="rounded bg-base-200 p-4 text-xs font-mono w-full">
                            <div>Type: {{ previewFileItem.type || 'unknown' }}</div>
                            <div>Size: {{ previewFileItem.filesize || 0 }} bytes</div>
                        </div>
                    </div>
                    <div class="modal-action">
                        <button @click="copyText(sdk.getAssetUrl(previewFileItem.id))" class="btn btn-outline btn-sm mr-auto">Copy Asset URL</button>
                        <a :href="sdk.getAssetUrl(previewFileItem.id)" target="_blank" download class="btn btn-outline btn-sm">Download</a>
                        <button @click="previewFileItem = null" class="btn btn-sm">Close</button>
                    </div>
                </div>
            </dialog>

            <!-- Toast Notifications -->
            <div class="toast toast-end toast-bottom z-50">
                <div v-for="t in toasts" :key="t.id" :class="['alert py-2 text-sm shadow-lg', t.type === 'warning' ? 'alert-warning' : 'alert-success']">
                    <span>{{ t.message }}</span>
                </div>
            </div>
        </div>
        `,
    };

    createApp(AdminApp).mount('#cms-admin-app');
})();
