const { CMS_ERROR_CODES } = require('./constants.js');

/**
 * Create a Directus-style structured error object.
 * @param {string} code
 * @param {string} message
 * @param {number} [status=500]
 * @param {Record<string, any>} [extensions={}]
 */
function createCmsError(code, message, status, extensions) {
    const err = new Error(message || 'Unexpected error');
    err.code = code || CMS_ERROR_CODES.INTERNAL_SERVER_ERROR;
    err.status = typeof status === 'number' ? status : 500;
    err.extensions = Object.assign({ code: err.code }, extensions || {});
    return err;
}

/**
 * Format an Error or CmsError into Directus's `{ errors: [...] }` envelope.
 * @param {any} err
 */
function formatErrorResponse(err) {
    if (!err) {
        return {
            status: 500,
            body: {
                errors: [
                    {
                        message: 'Internal server error',
                        extensions: { code: CMS_ERROR_CODES.INTERNAL_SERVER_ERROR },
                    },
                ],
            },
        };
    }

    const status = typeof err.status === 'number' ? err.status : 500;
    const code = err.code || (err.extensions && err.extensions.code) || CMS_ERROR_CODES.INTERNAL_SERVER_ERROR;
    const extensions = Object.assign({ code }, err.extensions || {});

    return {
        status,
        body: {
            errors: [
                {
                    message: err.message || String(err),
                    extensions,
                },
            ],
        },
    };
}

/**
 * Send a formatted error response on a PocketBase request event.
 * @param {any} e
 * @param {any} err
 */
function sendCmsError(e, err) {
    const formatted = formatErrorResponse(err);
    return e.json(formatted.status, formatted.body);
}

module.exports = {
    createCmsError,
    formatErrorResponse,
    sendCmsError,
};
