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
        get origin() { return url.origin; },
        get search() { return url.search; }
    };
    const history = {
        replaceState(state, title, href) {
            url = new URL(href);
            events.push('scrub');
        }
    };
    const element = {0: {files: []}};
    for (const method of ['show', 'hide', 'prop', 'text', 'addClass', 'click', 'on', 'ready', 'appendTo', 'attr']) {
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
    for (const script of ['constants.js', 'sharedButtonSetup.js', 'new-navfit.js', 'user.js', 'report-detail-utilities.js', 'file.js']) load(script);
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
    const identity = {dodId: '0000000001', commonName: 'R&D = QA + 1'};
    requests[0].success(identity);
    assert.deepEqual(profile, identity);
    assert.deepEqual(Object.fromEntries(storage), {token: 'session-abc'});
});

test('the signed-in file list requires a 10-digit DoD ID string from /me', () => {
    const invalid = [{pivId: '0000000001123454'}, {dodId: '0000000001123454'},
        {dodId: '000000001'}, {dodId: '000000000X'}, {dodId: 1234567890}];
    for (const fields of invalid) {
        const {app, requests} = loadFrontend('/user.html', {token: 'session-abc'});
        let failed = false;
        app.loadSession(() => assert.fail('invalid profile initialized the file list'), () => { failed = true; });
        requests[0].success({...fields, commonName: 'Test editor'});
        assert.ok(failed);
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
    const {app, requests, storage} = loadFrontend('/file.html?fileUUID=feef4123-5678-4abc-8def-0123456789ab', {token: 'session-abc'});
    app.loadEditorNavfitsFromServer();
    app.newFileButtonClicked();
    app.loadFoldersFromServer();
    app.executeDeleteNavFit();
    app.uploadFile();
    assert.equal(requests.length, 4, 'Cancelling the file picker does not start an upload');
    app.uploadFile(new Blob(['NAVFIT']));
    for (const [i, route] of ['/editor', '/newFile', '/file', '/edit', '/upload'].entries()) {
        const req = requests[i];
        assert.equal(req.url, app.backendBaseURL + route);
        assert.deepEqual(Object.entries(req.headers), [['Authorization', 'Bearer session-abc']]);
        const fields = req.data instanceof FormData ? [...req.data.keys()] : Object.keys(req.data || {});
        for (const field of ['user', 'editorID', 'dodId', 'authToken', 'token']) assert.ok(!fields.includes(field));
    }
    app.fetch = async (url, options) => {
        assert.equal(url.href, app.backendBaseURL + '/download?fileUUID=feef4123-5678-4abc-8def-0123456789ab');
        assert.equal(options.headers.Authorization, 'Bearer session-abc');
        return new Response('saved', {headers: {'Content-Type': 'application/msaccess'}});
    };
    assert.equal(await (await app.downloadNavfit('feef4123-5678-4abc-8def-0123456789ab')).text(), 'saved');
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

test('new legacy rows keep Access defaults and can be edited independently', () => {
    const {app} = loadFrontend('/file.html');
    app.fileEdition = 'legacy';
    app.logPendingChange = () => {};
    const firstFolder = app.createNewFolderMap(0);
    app.folders.push(firstFolder);
    firstFolder.Rate = 'IT1';
    firstFolder.AutoSummary = false;
    const secondFolder = app.createNewFolderMap(firstFolder.FolderID);
    assert.equal(secondFolder.FolderID, 2);
    assert.equal(secondFolder.Parent, 1);
    assert.equal(secondFolder.Rate, '');
    assert.equal(secondFolder.AutoSummary, true);
    assert.equal(secondFolder.SummaryMP, '');
    assert.equal(Object.keys(secondFolder).length, 70);

    const firstReport = app.createNewReportMap(firstFolder.FolderID, 'Eval');
    firstReport.Comments = 'Draft';
    firstReport.CommentsPitch = '12 POINT';
    const secondReport = app.createNewReportMap(secondFolder.FolderID);
    assert.equal(firstReport.ReportType, 'Eval');
    assert.equal(secondReport.ReportType, 'FitRep');
    assert.equal(secondReport.ReportID, 2);
    assert.equal(secondReport.Parent, 'a 2');
    assert.equal(secondReport.Comments, '');
    assert.equal(secondReport.CommentsPitch, '10 POINT');
    assert.equal(secondReport.Rate, null);
    assert.equal(secondReport.PromotionRecom, 0);
    assert.equal(secondReport.SummaryMP, null);
    assert.equal(Object.keys(secondReport).length, 70);
});

test('an in-flight save applies promotion totals only to the original reports', async () => {
    const {app} = loadFrontend('/file.html');
    app.fileEdition = 'v33.2';
    app.fileDigest = 'initial';
    app.savedDatabase = {reports: []};
    app.editingReport = false;
    app.ReportTextLayout = require('../js/report-text-layout.js');
    app.updateSaveButton = () => {};
    app.reloadUIForFolderOrReport = () => {};

    let reply;
    app.fetch = () => new Promise(resolve => { reply = resolve; });
    const retained = app.createNewReportMap(1);
    const removed = app.createNewReportMap(1);
    const save = app.executePendingChanges();
    delete app.reports[removed.ReportID];
    app.logPendingChange(app.EditScopeEnum.report, app.EditOpEnum.delete, removed);
    const replacement = app.createNewReportMap(2);
    assert.equal(replacement.ReportID, removed.ReportID);

    reply(Response.json({Status: 0, Digest: 'saved', NavFitDatabase: {reports: [
        {...retained, SummaryEP: '2'}, {...removed, SummaryEP: '2'}
    ]}}));
    assert.equal((await save).Status, 0);
    assert.equal(retained.SummaryEP, '2');
    assert.equal(replacement.SummaryEP, null, 'A reused Record ID must not inherit the old report totals');
});

test('anonymous open and edit requests use the file ID from the legacy URL', () => {
    const id = '93eac248-e1d6-4b5d-bc7e-233bd9f04fc9';
    const {app, requests} = loadFrontend('/file.html?empty=&uuid=' + id.toUpperCase());
    assert.equal(app.getUrlParameter('missing'), undefined);
    assert.equal(app.getUrlParameter('empty'), '');
    app.loadFoldersFromServer();
    app.executeDeleteNavFit();
    assert.deepEqual(requests.map(request => request.url), [app.backendBaseURL + '/file', app.backendBaseURL + '/edit']);
    for (const request of requests) {
        assert.equal(request.data.fileUUID, id);
        assert.deepEqual(Object.entries(request.headers), []);
    }
});

test('a file reference is a bare UUID or one unambiguous ID in an HTTP(S) access link', () => {
    const {app} = loadFrontend('/');
    const id = 'feef4123-5678-4abc-8def-0123456789ab';
    assert.equal(app.parseFileReference('  ' + id.toUpperCase() + ' '), id);
    assert.equal(app.parseFileReference('https://navfit.test/file.html?other=one&fileUUID=' + id + '#extra'), id);
    assert.equal(app.parseFileReference('http://localhost/file.html?uuid=' + id.replace('-', '%2D')), id);
    for (const reference of ['', 'invalid', id.slice(1), 'https://navfit.test/' + id,
        'https://navfit.test/?other=' + id, 'https://navfit.test/#fileUUID=' + id,
        'https://navfit.test/?fileUUID=' + id + '&uuid=' + id,
        'https://navfit.test/?fileUUID=' + id + '&fileUUID=' + id,
        'https://navfit.test/?uuid=' + id + '&uuid=' + id,
        'https://[not-a-host]/?fileUUID=' + id, 'ftp://navfit.test/?uuid=' + id]) {
        assert.equal(app.parseFileReference(reference), null, reference);
    }
});

test('a pasted link generates a clean editor URL on the current frontend origin', () => {
    const {app} = loadFrontend('http://localhost:8123/index.html?extra=home#start');
    const id = '93eac248-e1d6-4b5d-bc7e-233bd9f04fc9';
    const pasted = 'https://another.test/file.html?other=one&uuid=' + id.toUpperCase() + '#report';
    const url = app.editorURL(app.parseFileReference(pasted));
    assert.equal(url, 'http://localhost:8123/file.html?fileUUID=' + id);
    assert.equal(app.parseFileReference(url), id);
});
