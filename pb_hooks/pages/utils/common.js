/**
 * Barrel module re-exporting domain helpers for backward compatibility and AGENTS.md compliance.
 * Implementations live in `./blog.js`, `./seo.js`, `./analytics.js`, `./format.js`, `./pocket.js`, and `./http.js`.
 */
const blog = require("./blog.js");
const http = require("./http.js");

module.exports = Object.assign(
    {},
    blog,
    http
);
