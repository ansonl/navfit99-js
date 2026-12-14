const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const PDFLib = require('../js/vendor/pdf-lib-1.17.1.min.js');
const checkout = path.join(__dirname,'..');
const app = vm.createContext({Uint8Array, ArrayBuffer, setTimeout, fetch:async name => {
    const data=fs.readFileSync(path.join(checkout,name));
    return {ok:true,arrayBuffer:async()=>Uint8Array.from(data).buffer};
}});
for (const script of ['vendor/pdf-lib-1.17.1.min','report-scoring','trait-standards','report-layout','report-text-layout','report-pdf','report-summary-pdf']) {
    vm.runInContext(fs.readFileSync(path.join(checkout,'js',script+'.js'),'utf8'),app,{filename:script});
}
function row(kind='Eval',id=1,extra={}) {
    return {ReportID:id,Parent:'a 1',ReportType:kind,Rate:{Eval:'IT1',FitRep:'LT',Chief:'ITC'}[kind],
        FullName:'DEMO, ALPHA',Desig:kind==='FitRep'?'1110':'',UIC:'12345',Active:true,Regular:true,
        ReportingSenior:'DEMO, B',PromotionStatus:'REGULAR',ToDate:'2026-11-15',PromotionRecom:3,
        PROF:4,QUAL:4,EO:4,MIL:4,PA:4,TEAM:4,LEAD:4,TAC:4,MIS:4,SummaryRank:1,
        Comments:'Synthetic report line one.\nSynthetic report line two.',...extra};
}
function db(reports,folders=[{FolderID:1,AutoSummary:true}]) {return {edition:'v33.2',reports,folders};}
function overlayRuns(doc,pageIndex) {
    const result=[];
    const page=doc.getPage(pageIndex);
    for (const ref of page.node.Contents().asArray()) {
        const stream=doc.context.lookup(ref);
        const raw=PDFLib.decodePDFRawStream(stream).decode();
        const run=/([\d.]+) Tf\s+[\d.]+ TL\s+1 0 0 1 ([\d.]+) ([\d.]+) Tm\s+<([0-9A-F]+)> Tj/g;
        for (const [_,size,x,y,value] of Buffer.from(raw).toString('latin1').matchAll(run)) {
            result.push({text:Buffer.from(value,'hex').toString('latin1'),size:Number(size),
                x:Number(x),baseline:page.getHeight()-Number(y)});
        }
    }
    return result;
}
function overlayText(doc,pageIndex) {return overlayRuns(doc,pageIndex).map(run=>run.text);}

function assertCentered(runs,text,left,top,width,height) {
    const x=(left+width/2)*.72, y=(top+height/2)*.72;
    // Standard Courier advances 600 units per character; capital X and digits
    // occupy 562 units above the baseline. Compare to the frame, not the pen.
    assert.ok(runs.some(run=>run.text===text &&
        Math.abs(run.x + text.length*.6*run.size/2 - x)<.4 &&
        Math.abs(run.baseline - .562*run.size/2 - y)<.4),
        text+' is not centered in the box at '+left+', '+top);
}

test('all three two-page forms print filled data and full-group scores',async()=>{
    for (const kind of ['Eval','FitRep','Chief']) {
        const first=row(kind,1,{FullName:'DEMO, ALPHA',CommentsPitch:'12 POINT',RSCA:3.91});
        const second=row(kind,2,{FullName:'DEMO, BRAVO',PROF:5,QUAL:5,EO:5,MIL:5,PA:5,TEAM:5,LEAD:0,MIS:5,TAC:5,SummaryRank:2});
        const snapshot=db([first,second]);
        const before=JSON.stringify(snapshot);
        const pdf=await PDFLib.PDFDocument.load(await app.NavfitPDF.createReport(snapshot,1));
        assert.equal(pdf.getPageCount(),2);
        assert.deepEqual(pdf.getPage(0).getSize(),{width:612,height:792});
        const front=overlayText(pdf,0),back=overlayText(pdf,1);
        assert.ok(front.includes('DEMO, ALPHA') && back.includes('DEMO, ALPHA'));
        assert.ok(!front.includes('DEMO, BRAVO'));
        assert.ok(front.includes('26NOV15'));
        assert.ok(back.includes('Synthetic report line one.') && back.includes('Synthetic report line two.'));
        assert.ok(back.includes('4.00') && back.includes('4.46'));
        if (kind==='Chief') assert.ok(back.includes('3.91') && back.includes('2'));
        assert.equal(JSON.stringify(snapshot),before);
    }
});

test('folder output includes direct reports in member order and excludes other folders',async()=>{
    const data=db([row('Eval',1,{FullName:'ZETA'}),row('Eval',2,{FullName:'ALPHA'}),
        row('FitRep',4,{FullName:'MIDDLE'}),row('Eval',3,{FullName:'OTHER',Parent:'a 2'})],
        [{FolderID:1,AutoSummary:true},{FolderID:2,Parent:1,AutoSummary:true}]);
    const pdf=await PDFLib.PDFDocument.load(await app.NavfitPDF.createFolder(data,1));
    const names=['ALPHA','MIDDLE','ZETA'];
    assert.equal(pdf.getPageCount(),names.length*2);
    for (let page=0;page<pdf.getPageCount();page++) {
        const memberNames=overlayText(pdf,page).filter(text=>names.includes(text) || text==='OTHER');
        assert.deepEqual(memberNames,[names[Math.floor(page/2)]],'Each page has only its own member overlay');
    }
    await assert.rejects(app.NavfitPDF.createFolder(data,99),/no reports/);
});

test('report PDFs print the promotion counts stored on each Access row',async()=>{
    for (const kind of ['Eval','FitRep','Chief']) {
        // The saved line can differ from today's folder roster after a deletion.
        const report=row(kind,1,{SummarySP:'2',SummaryProg:'3',SummaryProm:'4',SummaryMP:'5',SummaryEP:'6'});
        const pdf=await PDFLib.PDFDocument.load(await app.NavfitPDF.createReport(db([report]),1));
        const runs=overlayRuns(pdf,1);
        const chief=kind==='Chief';
        const left=chief?[178,258,328,400,474]:[183,253,324,395,465];
        const top=chief?815:kind==='Eval'?852:850;
        left.forEach((x,i)=>assertCentered(runs,String(2+i),x,top,chief?40:70,chief?20:36));
    }
});

test('NOB and unknown summary values never invent an average or breakout',async()=>{
    const nob=row('Eval',1,{NOB:true,PromotionRecom:0});
    const pdf=await PDFLib.PDFDocument.load(await app.NavfitPDF.createReport(db([nob]),1));
    assert.ok(!overlayText(pdf,1).includes('4.00'));
    const partial=row('Eval',1,{SummarySP:0,SummaryProg:0,SummaryProm:5,SummaryMP:0,SummaryEP:0});
    await assert.rejects(app.NavfitPDF.createReport(db([partial],[{FolderID:1,AutoSummary:false}]),1),/summary group/i);
});

test('unsupported layout, missing record and comments overflow surface actionable errors',async()=>{
    assert.equal(app.NavfitPDF.supports(row('FitRep',1,{Rate:'RADM'}),'v33.2'),false);
    assert.equal(app.NavfitPDF.supports(row(),'legacy'),false);
    for (const rate of ['W-1','WO1','O-7','O10','RADM']) {
        const report=row('FitRep',1,{Rate:rate});
        assert.equal(app.ReportTextLayout.measure(report,'Comments','text'),null);
        assert.equal(app.NavfitPDF.supports(report,'v33.2'),false);
    }
    assert.equal(app.ReportTextLayout.measure(row(),'Comments','text','legacy'),null);
    await assert.rejects(app.NavfitPDF.createReport(db([row()]),99),/Select a saved report/);
    for (const kind of ['Eval','FitRep','Chief']) {
        await assert.rejects(app.NavfitPDF.createReport(db([row(kind,1,{Comments:'Full line.\n'.repeat(70)})]),1),/comments.*exceeds/i);
    }
});

test('summary letter paginates a single folder, honors the chosen profile and prints only the last four member SSN digits',async()=>{
    const names=Array.from({length:145},(_,i)=>'TEST'+String(i+1).padStart(3,'0'));
    const reports=names.map((name,i)=>row('Eval',i+1,{LastName:name,SSN:'000-00-3141'})).reverse();
    const snapshot=db([...reports,row('Eval',200,{LastName:'OTHERFOLDER',Parent:'a 2'})],
        [{FolderID:1,AutoSummary:true},{FolderID:2,AutoSummary:true}]);
    const profile={ProfileName:'Training',OnTimeYes:true,EMail:'nobody@example.invalid',ISICAddress:'TRAINING OFFICE'};
    const pdf=await PDFLib.PDFDocument.load(await app.ReportSummaryPDF.generate(snapshot,1,profile));
    assert.equal(pdf.getPageCount(),3);
    const pages=[0,1,2].map(i=>overlayText(pdf,i));
    assert.deepEqual(pages.map(values=>values.filter(v=>/^TEST[0-9]{3}$/.test(v))),[names.slice(0,46),names.slice(46,144),names.slice(144)]);
    assert.ok(pages[0].includes('TRAINING OFFICE'));
    assert.ok(pages[0].some(value => /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC$/.test(value)));
    assert.ok(pages[0].includes('nobody@example.invalid'));
    assert.ok(pages[0].includes('145'));
    assert.ok(pages[0].includes('4.00'));
    for (const [i,values] of pages.entries()) {
        assert.ok(values.includes('3141'));
        assert.ok(values.includes('Page '+(i+1)+' of 3'));
        assert.ok(!values.includes('000-00-3141'));
        assert.ok(!values.includes('OTHERFOLDER'));
    }
});

test('summary letter identifies NOB and rejects mixed, incomplete and unsupported rosters',async()=>{
    const nob=row('Eval',1,{LastName:'NOTOBSERVED',NOB:true,PromotionRecom:0});
    const pdf=await PDFLib.PDFDocument.load(await app.ReportSummaryPDF.generate(db([nob]),1));
    assert.ok(overlayText(pdf,0).includes('NOB'));
    assert.ok(!overlayText(pdf,0).includes('4.00'));
    await assert.rejects(app.ReportSummaryPDF.generate(db([nob,row('Eval',2)]),1),/separate folder/);
    const incomplete=db([{...nob,ReportID:53,ToDate:null}]);
    await assert.rejects(app.ReportSummaryPDF.generate(incomplete,1),error=>{
        assert.match(error.message,/Print Summary/i);
        assert.match(error.message,/Record ID\s+53\b/i);
        assert.match(error.message,/date|period of report/i);
        return true;
    });
    for (const bytes of [await app.NavfitPDF.createReport(incomplete,53),await app.NavfitPDF.createFolder(incomplete,1)]) {
        assert.equal((await PDFLib.PDFDocument.load(bytes)).getPageCount(),2);
    }
    await assert.rejects(app.ReportSummaryPDF.generate(db([row('Eval')],[{FolderID:1,AutoSummary:false}]),1),/manual promotion counts/);
    await assert.rejects(app.ReportSummaryPDF.generate(db([]),1),/one summary group/);
    await assert.rejects(app.ReportSummaryPDF.generate({...db([nob]),edition:'legacy'},1),/Summary printing is unavailable for this database edition/);
});

test('hyphenated names, missing Chief grades, and comments at both pitches print as entered',async()=>{
    for (const pitch of ['10 POINT','12 POINT']) {
        const lines=Array.from({length:12},(_,i)=>'Review line '+String(i+1).padStart(2,'0')+'.');
        const r=row('FitRep',1,{FullName:"LÓPEZ-JONES, M",Comments:lines.join('\r\n'),CommentsPitch:pitch,SSN:'000000000'});
        const pdf=await PDFLib.PDFDocument.load(await app.NavfitPDF.createReport(db([r]),1));
        const front=overlayText(pdf,0),back=overlayText(pdf,1);
        assert.ok(front.includes(r.FullName) && back.includes(r.FullName));
        assert.ok(front.includes('000-00-0000'));
        for (const line of lines) assert.ok(back.includes(line));
    }
    const r=row('Chief',1,{MIL:null,DoDID:'9876543210'});
    const pdf=await PDFLib.PDFDocument.load(await app.NavfitPDF.createReport(db([r]),1));
    assert.ok(!overlayText(pdf,0).includes(r.DoDID));
    assert.ok(overlayText(pdf,1).includes('NOB') && overlayText(pdf,1).includes('0.0'));
    assert.ok(overlayText(pdf,1).includes('4.00'));
});

test('summary letter keeps descenders inside the header and roster cells on both sheets', async () => {
    const reports = Array.from({length: 145}, (_, i) =>
        row('Eval', i + 1, {LastName: 'Page' + String(i + 1).padStart(3, '0'), ReportingSenior: 'Young, P'}));
    const pdf = await PDFLib.PDFDocument.load(await app.ReportSummaryPDF.generate(db(reports), 1));

    // Rule locations in the blank summary form are in hundredths of an inch.
    function checkCell(pageNumber, value, top, bottom) {
        const run = overlayRuns(pdf,pageNumber - 1).find(run => run.text === value);
        assert.ok(run,'Missing printed text ' + value);
        // Courier cap height and descender depth. Allow room for the 0.72 pt rule.
        assert.ok(run.baseline - 0.562 * run.size >= top * 0.72 + 0.5, value + ' touches the top rule');
        assert.ok(run.baseline + 0.157 * run.size <= bottom * 0.72 - 0.5, value + ' touches the bottom rule');
    }
    checkCell(1, 'Young, P', 65, 95);
    checkCell(1, 'Page001', 267, 282);
    checkCell(1, 'Page046', 601, 617);
    checkCell(2, 'Page047', 267, 282);
    checkCell(2, 'Page144', 998, 1014);
    checkCell(3, 'Page145', 267, 282);
});

test('report member and senior lines clear the printed labels and rules on every form',async()=>{
    for (const kind of ['Eval','FitRep','Chief']) {
        const r=row(kind,1,{FullName:'Gypsy, Avery',ReportingSenior:'Young, Peggy',
            RSSSN:'000-00-2000',ShipStation:'Flagship',PhysicalReadiness:'P',PhysicalReadiness2:'P',
            RSAddress1:'99 Training Road',RSAddress2:'Floor 2',RSCity:'Dayton',RSPhone:'555-0100'});
        const pdf=await PDFLib.PDFDocument.load(await app.NavfitPDF.createReport(db([r]),1));
        for (const page of [0,1]) {
            const data=overlayRuns(pdf,page);
            // Upper bounds are the label's lower ink extent in the blank
            // artwork; lower bounds are the native frame rules in points.
            const fields=[['Gypsy, Avery',35.3,45.36]];
            if (!page) fields.push(['Young, Peggy',129.9,143.28],['000-00-2000',129.9,143.28],
                ['Flagship',57.9,69.12],['P',106.7,118.08]);
            for (const [value,above,below] of fields) {
                const run=data.find(item=>item.text===value);
                assert.ok(run,kind+' has no '+value);
                assert.ok(run.baseline-.629*run.size >= above+.4, kind+' '+value+' touches the label');
                assert.ok(run.baseline+.157*run.size <= below-.6, kind+' '+value+' touches the rule');
            }
        }
        const back=overlayRuns(pdf,1);
        if (kind==='Eval') {
            assertCentered(back,'4.00',60,408,50,18);
            const phone=back.find(run=>run.text==='Phone 555-0100');
            assert.ok(phone && phone.baseline+.157*phone.size<888*.72-.6,'Four-line address reaches the bottom rule');
        }
        if (kind==='Chief') {
            assertCentered(back,'1',132,773,40,17);
            assertCentered(back,'4.00',310,761,50,30);
            assertCentered(back,'4.00',487,773,40,17);
        }
    }
});

test('report marks are centered in the printed rectangles for all six grade choices',async()=>{
    for (const kind of ['Eval','FitRep']) {
        for (let grade=0;grade<=5;grade++) {
            const r=row(kind,1,{StatementYes:true,RetentionYes:true,Periodic:true});
            for (const field of ['PROF','QUAL','EO','MIL','PA','TEAM','LEAD','MIS','TAC']) r[field]=grade;
            const pdf=await PDFLib.PDFDocument.load(await app.NavfitPDF.createReport(db([r]),1));
            const front=overlayRuns(pdf,0),back=overlayRuns(pdf,1);
            const x=[102,281,331,520,571,762][grade];
            for (const y of [546,662,780,897,1013]) assertCentered(front,'X',x,y,20,17);
            const rearX=grade===3 ? (kind==='Eval'?522:521) : x;
            for (const y of kind==='Eval'?[159,328]:[245,378]) assertCentered(back,'X',rearX,y,20,17);
            assertCentered(front,'X',42,76,20,17);
            assertCentered(front,'X',102,109,20,17);
            assertCentered(front,'X',213,143,20,17);
            if (kind==='Eval') {
                assertCentered(back,'X',745,797,20,17);
                assertCentered(back,'X',167,979,34,17);
            } else assertCentered(back,'X',538,912,34,15);
        }
    }
});

test('both pitches print the exact wrapped EVAL and FITREP rows at full capacity',async()=>{
    for (const kind of ['Eval','FitRep']) {
        for (const [pitch,columns] of [['10 POINT',95],['12 POINT',85]]) {
            const chunk='A'.repeat(columns);
            const r=row(kind,1,{CommentsPitch:pitch,Comments:chunk.repeat(18)});
            const measured=app.ReportTextLayout.measure(r,'Comments',r.Comments);
            assert.equal(measured.columns,columns);
            assert.equal(measured.usedLines,18);
            assert.equal(measured.error,'');
            const pdf=await PDFLib.PDFDocument.load(await app.NavfitPDF.createReport(db([r]),1));
            const runs=overlayRuns(pdf,1).filter(run=>run.text===chunk);
            assert.equal(runs.length,18);
            const bottomRule=(kind==='Eval' ? 729 : 786)*.72;
            assert.ok(runs.at(-1).baseline+runs.at(-1).size*.157 < bottomRule-.6);
            r.Comments+='Z';
            const overflow=app.ReportTextLayout.measure(r,'Comments',r.Comments);
            assert.equal(overflow.usedLines,19);
            assert.match(overflow.error,new RegExp('18-line limit.*19 printed lines.*'+columns+' characters.*'+pitch));
            await assert.rejects(app.NavfitPDF.createReport(db([r]),1),{message:'Report 1 (DEMO, ALPHA). '+overflow.error});
        }
    }
});

test('print wrapping preserves whitespace, blank lines, complete words, and long uninterrupted text',async()=>{
    const r=row('FitRep',1,{CommentsPitch:'12 POINT'});
    const paragraph='  '+('multi-word  '.repeat(11))+'  ';
    const long='Z'.repeat(92);
    r.Comments=paragraph+'\r\n\r\n'+long+'\n\tNext line.\n';
    const measured=app.ReportTextLayout.measure(r,'Comments',r.Comments);
    assert.deepEqual(Array.from(measured.lines),[paragraph.slice(0,85),paragraph.slice(85),'',long.slice(0,85),long.slice(85),'    Next line.','']);
    const word='x'.repeat(78)+' ';
    assert.deepEqual(Array.from(app.ReportTextLayout.measure(r,'Comments',word+'argument').lines),[word,'argument']);
    const pdf=await PDFLib.PDFDocument.load(await app.NavfitPDF.createReport(db([r]),1));
    const printed=overlayText(pdf,1);
    for (const line of measured.lines.filter(Boolean)) assert.ok(printed.includes(line),JSON.stringify(line));
    assert.equal(app.ReportTextLayout.measure(r,'Comments','').usedLines,0);
});

test('Chief main and trait comments, shared narrative fields and EVAL qualifications honor their block limits',async()=>{
    const r=row('Chief',1,{Comments:'M'.repeat(91*6),Achievements:'A'.repeat(93*3),
        Duties:'D'.repeat(72+3*93)});
    for (const key of ['LEAD','TAC','PROF','MIS','EO','TEAM','MIL']) {
        for (const n of [1,2,3]) {
            const field=key+'DN'+n;
            r[field]=String(n).repeat(110);
            const layout=app.ReportTextLayout.measure(r,field,r[field]);
            assert.deepEqual([layout.columns,layout.maxLines,layout.usedLines],[55,2,2]);
        }
    }
    const pdf=await PDFLib.PDFDocument.load(await app.NavfitPDF.createReport(db([r]),1));
    const front=overlayRuns(pdf,0),back=overlayText(pdf,1);
    assert.equal(back.filter(value=>value==='M'.repeat(91)).length,6);
    const duties=front.filter(run=>/^D+$/.test(run.text));
    assert.deepEqual(duties.map(run=>run.text.length),[72,93,93,93]);
    assert.ok(duties[0].x>duties[1].x+120);
    assert.equal(front.filter(run=>run.text==='A'.repeat(93)).length,3);
    for (const [field,block,max,used] of [['Comments',40,6,7],['LEADDN1',33,2,3],['MILDN3',39,2,3],
        ['Achievements',28,3,4],['Duties',29,4,5]]) {
        const over={...r,[field]:r[field]+'Z'};
        const layout=app.ReportTextLayout.measure(over,field,over[field]);
        assert.deepEqual([layout.block,layout.maxLines,layout.usedLines],[block,max,used]);
        await assert.rejects(app.NavfitPDF.createReport(db([over]),1),{message:'Report 1 (DEMO, ALPHA). '+layout.error});
    }
    const qualified=row('Eval',1,{Qualifications:'Q'.repeat(142)});
    const evalPdf=await PDFLib.PDFDocument.load(await app.NavfitPDF.createReport(db([qualified]),1));
    assert.equal(overlayText(evalPdf,1).filter(v=>v==='Q'.repeat(71)).length,2);
    qualified.Qualifications+='Q';
    await assert.rejects(app.NavfitPDF.createReport(db([qualified]),1),/Block 44.*2-line limit.*3 printed lines.*71 characters/);
});

test('single-line, multiline and encoding errors identify the affected field and requirement',async()=>{
    const reject=(extra,error)=>assert.rejects(app.NavfitPDF.createReport(db([row('Eval',1,extra)]),1),error);
    await reject({FullName:'X'.repeat(45)},/Block 1 name allows 44 characters.*45 characters/);
    await reject({FullName:'Two\nlines'},/Block 1 name allows one printed line.*2 explicit lines/);
    await reject({RSAddress1:'A\nB\nC\nD\nE'},/Block 48 reporting senior address allows 4 printed lines.*5 printed lines/);
    await reject({Comments:'Unsupported \u6f22'},/Block 43.*cannot encode.*6f22/i);
    const rows=[row(),row('Eval',12,{FullName:'DEMO, BRAVO',Comments:'Too many.\n'.repeat(18)})];
    await assert.rejects(app.NavfitPDF.createFolder(db(rows),1),/Report 12 \(DEMO, BRAVO\)\. Block 43.*18-line limit.*19 printed lines/);
});
