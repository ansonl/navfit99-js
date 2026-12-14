const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {PDFDocument,decodePDFRawStream} = require('../js/vendor/pdf-lib-1.17.1.min.js');
const {openBrowserWorkspace,browserTestOptions,revealNavAction} = require('./browser-workspace.js');

const field = (page,key) => page.locator('textarea[data-field="'+key+'"]');
const lines = count => Array.from({length:count},(_,i)=>'Line '+(i+1));

async function seed(workspace, comments='') {
    const {api,post,files,page} = workspace;
    const created = await post('/newFile',{});
    assert.equal(created.Status,0);
    const id = created.StatusData;
    files.add(id);
    const first = await post('/file',{fileUUID:id,type:0});
    const db = first.NavFitDatabase;
    const root = db.folders[0].FolderID;
    const base = {Parent:'a '+root,UIC:'12345',RSUIC:'12345',RSDoDID:'0000000001',
        FromDate:'2025-11-16',ToDate:'2026-11-15',Active:true,Regular:true,Periodic:true,
        PromotionStatus:'REGULAR',PromotionRecom:3,TEAM:4,LEAD:4,PROF:4,MIL:4,EO:4,
        FirstName:'Sample',RSLastName:'Senior',RSFI:'A'};
    db.reports=[{...base,ReportID:1,ReportType:'Eval',Rate:'IT1',FullName:'Morgan, Sample',LastName:'Morgan',
        Comments:comments,CommentsPitch:'10 POINT',PA:4,QUAL:4}];
    const result=await post('/edit',{fileUUID:id,editScope:0,editOp:2,baseDigest:first.Digest,navfitNewData:JSON.stringify(db)});
    assert.equal(result.Status,0,result.StatusData);
    await page.goto(new URL('/file.html?fileUUID='+id,api).href);
    await page.getByRole('button',{name:'I Agree'}).click();
    return id;
}
async function editMember(page) {
    await page.getByRole('button',{name:/Morgan, Sample/}).press('Enter');
    await field(page,'Comments').waitFor();
}
async function save(page) {
    const reply = page.waitForResponse(r=>new URL(r.url()).pathname==='/edit' && r.request().method()==='POST');
    await page.locator('#save-btn').click();
    const json=await (await reply).json();
    assert.equal(json.Status,0,json.StatusData);
    await page.locator('#save-status.text-success').waitFor();
}
async function select(input,start,end) {
    await input.focus();
    await input.evaluate((el,range)=>el.setSelectionRange(...range),[start,end]);
}
// A native paste follows a real browser clipboard write in a fresh headless browser context.
async function paste(page,text) {
    await page.evaluate(value=>navigator.clipboard.writeText(value),text);
    await page.keyboard.press('Control+v');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
}
async function download(page,button) {
    await revealNavAction(page,button);
    const ready=page.waitForEvent('download');
    await page.locator(button).click();
    return fs.readFile(await (await ready).path());
}
async function importAccess(workspace,buffer) {
    const {page,api,files}=workspace;
    await page.goto(api.origin);
    await page.getByRole('button',{name:'I Agree'}).click();
    await revealNavAction(page,'#import-btn');
    const chooser=page.waitForEvent('filechooser');
    await page.locator('#import-btn').click();
    await (await chooser).setFiles({name:'synthetic-comments.accdb',mimeType:'application/octet-stream',buffer});
    await page.waitForURL('**/file.html?fileUUID=*');
    const id=new URL(page.url()).searchParams.get('fileUUID');
    files.add(id);
    await page.locator('#folders-container .folder-title').first().waitFor();
    return id;
}
function pdfDrawnLines(pdf,pageIndex) {
    const contents=pdf.getPage(pageIndex).node.Contents().asArray();
    return contents.flatMap(ref=>{
        const raw=decodePDFRawStream(pdf.context.lookup(ref)).decode();
        return Array.from(Buffer.from(raw).toString('latin1').matchAll(/<([\da-f]+)>\s*Tj/gi),
            ([,hex])=>Buffer.from(hex,'hex').toString('latin1'));
    });
}

test('the save status only turns green when all edits are confirmed', browserTestOptions, async t => {
    const workspace=await openBrowserWorkspace(t);
    const {api,page,post}=workspace;
    const id=await seed(workspace);
    await editMember(page);
    const comments=field(page,'Comments');
    const status=page.locator('#save-status');
    const green=page.locator('#save-status.text-success');
    await comments.fill('First draft');
    await save(page);
    assert.equal(await status.textContent(),'All changes saved');
    assert.equal(await page.locator('#success-alert').isVisible(),false);

    await comments.fill('Second draft');
    assert.equal(await green.count(),0);
    let release;
    const held=new Promise(resolve=>{ release=resolve; });
    await page.route(api.origin+'/edit',async route=>{
        const response=await route.fetch();
        await held;
        await route.fulfill({response});
    },{times:1});
    try {
        await page.locator('#save-btn').click();
        assert.equal(await status.textContent(),'Saving...');
        assert.equal(await green.count(),0);
        await comments.fill('Edited while saving');
    } finally {
        release();
    }
    await page.waitForFunction(()=>document.getElementById('save-status').textContent==='Unsaved changes');
    assert.equal(await green.count(),0);
    assert.equal((await post('/file',{fileUUID:id,type:0})).NavFitDatabase.reports[0].Comments,'Second draft');
    await save(page);
    assert.equal((await post('/file',{fileUUID:id,type:0})).NavFitDatabase.reports[0].Comments,'Edited while saving');
});

test('comment wrapping, typing and paste preserve text through save, Access and PDF', browserTestOptions, async t=>{
    const workspace=await openBrowserWorkspace(t);
    const {api,context,page,post,errors}=workspace;
    await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:api.origin});
    const id=await seed(workspace);
    await editMember(page);
    const comments=field(page,'Comments');
    const status=comments.locator('..').locator('.line-status');
    const rowPrefix=lines(17).join('\n')+'\n';
    const full=rowPrefix+'A'.repeat(88)+'TAILEND'; // exactly 18 rows and 95 columns at 10 POINT
    await comments.focus();
    await paste(page,full);
    assert.equal(await comments.inputValue(),full);
    assert.match(await status.innerText(),/18\D+18\b/);
    await select(comments,full.length,full.length);
    await page.keyboard.type('X');
    assert.equal(await comments.inputValue(),full,'A further keystroke cannot spill onto row 19');
    assert.match(await status.innerText(),/19|full|limit/i);
    await page.keyboard.press('Enter');
    assert.equal(await comments.inputValue(),full,'A trailing blank line also uses a row');
    const start=rowPrefix.length+88;
    await select(comments,start,start+4);
    await paste(page,'LONGER REPLACEMENT');
    assert.equal(await comments.inputValue(),full,'An oversized middle replacement must preserve both ends');
    assert.deepEqual(await comments.evaluate(el=>[el.selectionStart,el.selectionEnd]),[start,start+4]);
    await paste(page,'SAFE');
    const replaced=full.replace('TAILEND','SAFEEND');
    assert.equal(await comments.inputValue(),replaced);
    await save(page);
    const saved=await post('/file',{fileUUID:id,type:0});
    assert.equal(saved.NavFitDatabase.reports[0].Comments,replaced);

    const pitch=page.locator('[data-field=CommentsPitch]');
    await pitch.selectOption('12 POINT'); // at 85 columns the last line needs two rows
    assert.equal(await comments.inputValue(),replaced);
    assert.equal(await comments.getAttribute('aria-invalid'),'true');
    await page.locator('#save-btn').click();
    const saveError=page.locator('#error-text');
    await saveError.waitFor();
    const message=await saveError.innerText();
    for (const detail of [/43/,/19/,/18/,/85/]) assert.match(message,detail);
    assert.equal((await post('/file',{fileUUID:id,type:0})).Digest,saved.Digest);
    await page.locator('#error-close-btn').click();

    // Nine-point (10 POINT) and ten-point (12 POINT) Courier use different columns on the form.
    // Keep two unbroken pieces on the first line and a full blank paragraph before the final line.
    const hardWord='Q'.repeat(85)+'TERM';
    const source=hardWord+'\n\nFinal printable line';
    await select(comments,0,replaced.length);
    await paste(page,source);
    assert.equal(await comments.inputValue(),source);
    assert.match(await status.innerText(),/4\D+18\b/);
    const preview=comments.locator('..').locator('.print-lines-preview');
    await preview.locator('summary').click();
    assert.deepEqual((await preview.locator('pre').textContent()).split('\n'),['Q'.repeat(85),'TERM','','Final printable line']);
    await save(page);
    await page.reload();
    await editMember(page);
    assert.equal(await comments.inputValue(),source);
    assert.equal(await pitch.inputValue(),'12 POINT');
    await page.locator('#back-to-reports').click();
    const access=await download(page,'#export-btn');
    assert.match(access.subarray(0,32).toString('latin1'),/Standard ACE DB/);
    const imported=await importAccess(workspace,access);
    const row=(await post('/file',{type:0,fileUUID:imported})).NavFitDatabase.reports[0];
    assert.equal(row.Comments.replace(/\r\n/g,'\n'),source);
    assert.equal(row.CommentsPitch,'12 POINT');
    await page.getByRole('button',{name:/Morgan, Sample/}).click();
    await page.locator('#print-report-btn').click();
    await page.locator('#pdf-dialog[open]').waitFor();
    const pdf=await PDFDocument.load(await download(page,'#download-pdf'));
    assert.equal(pdf.getPageCount(),2);
    const drawn=pdfDrawnLines(pdf,1);
    const marker=drawn.indexOf('Q'.repeat(85));
    assert.ok(marker>=0,'Expected the 85-column comment row in the PDF');
    assert.deepEqual(drawn.slice(marker,marker+3),['Q'.repeat(85),'TERM','Final printable line']);
    assert.deepEqual(errors,[]);
});

test('an imported over-limit comment remains editable and survives an unrelated save intact', browserTestOptions, async t=>{
    const workspace=await openBrowserWorkspace(t);
    const {context,api,page,post,errors}=workspace;
    await page.setViewportSize({width:320,height:720});
    await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:api.origin});
    const original=lines(20).join('\n');
    await seed(workspace,original);
    const imported=await importAccess(workspace,await download(page,'#export-btn'));
    await editMember(page);
    const comments=field(page,'Comments');
    assert.equal(await comments.inputValue(),original);
    assert.equal(await comments.getAttribute('aria-invalid'),'true');
    const status=comments.locator('..').locator('.line-status');
    assert.match(await status.innerText(),/20\D+18|18\D+20/);
    await page.locator('input[data-field=PrimaryDuty]').fill('Training');
    await save(page);
    const stored=(await post('/file',{type:0,fileUUID:imported})).NavFitDatabase.reports[0];
    assert.equal(stored.Comments.replace(/\r\n/g,'\n'),original);
    assert.equal(stored.PrimaryDuty,'Training');
    await page.locator('#print-report-btn').click();
    const guidance=page.locator('#report-list #report-guidance');
    await guidance.waitFor();
    const failed=await guidance.innerText();
    for(const detail of [/43/,/20/,/18/]) assert.match(failed,detail);
    assert.equal(await page.locator('#pdf-dialog').isVisible(),false);
    assert.equal(await page.locator('#error-alert').isVisible(),false);
    await editMember(page);
    // A user can remove a single excess row, even while the field still has 19 of its 18 allowed rows.
    await select(comments,original.lastIndexOf('\n'),original.length);
    await page.keyboard.press('Backspace');
    assert.equal(await comments.inputValue(),lines(19).join('\n'));
    assert.equal(await comments.getAttribute('aria-invalid'),'true');
    await select(comments,0,(await comments.inputValue()).length);
    await paste(page,'\n'.repeat(40)); // shorter in characters, but worse than the current 19 rows
    assert.equal(await comments.inputValue(),lines(19).join('\n'));
    await page.keyboard.type('Reviewed and shortened');
    await save(page);
    const corrected=(await post('/file',{type:0,fileUUID:imported})).NavFitDatabase.reports[0];
    assert.equal(corrected.Comments,'Reviewed and shortened');
    assert.deepEqual(errors,[]);
});

test('the editor applies the printable limits for every report type and narrative field', browserTestOptions, async t=>{
    const workspace=await openBrowserWorkspace(t);
    const {context,api,page,errors}=workspace;
    await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:api.origin});
    await seed(workspace);
    await editMember(page);
    async function checkField(input,columns,limit,first=columns) {
        const status=input.locator('..').locator('.line-status');
        const preview=input.locator('..').locator('.print-lines-preview pre');
        await input.focus();
        // With no word breaks, exactly this many printable characters occupy all available rows.
        const body='M'.repeat(first)+'Z'.repeat((limit-1)*columns);
        await paste(page,body);
        assert.equal(await input.inputValue(),body);
        assert.deepEqual((await preview.textContent()).split('\n').map(row=>row.length),[first,...Array(limit-1).fill(columns)]);
        assert.match(await status.innerText(),new RegExp(limit+' of '+limit+' printable lines'));
        await page.keyboard.type('Q');
        assert.equal(await input.inputValue(),body);
        const message=await status.innerText();
        for (const value of [limit,limit+1,columns,first]) assert.match(message,new RegExp('\\b'+value+'\\b'));
    }
    await checkField(field(page,'Achievements'),93,3);
    await checkField(field(page,'Duties'),93,4,72);
    await checkField(field(page,'Qualifications'),71,2);
    for(const type of ['FitRep','Chief Eval']) {
        await page.locator('#back-to-reports').click();
        await page.locator('#create-report-btn').click();
        await page.locator('.dropdown-menu[aria-labelledby="create-report-btn"]').getByRole('button',{name:type,exact:true}).click();
        const comments=field(page,'Comments');
        if (type==='FitRep') {
            await checkField(comments,95,18);
            await comments.fill('');
            await page.locator('[data-field=CommentsPitch]').selectOption('12 POINT');
            await checkField(comments,85,18);
            const retained=await comments.inputValue();
            const rate=page.locator('[data-field=Rate]');
            for (const [grade,supported] of [['W-1',false],['LT',true],['RADM',false],['CAPT',true]]) {
                await rate.fill(grade);
                assert.equal(await rate.evaluate(el=>el===document.activeElement),true);
                assert.equal(await comments.inputValue(),retained);
                assert.equal(await comments.locator('..').locator('.line-status').count(),supported ? 1 : 0);
            }
        } else {
            await checkField(comments,91,6);
            await checkField(page.locator('#block33 textarea[data-field$=DN1]'),55,2);
        }
    }
    assert.deepEqual(errors,[]);
});
