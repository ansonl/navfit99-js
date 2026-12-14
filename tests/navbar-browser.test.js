const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {openBrowserWorkspace,browserTestOptions,revealNavAction} = require('./browser-workspace.js');

async function menu(page,expanded) {
    const toggle=page.getByRole('button',{name:'Toggle navigation'});
    assert.equal(await toggle.getAttribute('aria-controls'),'navbarNav');
    await toggle.click();
    await page.waitForFunction(open=>{
        const el=document.getElementById('navbarNav');
        return !el.classList.contains('collapsing') && el.classList.contains('show')===open;
    },expanded);
    assert.equal(await toggle.getAttribute('aria-expanded'),String(expanded));
}
async function checkButtonBounds(page) {
    const problems=await page.locator('#site-navbar button').evaluateAll(buttons=>{
        const visible=buttons.filter(b=>b.getClientRects().length);
        return visible.flatMap((button,index)=>{
            const rect=button.getBoundingClientRect();
            const name=button.id || button.getAttribute('aria-label');
            if (rect.left < -1 || rect.right > innerWidth+1 || button.scrollWidth>button.clientWidth+1)
                return [name+' clips or extends past the '+innerWidth+'px viewport (left '+rect.left+', right '+rect.right+', content '+button.scrollWidth+'px, available '+button.clientWidth+'px)'];
            return visible.slice(index+1).filter(other=>{
                const r=other.getBoundingClientRect();
                return Math.min(rect.right,r.right)-Math.max(rect.left,r.left)>1 &&
                    Math.min(rect.bottom,r.bottom)-Math.max(rect.top,r.top)>1;
            }).map(other=>name+' overlaps '+other.id);
        });
    });
    assert.deepEqual(problems,[]);
}
async function checkFileToolbar(page,width) {
    const status=page.locator('#save-status');
    if (!await status.count()) return;
    const fileActions=page.getByRole('group',{name:'File actions',exact:true});
    assert.ok(await fileActions.getByRole('button',{name:'NAVFITs',exact:true}).isVisible(),'NAVFITs stays visible at '+width);
    const share=fileActions.getByRole('button',{name:'Access',exact:true});
    const remove=fileActions.getByRole('button',{name:'Delete database',exact:true});
    assert.ok(await remove.isVisible(),'Delete database stays visible at '+width);
    assert.ok(await remove.evaluate(el=>el.previousElementSibling?.contains(document.getElementById('share-menu'))),'Delete database immediately follows Access');
    const [shareBox,deleteBox]=await Promise.all([share.boundingBox(),remove.boundingBox()]);
    assert.ok(deleteBox.x>=shareBox.x+shareBox.width-1 && Math.abs(deleteBox.y-shareBox.y)<=1,
        'Delete database sits to the right of Access at '+width);
    const more=page.getByRole('button',{name:'More',exact:true});
    assert.ok(await status.isVisible(),'Save status stays visible at '+width);
    const bounds=await status.evaluate(el=>{
        const nav=el.closest('nav');
        const range=document.createRange();
        range.selectNodeContents(el);
        const text=range.getBoundingClientRect();
        const more=nav.querySelector('#database-menu').getBoundingClientRect();
        const buttons=Array.from(nav.querySelectorAll('button,a.navbar-brand')).filter(b=>b.getClientRects().length);
        return {
            gap:text.left-more.right,
            sameRow:text.top<more.bottom && text.bottom>more.top,
            fits:text.left>=-1 && text.right<=innerWidth+1,
            overlaps:buttons.filter(b=>{
                const r=b.getBoundingClientRect();
                return Math.min(r.right,text.right)>Math.max(r.left,text.left) &&
                    Math.min(r.bottom,text.bottom)>Math.max(r.top,text.top);
            }).map(b=>b.id)
        };
    });
    if (await more.isVisible()) {
        assert.ok(bounds.sameRow && bounds.gap>=-1 && bounds.gap<=20,'Save status immediately follows More at '+width);
    }
    assert.ok(bounds.fits,'Save status fits at '+width);
    assert.deepEqual(bounds.overlaps,[],'Save status clears all buttons at '+width);
}
async function responsive(page) {
    const brand=page.getByRole('link',{name:'NAVFIT99 home'});
    const icon=brand.locator('img');
    await brand.waitFor();
    assert.equal(await brand.getAttribute('href'),'/');
    assert.ok(await icon.evaluate(img=>img.complete && img.naturalWidth>0));
    const toggle=page.getByRole('button',{name:'Toggle navigation'});
    for(const width of [320,768,991,992,1200]) {
        await page.setViewportSize({width,height:780});
        assert.equal(await toggle.isVisible(),width<992,'Toggle at '+width);
        assert.equal(await page.locator('#navbarNav').isVisible(),width>=992,'Closed menu at '+width);
        await checkFileToolbar(page,width);
        const size=await icon.boundingBox();
        assert.equal(size.width,30);
        assert.equal(size.height,30);
        if (width<992) {
            await menu(page,true);
            await checkFileToolbar(page,width);
            assert.equal(await page.locator('#navbarNav').isVisible(),true);
            assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
            await checkButtonBounds(page);
            if (await page.locator('#start-editing-menu').count()) await checkEditingDropdown(page);
            if (await page.locator('#export-btn').count()) await checkDatabaseGroup(page);
            await menu(page,false);
        }
        await checkButtonBounds(page);
        if (width>=992) {
            if (await page.locator('#start-editing-menu').count()) await checkEditingDropdown(page);
            if (await page.locator('#export-btn').count()) await checkDatabaseGroup(page);
        }
    }
}
async function checkSaveButton(page,ready) {
    const actual=await page.locator('#save-btn').evaluate(button=>({
        enabled:!button.disabled,
        filled:button.classList.contains('btn-primary'),
        outlined:button.classList.contains('btn-outline-primary')
    }));
    assert.deepEqual(actual,{enabled:ready,filled:ready,outlined:!ready},'Save is filled only when it can save changes');
}
async function navbarControls(page,selectors) {
    for(const id of selectors) {
        const action=page.locator(id);
        assert.equal(await action.count(),1,id+' appears once');
        const element=await action.evaluate(el=>{
            const style=getComputedStyle(el);
            return {inNavbar:Boolean(el.closest('nav#site-navbar')),tag:el.localName,type:el.type,
                classes:Array.from(el.classList),border:parseFloat(style.borderTopWidth),color:style.borderTopColor};
        });
        assert.ok(element.inNavbar,id+' is in the navbar');
        assert.equal(element.tag,'button',id);
        assert.equal(element.type,'button',id);
        if (['#new-file-btn','#import-btn','#edit-btn','#navfit-json-btn','#logout-btn','#send-link-btn','#manage-editors-btn'].includes(id)) {
            assert.ok(element.classes.includes('dropdown-item'),id+' uses a standard Bootstrap menu item');
        } else {
            const styleById={'#start-editing-menu':'btn-primary','#save-btn':'btn-outline-primary','#share-menu':'btn-outline-warning'};
            assert.ok(element.classes.includes('btn'),id+' has Bootstrap button styling');
            if (id==='#delete-btn') {
                const [red,green,blue]=element.color.match(/\d+/g).map(Number);
                assert.ok(red>green && red>blue,'Delete database has a red border');
            } else {
                assert.ok(element.classes.includes(styleById[id] || 'btn-outline-secondary'),id+' has a visible command style');
            }
            assert.ok(element.border>=1 && !['transparent','rgba(0, 0, 0, 0)'].includes(element.color),id+' has a visible border');
        }
    }
}
async function checkActionIcons(buttons) {
    const failures=await buttons.evaluateAll(elements=>elements.filter(button=>{
        const svg=button.querySelector('svg.action-icon[aria-hidden=true]');
        const use=svg?.querySelector('use');
        if (!use) return true;
        const source=new URL(use.getAttribute('href'),document.baseURI);
        const shape=use.getBBox();
        return source.origin!==location.origin || !source.hash || shape.width<=0 || shape.height<=0;
    }).map(button=>button.id));
    assert.deepEqual(failures,[],'Every action icon should draw its local sprite path');
}
async function checkMergeButton(page) {
    const toolbar=page.getByRole('group',{name:'File actions',exact:true});
    const merge=toolbar.getByRole('button',{name:'Merge NAVFIT .accdb(s)',exact:true});
    assert.ok(await merge.isVisible());
    assert.ok(await merge.evaluate(button=>button.previousElementSibling?.id==='save-btn'),'Merge immediately follows Save');
    assert.equal(await merge.locator('svg use').getAttribute('href'),'assets/img/bootstrap-icons.svg#sign-merge-right');
    await checkActionIcons(merge);

    const message='Add reports and merge folders from one or more .accdb files to this NAVFIT database.';
    const tip=page.getByRole('tooltip',{name:message,exact:true});
    const home=page.getByRole('link',{name:'NAVFIT99 home'});
    await home.focus();
    await merge.hover();
    await tip.waitFor();
    assert.equal(await tip.locator('.popover-body').innerText(),message);
    await home.hover();
    await tip.waitFor({state:'hidden'});

    await merge.focus();
    await tip.waitFor();
    assert.equal(await tip.locator('.popover-body').innerText(),message);
    await merge.press('Escape');
    await tip.waitFor({state:'hidden'});
}
async function checkNavfitsPopover(page,signedIn) {
    const brand=page.getByRole('link',{name:'NAVFIT99 home'});
    const wrapper=page.locator('#user-btn-parent');
    const button=wrapper.getByRole('button',{name:'NAVFITs',exact:true});
    const tip=page.getByRole('tooltip',{name:'Login to list and delegate access to NAVFITs',exact:true});
    await brand.focus();
    await wrapper.hover();
    if (signedIn) {
        assert.ok(await button.isEnabled());
        assert.equal(await tip.count(),0,'Signed-in users have no login popover on hover');
        await brand.press('Tab');
        assert.ok(await button.evaluate(el=>el===document.activeElement),'Tab focuses NAVFITs directly');
        assert.equal(await tip.count(),0,'Signed-in users have no login popover on focus');
        return;
    }
    assert.ok(await button.isDisabled());
    async function checkMessage() {
        await tip.waitFor();
        assert.equal(await tip.locator('.popover-body').innerText(),'Login to list and delegate access to NAVFITs');
        assert.equal(await wrapper.getAttribute('aria-describedby'),await tip.getAttribute('id'));
    }
    await checkMessage();
    await brand.hover();
    await tip.waitFor({state:'hidden'});
    await brand.press('Tab');
    assert.ok(await wrapper.evaluate(el=>el===document.activeElement),'Guests can tab to the disabled button explanation');
    await checkMessage();
    await page.keyboard.press('Tab');
    await tip.waitFor({state:'hidden'});
}
async function checkStartPageNavfits(page,signedIn) {
    const navfits=page.getByRole('button',{name:'NAVFITs',exact:true});
    assert.ok(await navfits.isVisible(),'The navbar shows NAVFITs in both session states');
    assert.equal(await navfits.isEnabled(),signedIn);
    const buttons=await page.locator('#user-btn, #start-editing-menu').evaluateAll(items=>items.map(item=>item.id));
    assert.deepEqual(buttons,['user-btn','start-editing-menu'],'NAVFITs precedes Start Editing NAVFITs');
    await checkNavfitsPopover(page,signedIn);
}
async function checkEditingDropdown(page) {
    const trigger=page.getByRole('button',{name:'Start Editing NAVFITs',exact:true});
    await trigger.press('Enter');
    assert.equal(await trigger.getAttribute('aria-expanded'),'true');
    const options=page.locator('.dropdown-menu[aria-labelledby=start-editing-menu]');
    assert.equal(await trigger.getAttribute('aria-controls'),await options.getAttribute('id'));
    assert.deepEqual(await options.getByRole('button').evaluateAll(items=>items.map(item=>item.id)),
        ['new-file-btn','import-btn','edit-btn']);
    const create=options.getByRole('button',{name:'New NAVFIT',exact:true});
    assert.equal(await create.locator('svg use').getAttribute('href'),'assets/img/bootstrap-icons.svg#plus');
    const upload=options.getByRole('button',{name:/^Upload (?:NAVFIT )?\.accdb$/});
    assert.equal(await upload.getAttribute('id'),'import-btn');
    assert.equal(await upload.locator('svg use').getAttribute('href'),'assets/img/bootstrap-icons.svg#paperclip');
    assert.equal(await options.getByRole('button',{name:'Edit existing via UUID',exact:true}).count(),1);
    assert.equal(await options.locator('button:disabled').count(),0);
    await checkActionIcons(options.getByRole('button'));
    const box=await options.boundingBox();
    assert.ok(box && box.x>=0 && box.x+box.width<=page.viewportSize().width+1);
    await trigger.press('ArrowDown');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'new-file-btn');
    await page.keyboard.press('Escape');
    assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    assert.equal(await options.isVisible(),false);
}
async function checkAccountDropdown(page,{commonName,dodId}) {
    const trigger=page.getByRole('button',{name:commonName,exact:true});
    assert.equal(await trigger.getAttribute('id'),'account-menu');
    assert.equal((await trigger.innerText()).trim(),commonName);
    assert.deepEqual(await trigger.locator('svg use').evaluateAll(icons=>icons.map(icon=>icon.getAttribute('href'))),
        ['assets/img/bootstrap-icons.svg#person']);
    await checkActionIcons(trigger);
    const options=page.locator('.dropdown-menu[aria-labelledby=account-menu]');
    assert.equal(await trigger.getAttribute('aria-controls'),await options.getAttribute('id'));
    assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('#logout-btn').isVisible(),false);
    await trigger.press('Enter');
    assert.equal(await trigger.getAttribute('aria-expanded'),'true');
    assert.deepEqual(await options.getByRole('button').evaluateAll(items=>items.map(item=>item.id)),
        ['account-identity','logout-btn']);
    const identity=options.locator('#account-identity');
    assert.ok(await identity.isVisible());
    assert.ok(await identity.isDisabled());
    assert.match(dodId,/^\d{10}$/);
    assert.deepEqual((await identity.innerText()).match(/\b\d{10}\b/g),[dodId]);
    assert.deepEqual(await identity.locator('svg use').evaluateAll(icons=>icons.map(icon=>icon.getAttribute('href'))),
        ['assets/img/bootstrap-icons.svg#fingerprint']);
    await checkActionIcons(identity);
    const logout=options.getByRole('button',{name:'Logout',exact:true});
    assert.equal(await logout.getAttribute('id'),'logout-btn');
    assert.ok(await logout.isEnabled());
    const [identityIcon,logoutIcon,idLabel,logoutLabelX]=await Promise.all([
        identity.locator('svg').boundingBox(), logout.locator('svg').boundingBox(),
        identity.locator('#account-dod-id').boundingBox(),
        logout.evaluate(button=>{
            const label=Array.from(button.childNodes).find(node=>node.nodeType===Node.TEXT_NODE && node.textContent.includes('Logout'));
            const range=document.createRange();
            range.setStart(label,label.textContent.indexOf('Logout'));
            range.setEnd(label,label.textContent.length);
            return range.getBoundingClientRect().left;
        })
    ]);
    assert.ok(Math.abs(identityIcon.x-logoutIcon.x)<=1,'The two account menu icons align');
    assert.ok(Math.abs(idLabel.x-logoutLabelX)<=1,'Logout text aligns with the DoD ID');
    const box=await options.boundingBox();
    assert.ok(box && box.x>=-1 && box.x+box.width<=page.viewportSize().width+1,'Account menu fits the viewport');
    const triggerBox=await trigger.boundingBox();
    const navbarRight=await page.locator('#site-navbar').evaluate(nav=>
        nav.getBoundingClientRect().right-parseFloat(getComputedStyle(nav).paddingRight));
    assert.ok(Math.abs(triggerBox.x+triggerBox.width-navbarRight)<=1,'Account button aligns with the navbar right edge');
    assert.ok(Math.abs(box.x+box.width-navbarRight)<=1,'Account menu opens flush with the button right edge');
    await trigger.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'logout-btn','Tab skips the disabled identity');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'account-menu');
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'logout-btn','ArrowDown skips the disabled identity');
    await page.keyboard.press('Escape');
    assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    assert.equal(await options.isVisible(),false);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'account-menu');
}
async function checkDatabaseGroup(page) {
    const download=page.getByRole('button',{name:'Download .accdb',exact:true});
    const options=page.getByRole('button',{name:'More',exact:true});
    assert.ok(await download.evaluate(el=>el.closest('.btn-group')?.contains(document.getElementById('database-menu'))));
    const [left,right]=await Promise.all([download.boundingBox(),options.boundingBox()]);
    assert.ok(Math.abs(left.x+left.width-right.x)<=1.5,'Download and More share a border');
    assert.ok(Math.abs(left.y-right.y)<=1,'Both actions are on the same line');
    await options.click();
    const list=page.locator('#database-options');
    await list.waitFor();
    assert.equal(await list.getByRole('button',{name:'Delete database',exact:true}).count(),0);
    assert.equal(await list.locator('#manage-editors-btn').count(),0);
    await checkActionIcons(download);
    await checkActionIcons(list.getByRole('button'));
    const box=await list.boundingBox();
    const viewport=page.viewportSize().width;
    assert.ok(box.x>=-1 && box.x+box.width<=viewport+1,'Database menu stays in the viewport at '+viewport);
    if (right.x+box.width<=viewport-1) {
        assert.ok(Math.abs(box.x-right.x)<=1.5,'Database menu aligns to Options when there is room at '+viewport);
    }
    await options.press('Escape');
    assert.equal(await list.isVisible(),false);
}

async function renameSelectedFolder(page,name) {
    await page.locator('#edit-folder-btn').click();
    await page.locator('#folder-name').fill(name);
    await page.locator('#apply-folder').click();
}

test('responsive guest navigation creates, saves, shares and reopens a real NAVFIT',browserTestOptions,async t=>{
    const {api,page,post,files,errors}=await openBrowserWorkspace(t);
    await page.goto(api.origin);
    await page.getByRole('button',{name:'I Agree'}).click();
    await responsive(page);
    await navbarControls(page,['#start-editing-menu','#new-file-btn','#import-btn','#edit-btn','#login-btn','#user-btn','#account-menu','#logout-btn']);
    assert.equal(await page.locator('#account-menu').isVisible(),false);
    assert.equal(await page.locator('#account-identity').isVisible(),false);
    await checkStartPageNavfits(page,false);
    assert.equal(await page.locator('#logout-btn').isVisible(),false);
    assert.equal(await page.locator('#login-btn').isVisible(),true);
    await page.setViewportSize({width:320,height:780});
    await revealNavAction(page,'#new-file-btn');
    await page.locator('#new-file-btn').click();
    await page.waitForURL('**/file.html?fileUUID=*');
    const editorURL=page.url();
    const id=new URL(editorURL).searchParams.get('fileUUID');
    files.add(id);
    await page.getByRole('button',{name:'Root',exact:true}).waitFor();
    await responsive(page);
    await navbarControls(page,['#save-btn','#share-menu','#send-link-btn','#manage-editors-btn','#export-btn','#database-menu','#delete-btn','#navfit-json-btn','#user-btn']);
    assert.equal(await page.locator('#account-dropdown').count(),1);
    assert.ok(await page.locator('#account-dropdown').isHidden(),'Guests have no file-page account dropdown');
    await checkMergeButton(page);
    const navfits=page.getByRole('button',{name:'NAVFITs',exact:true});
    await checkNavfitsPopover(page,false);
    await page.setViewportSize({width:320,height:780});
    assert.equal(await page.locator('#navbarNav').isVisible(),false);
    assert.equal(await page.locator('#save-btn').isVisible(),true);
    assert.equal(await page.locator('#share-menu').isVisible(),true);
    assert.equal(await page.locator('#send-link-btn').isVisible(),false);
    const remove=page.getByRole('button',{name:'Delete database',exact:true});
    await checkActionIcons(remove);
    const pendingDialog=page.waitForEvent('dialog');
    const deletion=remove.click();
    const question=await pendingDialog;
    const message=question.message();
    const type=question.type();
    await question.dismiss();
    await deletion;
    assert.equal(type,'confirm');
    assert.match(message,/delete.*database.*reports/i);
    assert.equal(page.url(),editorURL);
    assert.equal(await page.locator('#export-btn').isVisible(),false);
    await checkSaveButton(page,false);
    assert.equal(await page.locator('#save-status.text-success').count(),0);
    await renameSelectedFolder(page,'Navigation sample');
    await checkSaveButton(page,true);
    const save=page.waitForResponse(r=>new URL(r.url()).pathname==='/edit');
    await page.locator('#save-btn').click();
    assert.equal((await (await save).json()).Status,0);
    await page.locator('#save-status.text-success').waitFor();
    assert.equal(await page.locator('#save-status').textContent(),'All changes saved');
    await checkSaveButton(page,false);
    assert.equal(await page.locator('#success-alert').isVisible(),false);
    assert.ok(await navfits.isDisabled(),'Saving a public file keeps NAVFITs disabled for a guest');
    assert.equal((await post('/file',{fileUUID:id,type:0})).NavFitDatabase.folders[0].FolderName,'Navigation sample');
    const share=page.getByRole('button',{name:'Access',exact:true});
    await share.press('Enter');
    assert.equal(await share.getAttribute('aria-expanded'),'true');
    assert.equal(await share.getAttribute('aria-controls'),'share-actions');
    const options=page.locator('#share-actions');
    assert.equal(await options.getAttribute('aria-labelledby'),'share-menu');
    assert.deepEqual((await options.getByRole('button').allInnerTexts()).map(text=>text.trim()),['Manage editors','Access Link']);
    const manageEditors=options.getByRole('button',{name:'Manage editors',exact:true});
    assert.ok(await manageEditors.evaluate(button=>button.disabled),'Guest editor management remains disabled after saving');
    const accessLink=options.getByRole('button',{name:'Access Link',exact:true});
    assert.ok(await accessLink.isEnabled());
    await share.press('ArrowDown');
    assert.ok(await accessLink.evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Enter');
    assert.equal(await share.getAttribute('aria-expanded'),'false');
    const urlField=page.getByRole('textbox',{name:'NAVFIT access URL',exact:true});
    assert.equal(await urlField.inputValue(),editorURL);
    const copy=page.getByRole('button',{name:'Copy',exact:true});
    const [fieldBox,copyBox]=await Promise.all([urlField.boundingBox(),copy.boundingBox()]);
    assert.ok(copyBox.x>=fieldBox.x+fieldBox.width-1 && copyBox.x+copyBox.width<=321 &&
        Math.abs(copyBox.y-fieldBox.y)<=1,'Copy sits beside the URL at 320px');
    await page.locator('#warn-close-btn').click();
    await menu(page,true);
    const database=page.getByRole('button',{name:'More',exact:true});
    await database.click();
    await page.locator('#navfit-json-btn').click();
    assert.match(await page.locator('#textarea-data').inputValue(),/Navigation sample/);
    await page.locator('#textarea-close-btn').click();
    await revealNavAction(page,'#export-btn');
    const ready=page.waitForEvent('download');
    await page.locator('#export-btn').click();
    const buffer=await fs.readFile(await (await ready).path());
    assert.match(buffer.subarray(0,32).toString('latin1'),/Standard ACE DB/);
    const newTab=page.context().waitForEvent('page');
    await page.getByRole('link',{name:'NAVFIT99 home'}).click({modifiers:['Control']});
    const homeTab=await newTab;
    await homeTab.waitForURL(api.origin+'/');
    assert.notEqual(homeTab,page);
    await homeTab.close();
    assert.equal(page.url(),editorURL,'Opening Home in another tab keeps the editor open');
    await renameSelectedFolder(page,'Pending on exit');
    const home=page.getByRole('link',{name:'NAVFIT99 home'});
    const leaveDialog=page.locator('#leave-file-dialog');
    const leaveURL=leaveDialog.locator('#leave-file-url');
    const copyLeaveURL=leaveDialog.locator('#copy-leave-file-url');
    for (const [status,body,notice] of [
        [503,{Status:-1},/save failed/i],
        [200,{Status:-1,StatusData:'Save rejected by the server.'},/save rejected/i]
    ]) {
        await page.route('**/edit',route=>route.fulfill({status,json:body}),{times:1});
        await home.click();
        await page.locator('#error-text').filter({hasText:notice}).waitFor();
        assert.ok(await leaveDialog.isHidden(),'A failed autosave keeps the access-link dialog closed');
        await checkSaveButton(page,true);
        await page.locator('#error-close-btn').click();
    }
    assert.equal(page.url(),editorURL);
    assert.equal((await post('/file',{fileUUID:id,type:0})).NavFitDatabase.folders[0].FolderName,'Navigation sample');

    // Keep a manual save in flight while the user makes another edit and clicks Home.
    let release;
    const gate=new Promise(resolve=>{release=resolve;});
    await page.route('**/edit',async route=>{await gate; await route.continue();},{times:1});
    const manual=page.waitForRequest(r=>new URL(r.url()).pathname==='/edit');
    let completedSaves=0;
    const countSave=r=>{if (new URL(r.url()).pathname==='/edit' && r.ok()) completedSaves++;};
    page.on('response',countSave);
    try {
        await page.locator('#save-btn').click();
        await manual;
        await checkSaveButton(page,false);
        await renameSelectedFolder(page,'Saved before leaving');
        await checkSaveButton(page,false);
        await home.click();
        assert.ok(await leaveDialog.isHidden(),'The dialog waits for the outstanding save');
    } finally {
        release();
    }
    await leaveDialog.waitFor();
    assert.equal(completedSaves,2,'The dialog opens after both edits have been saved');
    page.off('response',countSave);
    assert.equal(await leaveURL.inputValue(),editorURL);
    assert.ok(await leaveURL.evaluate(input=>input.readOnly));
    await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:api.origin});
    await page.evaluate(()=>navigator.clipboard.writeText(''));
    await copyLeaveURL.click();
    await page.waitForFunction(async expected=>(await navigator.clipboard.readText())===expected,editorURL);
    assert.ok(await leaveDialog.isVisible(),'Copy keeps the file open');
    await leaveDialog.locator('#stay-on-file').click();
    await leaveDialog.waitFor({state:'hidden'});
    await checkSaveButton(page,false);
    assert.equal(page.url(),editorURL);
    assert.equal((await post('/file',{fileUUID:id,type:0})).NavFitDatabase.folders[0].FolderName,'Saved before leaving');

    await home.click();
    await leaveDialog.waitFor();
    await page.evaluate(()=>Object.defineProperty(navigator.clipboard,'writeText',{
        value:async()=>{throw new DOMException('Clipboard access denied','NotAllowedError');}
    }));
    await copyLeaveURL.click();
    await leaveDialog.getByRole('status').getByText('Copy the selected link manually.',{exact:true}).waitFor();
    const selection=await leaveURL.evaluate(input=>input.value.slice(input.selectionStart,input.selectionEnd));
    assert.equal(selection,editorURL,'When copying is denied the whole link is selected for manual copying');
    await page.keyboard.press('Escape');
    await leaveDialog.waitFor({state:'hidden'});
    assert.equal(page.url(),editorURL);
    await home.click();
    await leaveDialog.locator('#go-home').click();
    await page.waitForURL(api.origin+'/');
    await page.getByRole('button',{name:'I Agree'}).click();
    await revealNavAction(page,'#edit-btn');
    await page.locator('#edit-btn').press('Space');
    await page.getByRole('textbox',{name:'NAVFIT ID'}).fill(id);
    await page.locator('#edit-submit-btn').click();
    await page.waitForURL(editorURL);
    await page.getByRole('button',{name:'Saved before leaving',exact:true}).waitFor();
    assert.deepEqual(errors,[]);
});

// A supplied synthetic session exercises the real loopback Java /me, /editor and private file APIs.
// With no local session fixture, stub identity and list responses and serve the test's public file.
test('the CAC callback, account list, editor and logout have distinct navbar destinations',browserTestOptions,async t=>{
    const {api,page,post,files,errors}=await openBrowserWorkspace(t);
    const realSession=process.env.NAVFIT_TEST_LOGIN_TOKEN;
    const token=realSession || 'synthetic-navbar-token';
    const auth={Authorization:'Bearer '+token};
    let profile,id;
    if (realSession) {
        const me=await fetch(new URL('/me',api),{headers:auth});
        assert.equal(me.status,200,'Use a synthetic session for the local server.');
        profile=await me.json();
        const privateRequest=async(route,fields)=>(await fetch(new URL(route,api),{method:'POST',headers:auth,body:new URLSearchParams(fields)})).json();
        const created=await privateRequest('/newFile',{});
        assert.equal(created.Status,0);
        id=created.StatusData;
        t.after(async()=>assert.equal((await privateRequest('/edit',{fileUUID:id,editScope:0,editOp:3})).Status,0));
    } else {
        profile={commonName:'SYNTHETIC.NAVBAR.WITH.A.LONG.AFFILIATION.NAME',dodId:'0000000001'};
        id=(await post('/newFile',{})).StatusData;
        files.add(id);
        await page.route(u=>u.origin===api.origin && ['/me','/editor','/file','/edit'].includes(u.pathname),async route=>{
            assert.equal(route.request().headers().authorization,'Bearer '+token);
            const path=new URL(route.request().url()).pathname;
            let json;
            if (path==='/me') json=profile;
            else if (path==='/editor') json={Status:0,NavFitDatabase:[id]};
            else {
                const fields=Object.fromEntries(new URLSearchParams(route.request().postData()));
                assert.equal(fields.fileUUID,id);
                json=await post(path,fields);
            }
            await route.fulfill({json});
        });
    }
    // Only the Go CAC handshake and logout are intercepted. No production traffic or real card.
    const callback=new URL('/user.html',api);
    callback.hash=new URLSearchParams({token});
    await page.route('https://navfit99-auth.runs.io/verify',route=>route.fulfill({contentType:'text/html',
        body:'<script>location.replace('+JSON.stringify(callback.href)+')</script>'}));
    const cors={'Access-Control-Allow-Origin':api.origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization'};
    let loggedOut=false;
    await page.route('https://navfit99-auth.runs.io/logout',async route=>{
        if (route.request().method()!=='OPTIONS') {
            assert.equal(route.request().method(),'POST');
            assert.equal(route.request().headers().authorization,'Bearer '+token);
            loggedOut=true;
        }
        await route.fulfill({status:204,headers:cors});
    });
    await page.setViewportSize({width:320,height:780});
    await page.goto(api.origin+'/user.html');
    await page.getByRole('link',{name:'Log in with CAC'}).waitFor();
    await menu(page,true);
    assert.ok(await page.locator('#user-btn').isVisible(),'Guests see NAVFITs in the mobile file-list menu');
    await page.setViewportSize({width:1200,height:780});
    await checkStartPageNavfits(page,false);
    assert.equal(await page.locator('#account-menu').isVisible(),false);
    assert.equal(await page.locator('#account-identity').isVisible(),false);
    assert.equal(await page.locator('#logout-btn').isVisible(),false);
    await page.goto(api.origin+'/');
    await page.getByRole('button',{name:'I Agree'}).click();
    await revealNavAction(page,'#login-btn');
    await page.locator('#login-btn').click();
    const memberFile=page.getByRole('button',{name:id});
    await memberFile.waitFor();
    const heading=page.locator('#filelist').getByRole('heading',{name:'NAVFITs you have access to',exact:true,level:2});
    assert.deepEqual(await heading.locator('svg use').evaluateAll(icons=>icons.map(icon=>icon.getAttribute('href'))),
        ['assets/img/bootstrap-icons.svg#database']);
    await checkActionIcons(heading);
    assert.equal(await page.locator('.filelist-btn svg').count(),0);
    assert.equal(page.url(),api.origin+'/user.html');
    await responsive(page);
    await navbarControls(page,['#user-btn','#start-editing-menu','#new-file-btn','#import-btn','#edit-btn','#account-menu','#logout-btn']);
    await checkStartPageNavfits(page,true);
    const listButton=page.getByRole('button',{name:'NAVFITs',exact:true});
    assert.equal(await listButton.getAttribute('aria-current'),'page');
    const refresh=page.waitForResponse(response=>new URL(response.url()).pathname==='/editor');
    await listButton.click();
    assert.equal((await refresh).status(),200);
    await memberFile.waitFor();
    assert.equal(page.url(),api.origin+'/user.html');
    await page.setViewportSize({width:320,height:780});
    await revealNavAction(page,'#account-menu');
    await checkAccountDropdown(page,profile);
    await memberFile.click();
    await page.getByRole('button',{name:'Root',exact:true}).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('fileUUID'),id);
    const prompts=[];
    page.on('dialog',dialog=>{prompts.push(dialog.message()); return dialog.accept();});
    const navfits=page.getByRole('group',{name:'File actions'}).getByRole('button',{name:'NAVFITs',exact:true});
    assert.ok(await navfits.isVisible(),'NAVFITs is visible with the mobile menu closed');
    assert.ok(await navfits.evaluate(el=>el.closest('#user-btn-parent').nextElementSibling?.id==='save-btn'),'NAVFITs immediately precedes Save');
    await revealNavAction(page,'#account-menu');
    await checkAccountDropdown(page,profile);
    if (await page.locator('#navbarNav').isVisible()) await menu(page,false);
    await responsive(page);
    await checkAccountDropdown(page,profile);
    await checkNavfitsPopover(page,true);
    await renameSelectedFolder(page,'Saved on file-list navigation');
    await navfits.click();
    await memberFile.waitFor();
    await revealNavAction(page,'#edit-btn');
    await page.locator('#edit-btn').click();
    await page.getByRole('textbox',{name:'NAVFIT ID'}).fill(id);
    await page.locator('#edit-submit-btn').click();
    await page.getByRole('button',{name:'Saved on file-list navigation',exact:true}).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('fileUUID'),id);
    await renameSelectedFolder(page,'Saved on home navigation');
    await page.getByRole('link',{name:'NAVFIT99 home'}).click();
    await page.waitForURL(api.origin+'/');
    await page.getByRole('button',{name:'I Agree'}).click();
    await revealNavAction(page,'#user-btn');
    await checkStartPageNavfits(page,true);
    assert.equal(await page.locator('#login-btn').isVisible(),false);
    await checkAccountDropdown(page,profile);
    await page.locator('#user-btn').click();
    await memberFile.click();
    await page.getByRole('button',{name:'Saved on home navigation',exact:true}).waitFor();
    await renameSelectedFolder(page,'Saved before logout');
    await page.route(api.origin+'/edit',route=>route.fulfill({status:503,json:{Status:-1}}),{times:1});
    await revealNavAction(page,'#logout-btn');
    await page.locator('#logout-btn').click();
    await page.locator('#error-alert').filter({hasText:/save failed/i}).waitFor();
    assert.ok(!loggedOut,'Failed saves keep the file page signed in');
    assert.ok(await page.locator('#save-btn').isEnabled());
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('token')),token);
    const finalSave=page.waitForResponse(response=>new URL(response.url()).pathname==='/edit');
    await revealNavAction(page,'#logout-btn');
    await page.locator('#logout-btn').click();
    await page.waitForURL(api.origin+'/');
    assert.equal((await finalSave).status(),200);
    const fields={fileUUID:id,type:0};
    const saved=realSession ? await (await fetch(new URL('/file',api),{
        method:'POST',headers:auth,body:new URLSearchParams(fields)
    })).json() : await post('/file',fields);
    assert.equal(saved.NavFitDatabase.folders[0].FolderName,'Saved before logout');
    assert.deepEqual(prompts,[],'Signed-in navigation and logout complete without the guest access-link reminder');
    assert.ok(loggedOut);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('token')),null);
    assert.deepEqual(errors,[]);
});

test('ID and share URL entry recover from missing files and keep transient failures retryable',browserTestOptions,async t=>{
    const {api,context,page,post,files,errors}=await openBrowserWorkspace(t);
    const created=await post('/newFile',{});
    assert.equal(created.Status,0);
    const id=created.StatusData;
    files.add(id);
    const missing=require('node:crypto').randomUUID();
    const fileURL=new URL('/file.html',api);
    fileURL.searchParams.set('fileUUID',id);
    await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:api.origin});
    const alert=page.locator('#error-alert');
    const start=page.locator('#start-editing-menu');
    async function tryInput(text) {
        await revealNavAction(page,'#edit-btn');
        await page.getByRole('button',{name:'Edit existing via UUID',exact:true}).click();
        const input=page.getByRole('textbox',{name:'NAVFIT ID or access URL'});
        await input.focus();
        await input.press('Control+a');
        await page.evaluate(value=>navigator.clipboard.writeText(value),text);
        await page.keyboard.press('Control+v');
        await page.waitForFunction(value=>document.querySelector('#edit-uuid-text').value===value,text);
        await input.press('Enter');
    }
    async function atHomeWithError() {
        await page.waitForURL(url=>url.origin===api.origin && url.pathname==='/');
        await alert.waitFor();
        assert.match(await page.locator('#error-text').innerText(),/NAVFIT|access|session|sign in|log in/i);
    }
    async function retryIsAvailable() {
        assert.equal(await start.isEnabled(),true);
        await revealNavAction(page,'#edit-btn');
        assert.equal(await page.locator('#edit-btn').isEnabled(),true);
        await page.keyboard.press('Escape');
    }
    // The first direct link still has to present the disclaimer on the recovery page.
    await page.goto(new URL('/file.html',api).href);
    await atHomeWithError();
    await page.getByRole('button',{name:'I Agree'}).click();
    await retryIsAvailable();
    for(const bad of ['invalid-id','https://example.invalid/file.html',
        'ftp://example.invalid/file.html?fileUUID='+id,api.origin+'/file.html?fileUUID='+id+'&uuid='+missing]) {
        await page.locator('#error-close-btn').click();
        await tryInput(bad);
        await atHomeWithError();
        await retryIsAvailable();
    }
    const absent=page.waitForResponse(response=>{
        const request=response.request();
        return new URL(response.url()).pathname==='/file' && request.method()==='POST' &&
            new URLSearchParams(request.postData()).get('fileUUID')===missing;
    });
    await tryInput(missing);
    assert.equal((await absent).status(),404,'The real API rejects the missing file');
    await atHomeWithError();
    assert.equal(await page.getByRole('button',{name:'I Agree'}).isVisible(),false);
    await retryIsAvailable();
    await tryInput(id);
    await page.getByRole('button',{name:'Root',exact:true}).waitFor();
    assert.equal(page.url(),fileURL.href);
    await page.getByRole('button',{name:'Access',exact:true}).click();
    await page.getByRole('button',{name:'Access Link',exact:true}).click();
    const urlField=page.getByRole('textbox',{name:'NAVFIT access URL',exact:true});
    const copy=page.getByRole('button',{name:'Copy',exact:true});
    const copyStatus=page.locator('#copy-link-status');
    assert.equal(await copyStatus.getAttribute('role'),'status');
    assert.equal(await urlField.inputValue(),fileURL.href);
    await urlField.focus();
    await page.keyboard.press('Tab');
    assert.ok(await copy.evaluate(button=>button===document.activeElement));
    await page.keyboard.press('Enter');
    await copyStatus.getByText('Access link copied.',{exact:true}).waitFor();
    const share=await page.evaluate(()=>navigator.clipboard.readText());
    assert.equal(share,fileURL.href);
    await page.locator('#warn-close-btn').click();
    await page.getByRole('button',{name:'Access',exact:true}).click();
    await page.getByRole('button',{name:'Access Link',exact:true}).click();
    assert.equal(await copyStatus.textContent(),'','Reopening the link clears the previous confirmation');

    // Simulate clipboard writes denied by the browser on this page only.
    await page.evaluate(()=>{
        Object.defineProperty(navigator.clipboard,'writeText',{value:async()=>{
            throw new DOMException('Clipboard access denied','NotAllowedError');
        }});
    });
    await copy.click();
    await copyStatus.getByText('Copy the selected link manually.',{exact:true}).waitFor();
    const selected=await urlField.evaluate(field=>field.value.slice(field.selectionStart,field.selectionEnd));
    assert.equal(selected,share);
    // A previously accepted user can retry immediately after following a malformed direct link.
    await page.goto(new URL('/file.html?fileUUID=malformed',api).href);
    await atHomeWithError();
    await retryIsAvailable();
    await tryInput(share);
    await page.getByRole('button',{name:'Root',exact:true}).waitFor();
    assert.equal(page.url(),fileURL.href);
    await page.goto(new URL('/file.html?fileUUID='+missing,api).href);
    await atHomeWithError();
    // Only the ID is extracted, even when the pasted URL is from another deployment.
    await tryInput('https://example.invalid/file.html?uuid='+id+'#anchor');
    await page.getByRole('button',{name:'Root',exact:true}).waitFor();
    assert.equal(page.url(),fileURL.href);
    const fileEndpoint=api.origin+'/file';
    for(const failure of [400,403,401]) {
        await page.route(fileEndpoint,route=>route.fulfill({status:failure,json:{Status:-1,StatusData:'Synthetic response'}}),{times:1});
        await page.reload();
        await atHomeWithError();
        await retryIsAvailable();
        await page.goto(fileURL.href);
        await page.getByRole('button',{name:'Root',exact:true}).waitFor();
    }
    for(const failure of ['503','disconnected']) {
        await page.route(fileEndpoint,route=>failure==='503' ? route.fulfill({status:503,json:{Status:-1,StatusData:'Service temporarily unavailable'}}) : route.abort('connectionfailed'),{times:1});
        await page.reload();
        await alert.waitFor();
        assert.equal(page.url(),fileURL.href);
        assert.doesNotMatch(await page.locator('#save-status').innerText(),/opening/i);
        for (const key of ['#save-btn','#export-btn','#delete-btn']) assert.equal(await page.locator(key).isDisabled(),true,key);
        await page.reload();
        await page.getByRole('button',{name:'Root',exact:true}).waitFor();
    }
    let fileRequests=0;
    const countFile=request=>{if (new URL(request.url()).pathname==='/file') fileRequests++;};
    page.on('request',countFile);
    await page.evaluate(()=>sessionStorage.setItem('token','synthetic-expired-session'));
    await page.route(api.origin+'/me',route=>route.fulfill({status:401,json:{Status:-1}}),{times:1});
    await page.reload();
    await alert.waitFor();
    assert.doesNotMatch(await page.locator('#save-status').innerText(),/opening/i);
    assert.equal(fileRequests,0,'Session lookup failed before any file request');
    assert.equal(await page.locator('#error-alert').getByRole('link',{name:'Log in with CAC'}).isVisible(),true);
    page.off('request',countFile);
    await page.evaluate(()=>sessionStorage.removeItem('token'));
    await page.goto(api.origin+'/');
    await page.getByRole('button',{name:'I Agree'}).click();
    assert.equal(await alert.isVisible(),false,'Opening Home again clears the one-time access error');
    assert.deepEqual(errors,[]);
});

test('new and import recover from failed responses and can be retried',browserTestOptions,async t=>{
    const {api,page,files,errors}=await openBrowserWorkspace(t);
    async function home() {
        await page.goto(api.origin);
        await page.getByRole('button',{name:'I Agree'}).click();
    }
    async function create() {
        await revealNavAction(page,'#new-file-btn');
        await page.locator('#new-file-btn').click();
    }
    async function checkFailure(action,expected) {
        await page.locator('#error-alert').waitFor();
        assert.equal(page.url(),api.origin+'/');
        assert.match(await page.locator('#error-text').innerText(),expected);
        assert.equal(await page.locator('#'+action+'-loader-aspect').isVisible(),false);
        for (const id of ['start-editing-menu','new-file-btn','import-btn','edit-btn']) {
            assert.equal(await page.locator('#'+id).isEnabled(),true,id);
        }
        assert.ok(await page.locator('#user-btn').isDisabled(),'Retrying a guest action keeps NAVFITs disabled');
        await page.locator('#error-close-btn').click();
    }
    async function opened() {
        await page.waitForURL('**/file.html?fileUUID=*');
        const id=new URL(page.url()).searchParams.get('fileUUID');
        files.add(id);
        await page.getByRole('button',{name:'Root',exact:true}).waitFor();
        return id;
    }

    await home();
    await page.route(api.origin+'/newFile',route=>route.fulfill({json:{Status:-1,StatusData:'Creation failed'}}),{times:1});
    await create();
    await checkFailure('new-file',/Creation failed/);
    await create();
    const original=await opened();
    const download=page.waitForEvent('download');
    await page.locator('#export-btn').click();
    const accessFile=await (await download).path();

    async function importFile() {
        await revealNavAction(page,'#import-btn');
        const chooser=page.waitForEvent('filechooser');
        await page.locator('#import-btn').click();
        await (await chooser).setFiles(accessFile);
    }
    await home();
    await page.route(api.origin+'/upload',route=>route.fulfill({contentType:'application/json',body:'invalid JSON'}),{times:1});
    await importFile();
    await checkFailure('import',/error/i);
    await importFile();
    assert.notEqual(await opened(),original);
    assert.deepEqual(errors,[]);
});
