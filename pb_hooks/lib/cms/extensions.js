/**
 * Convention-based Extension Loader for pocket-cms.
 * Scans `pb_hooks/extensions/*.js` and registers exported hooks or operations.
 */

function loadCmsExtensions(hooksDir) {
    const loaded = [];
    try {
        if (typeof $os === 'undefined' || typeof $os.readDir !== 'function') return loaded;
        const extDir = `${hooksDir || __hooks}/extensions`;
        let entries = [];
        try {
            entries = $os.readDir(extDir) || [];
        } catch (_) {
            return loaded;
        }
        for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            const name = entry && typeof entry.name === 'function' ? entry.name() : entry && entry.name;
            if (!name || !String(name).endsWith('.js')) continue;
            try {
                const mod = require(`${extDir}/${name}`);
                if (typeof mod === 'function') {
                    mod({ app: typeof $app !== 'undefined' ? $app : null });
                } else if (mod && typeof mod.register === 'function') {
                    mod.register({ app: typeof $app !== 'undefined' ? $app : null });
                }
                loaded.push(String(name));
            } catch (_) {}
        }
    } catch (_) {}
    return loaded;
}

module.exports = {
    loadCmsExtensions,
};
