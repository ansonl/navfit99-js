const test = require('node:test');
const assert = require('node:assert/strict');
const {openBrowserWorkspace, browserTestOptions, revealNavAction} = require('./browser-workspace.js');

const ownerToken = process.env.NAVFIT_TEST_LOGIN_TOKEN;
const secondToken = process.env.NAVFIT_TEST_SECOND_LOGIN_TOKEN;

test('two signed-in editors replace a private roster, recover from a conflict and revoke access', {
    ...browserTestOptions, skip: browserTestOptions.skip || !ownerToken || !secondToken
}, async t => {
    const {api, page: owner, context, post, files, errors} = await openBrowserWorkspace(t);
    const second = await context.newPage();
    const fileList = new URL('/user.html', api);
    const ownerRequest = (route, fields) => fetch(new URL(route, api), {
        method: 'POST', headers: {Authorization: 'Bearer ' + ownerToken}, body: new URLSearchParams(fields)
    });
    async function signIn(page, token) {
        const profile = await fetch(new URL('/me', api), {headers: {Authorization: 'Bearer ' + token}});
        assert.equal(profile.status, 200, 'Provide two synthetic test sessions on the local API');
        await page.goto(fileList.href + '#' + new URLSearchParams({token}));
        await page.locator('#account-menu').waitFor();
        return (await profile.json()).dodId;
    }
    async function openRoster(page) {
        await revealNavAction(page, '#share-menu');
        const trigger = page.getByRole('button', {name: 'Access', exact: true});
        await trigger.click();
        const options = page.locator('#share-actions');
        assert.deepEqual((await options.getByRole('button').allInnerTexts()).map(label => label.trim()),
            ['Manage editors', 'Access Link']);
        await options.getByRole('button', {name: 'Manage editors', exact: true}).click();
        const dialog = page.getByRole('dialog', {name: 'Manage editors', exact: true});
        await dialog.locator('#apply-editors:enabled').waitFor();
        return dialog;
    }
    async function apply(dialog, editorText, status = 200) {
        const page = dialog.page();
        await dialog.locator('#editor-ids').fill(editorText);
        const response = page.waitForResponse(r => new URL(r.url()).pathname === '/fileEditors');
        await dialog.getByRole('button', {name: 'Save editors', exact: true}).click();
        assert.equal((await response).status(), status);
        if (status === 200) await dialog.waitFor({state: 'hidden'});
    }
    const [ownerId, secondId] = await Promise.all([signIn(owner, ownerToken), signIn(second, secondToken)]);
    assert.notEqual(ownerId, secondId);
    const extraIds = ['0000000011', '0000000012', '0000000013', '0000000014', '0000000015']
        .filter(id => id !== ownerId && id !== secondId).slice(0, 3);
    const created = await (await ownerRequest('/newFile', {})).json();
    assert.equal(created.Status, 0);
    const id = created.StatusData;
    t.after(async () => assert.equal((await (await ownerRequest('/edit', {fileUUID: id, editScope: 0, editOp: 3})).json()).Status, 0));
    await owner.reload();
    await owner.getByRole('button', {name: id, exact: true}).click();
    await owner.getByRole('button', {name: 'I Agree'}).click();
    const link = owner.url();

    await owner.locator('#edit-folder-btn').click();
    await owner.locator('#folder-name').fill('Local unsaved folder');
    await owner.locator('#apply-folder').click();
    const firstRoster = await openRoster(owner);
    assert.equal((await firstRoster.locator('#current-editor-id').innerText()).trim(), ownerId);
    assert.equal(await firstRoster.locator('#editor-ids').inputValue(), '');
    const tooMany = Array.from({length: 257}, (_, index) => String(1000 + index).padStart(10, '0'))
        .filter(id => id !== ownerId).join(',');
    for (const [invalid, message] of [
        [secondId + ', 123', /10|ten/i],
        [secondId + ', ' + extraIds[0] + '\n' + secondId, /once|duplicate/i],
        [extraIds[0] + ',' + ownerId, /own|already/i],
        [tooMany, /256/]
    ]) {
        await firstRoster.locator('#editor-ids').fill(invalid);
        await firstRoster.getByRole('button', {name: 'Save editors'}).click();
        assert.match(await firstRoster.locator('#editors-error').innerText(), message);
    }
    await apply(firstRoster, '  ' + secondId + ',  ' + extraIds[0] + ',' + extraIds[1] + '\n\n  ' + extraIds[2] + '  ');
    assert.ok(await owner.locator('#save-btn').isEnabled(), 'Saving the roster preserves unsaved report data');

    await second.reload();
    await second.getByRole('button', {name: id, exact: true}).click();
    await second.getByRole('button', {name: 'I Agree'}).click();
    const ownerRoster = await openRoster(owner);
    const secondRoster = await openRoster(second);
    const storedIds = (await secondRoster.locator('#editor-ids').inputValue()).split(/[,\n]/).map(id => id.trim());
    assert.deepEqual(storedIds.sort(), [ownerId, ...extraIds].sort(), 'Mixed delimiters preserve every 10-digit DoD ID');
    await apply(secondRoster, ownerId);
    await apply(ownerRoster, '', 409);
    assert.equal(await ownerRoster.locator('#editor-ids').inputValue(), '', 'A stale save retains the draft for review');
    const reread = owner.waitForResponse(r => new URL(r.url()).pathname === '/fileEditors');
    await ownerRoster.getByRole('button', {name: 'Reload editors'}).click();
    assert.equal((await reread).status(), 200);
    await owner.waitForFunction(value => document.getElementById('editor-ids').value === value, secondId);
    await apply(ownerRoster, '');

    const saved = owner.waitForResponse(r => new URL(r.url()).pathname === '/edit');
    await owner.locator('#save-btn').click();
    assert.equal((await (await saved).json()).Status, 0, 'The current editor still has access after removing all others');
    await owner.reload();
    await owner.getByRole('button', {name: 'Local unsaved folder', exact: true}).waitFor();

    await second.goto(fileList.href);
    await second.getByRole('heading', {name: 'NAVFITs you have access to', exact: true, level: 2}).waitFor();
    assert.equal(await second.getByRole('button', {name: id, exact: true}).count(), 0);
    const denied = second.waitForResponse(r => new URL(r.url()).pathname === '/file');
    await second.goto(link);
    assert.equal((await denied).status(), 403, 'A revoked editor cannot reopen the saved link');
    await second.waitForURL(api.origin + '/');

    const publicFile = await post('/newFile', {});
    assert.equal(publicFile.Status, 0);
    files.add(publicFile.StatusData);
    await owner.goto(new URL('/file.html?fileUUID=' + publicFile.StatusData, api).href);
    await owner.getByRole('button', {name: 'Root', exact: true}).waitFor();
    await owner.getByRole('button', {name: 'Access', exact: true}).click();
    const publicOptions = owner.locator('#share-actions');
    assert.deepEqual((await publicOptions.getByRole('button').allInnerTexts()).map(label => label.trim()), ['Access Link'],
        'A signed-in visitor can share a public link and cannot manage editors');
    await publicOptions.getByRole('button', {name: 'Access Link', exact: true}).click();
    assert.equal(await owner.locator('#warn-link').inputValue(), owner.url());
    assert.deepEqual(errors, []);
});
