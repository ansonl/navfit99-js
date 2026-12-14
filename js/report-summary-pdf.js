/* NAVPERS 1610/1 (09-2024). Positions use NAVFIT98A's hundredths of an inch. */
var ReportSummaryPDF = (function () {
    'use strict';

    // Top edges of the roster rows in the first and continuation sheets.
    const rowTops = [267,282,297,312,327,342,357,372,387,402,417,433,449,
        465,481,496,511,526,541,556,571,586,601,616,631,646,661,677,692,
        708,723,738,754,769,784,799,815,830,845,860,875,890,906,921,937,952,967,982,998];
    const breakoutFields = ['SummarySP','SummaryProg','SummaryProm','SummaryMP','SummaryEP'];

    function lastName(row) {
        return String(row.LastName || String(row.FullName || '').split(',')[0]).trim();
    }

    function describeGroup(reports, scores) {
        const first = reports[0];
        const score = scores.get(String(first.ReportID));
        const nob = NavfitPDF.checked(first.NOB) || String(first.PromotionRecom) === '0';
        const grade = ReportScoring.paygrade(first.Rate);
        const duty = [['Active','ACT'],['TAR','TAR'],['Inactive','INACT'],['ATADSW','AT/ADOS']]
            .filter(([field]) => NavfitPDF.checked(first[field])).map(([,label]) => label).join('/');
        const type = [['Regular','Regular'],['Concurrent','Concurrent'],['OpsCdr','Ops Cdr']]
            .filter(([field]) => NavfitPDF.checked(first[field])).map(([,label]) => label).join('/');
        const senior = first.ReportingSenior || [first.RSLastName,[first.RSFI,first.RSMI].filter(Boolean).join(' ')].filter(Boolean).join(', ');
        return {first, score, nob, grade, duty, type, senior};
    }

    function writeHeader(write, group, count) {
        const {first, score, nob, grade, duty, type, senior} = group;
        const officer = reportKind(first.ReportType) === 'FitRep';
        write('Reporting senior', senior, 29,80.5,220,10);
        write('Reporting senior grade', first.RSGrade, 259,80.5,240,10);
        write('Reporting senior SSN', first.RSSSN, 508,80.5,125,10);
        write('Reporting senior UIC', first.RSUIC, 641,80.5,145,10);
        write('Paygrade', grade, 29,113,220,11);
        write('Promotion status', first.PromotionStatus, 259,113,240,11);
        write('Officer designator', officer ? first.Desig : '', 508,113,125,11);
        write('Duty status', duty, 641,113,145,11);
        write('Billet subcategory', first.BilletSubcat, 29,146,220);
        write('Report type', type, 259,146,240,10);
        write('Member UIC', officer ? '' : first.UIC, 508,146,125);
        write('Report ending date', NavfitPDF.dateValue(first.ToDate), 641,146,145);
        if (!nob) {
            write('Breakout total', count, 145,210,70);
            const columns = [275,390,495,610,722];
            breakoutFields.forEach((field,i) => write('Promotion recommendation count',score.counts[field],columns[i],210,65));
        }
    }

    function writeFirstSheet(write, group, profile, count, hasContinuation) {
        const {first, score, nob} = group;
        if (NavfitPDF.checked(profile.OnTimeYes)) write('Submitted on time','X',250,629,30,12,20,{centered:true});
        if (NavfitPDF.checked(profile.OnTimeNo)) write('Submitted late','X',315,629,30,12,20,{centered:true});
        write('Number of individuals',count,705,664,80);
        write('Summary group average',nob ? 'NOB' : score.groupAverage,705,699,80);
        if (hasContinuation) write('Continuation sheet','X',760,732,33,12,20,{centered:true});
        write('ISIC address',profile.ISICAddress,29,821,290,9,63);
        const city = [first.RSCity,[first.RSState, first.RSZipCd].filter(Boolean).join(' ')].filter(Boolean).join(', ');
        const address = [first.RSAddress1,first.RSAddress2,city].filter(Boolean).join('\n') || first.RSAddress;
        write('Reporting senior address',address,29,920,290,9,66);
        write('Email',profile.EMail,66,1004,390,8);
        write('Phone',profile.Phone,66,1016,390,8);
        const created = new Date().toISOString().slice(0,19).replace('T',' ') + ' UTC';
        write('Created',created,72,1028,350,8);
    }

    async function generate(snapshot, folderID, profile = {}) {
        if (snapshot.edition !== 'v33.2') throw new NavfitPDF.PrintDataError('Summary printing is unavailable for this database edition.');
        const rows = Object.values(snapshot.reports).filter(r => reportFolderID(r.Parent) === Number(folderID));
        if (!rows.length) throw new NavfitPDF.PrintDataError('Select a folder containing the reports for one summary group.');
        const issue = ReportScoring.printGroups(rows,snapshot.folders,snapshot.edition).issues
            .find(item => String(item.folderID) === String(folderID) && item.blocksSummary);
        if (issue) {
            const error = new NavfitPDF.PrintDataError(issue.message);
            error.canOrganize = issue.actionAvailable;
            throw error;
        }
        const unsupported = rows.filter(r => !NavfitPDF.supports(r,snapshot.edition));
        if (unsupported.length) {
            throw new NavfitPDF.PrintDataError('Print Summary for this folder cannot print the following report forms.\n' +
                unsupported.map(r => 'Record ID ' + r.ReportID + ' — Unsupported report form.').join('\n'));
        }
        const unnamed = rows.filter(r => !lastName(r));
        if (unnamed.length) {
            throw new NavfitPDF.PrintDataError('Complete each member’s name before printing the summary letter.\n' +
                unnamed.map(r => 'Record ID ' + r.ReportID + ' — Enter the member’s last name in block 1.').join('\n'));
        }
        rows.sort((a,b) => lastName(a).localeCompare(lastName(b),'en') ||
            String(a.FullName || a.FirstName || '').localeCompare(String(b.FullName || b.FirstName || ''),'en') ||
            Number(a.ReportID)-Number(b.ReportID));
        const scores = ReportScoring.analyze(rows,snapshot.folders,snapshot.edition);
        const group = describeGroup(rows,scores);
        if (!group.nob) {
            const ungraded = rows.filter(r => !scores.get(String(r.ReportID)).memberAverage);
            if (!group.score.groupAverage || group.score.groupSize !== rows.length || ungraded.length) {
                const details = ungraded.map(r => 'Record ID ' + r.ReportID + ' — Enter the graded traits in blocks 33–39.');
                throw new NavfitPDF.PrintDataError(['Complete the graded traits and verify the summary group roster before printing the summary letter.',
                    ...details].join('\n'));
            }
        }

        const PDFLib = await NavfitPDF.loadLibrary();
        const template = await PDFLib.PDFDocument.load(await NavfitPDF.loadTemplate('Summary'));
        const pdf = await PDFLib.PDFDocument.create();
        const fonts = {courier:await pdf.embedFont(PDFLib.StandardFonts.Courier)};
        const pages = 1 + Math.ceil(Math.max(0,rows.length-46)/98);
        const sheets = await pdf.copyPages(template,Array.from({length:pages},(_,i) => i===0 ? 0 : 1));
        let next = 0;
        for (const [i,sheet] of sheets.entries()) {
            pdf.addPage(sheet);
            const write = NavfitPDF.pageWriter(sheet,fonts);
            writeHeader(write,group,rows.length);
            if (i===0) writeFirstSheet(write,group,profile || {},rows.length,pages>1);
            const perColumn = i===0 ? 23 : 49;
            const entries = rows.slice(next,next+2*perColumn);
            entries.forEach((r,index) => {
                const right = index >= perColumn;
                const top = rowTops[index % perColumn] + 1;
                write('Member last name (Record ID '+r.ReportID+')',lastName(r),right ? 416 : 29,top,172,9);
                const ssn = String(r.SSN || '').replace(/\D/g,'');
                write('Member SSN (last four)',ssn.length>=4 ? ssn.slice(-4) : '',right ? 606 : 215,top,90,9);
                write('Member trait average',group.nob ? 'NOB' : scores.get(String(r.ReportID)).memberAverage,right ? 713 : 322,top,76,9);
            });
            next += entries.length;
            write('Page number','Page '+(i+1)+' of '+pages,707,i===0 ? 1043 : 1028,88,8);
        }
        pdf.setTitle('FITREP/EVAL Summary Letter');
        pdf.setCreator('NAVFIT99');
        return pdf.save();
    }
    return {generate};
})();
