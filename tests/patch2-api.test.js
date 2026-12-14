const test = require('node:test');
const assert = require('node:assert/strict');
const {analyze} = require('../js/report-scoring.js');

const endpoint = process.env.NAVFIT_TEST_API;

test('Patch 2 reports and group data survive a save, conflicting edit, download and re-import', {skip: !endpoint}, async t => {
    const base = new URL(endpoint);
    assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'Use an isolated local server.');
    const post = (path, fields) => fetch(new URL(path, base), {method: 'POST', body: new URLSearchParams(fields)});
    const json = async (path, fields) => {
        const response = await post(path, fields);
        assert.equal(response.status, 200);
        const result = await response.json();
        assert.equal(result.Status, 0, result.StatusData);
        return result;
    };
    const created = (await json('/newFile', {})).StatusData;
    const cleanup = id => t.after(async () => {
        await json('/edit', {fileUUID: id, editScope: 0, editOp: 3});
    });
    cleanup(created);
    const read = id => json('/file', {type: 0, fileUUID: id});
    const first = await read(created);
    const file = first.NavFitDatabase;
    assert.equal(file.edition, 'v33.2');
    assert.deepEqual(file.reports, []);
    assert.ok(first.Digest);
    const folder = file.folders[0];
    folder.AutoSummary = true;
    const common = {Parent: 'a ' + folder.FolderID, Regular: true, Active: true,
        UIC: '12345', RSDoDID: '0000000001', ToDate: '2026-09-15',
        PromotionStatus: 'REGULAR', PromotionRecom: 3, PROF: 4, TEAM: 4, LEAD: 4, MIL: 4, EO: 4};
    const chief = {ReportType: 'Chief', Rate: 'YNC', SummaryRank: 1, RSCA: 3.71, TAC: 4, MIS: 4,
        FullName: 'SYNTHETIC, ONE A', FirstName: 'ONE', LastName: 'SYNTHETIC', MI: 'A',
        DoDID: '0000000011', PhysicalReadinessDt: '2026-05-01', Comments: 'Test & = + report'};
    file.reports = [
        {...common, ...chief, ReportID: 11, LEADDN1: 'First bullet', LEADDN2: 'Second bullet', LEADDN3: 'Third bullet'},
        {...common, ...chief, ReportID: 12, DoDID: '0000000012', FullName: 'SYNTHETIC, TWO', SummaryRank: 2,
            PromotionRecom: 4, LEAD: 5, PROF: 5, EO: 5, MIL: 5, TEAM: 5, MIS: 5, TAC: 0},
        {...common, ReportID: 13, ReportType: 'Eval', Rate: 'YN1', FullName: 'SYNTHETIC, EVAL', PA: 4, QUAL: 4,
            Comments: 'Test evaluation\nRSCA: 3.71'},
        {...common, ReportID: 14, ReportType: 'FitRep', Rate: 'LT', FullName: 'SYNTHETIC, FITREP',
            Desig: '4100', TAC: 5, MIS: 4}
    ];
    file.summary = [{ProfileName: 'Synthetic profile', EMail: 'test@example.invalid', Phone: '555-0100'}];
    const preview = analyze(file.reports, file.folders, file.edition);
    assert.equal(preview.get('11').groupAverage, '4.46');
    assert.equal(preview.get('12').groupSize, 2);
    // Submit the raw rows, as the editor does. Java derives the native counts.
    const edit = (doc, revision) => ({fileUUID: created, editScope: 0, editOp: 2, baseDigest: revision, navfitNewData: JSON.stringify(doc)});
    // The two Chief reports were edited last in this mixed-form folder.
    const saved = await json('/edit', edit({...file, savedReportIDs:[14,13,11,12]}, first.Digest));
    assert.ok(saved.Digest && saved.Digest !== first.Digest);
    for (const row of saved.NavFitDatabase.reports) {
        assert.equal(Number(row.SummaryMP), 1);
        assert.equal(Number(row.SummaryProm), 1);
    }
    assert.equal((await post('/edit', edit({...file, reports: []}, first.Digest))).status, 409);
    assert.equal((await read(created)).Digest, saved.Digest);
    const downloaded = await fetch(new URL('/download?fileUUID=' + created, base));
    assert.equal(downloaded.status, 200);
    assert.match(downloaded.headers.get('content-type'), /msaccess/);
    const bytes = Buffer.from(await downloaded.arrayBuffer());
    assert.match(bytes.subarray(0, 32).toString('latin1'), /Standard ACE DB/);
    const form = new FormData();
    form.set('file', new Blob([bytes]), 'roundtrip.accdb');
    const uploaded = await fetch(new URL('/upload', base), {method: 'POST', body: form});
    assert.equal(uploaded.status, 200);
    const upload = await uploaded.json();
    assert.equal(upload.Status, 0);
    cleanup(upload.StatusData);
    const reopened = (await read(upload.StatusData)).NavFitDatabase;
    assert.equal(reopened.reports.length, 4);
    const r = reopened.reports.find(row => row.ReportID === 11);
    for (const key of ['FullName','FirstName','LastName','MI','DoDID','RSDoDID','LEADDN1','LEADDN2','LEADDN3','Comments'])
        assert.equal(r[key], file.reports[0][key], key);
    assert.equal(Number(r.RSCA), 3.71);
    assert.equal(r.SummaryRank, 1);
    assert.equal(Number(r.SummaryMP), 1);
    assert.equal(Number(r.SummaryProm), 1);
    assert.equal(reopened.summary[0].ProfileName, 'Synthetic profile');
    assert.equal(analyze(reopened.reports, reopened.folders, reopened.edition).get('11').groupAverage, '4.46');
});
