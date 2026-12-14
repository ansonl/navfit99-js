const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const form = vm.createContext({});
for (const name of ['chief-detail','fitrep-detail','eval-detail','trait-standards','report-scoring','report-layout','report-detail-utilities']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',name+'.js'),'utf8'),form);
}
const current = type => form.reportLayout({ReportType:type},'v33.2');
test('all three current forms bind every displayed block, trait, and native grade anchor',() => {
    for (const [type,length] of [['Chief',52],['FitRep',47],['Eval',51]]) {
        const {rowContents,blocks}=current(type);
        const numbers=rowContents.flat();
        assert.equal(numbers.length,length);
        assert.equal(new Set(numbers).size,length);
        for (const number of numbers) assert.equal(blocks[number].number,number);
        for (let number=33;number<=39;number++) {
            const b=blocks[number];
            assert.equal(b.type,'trait');
            assert.equal(b.labels.length,6);
            assert.deepEqual(Object.keys(b.trait.standards),type === 'Chief' ? ['1','2','3','4','5'] : ['1','3','5']);
            assert.equal(b.keys[0],b.trait.key);
        }
    }
});
test('historical Chief LEAD and Chief block 40 retain their original meaning',() => {
    const a=form.reportLayout({ReportType:'Chief'},'legacy').blocks, b=current('CHIEF').blocks;
    assert.match(a[33].description,/DECKPLATE/);
    assert.equal(b[33].description,'Technical Mastery');
    assert.equal(a[33].keys[0],b[33].keys[0]);
    assert.equal(a[40].keys[0],'RecommendA');
    assert.equal(b[40].parts[0].key,'Comments');
    assert.equal(b[42].parts[0].key,'SummaryRank');
    assert.equal(b[43].metric,'memberAverage');
    assert.equal(b[44].parts[0].key,'RSCA');
    assert.equal(b[45].metric,'groupAverage');
    assert.equal(b[48].metric,'counts');
    assert.equal(b[49].keys[0],'StatementYes');
    assert.equal(b[52].parts[0].key,'RRSLastName');
});
test('print blocks, limits, and native field names match report type',() => {
    const chief=current('Chief').blocks, fit=current('FitRep').blocks, e=current('Eval').blocks;
    assert.match(e[43].parts[0].label,/block 35/); assert.match(fit[41].parts[0].label,/block 34/);
    assert.equal(chief[40].parts[0].lines,6); assert.equal(e[43].parts[0].lines,18);
    assert.equal(e[44].parts[0].lines,2); assert.equal(chief[28].parts[0].lines,3); assert.equal(chief[29].parts[1].lines,4);
    assert.equal(chief[20].parts[0].key,'PhysicalReadinessDt'); assert.ok(chief[21].labels.includes('SCREENED'));
    assert.ok(!e[21].labels.includes('SCREENED')); assert.equal(e[12].keys[0],'Frocking');
    assert.match(e[12].labels[0],/frocking/); assert.match(chief[12].labels[0],/reporting senior/);
    assert.equal(e[5].keys[3],'ATADSW'); assert.equal(e[31].parts.at(-1).key,'Counseler');
    assert.equal(form.reportLayout({ReportType:null},'v33.2'),null);
});
test('synchronize printable names and addresses only when a component changes',() => {
    const row={LastName:'Test',FirstName:'Ann',MI:'A',Suffix:'Jr',RSAddress1:'Unit 1',RSCity:'City',RSState:'VA',RSZipCd:'00001'};
    assert.equal(form.combineReportFields(row,'MI')[1],'Test, Ann A Jr');
    assert.equal(form.combineReportFields(row,'RSCity')[1],'Unit 1\r\nCity, VA 00001');
    assert.equal(form.combineReportFields(row,'Comments'),null);
    assert.equal(current('Chief').blocks[1].parts.at(-1).readOnly,true);
    assert.equal(current('FitRep').blocks[1].parts.at(-1).readOnly,false);
    assert.equal(form.roleIsChaplain({Desig:'4100',ToDate:'2026-09-30'}),false);
    assert.equal(form.roleIsChaplain({Desig:'4100'}),true); assert.equal(form.roleIsChaplain({Desig:'1110'}),false);
    for (const value of [1,'1','a 1','Folder 1']) assert.equal(form.reportFolderID(value),1);
});
test('date and narrative guidance respect occasion, calendar transition and senior exemptions',() => {
    const notes=(row,grade)=>form.reportGuidance(row,grade).join(' ');
    const row={ReportType:'FitRep',Periodic:true,Regular:true,Desig:'1110',FromDate:'2026-05-01',ToDate:'2027-06-30'};
    assert.equal(notes(row,'O5'),''); assert.match(notes({...row,ToDate:'2027-04-30'},'O5'),/06-30/);
    assert.equal(notes({...row,FromDate:'2025-05-01',ToDate:'2026-04-30'},'O5'),'');
    assert.match(notes({...row,ToDate:'2027-07-31'},'O6'),/03-31/);
    assert.match(notes({...row,FromDate:'2024-02-29'},'O4'),/15-month/);
    assert.doesNotMatch(notes({...row,Periodic:false,DetInd:true,FromDate:'2023-01-01'},'W5'),/15-month|periodic exemption/);
    assert.match(notes({...row,Desig:'6510'},'O6'),/permanent LDO/);
    assert.match(notes({...row,ReportType:'Eval'},'E5'),/last line/);
    assert.doesNotMatch(notes({...row,ReportType:'Eval',NOB:true},'E5'),/last line/);
});

test('updating a Chief bullet preserves the selected grade wording',() => {
    const row={ReportType:'Chief',LEAD:5}, layout=current(row.ReportType);
    let wording;
    const input={
        attr: key => ({'data-field':'LEADDN1',name:'block33'}[key]),
        is: () => false, val: () => 'A separate bullet',
        closest: () => ({find: () => ({text: value => {wording=value;}})})
    };
    assert.equal(form.updateReportInput(input,row,layout),true);
    assert.equal(row.LEADDN1,'A separate bullet');
    assert.equal(wording,layout.blocks[33].trait.standards[5]);
});
test('date-only form display preserves the Access date independently of time zone',() => {
    assert.equal(form.formDate('2028-02-29 10:58:19.999'),'2028-02-29');
    for (const invalid of ['2026-99-11','2026-02-29',null]) assert.equal(form.formDate(invalid),'');
});
