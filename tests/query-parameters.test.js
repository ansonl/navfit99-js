const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function loadFrontend(address, saved = {}) {
    let url = new URL(address, 'https://frontend.test');
    const storage = new Map(Object.entries(saved));
    const requests = [];
    const events = [];
    const location = {
        get href() { return url.href; },
        get search() { return url.search; }
    };
    const history = {
        replaceState(state, title, href) {
            url = new URL(href);
            events.push('scrub');
        }
    };
    const element = {0: {files: []}};
    for (const method of ['show', 'hide', 'prop', 'text', 'click', 'on', 'ready', 'appendTo', 'attr']) {
        element[method] = () => element;
    }
    const jquery = () => element;
    jquery.ajax = options => {
        events.push('request'); requests.push(options);
        return {done() { return this; }, fail() { return this; }, always() { return this; }};
    };
    jquery.each = (array, fn) => array.forEach((value, index) => fn(index, value));
    const context = vm.createContext({
        URL, URLSearchParams, FormData, Blob, console,
        window: {location, history}, document: {location}, $: jquery,
        sessionStorage: {
            getItem(key) { return storage.get(key) ?? null; },
            setItem(key, value) { storage.set(key, value); },
            removeItem(key) { storage.delete(key); }
        },
        showErrorAlertWithText() {}
    });
    function load(script) {
        const filename = path.join(__dirname, '..', 'js', script);
        vm.runInContext(readFileSync(filename, 'utf8'), context, {filename});
    }
    for (const script of ['constants.js', 'sharedButtonSetup.js', 'new-navfit.js', 'upload-navfit.js', 'user.js', 'file.js']) load(script);
    return {app: context, storage, requests, events, location};
}

test('user callback consumes the fragment immediately and /me provides the display identity', () => {
    const {app, storage, requests, events, location} = loadFrontend('/user.html?fileUUID=keep#token=session-abc',
        {user: 'previous name'});
    assert.equal(location.href, 'https://frontend.test/user.html?fileUUID=keep');
    assert.deepEqual(events, ['scrub']);
    assert.deepEqual(Object.fromEntries(storage), {token: 'session-abc'});
    let profile;
    app.loadSession(me => { profile = me; });
    assert.deepEqual(events, ['scrub', 'request']);
    assert.equal(requests[0].url, app.backendBaseURL + '/me');
    assert.equal(requests[0].type, 'GET');
    assert.equal(requests[0].headers.Authorization, 'Bearer session-abc');
    const identity = {pivId: '0000000001123454', commonName: 'R&D = QA + 1'};
    requests[0].success(identity);
    assert.deepEqual(profile, identity);
    assert.deepEqual(Object.fromEntries(storage), {token: 'session-abc'});
});

test('an old or malformed PIV identity cannot initialize the signed-in file list', () => {
    for (const fields of [{dodId: '0000000001'}, {pivId: '0000000001'}, {pivId: 1234567890123456}]) {
        const {app, requests} = loadFrontend('/user.html', {token: 'session-abc'});
        app.loadSession(() => assert.fail('invalid profile initialized the file list'));
        requests[0].success({...fields, commonName: 'Test editor'});
    }
});

test('a query token or a fragment on another page cannot create a session', () => {
    for (const url of ['/user.html?user=someone&token=obsolete', '/file.html#token=other']) {
        const {app, storage, requests} = loadFrontend(url);
        let profile;
        app.loadSession(me => { profile = me; });
        assert.equal(profile, null);
        assert.equal(storage.size, 0);
        assert.equal(requests.length, 0);
    }
});

test('malformed callbacks and failed identity checks never initialize guest operations', () => {
    for (const fragment of ['token=', 'token=one&token=two', 'token=has%20space']) {
        const {app, storage, requests, location} = loadFrontend('/user.html#' + fragment, {token: 'existing'});
        app.loadSession(() => assert.fail('malformed login initialized the page'));
        assert.equal(new URL(location.href).hash, '');
        assert.equal(storage.get('token'), 'existing');
        assert.equal(requests.length, 0);
    }
    const {app, requests, storage} = loadFrontend('/user.html', {token: 'expired'});
    app.loadSession(() => assert.fail('invalid token initialized the page'));
    requests[0].error({status: 401});
    assert.equal(storage.get('token'), 'expired');
    assert.equal(requests.length, 1);
});

test('file operations and logout send a bearer header and only the application data', async () => {
    const {app, requests, storage} = loadFrontend('/file.html?fileUUID=test-file', {token: 'session-abc'});
    app.loadEditorNavfitsFromServer({commonName: 'R&D'});
    app.newFileButtonClicked();
    app.loadFoldersFromServer();
    app.executeDeleteNavFit();
    app.uploadFile();
    for (const [i, route] of ['/editor', '/newFile', '/file', '/edit', '/upload'].entries()) {
        const req = requests[i];
        assert.equal(req.url, app.backendBaseURL + route);
        assert.deepEqual(Object.entries(req.headers), [['Authorization', 'Bearer session-abc']]);
        const fields = req.data instanceof FormData ? [...req.data.keys()] : Object.keys(req.data || {});
        for (const field of ['user', 'editorID', 'authToken', 'token']) assert.ok(!fields.includes(field));
    }
    app.fetch = async (url, options) => {
        assert.equal(url.href, app.backendBaseURL + '/download?fileUUID=test-file');
        assert.equal(options.headers.Authorization, 'Bearer session-abc');
        return new Response('saved', {headers: {'Content-Type': 'application/msaccess'}});
    };
    assert.equal(await (await app.downloadNavfit('test-file')).text(), 'saved');
    let loggedOut = false;
    app.logout(() => { loggedOut = true; });
    const logout = requests.at(-1);
    assert.equal(logout.url, app.authBaseURL + '/logout');
    assert.equal(logout.type, 'POST');
    assert.equal(logout.data, undefined);
    assert.equal(logout.headers.Authorization, 'Bearer session-abc');
    logout.success();
    assert.ok(loggedOut);
    assert.equal(storage.has('token'), false);
});

test('anonymous file actions omit the Authorization header and preserve legacy file links', () => {
    const {app, requests} = loadFrontend('/file.html?empty=&uuid=public-test');
    assert.equal(app.getUrlParameter('missing'), undefined);
    assert.equal(app.getUrlParameter('empty'), '');
    assert.equal(app.getFileUUID(), 'public-test');
    app.newFileButtonClicked();
    assert.deepEqual(Object.entries(requests[0].headers), []);
});
