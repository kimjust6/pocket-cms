module.exports = function (api) {
    const jsSdkPlugin = require(`${__hooks}/lib/vendor/pocketpages-plugin-js-sdk.js`);
    const ejsPlugin = require(`${__hooks}/lib/vendor/pocketpages-plugin-ejs.js`);
    return {
        plugins: [
            {
                name: 'pocketpages-plugin-js-sdk',
                fn: jsSdkPlugin.default ?? jsSdkPlugin,
                options: {
                    // Use the regular SDK instead of JSVM
                    sdk: 'pocketbase',
                },
            },
            {
                name: 'pocketpages-plugin-ejs',
                fn: ejsPlugin.default ?? ejsPlugin,
            },
            {
                name: 'status-responder',
                fn: () => ({
                    name: 'status-responder',
                    onResponse: ({ content, api }) => {
                        const status = api.status || api.data?.status || 200;
                        api.response.html(status, content);
                        return true;
                    },
                }),
            },
        ],
        debug:
            (typeof $app !== 'undefined' && typeof $app.isDev === 'function' && $app.isDev()) ||
            (typeof process !== 'undefined' && process?.env?.DEBUG === 'true'),
    }
}
