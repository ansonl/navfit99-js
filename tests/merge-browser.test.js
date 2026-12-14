const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {openBrowserWorkspace, browserTestOptions, revealNavAction} = require('./browser-workspace.js');

const report = (id, parent, name) => ({
    ReportID:id, Parent:parent, ReportType:'Eval', Rate:'IT1', FullName:name, LastName:name,
    Comments:'Synthetic notes for '+name
});
const folder = (id, parent, name) => ({FolderID:id, Parent:parent, FolderName:name, AutoSummary:false});

async function seed({post, files}, folders, reports) {
    const created = await post('/newFile', {});
    assert.equal(created.Status, 0);
    const id = created.StatusData;
    files.add(id);
    const current = await post('/file', {fileUUID:id, type:0});
    Object.assign(current.NavFitDatabase, {folders, reports});
    const saved = await post('/edit', {fileUUID:id, editScope:0, editOp:2, baseDigest:current.Digest,
        navfitNewData:JSON.stringify(current.NavFitDatabase)});
    assert.equal(saved.Status, 0);
    return id;
}

async function downloadUpload(api, id, name) {
    const download = await fetch(new URL('/download?fileUUID='+id, api));
    assert.equal(download.status, 200);
    const buffer = Buffer.from(await download.arrayBuffer());
    assert.match(buffer.subarray(0,32).toString('latin1'), /Standard ACE DB/);
    return {name, mimeType:'application/octet-stream', buffer};
}

test('merge multiple Access databases into an open draft, save and reopen the download', browserTestOptions, async t => {
    const workspace = await openBrowserWorkspace(t);
    const {api, page, post, errors} = workspace;
    const read = id => post('/file', {fileUUID:id, type:0});
    const destination = await seed(workspace, [folder(1,0,'Root'), folder(8,1,'Ops'), folder(14,1,'Draft')],
        [report(30,'a 8','Existing')]);
    const longDraft = 'Draft line longer than the printable field. '.repeat(12);
    const source = await seed(workspace, [folder(1,0,'Root'), folder(8,1,'OPS'), folder(14,1,'Support'), folder(3,14,'Ops')],
        [{...report(30,'Folder 008','Imported'), Comments:longDraft}, report(99,'a 3','Nested')]);
    const secondSource = await seed(workspace, [folder(8,0,'ROOT'), folder(2,8,'support'), folder(11,2,'OPS'), folder(3,2,'Admin')],
        [report(3,'a 11','Second nested'), report(92,'a 3','Admin report')]);
    const empty = await seed(workspace, [folder(13,0,'Root'), folder(3,13,'Ops')], []);
    const before = await read(destination);

    const firstUpload = await downloadUpload(api, source, 'z-first.accdb');
    const secondUpload = await downloadUpload(api, secondSource, 'a-second.accdb');

    async function selectUploads(...uploads) {
        await revealNavAction(page, '#merge-btn');
        const ready = page.waitForEvent('filechooser');
        await page.locator('#merge-btn').click();
        const chooser = await ready;
        assert.ok(chooser.isMultiple());
        const isDecode = response => new URL(response.url()).pathname === '/decode';
        const statuses = [];
        const record = response => { if (isDecode(response)) statuses.push(response.status()); };
        page.on('response', record);
        try {
            const started = page.waitForResponse(isDecode);
            await chooser.setFiles(uploads);
            await started;
            await page.waitForFunction(() => !document.querySelector('.file-workspace').inert);
            return statuses;
        } finally {
            page.off('response', record);
        }
    }
    await page.goto(new URL('/file.html?fileUUID='+destination, api).href);
    await page.getByRole('button', {name:'I Agree'}).click();
    await page.locator('#folderTitle14').waitFor();
    const emptyUpload = await downloadUpload(api, empty, 'empty.accdb');
    assert.deepEqual(await selectUploads(emptyUpload), [200]);
    assert.match(await page.locator('#success-text').innerText(), /no new folders or reports/i);
    await page.locator('#success-close-btn').click();
    assert.ok(await page.locator('#save-btn').isDisabled());
    assert.equal((await read(destination)).Digest, before.Digest);
    await page.locator('#folderTitle14').click();
    await page.locator('#edit-folder-btn').click();
    await page.locator('#folder-name').fill('Local draft');
    await page.locator('#apply-folder').click();

    const invalid = {name:'broken.accdb', mimeType:'application/octet-stream', buffer:Buffer.from('Invalid Access database')};
    const draftCount = await page.locator('#save-counter').innerText();
    assert.deepEqual(await selectUploads(firstUpload, invalid, secondUpload), [200, 400]);
    await page.locator('#error-text:visible').waitFor();
    assert.match(await page.locator('#error-text').innerText(), /broken\.accdb/);
    assert.equal((await page.locator('#folder-heading').innerText()).trim(), 'Local draft');
    assert.equal(await page.locator('#save-counter').innerText(), draftCount);
    assert.equal(await page.getByRole('button', {name:'Support',exact:true}).count(), 0);
    assert.equal((await read(destination)).Digest, before.Digest);

    // Both files decode, but the second cannot pick between two matching folders added by the first.
    const duplicates = await seed(workspace, [folder(1,0,'Root'), folder(2,1,'Support'), folder(3,1,'Support')], []);
    const duplicateUpload = await downloadUpload(api, duplicates, 'duplicate-folders.accdb');
    assert.deepEqual(await selectUploads(duplicateUpload, firstUpload), [200, 200]);
    assert.match(await page.locator('#error-text').innerText(), /z-first\.accdb/);
    assert.equal(await page.getByRole('button', {name:'Support',exact:true}).count(), 0);
    assert.equal(await page.locator('#save-counter').innerText(), draftCount);

    assert.deepEqual(await selectUploads(firstUpload, secondUpload), [200, 200]);
    assert.match(await page.locator('#success-text').innerText(), /save/i, await page.locator('#error-text').textContent());
    assert.equal((await page.locator('#folder-heading').innerText()).trim(), 'Local draft');
    assert.equal(await page.locator('#save-status').innerText(), 'Unsaved changes');
    assert.equal((await read(destination)).Digest, before.Digest, 'Merging changes only the open draft');
    assert.equal(new URL(page.url()).searchParams.get('fileUUID'), destination);

    await page.locator('#folderTitle8').click();
    assert.match(await page.locator('#report30').innerText(), /Existing/);
    assert.match(await page.locator('#report31').innerText(), /Imported/);
    const supportID = (await page.getByRole('button', {name:'Support',exact:true}).getAttribute('id')).slice('folderTitle'.length);
    await page.locator('#folder-children-'+supportID).getByRole('button', {name:'Ops',exact:true}).click();
    assert.match(await page.locator('#report32').innerText(), /Nested/);
    assert.match(await page.locator('#report33').innerText(), /Second nested/);
    await page.locator('#folder-children-'+supportID).getByRole('button', {name:'Admin',exact:true}).click();
    assert.match(await page.locator('#report34').innerText(), /Admin report/);

    const success = page.waitForResponse(r => new URL(r.url()).pathname === '/edit');
    await page.locator('#save-btn').click();
    assert.equal((await (await success).json()).Status, 0);
    await page.locator('#save-status.text-success').waitFor();
    await page.reload();
    await page.getByRole('button', {name:'Local draft',exact:true}).waitFor();
    const saved = (await read(destination)).NavFitDatabase;
    function check(db) {
        assert.equal(db.folders.length, 6);
        assert.equal(db.reports.length, 5);
        assert.equal(db.folders.find(f => f.FolderID===14).FolderName, 'Local draft');
        const support = db.folders.find(f => f.FolderName==='Support');
        const nested = db.folders.find(f => f.Parent===support.FolderID && f.FolderName==='Ops');
        assert.ok(support.FolderID > 14 && nested.FolderID > 14);
        const admin = db.folders.find(f => f.Parent===support.FolderID && f.FolderName==='Admin');
        const byID = id => db.reports.find(r => r.ReportID===id);
        const expected = [
            [30,8,'Existing'], [31,8,'Imported'], [32,nested.FolderID,'Nested'],
            [33,nested.FolderID,'Second nested'], [34,admin.FolderID,'Admin report']
        ];
        for (const [id, parent, name] of expected) {
            assert.equal(byID(id).Parent, 'a '+parent);
            assert.equal(byID(id).Comments, id === 31 ? longDraft : 'Synthetic notes for '+name);
        }
    }
    check(saved);
    const exported = page.waitForEvent('download');
    await revealNavAction(page, '#export-btn');
    await page.locator('#export-btn').click();
    const result = await fs.readFile(await (await exported).path());
    const form = new FormData();
    form.append('file', new Blob([result]), 'merged.accdb');
    const reopened = await fetch(new URL('/decode', api), {method:'POST', body:form});
    assert.equal(reopened.status, 200);
    check((await reopened.json()).NavFitDatabase);

    // A concurrent save after merging must invalidate the open draft's base revision.
    assert.deepEqual(await selectUploads(firstUpload), [200]);
    await page.waitForFunction(() => document.getElementById('save-status').innerText === 'Unsaved changes');
    const newer = await read(destination);
    newer.NavFitDatabase.folders.find(f => f.FolderID===14).FolderName = 'Concurrent edit';
    const external = await post('/edit', {fileUUID:destination, editScope:0, editOp:2, baseDigest:newer.Digest,
        navfitNewData:JSON.stringify(newer.NavFitDatabase)});
    assert.equal(external.Status, 0);
    const conflict = page.waitForResponse(r => new URL(r.url()).pathname === '/edit');
    await page.locator('#save-btn').click();
    assert.equal((await conflict).status(), 409);
    await page.getByText(/Another editor saved a newer version/).waitFor();
    const persisted = await read(destination);
    assert.equal(persisted.Digest, external.Digest);
    assert.equal(persisted.NavFitDatabase.reports.length, 5);
    assert.equal(persisted.NavFitDatabase.folders.find(f => f.FolderID===14).FolderName, 'Concurrent edit');
    assert.deepEqual(errors, []);
});

test('an autosave during decoding keeps its computed report fields in the merged draft', browserTestOptions, async t => {
    const workspace = await openBrowserWorkspace(t);
    const {api, page, post} = workspace;
    const id = await seed(workspace, [folder(1,0,'Root')], [
        {...report(30,'a 1','Existing'), PromotionRecom:5, SummaryEP:'0'}
    ]);
    const upload = await downloadUpload(api, id, 'incoming.accdb');
    await page.goto(new URL('/file.html?fileUUID='+id,api).href);
    await page.getByRole('button', {name:'I Agree'}).click();
    await page.locator('#edit-folder-btn').click();
    await page.getByRole('checkbox', {name:'Auto Summary On'}).check();
    await page.locator('#apply-folder').click();
    await page.locator('#report30 .report-title').press('Enter');
    await page.locator('[data-field=Comments]').fill('Edited before the merge');

    let releaseDecode;
    const holdDecode = new Promise(resolve => { releaseDecode = resolve; });
    await page.route(api.origin+'/decode', async route => {
        const response = await route.fetch();
        await holdDecode;
        await route.fulfill({response});
    }, {times:1});
    try {
        const choose = page.waitForEvent('filechooser');
        await page.locator('#merge-btn').click();
        const started = page.waitForRequest(api.origin+'/decode');
        await (await choose).setFiles(upload);
        await started;

        const saved = page.waitForResponse(api.origin+'/edit');
        const warning = page.waitForEvent('dialog');
        await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
        const dialog = await warning;
        assert.equal(dialog.type(), 'beforeunload');
        await dialog.dismiss();
        const result = await (await saved).json();
        assert.equal(result.NavFitDatabase.reports[0].SummaryEP, '1');
        await page.locator('#save-status.text-success').waitFor();
    } finally {
        releaseDecode();
    }

    await page.locator('#success-alert:visible').filter({hasText:/merged/i}).waitFor();
    const stored = (await post('/file', {fileUUID:id, type:0})).NavFitDatabase;
    assert.equal(stored.reports.length, 1, 'The navigation save contained only the pre-merge draft');
    await revealNavAction(page, '#navfit-json-btn');
    await page.locator('#navfit-json-btn').click();
    const draft = JSON.parse(await page.locator('#textarea-data').inputValue());
    assert.deepEqual(draft.reports.map(row => row.ReportID), [30,31]);
    assert.equal(draft.reports[0].Comments, 'Edited before the merge');
    assert.equal(draft.reports[0].SummaryEP, '1', 'The completed autosave updated the existing report');
    assert.equal(await page.locator('#save-status').textContent(), 'Unsaved changes');
});

const ownerToken = process.env.NAVFIT_TEST_LOGIN_TOKEN;
const otherToken = process.env.NAVFIT_TEST_SECOND_LOGIN_TOKEN;

test('decoding an upload creates no private file and saving the merge still requires editor access', {
    skip:!process.env.NAVFIT_TEST_API || !ownerToken || !otherToken
}, async t => {
    const {merge} = require('../js/merge.js');
    const api = new URL(process.env.NAVFIT_TEST_API);
    assert.ok(['127.0.0.1','localhost','[::1]'].includes(api.hostname));
    const headers = token => token ? {Authorization:'Bearer '+token} : {};
    const request = (path, token, fields = {}) => fetch(new URL(path, api), {
        method:'POST', headers:headers(token), body:new URLSearchParams(fields)
    });
    const created = await (await request('/newFile', ownerToken)).json();
    assert.equal(created.Status, 0);
    const id = created.StatusData;
    t.after(async () => assert.equal((await (await request('/edit', ownerToken,
        {fileUUID:id,editScope:0,editOp:3})).json()).Status, 0));
    const list = async () => (await (await request('/editor', ownerToken)).json()).NavFitDatabase;
    const before = await list();
    assert.ok(before.includes(id));
    const initial = await (await request('/file', ownerToken, {fileUUID:id,type:0})).json();
    initial.NavFitDatabase.reports.push(report(80, 'a '+initial.NavFitDatabase.folders[0].FolderID, 'Private merge'));
    const stored = await (await request('/edit', ownerToken, {fileUUID:id,editScope:0,editOp:2,
        baseDigest:initial.Digest, navfitNewData:JSON.stringify(initial.NavFitDatabase)})).json();
    assert.equal(stored.Status, 0);
    const downloaded = await fetch(new URL('/download?fileUUID='+id, api), {headers:headers(ownerToken)});
    assert.equal(downloaded.status, 200);
    const form = new FormData();
    form.set('file', await downloaded.blob(), 'private.accdb');
    const decoded = await fetch(new URL('/decode', api), {method:'POST', headers:headers(ownerToken), body:form});
    assert.equal(decoded.status, 200);
    assert.deepEqual(await list(), before);
    const incoming = (await decoded.json()).NavFitDatabase;
    const save = {fileUUID:id, editScope:0, editOp:2, baseDigest:stored.Digest,
        navfitNewData:JSON.stringify(merge(stored.NavFitDatabase, incoming))};
    assert.equal((await request('/edit', null, save)).status, 401);
    assert.equal((await request('/edit', otherToken, save)).status, 403);
    const unchanged = await (await request('/file', ownerToken, {fileUUID:id,type:0})).json();
    assert.equal(unchanged.Digest, stored.Digest);
    const saved = await (await request('/edit', ownerToken, save)).json();
    assert.equal(saved.Status, 0);
    assert.deepEqual(saved.NavFitDatabase.reports.map(row => row.ReportID), [80, 81]);
    assert.equal(saved.NavFitDatabase.reports[1].FullName, 'Private merge');
});
