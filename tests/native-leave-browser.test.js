const test = require('node:test');
const assert = require('node:assert/strict');
const {openBrowserWorkspace, browserTestOptions} = require('./browser-workspace.js');

for (const action of ['reload', 'close']) {
    test('a dirty file starts saving on browser ' + action + ' and a clean file leaves without a warning', browserTestOptions, async t => {
        const {api, page, post, files, errors} = await openBrowserWorkspace(t);
        const created = await post('/newFile', {});
        assert.equal(created.Status, 0);
        const id = created.StatusData;
        files.add(id);
        const read = () => post('/file', {fileUUID: id, type: 0});
        const first = await read();
        const db = first.NavFitDatabase;
        if (action === 'reload') {
            // A complete database can exceed the 64 KiB quota for keepalive requests.
            const comments = Array(8).fill('Sample report narrative. '.repeat(3)).join('\n');
            db.reports = Array.from({length: 120}, (_, i) => ({
                ReportID: i + 1, ReportType: 'Eval', Parent: 'a ' + db.folders[0].FolderID,
                FullName: 'Sample ' + i, Comments: comments, CommentsPitch: '10 POINT'
            }));
            const seed = await post('/edit', {fileUUID: id, editScope: 0, editOp: 2,
                baseDigest: first.Digest, navfitNewData: JSON.stringify(db)});
            assert.equal(seed.Status, 0, seed.StatusData);
        }
        await page.goto(new URL('/file.html?fileUUID=' + id, api).href);
        await page.getByRole('button', {name: 'I Agree'}).click();
        await page.locator('#edit-folder-btn').click();
        const name = 'Unsaved folder before ' + action;
        await page.locator('#folder-name').fill(name);
        await page.locator('#apply-folder').click();
        assert.ok(await page.locator('#save-btn').isEnabled());

        const warning = page.waitForEvent('dialog');
        if (action === 'close') await page.close({runBeforeUnload: true});
        else await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
        const dialog = await warning;
        const type = dialog.type();
        await dialog.dismiss();
        assert.equal(type, 'beforeunload');
        await page.locator('#save-status.text-success').waitFor();
        const saved = (await read()).NavFitDatabase;
        assert.equal(saved.folders[0].FolderName, name);
        assert.equal(saved.reports.length, db.reports.length);
        if (action === 'reload') {
            assert.ok(Buffer.byteLength(JSON.stringify(saved.reports)) > 64 * 1024);
            assert.equal(saved.reports[saved.reports.length - 1].Comments, db.reports[db.reports.length - 1].Comments);
        }

        const unexpected = [];
        page.on('dialog', dialog => {
            unexpected.push(dialog.type());
            return dialog.accept();
        });
        if (action === 'close') {
            const closed = page.waitForEvent('close');
            await page.close({runBeforeUnload: true});
            await closed;
        } else {
            await page.reload();
            await page.getByRole('button', {name, exact: true}).waitFor();
        }
        assert.deepEqual(unexpected, []);
        assert.deepEqual(errors, []);
    });
}
