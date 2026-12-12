/**
 * Directus-compatible Authentication, Password Reset, Invite Accept, and TOTP/TFA helpers.
 * Pure Goja-safe CommonJS module (also testable in Node.js).
 */

const { CMS_COLLECTIONS, CMS_ERROR_CODES } = require('./constants.js');
const { createCmsError } = require('./errors.js');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(bytes) {
    let bits = 0;
    let value = 0;
    let output = '';
    for (let i = 0; i < bytes.length; i++) {
        value = (value << 8) | (bytes[i] & 0xff);
        bits += 8;
        while (bits >= 5) {
            output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) {
        output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }
    return output;
}

function base32Decode(str) {
    const clean = String(str || '')
        .toUpperCase()
        .replace(/=+$/, '')
        .replace(/[^A-Z2-7]/g, '');
    let bits = 0;
    let value = 0;
    const out = [];
    for (let i = 0; i < clean.length; i++) {
        const idx = BASE32_ALPHABET.indexOf(clean[i]);
        if (idx === -1) continue;
        value = (value << 5) | idx;
        bits += 5;
        if (bits >= 8) {
            out.push((value >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }
    return out;
}

// Pure JS SHA-1 for RFC 6238 TOTP (Goja + Node safe)
function sha1Bytes(msgBytes) {
    const words = [];
    for (let i = 0; i < msgBytes.length; i++) {
        words[i >>> 2] = (words[i >>> 2] || 0) | ((msgBytes[i] & 0xff) << (24 - (i % 4) * 8));
    }
    const bitLen = msgBytes.length * 8;
    words[bitLen >>> 5] = (words[bitLen >>> 5] || 0) | (0x80 << (24 - (bitLen % 32)));
    words[(((bitLen + 64) >>> 9) << 4) + 15] = bitLen;

    let h0 = 0x67452301;
    let h1 = 0xefcdab89;
    let h2 = 0x98badcfe;
    let h3 = 0x10325476;
    let h4 = 0xc3d2e1f0;

    const w = new Array(80);
    for (let i = 0; i < words.length; i += 16) {
        for (let t = 0; t < 16; t++) w[t] = words[i + t] | 0;
        for (let t = 16; t < 80; t++) {
            const n = w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16];
            w[t] = (n << 1) | (n >>> 31);
        }
        let a = h0;
        let b = h1;
        let c = h2;
        let d = h3;
        let e = h4;
        for (let t = 0; t < 80; t++) {
            let f;
            let k;
            if (t < 20) {
                f = (b & c) | (~b & d);
                k = 0x5a827999;
            } else if (t < 40) {
                f = b ^ c ^ d;
                k = 0x6ed9eba1;
            } else if (t < 60) {
                f = (b & c) | (b & d) | (c & d);
                k = 0x8f1bbcdc;
            } else {
                f = b ^ c ^ d;
                k = 0xca62c1d6;
            }
            const temp = (((a << 5) | (a >>> 27)) + f + e + k + w[t]) | 0;
            e = d;
            d = c;
            c = (b << 30) | (b >>> 2);
            b = a;
            a = temp;
        }
        h0 = (h0 + a) | 0;
        h1 = (h1 + b) | 0;
        h2 = (h2 + c) | 0;
        h3 = (h3 + d) | 0;
        h4 = (h4 + e) | 0;
    }

    const digest = [];
    const hs = [h0, h1, h2, h3, h4];
    for (let i = 0; i < hs.length; i++) {
        digest.push((hs[i] >>> 24) & 0xff, (hs[i] >>> 16) & 0xff, (hs[i] >>> 8) & 0xff, hs[i] & 0xff);
    }
    return digest;
}

function hmacSha1(keyBytes, msgBytes) {
    const blockSize = 64;
    let key = keyBytes.slice();
    if (key.length > blockSize) key = sha1Bytes(key);
    while (key.length < blockSize) key.push(0);

    const oKeyPad = new Array(blockSize);
    const iKeyPad = new Array(blockSize);
    for (let i = 0; i < blockSize; i++) {
        oKeyPad[i] = key[i] ^ 0x5c;
        iKeyPad[i] = key[i] ^ 0x36;
    }
    const inner = sha1Bytes(iKeyPad.concat(msgBytes));
    return sha1Bytes(oKeyPad.concat(inner));
}

function generateTotpSecret(byteLength) {
    const len = byteLength || 20;
    const bytes = [];
    for (let i = 0; i < len; i++) {
        bytes.push(Math.floor(Math.random() * 256));
    }
    return base32Encode(bytes);
}

function computeTotp(secret, timeStepSeconds, nowMs) {
    const step = timeStepSeconds || 30;
    const counter = Math.floor((nowMs !== undefined ? nowMs : Date.now()) / 1000 / step);
    const counterBytes = [0, 0, 0, 0, 0, 0, 0, 0];
    let c = counter;
    for (let i = 7; i >= 0; i--) {
        counterBytes[i] = c & 0xff;
        c = Math.floor(c / 256);
    }
    const keyBytes = base32Decode(secret);
    const hmac = hmacSha1(keyBytes, counterBytes);
    const offset = hmac[hmac.length - 1] & 0x0f;
    const code =
        (((hmac[offset] & 0x7f) << 24) |
            ((hmac[offset + 1] & 0xff) << 16) |
            ((hmac[offset + 2] & 0xff) << 8) |
            (hmac[offset + 3] & 0xff)) %
        1000000;
    return String(code).padStart(6, '0');
}

function verifyTotp(secret, otp, windowSteps, nowMs) {
    if (!secret || !otp) return false;
    const cleanOtp = String(otp).trim();
    if (!/^\d{6}$/.test(cleanOtp)) return false;
    const w = windowSteps !== undefined ? windowSteps : 1;
    const now = nowMs !== undefined ? nowMs : Date.now();
    for (let delta = -w; delta <= w; delta++) {
        const candidate = computeTotp(secret, 30, now + delta * 30000);
        if (candidate === cleanOtp) return true;
    }
    return false;
}

function buildOtpAuthUrl(secret, email, issuer) {
    const label = encodeURIComponent(`${issuer || 'PocketCMS'}:${email || 'user'}`);
    const iss = encodeURIComponent(issuer || 'PocketCMS');
    return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
}

function randomString(length) {
    const len = Math.min(Math.max(parseInt(length || 32, 10) || 32, 1), 256);
    if (typeof $security !== 'undefined' && typeof $security.randomString === 'function') {
        return $security.randomString(len);
    }
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let out = '';
    for (let i = 0; i < len; i++) {
        out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
}

function generateHash(value) {
    const str = String(value || '');
    if (!str) throw createCmsError(CMS_ERROR_CODES.INVALID_PAYLOAD, 'String to hash is required', 400);
    if (typeof $security !== 'undefined' && typeof $security.sha256 === 'function') {
        const salt = randomString(16);
        return `sha256:${salt}:${$security.sha256(salt + str)}`;
    }
    const salt = randomString(16);
    const bytes = [];
    const combined = salt + str;
    for (let i = 0; i < combined.length; i++) bytes.push(combined.charCodeAt(i) & 0xff);
    const hex = sha1Bytes(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    return `sha1:${salt}:${hex}`;
}

function verifyHash(value, hash) {
    const str = String(value || '');
    const h = String(hash || '');
    const parts = h.split(':');
    if (parts.length !== 3) return false;
    const [alg, salt, expected] = parts;
    if (alg === 'sha256' && typeof $security !== 'undefined' && typeof $security.sha256 === 'function') {
        return $security.sha256(salt + str) === expected;
    }
    if (alg === 'sha1') {
        const bytes = [];
        const combined = salt + str;
        for (let i = 0; i < combined.length; i++) bytes.push(combined.charCodeAt(i) & 0xff);
        const actual = sha1Bytes(bytes)
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
        return actual === expected;
    }
    return false;
}

function sendMailSafe(toEmail, subject, html) {
    try {
        if (typeof $app !== 'undefined' && typeof $app.newMailClient === 'function') {
            const msg = new MailerMessage({
                from: { address: 'noreply@pocketcms.local', name: 'PocketCMS' },
                to: [{ address: toEmail }],
                subject,
                html,
            });
            $app.newMailClient().send(msg);
            return true;
        }
    } catch (_) {}
    return false;
}

module.exports = {
    base32Encode,
    base32Decode,
    generateTotpSecret,
    computeTotp,
    verifyTotp,
    buildOtpAuthUrl,
    randomString,
    generateHash,
    verifyHash,
    sendMailSafe,
};
