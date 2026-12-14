const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {PDFDocument,decodePDFRawStream} = require('../js/vendor/pdf-lib-1.17.1.min.js');
const {openBrowserWorkspace,browserTestOptions,revealNavAction} = require('./browser-workspace.js');

test('create, edit, print and round-trip a named folder tree in the browser', browserTestOptions, async t => {
    const {api,page,post,files,errors} = await openBrowserWorkspace(t);
    const field = key => page.locator('[data-field="'+key+'"]').first();
    const click = selector => page.locator(selector).click();
    const folder = name => page.locator('#folders-container').getByRole('button',{name,exact:true});
    let pdfLibraryRequests = 0;
    await page.route('**/js/vendor/pdf-lib-*.min.js', route => {
        pdfLibraryRequests++;
        return pdfLibraryRequests === 1 ? route.fulfill({status:503,body:''}) : route.fallback();
    });
    const createReportMenu = page.locator('.dropdown-menu[aria-labelledby="create-report-btn"]');
    async function checkIcon(button,symbol) {
        const icon=button.locator('svg.action-icon[aria-hidden="true"] use');
        assert.equal(await icon.getAttribute('href'),'assets/img/bootstrap-icons.svg#'+symbol);
        assert.ok(await icon.evaluate(use=>{
            const {width,height}=use.getBBox();
            return width>0 && height>0;
        }),symbol+' draws in the workspace');
    }
    async function checkFolderLabel(label,name,symbol) {
        assert.equal((await label.innerText()).trim(),name);
        await checkIcon(label,symbol);
        const followsIcon = await label.evaluate((element,name)=>{
            const svg = element.querySelector('svg');
            const range = document.createRange();
            range.selectNodeContents(element);
            range.setStartAfter(svg);
            const text = [...range.getClientRects()].find(rect=>rect.width>0);
            const icon = svg.getBoundingClientRect();
            return range.toString().trim()===name && text &&
                (text.left>=icon.right-1 || text.top>=icon.bottom-1);
        },name);
        assert.ok(followsIcon,symbol+' appears before the visible folder name');
    }
    async function activeFile() {
        await page.waitForURL('**/file.html?fileUUID=*');
        const id = new URL(page.url()).searchParams.get('fileUUID');
        files.add(id);
        await page.locator('#folders-container .folder-title').first().waitFor();
        return id;
    }
    async function save() {
        const response = page.waitForResponse(r=>new URL(r.url()).pathname==='/edit' && r.request().method()==='POST');
        await click('#save-btn');
        assert.equal((await (await response).json()).Status,0);
        await page.locator('#save-status.text-success').waitFor();
    }
    async function editFolder(name,create) {
        await click(create?'#create-folder-btn':'#edit-folder-btn');
        await page.locator('#folder-name').fill(name);
        await click('#apply-folder');
        await page.waitForFunction(n=>document.getElementById('folder-heading').innerText.trim()===n,name);
    }
    async function addReport(type,last,rate) {
        await click('#create-report-btn');
        await createReportMenu.getByRole('button',{name:type,exact:true}).click();
        assert.equal(await page.locator('.report-guidance:visible').count(),0,'The individual report editor omits report guidance');
        assert.ok(await page.locator('#create-report-btn').isHidden());
        await field('LastName').fill(last);
        await field('FirstName').fill('Sample');
        await field('Rate').fill(rate);
        await field('UIC').fill('12345');
        await field('Active').check();
        await field('PromotionStatus').selectOption('REGULAR');
        await field('Regular').check();
        await field('Periodic').check();
        await field('FromDate').fill('2025-11-16');
        await field('ToDate').fill('2026-11-15');
        await field('RSLastName').fill('Senior');
        await field('RSFI').fill('A');
        await field('RSDoDID').fill('0000000001');
        await field('RSUIC').fill('12345');
        if (type==='FitRep') await field('Desig').fill('1110');
        if (type==='Chief Eval') await field('SummaryRank').fill('1');
        for(let number=33;number<=39;number++) await page.locator('#block'+number+' input[type=radio][value="4"]').check();
        await page.locator('input[data-field="PromotionRecom"][value="3"]').check();
        await field('Comments').fill('Synthetic '+last+' report comments.');
        await click('#back-to-reports');
    }
    async function downloaded(trigger) {
        const ready = page.waitForEvent('download');
        await trigger();
        const download = await ready;
        return fs.readFile(await download.path());
    }
    async function pdfButton(button,pages,member) {
        await click(button);
        await page.locator('#pdf-dialog[open]').waitFor();
        const buffer = await downloaded(()=>click('#download-pdf'));
        const pdf = await PDFDocument.load(buffer);
        assert.equal(pdf.getPageCount(),pages,button);
        assert.deepEqual(pdf.getPage(0).getSize(),{width:612,height:792});
        // Read the PDF text drawing operators (including hex-encoded strings in the overlay).
        if (member) {
            const drawn = pdf.getPages().flatMap(p=>{
                const contents=p.node.Contents();
                const refs=typeof contents.asArray==='function' ? contents.asArray() : [contents];
                return refs.map(ref=>{
                    const text=Buffer.from(decodePDFRawStream(pdf.context.lookup(ref)).decode()).toString('latin1');
                    return text.replace(/<([0-9a-f]+)>/gi,(_,hex)=>Buffer.from(hex,'hex').toString('latin1'));
                });
            }).join(' ');
            assert.ok(drawn.toLowerCase().includes(member.toLowerCase()),'Expected '+member+' in '+button+' output');
        }
        await click('#close-pdf');
    }
    await page.goto(api.origin);
    await page.getByRole('button',{name:'I Agree'}).click();
    assert.equal(await page.evaluate(()=>$.fn.dropdown.Constructor.VERSION),'4.6.2');
    await revealNavAction(page,'#new-file-btn');
    await click('#new-file-btn');
    const id = await activeFile();
    await checkIcon(page.locator('#share-menu'),'link');
    await checkIcon(page.locator('#database-menu'),'three-dots');
    assert.deepEqual(await page.locator('.folder-title').allTextContents(),['Root']);
    const createReport = page.getByRole('button',{name:'Create Report',exact:true});
    await checkIcon(createReport,'file-plus');
    await page.locator('#create-folder-btn').press('Tab');
    assert.ok(await createReport.evaluate(button=>button===document.activeElement),'Create Report follows Create Folder in keyboard order');
    await createReport.press('Enter');
    assert.equal(await createReport.getAttribute('aria-expanded'),'true');
    await createReport.press('ArrowDown');
    const reportTypes = createReportMenu.getByRole('button');
    assert.deepEqual(await reportTypes.allTextContents(),['FitRep','Chief Eval','Eval']);
    const fitRep = createReportMenu.getByRole('button',{name:'FitRep',exact:true});
    assert.ok(await fitRep.evaluate(button=>button===document.activeElement));
    await fitRep.press('Escape');
    assert.equal(await createReport.getAttribute('aria-expanded'),'false');
    const longName = 'Annual Officer Fitness Reports for Headquarters and Operational Staff Assignments';
    const folderHeading = page.locator('h1#folder-heading');
    for (const name of ['Root',longName]) {
        if (name===longName) await editFolder(name,false);
        for (const width of [320,767,768,769,992,1200]) {
            await page.setViewportSize({width,height:900});
            assert.equal(await folderHeading.getByRole('button').count(),0,'The folder list heading is static');
            await checkFolderLabel(folderHeading,name,'folder2');
            const header=await page.locator('.folder-sidebar').evaluate(sidebar=>{
                const bounds=el=>el.getBoundingClientRect();
                const center=rect=>rect.top+rect.height/2;
                const title=bounds(sidebar.querySelector('#folders-heading'));
                const create=bounds(sidebar.querySelector('#create-folder-btn'));
                const report=bounds(sidebar.querySelector('#create-report-btn'));
                const style=getComputedStyle(sidebar);
                const insideRight=bounds(sidebar).right-parseFloat(style.borderRightWidth)-parseFloat(style.paddingRight);
                const panel=document.querySelector('.report-workspace');
                const name=panel.querySelector('#folder-heading');
                const actions=[...panel.querySelectorAll('.folder-heading .workspace-actions button.btn')].map(bounds);
                const text=document.createRange();
                text.selectNodeContents(name);
                const lines=[...text.getClientRects()];
                return {titleClear:title.bottom<=create.top || title.right<=create.left,
                    adjacent:Math.abs(center(create)-center(report))<=1 && create.right<=report.left, right:insideRight-report.right,
                    stacked:bounds(panel).top>=bounds(sidebar).bottom, nameWraps:bounds(name).height>parseFloat(getComputedStyle(name).lineHeight)+1,
                    aligned:actions.every(rect=>Math.abs(center(rect)-center(create))<=1),
                    separated:lines.every(line=>actions.every(rect=>line.bottom<=rect.top || line.top>=rect.bottom || line.right<=rect.left)),
                    flowsBelow:lines.some(line=>line.top>=actions[0].bottom && line.right>actions[0].left),
                    visible:actions.every(rect=>rect.left>=0 && rect.right<=innerWidth+1),
                    overflow:document.documentElement.scrollWidth>innerWidth};
            });
            assert.ok(header.titleClear && header.adjacent && Math.abs(header.right)<=1,
                'Create Report sits immediately to the right of Create Folder inside the folder sidebar at '+width);
            assert.equal(header.stacked,width<768,'Folder and report panels stack on phones at '+width);
            assert.ok(header.visible && !header.overflow,'All folder actions fit the viewport at '+width);
            if (width>=768) {
                assert.ok(header.aligned && header.separated,'Create Folder, Edit Folder and all Print buttons line up at '+width);
                if (name===longName) {
                    assert.ok(header.nameWraps,'The long folder name wraps at '+width);
                    if (width===768) assert.ok(header.flowsBelow,'The long name uses the space below the toolbar');
                }
            }
        }
    }
    const printReport = page.getByRole('group',{name:'Printing'}).locator('#print-summary-btn + #print-report-btn');
    assert.ok(await printReport.isVisible(), 'Print Report stays beside Print Summary in an empty folder');
    assert.ok(await printReport.isDisabled(), 'An empty folder has no selected report to print');
    const reportActions = page.locator('#report-actions');
    const editReport = reportActions.getByRole('button',{name:'Edit Report',exact:true});
    const deleteReport = reportActions.getByRole('button',{name:'Delete Report',exact:true});
    const editJSON = reportActions.getByRole('button',{name:'Edit report JSON',exact:true});
    assert.equal(await reportActions.isVisible(),false,'An empty folder hides the report actions');
    await editFolder('Training & Readiness',false);
    await editFolder('Annual reports',true);
    await editFolder('E-6 reports',true);
    await addReport('Eval','Bennett','IT1');
    await addReport('Eval','Morgan','LS1');
    await editReport.click();
    await page.getByText('Post-group RSCA',{exact:true}).click();
    await page.getByLabel('Prior graded-trait sum').fill('0');
    await page.getByLabel('Prior graded-trait count').fill('0');
    const projection=page.getByLabel('Projected post-group RSCA');
    assert.equal(await projection.innerText(),'4.00');
    await page.locator('#block33 input[value="5"]').check();
    assert.equal(await projection.innerText(),'4.07');
    await page.locator('#block33 input[value="4"]').check();
    await click('#back-to-reports');

    assert.equal(pdfLibraryRequests,0,'Editing a report does not fetch the PDF library');
    // The first print saves, then fails to fetch the library. The next attempt retries.
    page.once('dialog',d=>d.accept());
    await click('#print-report-btn');
    await page.locator('#error-alert').filter({hasText:'Could not load the PDF library'}).waitFor();
    await click('#error-close-btn');
    await pdfButton('#print-report-btn',2,'Morgan');
    await pdfButton('#print-folder-btn',4,'Bennett');
    await pdfButton('#print-summary-btn',1,'Morgan');
    assert.equal(pdfLibraryRequests,2,'All three print actions reuse the successfully loaded library');
    for (const [type,last,rate] of [['FitRep','Rivera','LT'],['Chief Eval','Blake','YNC']]) {
        await folder('Annual reports').click();
        await editFolder(type,true);
        await addReport(type,last,rate);
        await save();
        await pdfButton('#print-report-btn',2,last);
    }
    const snapshot = await post('/file',{type:0,fileUUID:id});
    const first = snapshot.NavFitDatabase;
    // Native files also store report parents as strings like "Folder 003".
    const enrolled = first.folders.find(row=>row.FolderName==='E-6 reports');
    const nativeParent = 'Folder '+String(enrolled.FolderID).padStart(3,'0');
    const morgan = first.reports.find(row=>row.LastName==='Morgan');
    morgan.Parent=nativeParent;
    morgan.SSN='000000002';
    // Deliberately make numeric record order differ from alphabetical and lexical order.
    first.reports.find(row=>row.LastName==='Bennett').ReportID=10;
    const update = await post('/edit',{fileUUID:id,editScope:0,editOp:2,
        baseDigest:snapshot.Digest,navfitNewData:JSON.stringify(first)});
    assert.equal(update.Status,0,update.StatusData);
    assert.equal(Number(update.NavFitDatabase.reports.find(row=>row.LastName==='Morgan').SummaryProm),2);
    function hierarchy(doc) {
        const byId = new Map(doc.folders.map(row=>[Number(row.FolderID),row.FolderName]));
        return doc.folders.map(row=>[row.FolderName,byId.get(Number(row.Parent))||null]).sort();
    }
    assert.deepEqual(hierarchy(first),[
        ['Training & Readiness',null],['Annual reports','Training & Readiness'],['Chief Eval','Annual reports'],
        ['FitRep','Annual reports'],['E-6 reports','Annual reports']
    ].sort());
    assert.equal(first.reports.length,4);
    await page.reload();
    await folder('E-6 reports').click();
    const table = page.getByRole('table',{name:'Reports in selected folder'});
    assert.deepEqual(await table.getByRole('columnheader').allTextContents(),
        ['Rank/Rate','Name','SSN','Report','ToDate','Record ID']);
    const rows = table.locator('tbody tr');
    assert.equal(await rows.count(),2);
    assert.deepEqual(await rows.nth(0).getByRole('cell').allTextContents(),
        ['IT1','Bennett, Sample','\u2014','EVAL','2026-11-15','10']);
    assert.deepEqual(await rows.nth(1).getByRole('cell').allTextContents(),
        ['LS1','Morgan, Sample','000000002','EVAL','2026-11-15','2']);
    const recordSort = table.getByRole('button',{name:/^Record ID/});
    const recordIDs = table.locator('tbody td:last-child');
    await recordSort.click();
    assert.deepEqual(await recordIDs.allTextContents(),['2','10']);
    await recordSort.click();
    assert.deepEqual(await recordIDs.allTextContents(),['10','2']);
    const bennett = table.getByRole('button',{name:/Bennett, Sample/});
    await bennett.press('Enter');
    assert.equal(await reportActions.isVisible(),false,'Individual editing hides the report actions');
    assert.equal(await createReport.isVisible(),false);
    assert.equal(await page.getByRole('main').getByRole('button',{name:'More',exact:true}).count(),0);
    const backToReports = folderHeading.getByRole('button',{name:'Back to reports in E-6 reports',exact:true});
    assert.ok(await page.locator('#editing-name').evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Shift+Tab');
    assert.ok(await backToReports.evaluate(el=>el===document.activeElement),'The folder heading is reachable from the editor by keyboard');
    await page.keyboard.press('Enter');
    assert.ok(await bennett.evaluate(el=>el===document.activeElement),'Returning to reports restores focus to the edited report');
    assert.equal(await folder('E-6 reports').getAttribute('aria-current'),'true');
    assert.equal(await page.locator('#back-to-reports').isVisible(),false);
    assert.equal(await page.locator('#editing-name').isVisible(),false);
    assert.equal(await bennett.getAttribute('aria-pressed'),'true','Returning to the list keeps the edited report selected');
    assert.deepEqual(await reportActions.getByRole('button').evaluateAll(buttons=>buttons.map(button=>button.id)),
        ['edit-report-btn','delete-report-btn','report-json-btn']);
    await checkIcon(editReport,'pencil');
    await checkIcon(editJSON,'code');
    await editJSON.click();
    assert.equal(JSON.parse(await page.locator('#textarea-data').inputValue()).ReportID,10);
    await click('#textarea-close-btn');
    const cancelDelete = page.waitForEvent('dialog').then(async dialog=>{
        await dialog.dismiss();
        return dialog.message();
    });
    await deleteReport.click();
    assert.equal(await cancelDelete,`Delete report “${await bennett.textContent()}” (Record ID 10)?`);
    assert.equal(await bennett.getAttribute('aria-pressed'),'true','Canceling deletion keeps the report selected');
    await editReport.click();
    assert.equal(await reportActions.isVisible(),false);
    assert.equal(await field('Comments').inputValue(),'Synthetic Bennett report comments.');
    // The access link alert floats over the editor without moving its content and scrolls away with the page.
    for (const width of [320, 1200]) {
        await page.setViewportSize({width,height:740});
        await page.evaluate(() => window.scrollTo(0,0));
        assert.equal((await folderHeading.innerText()).trim(),'E-6 reports');
        await checkFolderLabel(backToReports,'E-6 reports','arrow-left');
        const headingBox = await folderHeading.boundingBox();
        const editingName = await page.locator('#editing-name').boundingBox();
        const mainLeft = await page.getByRole('main').evaluate(main=>
            main.getBoundingClientRect().left+main.clientLeft+parseFloat(getComputedStyle(main).paddingLeft));
        assert.ok(Math.abs(editingName.x-mainLeft)<=1 && editingName.y>=headingBox.y+headingBox.height-1,
            'The report name starts at the left edge below the folder heading at ' + width);
        const workspaceTop = () => page.locator('#content-container').evaluate(el => el.getBoundingClientRect().top);
        const before = await workspaceTop();
        await page.getByRole('button',{name:'Access',exact:true}).click();
        await page.getByRole('button',{name:'Access Link',exact:true}).click();
        const notice = page.locator('#warn-alert');
        const bounds = await notice.boundingBox();
        assert.equal(await workspaceTop(), before);
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width);
        assert.equal(await notice.getByRole('textbox',{name:'NAVFIT access URL'}).inputValue(), page.url());
        const scrolled = await page.evaluate(() => { window.scrollBy(0,460); return window.scrollY; });
        assert.ok(scrolled > bounds.y);
        assert.equal((await notice.boundingBox()).y, bounds.y - scrolled);
        await page.evaluate(() => window.scrollTo(0,0));
        await notice.getByRole('button',{name:'Close'}).click();
        assert.equal(await workspaceTop(), before);
    }
    await click('#back-to-reports');
    const access = await downloaded(()=>click('#export-btn'));
    assert.match(access.subarray(0,32).toString('latin1'),/Standard ACE DB/);
    await page.goto(api.origin);
    await page.getByRole('button',{name:'I Agree'}).click();
    await revealNavAction(page,'#import-btn');
    await Promise.all([page.waitForEvent('filechooser').then(chooser=>chooser.setFiles({
        name:'Training.accdb',mimeType:'application/octet-stream',buffer:access
    })),click('#import-btn')]);
    const imported = await activeFile();
    assert.notEqual(imported,id);
    const second = (await post('/file',{type:0,fileUUID:imported})).NavFitDatabase;
    assert.equal(second.reports.find(row=>row.LastName==='Morgan').Parent,nativeParent);
    assert.equal(Number(second.reports.find(row=>row.LastName==='Morgan').SummaryProm),2);
    assert.deepEqual(hierarchy(second),hierarchy(first));
    assert.deepEqual(second.reports.map(r=>[r.FullName,r.ReportType,r.Parent,r.Comments]).sort(),
        first.reports.map(r=>[r.FullName,r.ReportType,r.Parent,r.Comments]).sort());
    await page.setViewportSize({width:320,height:740});
    await folder('E-6 reports').click();
    await table.getByRole('columnheader',{name:'Record ID'}).scrollIntoViewIfNeeded();
    const narrow = await table.evaluate(element=>{
        const headers = [...element.tHead.rows[0].cells];
        const cells = element.tBodies[0].rows[0].cells;
        return {
            aligned:headers.every((header,i)=>Math.abs(header.getBoundingClientRect().left-cells[i].getBoundingClientRect().left)<1),
            lastRight:headers.at(-1).getBoundingClientRect().right,
            pageWidth:document.documentElement.scrollWidth
        };
    });
    assert.ok(narrow.aligned && narrow.lastRight<=320,'All six columns line up and Record ID is reachable at phone width');
    assert.equal(narrow.pageWidth,320,'The table scrolls inside the page');
    await click('#create-report-btn');
    for (const type of ['FitRep','Chief Eval','Eval']) {
        const width = await createReportMenu.getByRole('button',{name:type,exact:true}).boundingBox();
        assert.ok(width && width.x>=0 && width.x+width.width<=320,'Create menu should fit at phone width');
    }
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:/Morgan, Sample/}).click();
    await pdfButton('#print-report-btn',2,'Morgan');
    await pdfButton('#print-folder-btn',4,'Morgan');
    await pdfButton('#print-summary-btn',1,'Morgan');
    await click('#edit-folder-btn');
    const auto=page.locator('#folder-auto-summary');
    assert.ok(await auto.isChecked());
    await page.locator('label[for=folder-auto-summary]').click();
    await click('#apply-folder');
    await save();
    await page.reload();
    await folder('E-6 reports').click();
    await click('#edit-folder-btn');
    assert.equal(await auto.isChecked(),false);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await click('#cancel-folder');
    await page.getByRole('button',{name:/Morgan, Sample/}).dblclick();
    await field('Comments').fill('Unsaved browser change');
    const latest = await post('/file',{type:0,fileUUID:imported});
    const concurrent = latest.NavFitDatabase;
    concurrent.reports.find(r=>r.LastName==='Morgan').Comments='Saved by another editor';
    const edited = await post('/edit',{fileUUID:imported,editScope:0,editOp:2,
        baseDigest:latest.Digest,navfitNewData:JSON.stringify(concurrent)});
    assert.equal(edited.Status,0);
    const conflict = page.waitForResponse(r=>new URL(r.url()).pathname==='/edit');
    page.once('dialog',d=>d.accept());
    await click('#print-report-btn');
    assert.equal((await conflict).status(),409);
    await page.locator('#error-alert').waitFor();
    assert.equal(await page.locator('#save-status.text-success').count(),0);
    assert.equal(await page.locator('#pdf-dialog').isVisible(),false);
    assert.equal(await field('Comments').inputValue(),'Unsaved browser change');
    const reopened = (await post('/file',{type:0,fileUUID:imported})).NavFitDatabase;
    assert.equal(reopened.reports.find(r=>r.LastName==='Morgan').Comments,'Saved by another editor');
    await page.reload();
    await folder('E-6 reports').click();
    const morganTitle = table.getByRole('button',{name:/Morgan, Sample/});
    await morganTitle.click();
    assert.equal(await morganTitle.getAttribute('aria-pressed'),'true');
    assert.equal(await table.locator('[aria-pressed="true"]').count(),1);
    const morganName = await morganTitle.textContent();
    const confirmDelete = page.waitForEvent('dialog').then(async dialog=>{
        await dialog.accept();
        return dialog.message();
    });
    await deleteReport.click();
    assert.equal(await confirmDelete,`Delete report “${morganName}” (Record ID 2)?`);
    assert.equal(await page.getByRole('button',{name:/Morgan, Sample/}).count(),0);
    assert.ok(await page.getByRole('button',{name:/Bennett, Sample/}).isVisible());
    await save();
    const remaining=(await post('/file',{type:0,fileUUID:imported})).NavFitDatabase.reports;
    assert.ok(remaining.some(row=>row.LastName==='Bennett'));
    assert.ok(!remaining.some(row=>row.LastName==='Morgan'));
    await folder('Annual reports').click();
    await click('#edit-folder-btn');
    page.once('dialog',dialog=>dialog.accept());
    await click('#delete-folder-btn');
    await save();
    const trimmed=(await post('/file',{type:0,fileUUID:imported})).NavFitDatabase;
    assert.deepEqual(trimmed.folders.map(f=>f.FolderName),['Training & Readiness']);
    assert.deepEqual(trimmed.reports,[]);
    assert.deepEqual(errors,[]);
});

test('Auto Summary refreshes one physical folder on explicit report saves',browserTestOptions,async t=>{
    const {api,page,post,files,errors}=await openBrowserWorkspace(t);
    const id=(await post('/newFile',{})).StatusData;
    files.add(id);
    const read=async()=> (await post('/file',{fileUUID:id,type:0})).NavFitDatabase;
    const db=await read();
    const root=db.folders[0];
    root.AutoSummary=false;
    db.folders.push({FolderID:99,Parent:root.FolderID,FolderName:'Child',AutoSummary:false});
    const manual={SummarySP:'0',SummaryProg:'0',SummaryProm:'0',SummaryMP:'9',SummaryEP:'0'};
    db.reports=[
        {ReportID:1,ReportType:'Eval',Rate:'IT1',FullName:'Alpha',PromotionRecom:4,Regular:true,Active:true,
            ReportingSenior:'Synthetic senior',PromotionStatus:'REGULAR',ToDate:'2026-11-15',UIC:'12345',
            PROF:4,QUAL:4,EO:4,MIL:4,PA:4,LEAD:4,TEAM:4},
        {ReportID:2,ReportType:'Eval',Rate:'IT2',FullName:'Bravo',PromotionRecom:4},
        {ReportID:3,ReportType:'FitRep',Rate:'LT',FullName:'Charlie',PromotionRecom:5},
        {ReportID:4,ReportType:'Eval',Rate:'IT1',FullName:'Child report',PromotionRecom:4}
    ].map(r=>({...manual,Parent:'a '+(r.ReportID===4?99:root.FolderID),...r}));
    assert.equal((await post('/edit',{fileUUID:id,editScope:0,editOp:2,navfitNewData:JSON.stringify(db)})).Status,0);

    async function save() {
        const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/edit' && r.request().method()==='POST');
        await page.locator('#save-btn').click();
        assert.equal((await (await response).json()).Status,0);
        await page.locator('#save-status.text-success').waitFor();
    }
    async function openReport(name) {
        await page.locator('#report-table').getByRole('button',{name,exact:true}).press('Enter');
    }
    async function counts() {
        const rows=(await read()).reports;
        assert.equal(rows.find(row=>Number(row.ReportID)===4).SummaryMP,'9','Nested folder stays independent');
        return rows.filter(row=>Number(row.ReportID)!==4).map(r=>[r.SummaryMP,r.SummaryEP]);
    }
    await page.goto(new URL('/file.html?fileUUID='+id,api).href);
    await page.getByRole('button',{name:'I Agree'}).click();
    await page.locator('#edit-folder-btn').click();
    await page.getByRole('checkbox',{name:'Auto Summary On'}).check();
    await page.locator('#apply-folder').click();
    await save();
    assert.deepEqual(await counts(),[['9','0'],['9','0'],['9','0']],'Switching the folder option alone retains stored counts');

    await openReport('Alpha');
    assert.equal(await page.locator('[data-count=SummaryMP]').textContent(),'2','Both EVAL grades count, even with incomplete group fields');
    assert.ok(await page.locator('#export-btn').isDisabled());
    assert.equal(await page.locator('#save-status.text-success').count(),0);
    const confirm=page.waitForEvent('dialog');
    const printing=page.locator('#print-report-btn').click();
    const prompt=await confirm;
    assert.match(prompt.message(),/save/i);
    await prompt.accept();
    await printing;
    await page.locator('#close-pdf').click();
    await page.locator('#save-status.text-success').waitFor();
    assert.deepEqual(await counts(),[['2','0'],['2','0'],['2','0']]);
    const whollyNob=page.locator('input[type=checkbox][data-field=NOB]');
    await whollyNob.check();
    await page.locator('[data-field=PromotionRecom][value="0"]').check();
    await whollyNob.uncheck();
    assert.equal(await page.locator('[data-count=SummaryMP]').textContent(),'1');
    await save();
    assert.deepEqual(await counts(),[['1','0'],['1','0'],['1','0']],'Clearing the whole-NOB flag last restores peer totals');
    await page.locator('[data-field=PromotionRecom][value="5"]').check();
    await page.locator('#back-to-reports').click();
    await openReport('Charlie');
    await page.locator('[data-field=PromotionRecom][value="4"]').check();
    await page.locator('#back-to-reports').click();
    await openReport('Alpha');
    await page.locator('[data-field=Comments]').fill('Last saved report');
    await save();
    assert.deepEqual(await counts(),[['1','1'],['1','1'],['1','1']],'Re-editing the EVAL last determines the saved folder line');
    const nob=page.locator('[data-field=PromotionRecom][value="0"]');
    await nob.check();
    await save();
    assert.deepEqual(await counts(),[['0','0'],['0','0'],['0','0']]);
    await page.locator('#back-to-reports').click();
    await openReport('Alpha');
    assert.equal(await page.locator('[data-count=SummaryMP]').textContent(),'1','Reopening counts the other EVAL');
    await nob.click();
    assert.equal(await page.locator('[data-count=SummaryMP]').textContent(),'0','Explicitly selecting the existing NOB clears the line');
    await save();
    assert.deepEqual(await counts(),[['0','0'],['0','0'],['0','0']]);
    assert.deepEqual(errors,[]);
});

test('the report list distinguishes no folder from a selected empty folder', browserTestOptions, async t => {
    const {api,page,post,files,errors} = await openBrowserWorkspace(t);
    const created = await post('/newFile',{});
    assert.equal(created.Status,0,created.StatusData);
    files.add(created.StatusData);
    await page.goto(new URL('/file.html?fileUUID='+created.StatusData,api).href);
    await page.getByRole('button',{name:'I Agree'}).click();

    const heading = page.locator('#folder-heading');
    const message = page.locator('#no-reports');
    const selected = page.locator('#folders-container .folder-title[aria-current="true"]');
    await selected.waitFor();
    assert.equal(await selected.textContent(),'Root');
    assert.equal(await heading.innerText(),'Root');
    assert.ok(await message.isVisible());
    assert.equal(await message.innerText(),'No reports in this folder.');

    await page.locator('#edit-folder-btn').click();
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#delete-folder-btn').click();
    assert.equal(await selected.count(),0);
    assert.equal(await heading.innerText(),'N/A');
    assert.ok(await message.isVisible());
    assert.equal(await message.innerText(),'No folder selected. Create a folder to store reports.');
    assert.ok(await page.locator('#create-report-btn').isDisabled());

    await page.locator('#create-folder-btn').click();
    await page.locator('#folder-name').fill('Replacement');
    await page.locator('#apply-folder').click();
    assert.equal(await selected.textContent(),'Replacement');
    assert.equal(await heading.innerText(),'Replacement');
    assert.ok(await message.isVisible());
    assert.equal(await message.innerText(),'No reports in this folder.');
    assert.deepEqual(errors,[]);
});

test('print guidance follows the chosen action and stays in the folder report list', browserTestOptions, async t => {
    const {api,page,post,files,errors} = await openBrowserWorkspace(t);
    const created = await post('/newFile',{});
    assert.equal(created.Status,0,created.StatusData);
    const id = created.StatusData;
    files.add(id);
    const saved = await post('/file',{fileUUID:id,type:0});
    const db = saved.NavFitDatabase;
    const folder = db.folders[0];
    folder.FolderName = 'Annual reviews';
    db.folders.push({FolderID:99,Parent:folder.FolderID,FolderName:'Archive',AutoSummary:true});
    db.reports.push({
        ReportID:53,Parent:'a '+folder.FolderID,ReportType:'Eval',Rate:'IT1',NOB:true,PromotionRecom:0,
        LastName:'Example',FullName:'Example',RSLastName:'Senior',ReportingSenior:'Senior',ToDate:null
    });
    for (const [reportID,name,station] of [[54,'Alpha','Station'],[55,'Zulu','Station \u0416']]) {
        db.reports.push({
            ReportID:reportID,Parent:'a 99',ReportType:'Eval',Rate:'IT1',NOB:true,PromotionRecom:0,
            LastName:name,FullName:name,ShipStation:station,RSLastName:'Senior',ReportingSenior:'Senior',ToDate:'2026-11-15'
        });
    }
    const updated = await post('/edit',{fileUUID:id,editScope:0,editOp:2,baseDigest:saved.Digest,navfitNewData:JSON.stringify(db)});
    assert.equal(updated.Status,0,updated.StatusData);
    await page.goto(new URL('/file.html?fileUUID='+id,api).href);
    await page.getByRole('button',{name:'I Agree'}).click();

    const folders = page.locator('#folders-container');
    const report = page.locator('#report53 .report-title');
    const guidance = page.locator('#report-list #report-guidance');
    const summary = page.locator('#print-summary-btn');
    const printFolder = page.locator('#print-folder-btn');
    const individual = page.locator('#print-report-btn');
    const preview = page.locator('#pdf-dialog[open]');
    await report.waitFor();
    assert.equal(await guidance.isVisible(),false);

    async function attemptIncompleteSummary() {
        await summary.click();
        await guidance.waitFor();
        const text = await guidance.innerText();
        assert.match(text,/Print Summary/i);
        assert.match(text,/Annual reviews/);
        assert.match(text,/Record ID\s+53\b/i);
        assert.match(text,/To date|block 15/i);
        assert.equal(await page.locator('#error-alert').isVisible(),false);
        assert.equal(await preview.count(),0);
    }

    await attemptIncompleteSummary();
    await folders.getByRole('button',{name:'Archive',exact:true}).click();
    assert.equal(await guidance.isVisible(),false);
    await folders.getByRole('button',{name:'Annual reviews',exact:true}).click();
    assert.equal(await guidance.isVisible(),false);

    await attemptIncompleteSummary();
    await individual.click();
    await preview.waitFor();
    assert.equal(await page.locator('#pdf-heading').innerText(),'Print Report');
    await page.locator('#close-pdf').click();
    assert.equal(await guidance.isVisible(),false);

    await attemptIncompleteSummary();
    await report.press('Enter');
    assert.equal(await guidance.isVisible(),false);
    assert.equal(await printFolder.isVisible(),false);
    assert.equal(await summary.isVisible(),false);
    assert.ok(await individual.isVisible());
    await page.locator('[data-field="ToDate"]').fill('2026-11-15');
    await page.locator('#back-to-reports').click();
    assert.equal(await guidance.isVisible(),false);
    assert.ok(await printFolder.isVisible() && await summary.isVisible());
    page.once('dialog',dialog=>dialog.accept());
    await summary.click();
    await preview.waitFor();
    assert.equal(await page.locator('#pdf-heading').innerText(),'Print Summary');
    await page.locator('#close-pdf').click();
    assert.equal(await guidance.isVisible(),false);
    assert.equal(await page.locator('#error-alert').isVisible(),false);

    await folders.getByRole('button',{name:'Archive',exact:true}).click();
    assert.equal(await page.locator('#report54 .report-title').getAttribute('aria-pressed'),'true');
    const unprintable = page.locator('#report55 .report-title');
    await unprintable.press('Enter');
    const comments = 'Saved before previewing the report.';
    await page.locator('[data-field="Comments"]').fill(comments);
    page.once('dialog',dialog=>dialog.accept());
    await individual.click();
    await guidance.getByText('Print Report',{exact:true}).waitFor();
    assert.match(await guidance.innerText(),/Report 55\b/);
    assert.match(await guidance.innerText(),/Block 7 ship or station/i);
    assert.equal(await page.locator('#back-to-reports').isVisible(),false);
    assert.equal(await unprintable.getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#folder-heading').innerText(),'Archive');
    assert.equal(await page.locator('#error-alert').isVisible(),false);
    assert.equal(await preview.count(),0);
    const persisted = await post('/file',{fileUUID:id,type:0});
    assert.equal(persisted.NavFitDatabase.reports.find(row=>Number(row.ReportID)===55).Comments,comments);

    await printFolder.click();
    await guidance.getByText('Print Folder',{exact:true}).waitFor();
    assert.match(await guidance.innerText(),/Report 55\b/);
    assert.match(await guidance.innerText(),/Block 7 ship or station/i);
    assert.equal(await unprintable.getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#error-alert').isVisible(),false);
    assert.equal(await preview.count(),0);
    assert.deepEqual(errors,[]);
});
