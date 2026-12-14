const test = require("node:test");
const assert = require("node:assert/strict");
const scoring = require("../js/report-scoring");

const folders = [{FolderID: 1, AutoSummary: true}, {FolderID: 2, AutoSummary: true}];
function evaluation(id, changes = {}) {
    return Object.assign({
        ReportID: id, Parent: "a 1", ReportType: "Eval", Rate: "IT1", Active: true, UIC: "12345",
        ToDate: "2026-11-15", PromotionStatus: "REGULAR", ReportingSenior: "SMITH, A",
        Regular: true, PromotionRecom: 3, PROF: 4, QUAL: 4, EO: 4, MIL: 4, PA: 4, TEAM: 4, LEAD: 4
    }, changes);
}
function scores(rows, folderList = folders, edition = "v33.2") {
    return scoring.analyze(rows, folderList, edition);
}
function score(rows, folderList = folders, edition = "v33.2") {
    return scores(rows, folderList, edition).get(String(rows[0].ReportID));
}

test("weighted group average pools the correct seven traits for each report form", () => {
    for (const [type, rate, extra] of [["Eval", "IT1", {}], ["FitRep", "LT", {Desig: "1110"}], ["Chief", "ITC", {SummaryRank: 1}]]) {
        const a = evaluation(1, {ReportType: type, Rate: rate, MIS: 4, TAC: 4, ...extra});
        const b = {...a, ReportID: 2, PROF: 5, QUAL: 5, EO: 5, MIL: 5, PA: 5,
            TEAM: 5, LEAD: 0, MIS: 5, TAC: 5, SummaryRank: 2, PromotionRecom: 4};
        const result = scores([a, b]);
        assert.equal(result.get("1").memberAverage, "4.00");
        assert.equal(result.get("2").memberAverage, "5.00");
        assert.equal(result.get("1").groupAverage, "4.46");
        assert.equal(result.get("2").traitSum, 58);
        assert.equal(result.get("2").traitCount, 13);
        assert.deepEqual(result.get("1").fields, {SummarySP:"0", SummaryProg:"0", SummaryProm:"1", SummaryMP:"1", SummaryEP:"0"});
    }
});

test("exclude a wholly NOB or NOB recommendation from counts and denominator", () => {
    const partial = evaluation(2, {PROF: 5, QUAL: 0, EO: 0, MIL: 0, PA: 0, LEAD: 0, TEAM: 0, PromotionRecom: 0});
    const result = scores([evaluation(1), partial, evaluation(3, {NOB: -1, PromotionRecom: 5})]);
    assert.equal(result.get("1").groupSize, 1);
    assert.equal(result.get("2").memberAverage, "5.00");
    assert.equal(result.get("2").groupAverage, null);
    assert.equal(result.get("3").memberAverage, null);
    assert.equal(result.get("3").fields.SummaryMP, null);
    assert.ok(result.get("3").warnings.length);
    const blank = score([evaluation(1, {PROF: null, QUAL: 0, EO: "", MIL: false, TEAM: null, LEAD: "6", PA: 1.5})]);
    assert.equal(blank.memberAverage, null);
    assert.equal(blank.groupAverage, null);
});

test("an automatic summary line counts all recommendations for the same form in the immediate folder", () => {
    const rows = [
        evaluation(1),
        evaluation(2, {Rate:"YN2", ToDate:"2026-12-01", ReportingSenior:"OTHER", PromotionRecom:4}),
        evaluation(3, {Rate:null, ToDate:null, PromotionRecom:3}),
        evaluation(4, {ReportType:"FitRep", PromotionRecom:1}),
        evaluation(5, {Parent:"a 2", PromotionRecom:2}),
        evaluation(6, {NOB:true, PromotionRecom:5}),
        evaluation(7, {Parent:"Folder 001", PromotionRecom:2}),
        evaluation(8, {PromotionRecom:0})
    ];
    const bothFolders = [folders[0], {...folders[1], Parent:1}];
    const analyzed = scores(rows, bothFolders);
    const expected = {SummarySP:"0",SummaryProg:"1",SummaryProm:"2",SummaryMP:"1",SummaryEP:"1"};
    for (const row of [rows[0],rows[1],rows[2],rows[6],rows[7]]) {
        assert.deepEqual(analyzed.get(String(row.ReportID)).fields,expected);
        assert.deepEqual(scoring.promotionSummary(row,rows),expected);
    }
    assert.equal(analyzed.get("1").groupSize,2);
    assert.equal(analyzed.get("3").groupAverage,null);
    assert.ok(analyzed.get("3").warnings.some(w=>w.includes("calculate the summary group")));
    assert.equal(analyzed.get("4").fields.SummarySP,"1");
    assert.equal(analyzed.get("5").fields.SummaryProg,"1");
    assert.equal(analyzed.get("5").fields.SummaryProm,"0");
});

test("the active recommendation replaces its saved copy and explicit NOB clears the line", () => {
    const a = evaluation(1);
    const peers = [a,evaluation(2,{PromotionRecom:4})];
    const zero = {SummarySP:"0",SummaryProg:"0",SummaryProm:"0",SummaryMP:"0",SummaryEP:"0"};
    const withoutOwn = {...zero,SummaryMP:"1"};
    const changed = {...a,PromotionRecom:5};
    assert.deepEqual(scoring.promotionSummary(changed,peers),{...withoutOwn,SummaryEP:"1"});
    assert.deepEqual(scoring.promotionSummary({...changed,ReportID:3},peers),{...withoutOwn,SummaryProm:"1",SummaryEP:"1"});
    for (const rec of [0,null,7]) {
        assert.deepEqual(scoring.promotionSummary({...a,PromotionRecom:rec},peers),withoutOwn);
    }
    const whollyNOB = {...a,NOB:true,PromotionRecom:0,...withoutOwn,SummarySP:null};
    assert.deepEqual(scoring.promotionSummary(whollyNOB,peers),{...withoutOwn,SummarySP:null});
    assert.deepEqual(scoring.promotionSummary(whollyNOB,peers,true),zero);
    assert.deepEqual(scoring.promotionSummary({...a,PromotionRecom:0},peers,true),zero);
    assert.equal(a.PromotionRecom,3);
});

test("a folder with multiple competitive groups partitions once for each policy field", () => {
    const base = evaluation(1);
    for (const changed of [{Parent: "a 2"}, {Rate:"IT2"}, {UIC:"55555"},
        {PromotionStatus:"FROCKED"}, {BilletSubcat:"SCREENED"}, {ToDate:"2026-11-16"},
        {Active:false, Inactive:true}, {Regular:false, Concurrent:true}, {ReportingSenior:"LEE, B"}]) {
        assert.equal(score([base, {...base, ...changed, ReportID:2}]).groupSize, 1, JSON.stringify(changed));
    }
    const peers = [base, {...base, ReportID: 2, Rate: "YN1", Active: 0, TAR: -1, BilletSubcat:"NA", ToDate:"26NOV15"}];
    assert.equal(score(peers).groupSize, 2);
    assert.equal(score([base, {...base, ReportID: 2, RSDoDID:"0000000001"}]).groupSize, 1);
    assert.ok(score([evaluation(1, {ToDate:null})]).warnings.length);
    assert.equal(score([evaluation(1, {PromotionStatus:""})]).groupAverage, null);
});

test("officer competition categories and duty distinguish groups correctly", () => {
    const a = evaluation(1, {ReportType:"FITREP", Rate:"LT", Desig:"1110"});
    const paired = (a, b) => score([a, {...a, ...b, ReportID:2}]).groupSize;
    assert.equal(paired(a, {Desig:"1325"}), 2);
    assert.equal(paired(a, {Desig:"4100"}), 1);
    assert.equal(paired(a, {Active:false, TAR:true}), 1);
    assert.equal(paired(a, {RSUIC:"54321"}), 1);
    assert.equal(paired(a, {OpsCdr:true}), 1);
    assert.equal(paired({...a, Rate:"CWO3", Desig:"7201"}, {Desig:"7401"}), 2);
    assert.equal(paired({...a, Rate:"CWO3", Desig:"7371"}, {Desig:"7311"}), 1);
    assert.equal(paired({...a, Desig:"6115", Active:false, Inactive:true}, {Desig:"6415"}), 2);
    assert.equal(paired({...a, Desig:"6110"}, {Desig:"6410"}), 1);
});

test("grade and size limits apply to the two recommendations independently", () => {
    function distribution(n, grade, recommendation, designator) {
        const reportType = grade.startsWith("E") ? (Number(grade.slice(1)) > 6 ? "Chief" : "Eval") : "FitRep";
        const rows = Array.from({length:n}, (_, i) => evaluation(i + 1, {Rate: grade, ReportType: reportType,
            Desig: designator, PromotionRecom: recommendation(i), SummaryRank:i + 1}));
        return score(rows);
    }
    assert.deepEqual(distribution(42, "E6", () => 3).limits, {early:9, combined:26});
    assert.deepEqual(distribution(2, "E8", i => 4+i).warnings, []);
    assert.match(distribution(6, "E8", () => 4).warnings.join(), /Combined/);
    assert.match(distribution(3, "E5", () => 5).warnings.join(), /Early Promote/);
    assert.deepEqual(distribution(3, "E4", () => 4).warnings, []);
    assert.deepEqual(distribution(5, "O1", () => 3, "1110").limits, {early:0, combined:0});
    assert.deepEqual(distribution(5, "O1", () => 4, "6110").limits, {early:1, combined:5});
    assert.deepEqual(distribution(15, "O6", () => 3, "1110").limits, {early:3, combined:6});
});

test("Chief breakout keeps assigned ranks distinct and isolates screened and retirement-approved Chiefs", () => {
    const a = evaluation(1, {ReportType:"CHIEF", Rate:"YNC", SummaryRank:1, LEAD:1});
    const b = {...a, ReportID:2, Rate:"ITC", SummaryRank:2, LEAD:5};
    const screened = {...b, ReportID:3, BilletSubcat:"SCREENED", SummaryRank:1};
    const approved = {...b, ReportID:4, BilletSubcat:"APPROVED", SummaryRank:1};
    const result = scores([a,b,screened,approved]);
    assert.equal(result.get("1").groupSize, 2);
    assert.equal(result.get("3").groupSize, 1);
    assert.equal(result.get("4").groupSize, 1);
    assert.equal(result.get("1").warnings.some(w => /rank/i.test(w)), false);
    assert.ok(score([a,{...b, SummaryRank:1}]).warnings.some(w => /same assigned rank/.test(w)));
    assert.ok(score([{...a, SummaryRank:2}]).warnings.some(w => /assigned Chief rank/.test(w)));
    assert.equal(a.SummaryRank, 1);
});

test("manual and legacy files keep stored fields, including when reopened", () => {
    const manual = [{FolderID: 1, AutoSummary: false}];
    const a = evaluation(1, {SummaryMP:"8", SummaryProm:"1"});
    assert.deepEqual(score([a], manual).fields, {});
    assert.equal(a.SummaryMP,"8");
    assert.deepEqual(score([a], folders, "legacy").fields, {});
    assert.deepEqual(score([a], []).fields, {});
});

test("a partial manual group can establish a breakout size without inventing a group mean", () => {
    const folder = [{FolderID:1, AutoSummary:false}];
    const report = evaluation(1, {ReportType:"Chief", Rate:"HMC", SummaryRank:3,
        SummarySP:0, SummaryProg:"0", SummaryProm:4, SummaryMP:2, SummaryEP:1});
    const result = score([report], folder);
    assert.deepEqual(result.fields, {});
    assert.equal(result.groupSize, 7);
    assert.equal(result.groupAverage, null);
    assert.equal(scoring.postGroupRSCA(50,12,result), null);
    assert.equal(result.warnings.some(w => /assigned Chief rank/.test(w)), false);
    assert.equal(result.counts.SummaryProm, 4);
    assert.equal(score([{...report, SummaryEP:null}],folder).groupSize, 0);
});

test("group edits, moves, and deletes recalculate survivor counts without mutating other rows", () => {
    const a = evaluation(1);
    const b = evaluation(2, {PromotionRecom:5});
    const c = evaluation(3, {Parent:"a 2", PromotionRecom:4});
    assert.equal(score([a,b,c]).fields.SummaryEP, "1");
    const moved = {...b, Parent:"a 2"};
    const changed = scores({1:a,2:moved,3:c});
    assert.equal(changed.get("1").fields.SummaryEP,"0");
    assert.equal(changed.get("3").fields.SummaryEP,"1");
    assert.equal(scores([a,c]).get("3").fields.SummaryEP,"0");
    assert.equal(a.SummarySP,undefined);
});

test("RSCA uses a verified historical sum and count; blank history never assumes zero", () => {
    const group = {traitSum:58, traitCount:13};
    assert.equal(scoring.postGroupRSCA("300", "100", group), "3.17");
    assert.equal(scoring.postGroupRSCA(0, 0, group), "4.46");
    for (const baseline of [[null,null],["",0],[10,0],[0,1],[18,2],[4,-1],[3.5,1]]) {
        assert.equal(scoring.postGroupRSCA(...baseline, group), null);
    }
    assert.equal(scoring.postGroupRSCA(300,100,{traitSum:0, traitCount:0}), null);
});

test("recognizes officer and enlisted paygrades as entered on reports", () => {
    for (const [rate, expected] of [["IT2","E5"],["CTISN","E3"],["MCPON","E9"],["ISCS","E8"],["HMCM","E9"],
        ["E-7","E7"],["CDR","O5"],["CWO5","W5"],["WO1","W1"],["PO3","E4"],["SR","E1"],["FA","E2"],["",null]]) {
        assert.equal(scoring.paygrade(rate), expected, rate);
    }
});

test("the same report date is recognized in Access, form, and Navy formats", () => {
    const original = evaluation(1);
    for (const value of ["2026-11-15 00:00:00.0", "11/15/2026", "26NOV15", "2026-11-15T00:00:00.000Z"]) {
        assert.equal(score([original, evaluation(2, {ToDate:value})]).groupSize, 2);
    }
    for (const value of ["26NOV31", "2026-02-29", "invalid"]) {
        assert.equal(score([evaluation(2, {ToDate:value})]).groupSize, 0);
    }
});

test("an advisory flags recommendations inconsistent with graded traits", () => {
    const warnings = (changes) => score([evaluation(1, changes)]).warnings.join(" ");
    assert.match(warnings({PROF:1}), /trait grades/);
    assert.match(warnings({PROF:2, PromotionRecom:4}), /trait grades/);
    assert.match(warnings({PROF:2, QUAL:2, MIL:2}), /trait grades/);
    assert.match(warnings({EO:2}), /climate/);
    assert.equal(warnings({PROF:2, QUAL:2}), "");
    for (const reportType of ["Eval", "FitRep"])
        assert.match(warnings({ReportType:reportType, MIL:2}), /Military Bearing\/Character/);
    assert.doesNotMatch(warnings({ReportType:"Chief", Rate:"YNC", SummaryRank:1, MIL:2}), /Military Bearing\/Character/);
    assert.match(warnings({ReportType:"Chief", Rate:"YNC", SummaryRank:1, EO:2}), /accountability/);
});

test("round at display time across a large group or historical baseline", () => {
    assert.equal(scoring.postGroupRSCA(800,199,{traitSum:1, traitCount:1}), "4.01");
});

const printPlan = (rows, folderList = folders) => scoring.printGroups(rows, folderList, "v33.2");

test("print preparation proposes non-destructive separation of competitive groups, classes and NOB peers", () => {
    const chiefs = [evaluation(1,{ReportType:"Chief",Rate:"ITC"}), evaluation(2,{ReportType:"Chief",Rate:"YNC"})];
    const original = chiefs.concat([
        {...chiefs[0], ReportID:3, BilletSubcat:"SCREENED"},
        {...chiefs[0], ReportID:4, NOB:true, PromotionRecom:0},
        evaluation(5), evaluation(6, {Rate:"IT2"}), evaluation(7, {ReportType:"FitRep",Rate:"LT",Desig:"1110"})
    ]);
    const snapshot = JSON.stringify(original);
    const plan = printPlan(original);
    assert.equal(JSON.stringify(original), snapshot);
    assert.equal(plan.issues.length, 1);
    assert.equal(plan.issues[0].actionAvailable, true);
    assert.deepEqual(plan.moves.map(move => move.reportIDs[0]).sort(), ["3","4","5","6","7"]);
    assert.match(plan.moves.find(move => move.reportIDs.includes("3")).name, /^CHIEFEVAL /);
    const reorganized = JSON.parse(snapshot);
    const newFolders = [...folders];
    for (const [i, move] of plan.moves.entries()) {
        const next = 30+i;
        newFolders.push({FolderID:next, Parent:1, FolderName:move.name, AutoSummary:true});
        reorganized.filter(row=>move.reportIDs.includes(String(row.ReportID))).forEach(row => row.Parent="a "+next);
    }
    assert.deepEqual(printPlan(reorganized,newFolders), {issues:[], moves:[]});
    assert.equal(scores(reorganized,newFolders).get("1").groupSize, 2);
});

test("uncertain drafts stay in place while verified groups can be prepared", () => {
    const rows = [evaluation(1,{ToDate:null}),evaluation(2),evaluation(3,{Rate:"IT2"})];
    const plan = printPlan(rows);
    assert.match(plan.issues[0].message,/Print Summary/i);
    assert.match(plan.issues[0].message,/Record ID\s+1\b/i);
    assert.equal(plan.issues[0].blocksSummary,true);
    assert.equal(plan.moves.length,2);
    assert.deepEqual(plan.moves.flatMap(x=>x.reportIDs).sort(), ["2","3"]);
    const incompleteOnly = printPlan(rows.slice(0,1));
    assert.deepEqual(incompleteOnly.moves, []);
    assert.equal(incompleteOnly.issues[0].actionAvailable, false);
});

test("Print Summary identifies each incomplete observed report and its own fields", () => {
    const rows = [
        evaluation(71,{UIC:"",ToDate:"2026-02-30",Active:true,Inactive:true}),
        evaluation(82,{ReportType:"FitRep",Rate:"LT",Desig:"not a designator",UIC:"",PromotionStatus:"",Regular:false}),
        evaluation(93),
        evaluation(104,{Parent:"a 2"})
    ];
    const plan = printPlan(rows,[{...folders[0],FolderName:"Training"},{...folders[1],FolderName:"Other"}]);
    assert.deepEqual(plan.issues.map(issue=>String(issue.folderID)),["1"]);
    const issue = plan.issues[0];
    assert.equal(issue.blocksSummary,true);
    assert.match(issue.message,/Print Summary[^\n]*Training/i);
    assert.doesNotMatch(issue.message,/Record ID\s+(93|104)\b/i);
    for (const [id, expected, irrelevant] of [
        [71,[/UIC/i,/To date/i,/duty status/i],[/designator/i,/promotion status/i]],
        [82,[/designator/i,/promotion status/i,/type of report|report type/i],[/UIC/i]]
    ]) {
        const line = issue.message.split("\n").find(text=>new RegExp("Record ID\\s+"+id+"\\b","i").test(text));
        assert.ok(line,"Record ID "+id+" should have its own diagnostic");
        for (const field of expected) assert.match(line,field);
        for (const field of irrelevant) assert.doesNotMatch(line,field);
    }
});

test("an unselected or invalid individual recommendation identifies the correct form block", () => {
    for (const [type,rate,block] of [["Eval","IT1",45],["FitRep","LT",42],["Chief","ITC",41]]) {
        for (const recommendation of [null,8]) {
            const draft = evaluation(41,{ReportType:type, Rate:rate, PromotionRecom:recommendation, Desig:"", UIC:"", Active:false});
            const issue = printPlan([draft]).issues[0];
            const line = issue.message.split("\n").find(text=>/Record ID\s+41\b/i.test(text));
            assert.ok(line);
            assert.match(line,/promotion recommendation/i);
            assert.match(line,new RegExp("block\\s+"+block+"\\b","i"));
            assert.doesNotMatch(line,/designator|UIC|duty status/i);
        }
    }
});

test("NOB records require only form, grade, ending date and reporting senior to identify the summary group", () => {
    const minimal = {ReportID:45,Parent:"a 1",ReportType:"FitRep",Rate:"LT",ToDate:"2026-11-15",RSDoDID:"0000000001"};
    for (const nob of [{NOB:true},{PromotionRecom:0}]) {
        const valid = {...minimal,...nob};
        assert.deepEqual(printPlan([valid]),{issues:[],moves:[]});
        const issue = printPlan([{...valid,Rate:"unknown",ToDate:null,RSDoDID:""}]).issues[0];
        assert.equal(issue.blocksSummary,true);
        for (const field of [/Record ID\s+45\b/i,/grade|rate/i,/date|period of report/i,/reporting senior/i]) {
            assert.match(issue.message,field);
        }
        assert.doesNotMatch(issue.message,/designator|member UIC|promotion status|duty status|individual promotion recommendation/i);
        const unsupported = printPlan([{...valid,ReportType:"unknown"}]).issues[0];
        assert.match(unsupported.message,/Record ID\s+45\b/i);
        assert.match(unsupported.message,/report (?:form|type)|form type/i);
    }
});

test("manual partial groups keep their folder and counts, even if it contains a different form", () => {
    const folderList = [{FolderID:1,AutoSummary:false}];
    const manual = {SummarySP:0,SummaryProg:0,SummaryProm:3,SummaryMP:1,SummaryEP:1};
    const rows = [evaluation(1,manual),evaluation(2,{...manual,Rate:"IT2"})];
    const blocked = printPlan(rows,folderList);
    assert.equal(blocked.moves.length,0);
    assert.equal(blocked.issues[0].actionAvailable,false);
    assert.match(blocked.issues[0].message,/manual promotion counts/);
    for (const row of rows) Object.assign(row,{SummaryProm:1,SummaryMP:0,SummaryEP:0});
    assert.equal(printPlan(rows,folderList).moves.length,1);
});

test("native Chief rank limitation is explicit, and folder names avoid duplicates and personnel IDs", () => {
    const numeric = evaluation(1,{ReportType:"Chief",Rate:"E7",SummaryRank:1});
    assert.match(printPlan([numeric]).issues[0].message,/summary group size printed in block 42/);
    for (const rate of ["HMC","ITCS","HMCM"]) {
        assert.deepEqual(printPlan([{...numeric,Rate:rate}]), {issues:[],moves:[]});
    }
    const children = [...folders, {FolderID:3,Parent:1,FolderName:"EVAL E6 2026-11-15",AutoSummary:true}];
    const rows = ["A","B","C"].map((senior,i)=>evaluation(i+1,{ReportingSenior:senior,RSDoDID:"000000000"+i}));
    const plan=printPlan(rows,children);
    assert.deepEqual(plan.moves.map(move=>move.name),["EVAL E6 2026-11-15 2","EVAL E6 2026-11-15 3"]);
    assert.ok(plan.moves.every(move=>!move.name.includes("00000000")));
    assert.deepEqual(scoring.printGroups(rows,children,"legacy"),{issues:[],moves:[]});
});

test('imported Folder parent references share the same summary group and print plan', () => {
    const original = [evaluation(1), evaluation(2,{Parent:"Folder 001"}), evaluation(3,{Parent:"a 0001", Rate:"IT2"})];
    const normalized = original.map(report => ({...report,Parent:"a 1"}));
    assert.equal(scores(original).get("2").groupSize,2);
    assert.deepEqual(printPlan(original),printPlan(normalized));
});
