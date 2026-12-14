const test = require('node:test');
const assert = require('node:assert/strict');
const {merge, MergeBatch} = require('../js/merge.js');

const folder = (FolderID, Parent, FolderName, fields = {}) => ({FolderID, Parent, FolderName, ...fields});
const report = (ReportID, Parent, Comments) => ({ReportID, Parent, Comments});
const db = (folders = [], reports = []) => ({edition:'v33.2', folders, reports, summary:[]});

test('merge matches folder paths and allocates report IDs in source Record ID order', () => {
    const destination = db([
        folder(1, 0, 'Root'), folder(5, 1, 'Ops'), folder(9, 5, 'Training', {AutoSummary:false}),
        folder(15, 1, 'Retained')
    ], [report(40, 'a 9', 'Existing'), report(2, 'a 15', 'Other existing report')]);
    destination.summary.push({ProfileName:'Destination'});
    const source = db([
        folder(9, 33, 'Training', {AutoSummary:true}), folder(5, 33, 'Empty'),
        folder(15, 3, ' TRAINING ', {AutoSummary:true}), folder(3, 14, 'ops'),
        folder(33, 14, 'Support'), folder(14, 0, 'ROOT')
    ], [report(42, 'Folder 009', 'Support report'), report(20, 'a 15', 'Ops report')]);
    source.summary.push({ProfileName:'Source'});

    const originals = structuredClone([destination, source]);
    const merged = merge(destination, source);
    const byName = name => merged.folders.find(row => row.FolderName === name);
    const support = byName('Support');
    assert.equal(merged.folders.length, 7);
    assert.ok(support.FolderID > 15);
    assert.equal(support.Parent, 1);
    assert.equal(byName('Empty').Parent, support.FolderID);
    const training = merged.folders.find(row => row.Parent === support.FolderID && row.FolderName === 'Training');
    assert.ok(training.FolderID > 15);
    assert.equal(training.AutoSummary, true);
    assert.deepEqual(merged.folders.find(row => row.FolderID === 9), destination.folders[2]);
    assert.deepEqual(merged.summary, destination.summary);
    assert.deepEqual(merged.reports, [
        ...destination.reports, report(41, 'a 9', 'Ops report'), report(42, 'a '+training.FolderID, 'Support report')
    ]);
    assert.deepEqual([destination, source], originals);
});

test('an empty destination takes the imported tree and numbers reports from one', () => {
    const src = db([folder(15, 0, 'Standalone')], [report(900, 'Folder 015', 'Only record')]);
    const merged = merge(db(), src);
    assert.deepEqual(merged.folders.map(row => row.FolderName), ['Standalone']);
    assert.deepEqual(merged.reports, [report(1, 'a '+merged.folders[0].FolderID, 'Only record')]);
    assert.deepEqual(merge(merged, db()), merged);
});

test('incompatible, ambiguous, orphaned or oversized merges preserve both inputs', () => {
    const root = folder(1, 0, 'Root');
    const good = db([root, folder(2, 1, 'Ops')], [report(3, 'a 2', 'Existing')]);
    const duplicate = db([root, folder(2, 1, 'Ops'), folder(3, 1, ' ops ')]);
    const badInputs = [
        [good, {...good, edition:'legacy'}],
        [good, db([root, folder(1, 1, 'Duplicate ID')])],
        [good, db([root], [report(1, 'a 1', 'One'), report(1, 'a 1', 'Two')])],
        [good, db([folder(4, 5, 'Orphan')])],
        [good, db([folder(4, 5, 'One'), folder(5, 4, 'Two')])],
        [good, db([root], [report(1, 'a 2', 'Missing parent')])],
        [duplicate, good],
        [db([root], [report(2147483647, 'a 1', 'Last ID')]), good],
        [db([folder(32768, 0, 'Root')]), good]
    ];
    for (const [destination, source] of badInputs) {
        const originals = structuredClone([destination, source]);
        assert.throws(() => merge(destination, source));
        assert.deepEqual([destination, source], originals);
    }
});

test('legacy unnamed folders remain separate and nested folders use exportable parent IDs', () => {
    const destination = {...db([folder(1, 0, 'Standalone'), folder(2147483647, 1, '')]), edition:'legacy'};
    const source = {...db([
        folder(10, 0, 'Standalone'), folder(11, 10, ''), folder(12, 10, ''), folder(13, 12, 'Child')
    ], [report(4, 'a 13', 'Nested record')]), edition:'legacy'};
    const merged = merge(destination, source);
    const blanks = merged.folders.filter(row => row.FolderName === '');
    assert.equal(blanks.length, 3);
    const child = merged.folders.find(row => row.FolderName === 'Child');
    assert.ok(child.Parent > 0 && child.Parent <= 32767);
    assert.ok(blanks.some(row => row.FolderID === child.Parent && row.Parent === 1));
    assert.equal(new Set(merged.folders.map(row => row.FolderID)).size, merged.folders.length);
    assert.deepEqual(merged.reports, [report(1, 'a '+child.FolderID, 'Nested record')]);
});

test('like-named source siblings both target an existing matching folder or stay separate', () => {
    const root = folder(1, 0, 'Root');
    const source = db([root, folder(2, 1, 'Ops'), folder(3, 1, 'Ops')], [
        report(9, 'a 2', 'From first Ops'), report(11, 'a 3', 'From second Ops')
    ]);
    const combined = merge(db([root, folder(5, 1, 'Ops')]), source);
    assert.equal(combined.folders.length, 2);
    assert.deepEqual(combined.reports, [report(1, 'a 5', 'From first Ops'), report(2, 'a 5', 'From second Ops')]);
    const copied = merge(db([root]), source);
    const ops = copied.folders.filter(row => row.FolderName === 'Ops');
    assert.equal(ops.length, 2);
    assert.deepEqual(new Set(copied.reports.map(row => row.Parent)), new Set(ops.map(row => 'a '+row.FolderID)));
});

test('a batch matches earlier uploads and numbers reports in file order even when Folder IDs have gaps', () => {
    const destination = db([
        folder(1, 0, 'Root'), folder(2, 1, 'Retained'), folder(2147483647, 1, 'Archive')
    ], [report(50, 'a 2', 'Existing')]);
    const first = db([
        folder(10, 0, 'Root'), folder(20, 10, 'Ops'), folder(30, 20, 'Training')
    ], [report(90, 'a 30', 'First: Training'), report(10, 'a 20', 'First: Ops')]);
    const second = db([
        folder(10, 0, 'Root'), folder(20, 10, ' OPS '), folder(30, 20, 'training'), folder(31, 20, 'Support')
    ], [report(1, 'a 30', 'Second: Training'), report(10, 'a 31', 'Second: Support')]);
    const originals = structuredClone([destination, first, second]);

    const batch = new MergeBatch(destination);
    batch.add(first);
    batch.add(second);
    const merged = batch.database;
    assert.deepEqual(merged, merge(merge(destination, first), second));
    const training = merged.folders.find(row => row.FolderName === 'Training');
    const ops = merged.folders.find(row => row.FolderName === 'Ops');
    const support = merged.folders.find(row => row.FolderName === 'Support');
    assert.equal(merged.folders.length, destination.folders.length + 3);
    assert.equal(training.Parent, ops.FolderID);
    assert.equal(support.Parent, ops.FolderID);
    assert.ok(ops.FolderID <= 32767);
    assert.deepEqual(merged.reports.slice(1), [
        report(51, 'a ' + ops.FolderID, 'First: Ops'),
        report(52, 'a ' + training.FolderID, 'First: Training'),
        report(53, 'a ' + training.FolderID, 'Second: Training'),
        report(54, 'a ' + support.FolderID, 'Second: Support')
    ]);
    assert.deepEqual([destination, first, second], originals);
});

test('duplicate uploaded siblings become ambiguous only when a later file tries to match them', () => {
    const root = folder(1, 0, 'Root');
    const destination = db([root]);
    const before = structuredClone(destination);
    const batch = new MergeBatch(destination);
    batch.add(db([root, folder(2, 1, 'Ops'), folder(3, 1, 'Ops')], [
        report(5, 'a 2', 'First Ops'), report(7, 'a 3', 'Second Ops')
    ]));
    batch.add(db([root, folder(2, 1, 'Training')], [report(5, 'a 2', 'Unrelated folder')]));

    assert.equal(batch.database.folders.filter(row => row.FolderName === 'Ops').length, 2);
    assert.notEqual(batch.database.reports[0].Parent, batch.database.reports[1].Parent);
    assert.equal(batch.database.reports.length, 3);
    assert.throws(() => batch.add(db([root, folder(5, 1, 'ops')])), /more than one|ambiguous/i);
    assert.deepEqual(destination, before);
});
