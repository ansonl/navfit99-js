// The installed form edition determines what a stored grade means, particularly on a CHIEFEVAL.
function reportFolderID(parent) {
    const match = /^(?:(?:a|Folder)\s+)?(\d+)$/i.exec(String(parent).trim());
    return match ? Number(match[1]) : null;
}

function reportKind(type) {
    return { fitrep: 'FitRep', eval: 'Eval', chief: 'Chief' }[String(type).trim().toLowerCase()];
}

function reportLayout(report, edition) {
    const kind = reportKind(report.ReportType);
    if (!kind) return null;
    const layout = JSON.parse({ FitRep: fitrepFormat, Eval: evalFormat, Chief: chiefFormat }[kind]);
    const blocks = layout.blocks;
    const evalForm = kind === 'Eval';
    const chief = kind === 'Chief';
    const current = edition === 'v33.2';
    const part = (key, label, type = 'text', options = {}) => ({ key, label, type, ...options });
    const parts = (num, description, fields) => {
        blocks[num] = { number: num, description, type: 'parts', parts: fields, colWidth: 12 };
    };
    const value = (num, description, metric) => {
        blocks[num] = { number: num, description, type: 'metric', metric, colWidth: 4 };
    };

    // These three bindings are also the native field names in historical Access files.
    blocks[5].keys[3] = 'ATADSW';
    blocks[12].keys = ['Frocking'];
    blocks[12].labels = [evalForm ? 'Promotion / frocking' : 'Detachment of reporting senior'];
    blocks[31].keys = ['Counseler'];
    blocks[31].description = 'Counselor';
    value(evalForm ? 46 : 43, 'Promotion recommendation — summary group breakdown', 'counts');
    if (evalForm) value(40, 'Individual trait average', 'memberAverage');
    if (!current) return layout;

    const grades = navfitStandards.grades;
    parts(1, 'Name', [
        part('LastName', 'Last name'), part('FirstName', 'First name'), part('MI', 'Middle initial'),
        part('Suffix', 'Suffix'), part('FullName', 'Combined name', 'text', {readOnly:chief})
    ]);
    parts(4, 'Member identifier', [part('SSN','SSN'), part('DoDID','DoD ID')]);
    blocks[5].labels = ['ACT', 'TAR', 'INACT', 'AT/ADOS'];
    blocks[8].labels = navfitStandards.promotionStatus;
    parts(9, 'Date reported', [part('DateReported','Date reported','date')]);
    parts(14, 'Period of report — from', [part('FromDate','From date','date')]);
    parts(15, 'Period of report — to', [part('ToDate','To date','date')]);
    if (evalForm) layout.rowContents = layout.rowContents.map(row => row.filter(n => n !== 19));
    if (chief) parts(20, 'Latest official physical readiness assessment', [
        part('PhysicalReadinessDt','Assessment date','date'),
        part('PhysicalReadiness2','Overall score','select',{options:navfitStandards.fitness})
    ]);
    blocks[21].labels = navfitStandards.billets.filter(label => chief || label !== 'SCREENED');
    parts(22, 'Reporting senior', [part('RSLastName','Last name'), part('RSFI','First initial'),
        part('RSMI','Middle initial'), part('ReportingSenior','Combined reporting senior name','text',{readOnly:chief})]);
    parts(27, 'Reporting senior identifier', [part('RSSSN','SSN'),part('RSDoDID','DoD ID')]);
    parts(28, 'Command employment and command achievements', [
        part('Achievements',chief ? 'Achievements and relevant unclassified command inspection results' : 'Achievements','textarea',{lines:3})
    ]);
    parts(29, 'Primary, collateral and watchstanding duties', [part('PrimaryDuty','Primary duty abbreviation'),
        part('Duties',chief ? 'Duties, qualification and watchstanding status (qualified, progressing, remedial or delinquent), and applicable PFA/CFA events' : 'Duties and applicable PFA/CFA events','textarea',{lines:4})]);
    blocks[30].description = 'Mid-term counseling date (YYMMMDD), NOT REQ or NOT PERF';
    blocks[32].description = 'Signature of individual counseled — leave blank on the submitted report';
    parts(31, 'Counselor', [part('CounselerLN','Last name'),part('CounselerFI','First initial'),
        part('CounselerMI','Middle initial'),part('Counseler','Name as printed')]);

    for (const [number, trait] of Object.entries(navfitStandards.traits[kind])) {
        blocks[number] = { number: Number(number), description: trait.title, colWidth:12, type:'trait',
            keys:[trait.key], labels:grades, trait, bullets:chief };
    }

    const recommendations = [part('RecommendA','First recommendation'),part('RecommendB','Second recommendation')];
    const address = [part('RSAddress1','Address line 1'),part('RSAddress2','Address line 2'),
        part('RSCity','City'),part('RSState','State'),part('RSZipCd','ZIP code'),part('RSPhone','Phone'),
        part('RSDSN','DSN'),part('RSAddress','Combined address','textarea',{readOnly:chief})];
    const regularSenior = [part('RRSLastName','Last name'),part('RRSFI','First initial'),part('RRSMI','Middle initial'),
        part('RRSGrade','Grade'),part('RRSCommand','Command'),part('RRSUIC','UIC'),part('RSInfo','Combined regular reporting senior information','textarea',{readOnly:chief})];
    if (chief) {
        layout.rowContents = layout.rowContents.filter(row => row[0] < 40)
            .concat([[40],[41,42],[43,44,45],[46,47],[48],[49,50],[51],[52]]);
        parts(40,'Reporting senior comments on performance',[part('Comments','Substantiate every 1.0 and 2.0 in blocks 33–39. Use verifiable comments.','textarea',{lines:6})]);
        blocks[41] = {...blocks[42],number:41};
        parts(42,'Summary ranking',[part('SummaryRank','Assigned hard rank','number',{min:1,step:1})]);
        blocks[42].afterMetric='groupSize';
        value(43,'Member trait average','memberAverage');
        parts(44,'Reporting senior’s cumulative average',[part('RSCA','Verified post-summary-group RSCA','number',{min:1,max:5,step:0.01})]);
        value(45,'Summary group average','groupAverage');
        parts(46,'First career milestone recommendation',[recommendations[0]]);
        parts(47,'Second career milestone recommendation',[recommendations[1]]);
        value(48,'Summary group breakdown','counts');
        blocks[49] = {...JSON.parse(chiefFormat).blocks[46],number:49};
        blocks[50] = {number:50,type:'none',description:'Signature of reporting senior',colWidth:6};
    } else {
        const careerBlock=evalForm ? 41 : 40;
        parts(careerBlock, evalForm ? 'Recommended assignments, education or programs (maximum two)' : 'Recommended career milestones (maximum two)', recommendations);
        parts(evalForm ? 43 : 41,'Comments on performance',[
            part('Comments','Substantiate all 1.0 marks, three 2.0 marks and any 2.0 in block '+(evalForm ? 35 : 34)+'. Use verifiable comments.','textarea',{lines:18}),
            part('CommentsPitch','Comments pitch','select',{options:['10 POINT','12 POINT']})
        ]);
        if (evalForm) {
            parts(44,'Qualifications and achievements',[part('Qualifications','Education, awards and community involvement during the period','textarea',{lines:2})]);
            blocks[47].labels = ['Not recommended','Recommended'];
        }
    }
    parts(chief ? 51 : evalForm ? 48 : 44,'Reporting senior address',address);
    parts(chief || evalForm ? 52 : 47,'Regular reporting senior on concurrent report',regularSenior);
    return layout;
}

function roleIsChaplain(report) {
    const end=formDate(report.ToDate);
    return (!end || end >= '2026-10-22') && /^(410\d|CHC|CHAPLAIN)$/i.test(String(report.Desig || '').trim());
}

function formDate(value) {
    const text = String(value || '').match(/^\d{4}-\d{2}-\d{2}/)?.[0];
    if (!text) return '';
    const date = new Date(text+'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === text ? text : '';
}

function reportGuidance(report, grade) {
    const result = [];
    const end = formDate(report.ToDate);
    const from = formDate(report.FromDate);
    if (from && end && from > end) result.push('The end date precedes the start date.');
    const currentPolicy = end >= '2026-05-26';
    const seniorExempt = ['E9','W5'].includes(grade);
    const ldoCaptain = grade === 'O6' && /^6\d{3}$/.test(report.Desig || '');
    const unresolvedCaptain = grade === 'O6' && !/^\d{4}$/.test(report.Desig || '');
    const possibleLDOCaptain = ldoCaptain || unresolvedCaptain;
    if (report.Periodic && currentPolicy && (seniorExempt || possibleLDOCaptain)) {
        result.push('Check the periodic exemption for E-9, CWO5 and permanent LDO captains. Review detachment requirements separately.');
    }
    if (from && end && report.Regular && !(currentPolicy && (seniorExempt || possibleLDOCaptain))) {
        const limit = new Date(from+'T00:00:00Z');
        const day = limit.getUTCDate();
        limit.setUTCDate(1);
        limit.setUTCMonth(limit.getUTCMonth()+15);
        const lastDay = new Date(Date.UTC(limit.getUTCFullYear(),limit.getUTCMonth()+1,0)).getUTCDate();
        limit.setUTCDate(Math.min(day,lastDay));
        if (end >= limit.toISOString().slice(0,10)) result.push('Review the 15-month regular-report limit and any PERS-32 approval.');
    }
    if (report.Periodic && end && ['O5','O6'].includes(grade) && !(currentPolicy && possibleLDOCaptain)) {
        let monthDay;
        if (grade === 'O5') monthDay = end >= '2027' ? '06-30' : '04-30';
        else monthDay = end >= '2027' ? '03-31' : '07-31';
        if (end.slice(5) !== monthDay) result.push('Review the periodic FITREP calendar. The scheduled '+grade+' ending date for '+end.slice(0,4)+' is '+monthDay+'.');
    }
    if (currentPolicy && grade === 'E9' && (report.Periodic || report.DetInd)) {
        result.push('For MCPON, fleet/force master chiefs and CMDCMs, check the 8CMC NEC and reporting chain under EVALMAN 3-4 before submitting.');
    }
    if (currentPolicy && grade === 'E8' && report.Periodic) {
        const commandSenior = String(report.Rate || '').trim().toUpperCase() === 'CMDCS';
        const scheduled = commandSenior ? '11-15' : '09-15';
        if (end.slice(5) !== scheduled) result.push('Check the E-8 periodic calendar. CMDCS reports end November 15 and E-8 COB reports end September 15.');
    }
    if (reportKind(report.ReportType) === 'Chief' && report.FullName && !report.LastName) {
        result.push('Enter the member’s split name in block 1. The Chief form prints those parts on its first page.');
    }
    if (reportKind(report.ReportType) === 'Chief' && report.DateCounseled) {
        result.push('Use the Military Individual Development Plan for mid-term counseling entries.');
    }
    if (String(report.DateCounseled || '').toUpperCase() === 'NOT PERF' && !report.Counseler) {
        result.push('Explain the missing counseling in block 31, or refer to an explanation in the comments.');
    }
    if (reportKind(report.ReportType) === 'Eval' && ['E5','E6'].includes(grade) && !report.NOB) {
        result.push('Enter the reporting senior’s verified post-summary-group RSCA on the last line of block 43.');
    }
    return result;
}
