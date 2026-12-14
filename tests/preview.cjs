// Local preview for the test Java, Go and Redis stack. Run with node tests/preview.cjs.
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs/promises');
const path = require('node:path');
const {createSecureContext} = require('node:tls');

const loopback = '127.0.0.1';
const apiMethods = new Map([
    ['/me', 'GET'], ['/uptime', 'GET'], ['/download', 'GET'],
    ['/fileEditors', 'POST'], ['/editor', 'POST'], ['/newFile', 'POST'], ['/file', 'POST'], ['/edit', 'POST'], ['/upload', 'POST'], ['/decode', 'POST']
]);
const mime = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
    '.ico': 'image/x-icon', '.png': 'image/png', '.gif': 'image/gif', '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf', '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2',
    '.otf': 'font/otf', '.eot': 'application/vnd.ms-fontobject', '.txt': 'text/plain; charset=utf-8'
};
const publicPaths = [
    /^\/(?:(?:index|file|user)\.html|favicon\.ico|assets\/LICENSE\.txt)$/,
    /^\/css\/\w[\w.-]*\.css$/, /^\/js\/(?:vendor\/)?\w[\w.-]*\.js$/,
    /^\/fonts\/\w[\w.-]*\.(?:eot|svg|otf|ttf|woff2?)$/,
    /^\/assets\/img\/\w[\w.-]*\.(?:gif|png|svg)$/, /^\/assets\/forms\/\w[\w.-]*\.pdf$/
];
const examplePath = /^\/examples\/(?:report|folder|summary-letter)\.pdf$/;

function port(value) {
    if (!/^[1-9]\d{0,4}$/.test(value) || Number(value) > 65535) throw new Error('Invalid port');
    return Number(value);
}

function send(res, status, body) {
    res.writeHead(status, {'Content-Type': 'text/plain; charset=utf-8'});
    res.end(body);
}

// Older browsers can establish the source through Origin or Referer instead of Fetch Metadata.
function fromPreview(req, origin) {
    const site = req.headers['sec-fetch-site'];
    const source = req.headers.origin;
    const referrer = req.headers.referer;
    if (site && site !== 'same-origin') return false;
    if (source && source !== origin) return false;
    if (referrer && URL.parse(referrer)?.origin !== origin) return false;
    return site === 'same-origin' || source === origin || Boolean(referrer);
}

function copyHeaders(headers, names) {
    return Object.fromEntries(names.filter(name => headers[name] !== undefined).map(name => [name, headers[name]]));
}

function proxy(req, res, transport, options, verifyOrigin) {
    const upstream = transport.request(options, remote => {
        remote.on('error', () => res.destroy());
        if (verifyOrigin) {
            // Go returns an HTTPS callback. Translate only its successful token callback to the preview.
            remote.resume();
            const location = URL.parse(remote.headers.location || '');
            const callback = 'https://' + verifyOrigin.host + '/user.html';
            if (remote.statusCode !== 303 || !location || location.href.split('#')[0] !== callback) {
                return send(res, 502, 'Local test sign-in failed. Check the Go service and dummy certificate.');
            }
            const fields = [...new URLSearchParams(location.hash.slice(1))];
            if (fields.length !== 1 || fields[0][0] !== 'token' || !/^[A-Za-z0-9._~+/-]+=*$/.test(fields[0][1])) {
                return send(res, 502, 'Invalid callback from the local Go service.');
            }
            res.setHeader('Referrer-Policy', 'no-referrer');
            res.writeHead(303, {Location: '/user.html#' + new URLSearchParams(fields)});
            return res.end();
        }
        res.writeHead(remote.statusCode, copyHeaders(remote.headers, ['content-type', 'content-disposition', 'content-length']));
        remote.pipe(res);
    });
    upstream.setTimeout(60000, () => upstream.destroy(new Error('Local upstream timed out')));
    upstream.on('error', () => {
        if (!res.headersSent && !res.destroyed) send(res, 502, 'Local service unavailable.');
        else res.destroy();
    });
    res.on('close', () => upstream.destroy());
    if (options.method === 'POST') req.pipe(upstream);
    else upstream.end();
}

async function start() {
    const env = process.env;
    const origin = new URL(env.NAVFIT_PREVIEW_ORIGIN || 'http://127.0.0.1:48329');
    if (origin.protocol !== 'http:' || origin.hostname !== loopback ||
        origin.href !== origin.origin + '/' || origin.username || origin.password) throw new Error('Invalid preview origin');
    const previewPort = port(origin.port || '80');
    const apiPort = port(env.NAVFIT_PREVIEW_API_PORT || '48331');
    const authPort = port(env.NAVFIT_PREVIEW_AUTH_PORT || '48332');
    if (new Set([previewPort, apiPort, authPort]).size !== 3) throw new Error('Ports must be distinct');
    const root = await fs.realpath(path.resolve(__dirname, '..'));
    const examples = env.NAVFIT_PREVIEW_EXAMPLES_DIR && await fs.realpath(env.NAVFIT_PREVIEW_EXAMPLES_DIR);
    const credentialPaths = await Promise.all(
        ['NAVFIT_PREVIEW_CA_FILE', 'NAVFIT_PREVIEW_CLIENT_CERT_FILE', 'NAVFIT_PREVIEW_CLIENT_KEY_FILE']
            .map(name => fs.realpath(env[name]))
    );
    const [ca, cert, key] = await Promise.all(credentialPaths.map(file => fs.readFile(file)));
    const tls = {ca, minVersion: 'TLSv1.2', rejectUnauthorized: true};
    const dummyClient = createSecureContext({...tls, cert, key});

    const server = http.createServer(async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Referrer-Policy', 'same-origin');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'DENY');
        const url = URL.parse(req.url, origin);
        if (req.headers.host !== origin.host || !url || !req.url.startsWith('/') ||
            req.url.startsWith('//') || url.origin !== origin.origin) return send(res, 403, 'Loopback requests only.');
        const route = url.pathname;
        try {
            const action = apiMethods.get(route) || ({'/verify': 'GET', '/logout': 'POST'})[route];
            if (action) {
                if (!fromPreview(req, origin.origin)) return send(res, 403, 'Open this action from the local preview.');
                if (req.method !== action) return send(res, 405, 'Method not allowed.');
                if (route === '/verify' || route === '/logout') {
                    if (url.search) return send(res, 400, 'Invalid local auth request.');
                    const verify = route === '/verify';
                    return proxy(req, res, https, {
                        hostname: loopback, port: authPort, path: route, method: action, agent: false,
                        ...tls, secureContext: verify ? dummyClient : undefined,
                        headers: verify ? {} : copyHeaders(req.headers, ['authorization'])
                    }, verify ? origin : undefined);
                }
                return proxy(req, res, http, {
                    hostname: loopback, port: apiPort, path: route + url.search, method: action, agent: false,
                    headers: copyHeaders(req.headers, ['authorization', 'accept', 'content-type', 'content-length'])
                });
            }
            if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed.');
            const name = route === '/' ? '/index.html' : route;
            const example = examples && examplePath.test(name);
            if (!example && !publicPaths.some(pattern => pattern.test(name))) return send(res, 404, 'Not found.');
            const file = example ? path.join(examples, path.basename(name)) : path.join(root, name);
            const real = await fs.realpath(file);
            if (path.relative(real, file) || credentialPaths.some(secret => !path.relative(secret, real))) {
                return send(res, 404, 'Not found.');
            }
            let body = await fs.readFile(real);
            if (name === '/js/constants.js') {
                body = Buffer.concat([body, Buffer.from('\nbackendBaseURL = authBaseURL = window.location.origin;\n')]);
            }
            if (example) res.setHeader('Content-Disposition', 'attachment; filename="' + path.basename(name) + '"');
            res.writeHead(200, {'Content-Type': mime[path.extname(real)], 'Content-Length': body.length});
            res.end(req.method === 'HEAD' ? undefined : body);
        } catch (error) {
            if (res.headersSent) res.destroy();
            else if (error.code === 'ENOENT') send(res, 404, 'Not found.');
            else send(res, 500, 'Preview request failed.');
        }
    });
    server.on('error', () => { console.error('Preview listener failed. Check the configured port.'); process.exitCode = 1; });
    server.listen(previewPort, loopback, () => console.log('Local NAVFIT preview at ' + origin.origin));
}

start().catch(() => {
    console.error('Preview setup failed. Check the loopback origin, ports, and test certificate paths.');
    process.exitCode = 1;
});
