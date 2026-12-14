/* NAVFIT98A v33 Patch 2. Field positions are in the desktop printer's
 * hundredths of an inch, measured from the top left of a US Letter page. */
var NavfitPDF = (function () {
    'use strict';
    const templates = {Eval: 'eval', FitRep: 'fitrep', Chief: 'chiefeval', Summary: 'summary'};
    const checked = value => value === true || value === 1 || value === -1 ||
        ['TRUE','1','-1'].includes(String(value).toUpperCase());
    const present = value => value !== '' && value != null;
    const templateBytes = new Map();
    const printerUnit = 72 / 100;
    const countKeys = ['SummarySP','SummaryProg','SummaryProm','SummaryMP','SummaryEP'];

    class PrintDataError extends Error {}

    let libraryRequest;
    async function loadLibrary() {
        if (globalThis.PDFLib) return globalThis.PDFLib;
        if (!libraryRequest) {
            libraryRequest = new Promise((resolve,reject) => {
                const script = document.createElement('script');
                script.src = 'js/vendor/pdf-lib-1.17.1.min.js';
                script.onload = script.onerror = () => {
                    if (globalThis.PDFLib) resolve(globalThis.PDFLib);
                    else {
                        script.remove();
                        libraryRequest = null;
                        reject(new Error('Could not load the PDF library. Try printing again.'));
                    }
                };
                document.head.append(script);
            });
        }
        return libraryRequest;
    }

    async function loadTemplate(kind) {
        if (!templateBytes.has(kind)) {
            const promise = (async () => {
                const response = await fetch('assets/forms/'+templates[kind]+'-v332.pdf');
                if (!response.ok) throw new Error('Could not load the '+templates[kind].toUpperCase()+' PDF form.');
                return new Uint8Array(await response.arrayBuffer());
            })();
            templateBytes.set(kind,promise);
            promise.catch(() => templateBytes.delete(kind));
        }
        return templateBytes.get(kind);
    }

    function dateValue(value, monthYear = false) {
        if (!present(value)) return '';
        const iso = ReportScoring.endDate(value);
        if (!iso) return value; // The counseling date can contain NOT PERF.
        const [year,month,day] = iso.split('-');
        if (monthYear) return month+'/'+year.slice(-2);
        const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
        return year.slice(-2)+months[Number(month)-1]+day;
    }

    function identifier(ssn) {
        if (!present(ssn)) return '';
        return String(ssn).replace(/^(\d{3})(\d{2})(\d{4})$/,'$1-$2-$3');
    }

    function combineName(last, ...parts) {
        return [last,parts.filter(present).join(' ')].filter(present).join(', ');
    }

    function address(report, kind) {
        const city = [report.RSCity,[report.RSState,report.RSZipCd].filter(present).join(' ')].filter(present).join(', ');
        const lines = [report.RSAddress1,report.RSAddress2,city].filter(present);
        if (!lines.length && report.RSAddress) return report.RSAddress;
        if (kind!=='Chief') {
            if (present(report.RSPhone)) lines.push('Phone '+report.RSPhone);
            if (kind==='FitRep' && present(report.RSDSN)) lines.push('DSN '+report.RSDSN);
        }
        return lines.join('\n');
    }

    function pageWriter(page, fonts) {
        return function write(label, value, x, y, width, size=12, height=0, options={}) {
            if (!present(value)) return;
            const font=fonts[options.font || 'courier'];
            const text=String(value).normalize('NFC').replace(/\r\n?/g,'\n').replace(/\t/g,'    ');
            let lines;
            const leading=size*(options.leading || 1.12);
            // DrawString takes a top edge; PDF drawText takes a baseline. An
            // em includes space below the baseline as well as above it.
            const ascent=font.heightAtSize(size,{descender:false});
            const lineHeight=font.heightAtSize(size);
            const topInset=1;
            const widthPt=width*printerUnit;
            const singleLine=!height || options.centered;
            const fixedWidth=!options.font || options.font==='courier';
            try {
                if (!singleLine) lines=ReportTextLayout.wrap(text,widthPt,widthPt,ch=>font.widthOfTextAtSize(ch,size));
                else {
                    lines=text.split('\n');
                    if (lines.length>1) throw new PrintDataError(label+' allows one printed line. The text has '+lines.length+' explicit lines.');
                    const measured=font.widthOfTextAtSize(text,size);
                    if (measured>widthPt+.001) {
                        if (fixedWidth) throw new PrintDataError(label+' allows '+Math.floor(widthPt/(size*.6))+
                            ' characters on one line. The text has '+Array.from(text).length+' characters.');
                        throw new PrintDataError(label+' allows '+widthPt.toFixed(1)+' pt on one line. The text measures '+measured.toFixed(1)+' pt.');
                    }
                }
            } catch (error) {
                if (/cannot encode/i.test(error.message)) throw new PrintDataError(label+': '+error.message+'. Use a character supported by the print font.');
                if (error instanceof RangeError && error.message==='A single character is wider than the printed field.')
                    throw new PrintDataError(label+' has only '+widthPt.toFixed(1)+' pt of printable width. '+error.message);
                throw error;
            }
            if (height && topInset+lineHeight+(lines.length-1)*leading > height*printerUnit + 0.1) {
                const maxLines=Math.max(0,1+Math.floor((height*printerUnit+0.1-topInset-lineHeight)/leading));
                const capacity=fixedWidth ? ' at '+Math.floor(widthPt/(size*.6))+' characters per line' : '';
                throw new PrintDataError(label+' allows '+maxLines+' printed lines'+capacity+'. The text uses '+lines.length+' printed lines.');
            }
            // Center capital Xs and digits by their printed height. The
            // Adobe Courier font metrics specify a cap height of 562/1000 em.
            const baseline=options.centered ? (height*printerUnit+size*.562)/2 : topInset+ascent;
            const left=options.centered ? (width*printerUnit-font.widthOfTextAtSize(text,size))/2 : 0;
            lines.forEach((line,i) => {
                if (line) page.drawText(line,{x:x*printerUnit+left,
                    y:page.getHeight()-y*printerUnit-baseline-i*leading,font,size});
            });
        };
    }

    function writeNarrative(write,r,field,x,top) {
        const layout=ReportTextLayout.measure(r,field,r[field]);
        if (layout.error) throw new PrintDataError(layout.error);
        const label='Block '+layout.block+' ('+layout.label+')';
        const rowHeight=layout.size*(layout.leading || 1.12)/printerUnit;
        layout.lines.forEach((line,i)=>{
            const indent=i===0 ? (layout.indent || 0)*layout.size*.6/printerUnit : 0;
            write(label,line,x+indent,(top ?? layout.top)+i*rowHeight,layout.width-indent,layout.size);
        });
    }

    function header(write,r,kind,front) {
        const splitName=combineName(r.LastName,r.FirstName,r.MI,r.Suffix);
        const name=kind==='Chief' && front ? (splitName || r.FullName) : (r.FullName || splitName);
        // The printed header has 10 pt between the label and lower rule.
        // Leave space on both sides of lowercase names including descenders.
        write('Block 1 name',name,29,49,370,10);
        write('Block 2 rate or grade',r.Rate,407,49,86,10);
        write('Block 3 designator',r.Desig,498,49,132,10);
        write('Block 4 SSN',identifier(r.SSN),637,49,145,10);
    }

    function checks(write,r,positions) {
        for (const [field,x,y,width=20,height=17] of positions) {
            if (checked(r[field])) write(field,'X',x,y,width,12,height,{centered:true});
        }
    }

    function administration(write,r,kind) {
        const chief=kind==='Chief';
        header(write,r,kind,true);
        checks(write,r,[['Active',42,76],['TAR',83,76],['Inactive',123,76],['ATADSW',162,76],
            ['Periodic',chief?155:102,109],['DetInd',chief?260:213,109],['Frocking',chief?385:344,109],
            ['Special',chief?465:453,109],['NOB',chief?110:102,143],['Regular',213,143],
            ['Concurrent',chief?309:344,143]]);
        if (kind!=='Eval') checks(write,r,[['OpsCdr',chief?403:453,143]]);
        write('Block 6 UIC',r.UIC,236,80.5,67);
        write('Block 7 ship or station',r.ShipStation,306,80.5,262);
        write('Block 8 promotion status',r.PromotionStatus,577,80.5,105);
        write('Block 9 date reported',dateValue(r.DateReported),688,82,95,11);
        write('Block 14 from date',dateValue(r.FromDate),548,114,129);
        write('Block 15 to date',dateValue(r.ToDate),684,114,98);
        if (chief) {
            write('Block 20 assessment date',dateValue(r.PhysicalReadinessDt,true),442,149.5,60,11);
            write('Block 20 physical readiness',r.PhysicalReadiness2,505,149.5,127,11);
        } else write('Block 20 physical readiness',r.PhysicalReadiness,498,149.5,133,11);
        write('Block 21 billet subcategory',r.BilletSubcat,637,148.5,146);
        const senior=combineName(r.RSLastName,r.RSFI,r.RSMI);
        write('Block 22 reporting senior',chief ? senior || r.ReportingSenior : r.ReportingSenior || senior,29,181.5,202);
        write('Block 23 grade',r.RSGrade,236,181.5,68);
        write('Block 24 designator',r.RSDesig,306,181.5,68);
        write('Block 25 title',r.RSTitle,377,181.5,180);
        write('Block 26 UIC',r.RSUIC,561,181.5,70);
        write('Block 27 reporting senior SSN',identifier(r.RSSSN),637,181.5,146);
        writeNarrative(write,r,'Achievements',29,214);
        write('Block 29 primary duty',r.PrimaryDuty,chief?29:38,282,155,11);
        writeNarrative(write,r,'Duties',28,285);
        write('Block 30 counseling date',dateValue(r.DateCounseled),276,363,103,10);
        const counselor=combineName(r.CounselerLN,r.CounselerFI,r.CounselerMI);
        write('Block 31 counselor',chief ? counselor || r.Counseler : r.Counseler || counselor,384,363,209,10);
    }

    function mark(write,r,key,positions,y,label,width,height) {
        if (!present(r[key])) return;
        const n=Number(r[key]);
        if (!Number.isInteger(n) || n<0 || n>=positions.length) throw new PrintDataError(label+' is outside the printed scale.');
        write(label,'X',positions[n],y,width,12,height,{centered:true});
    }

    function chiefTrait(write,r,block,top,bottom) {
        const trait=navfitStandards.traits.Chief[block];
        const key=trait.key;
        const label='Block '+block+' '+trait.title;
        // The Chief printer labels an ungraded trait NOB / 0.0. It does not
        // contribute a zero to the member or group average.
        const grade=present(r[key]) ? Number(r[key]) : 0;
        if (!Number.isInteger(grade) || grade<0 || grade>5) throw new PrintDataError(label+' has an invalid grade.');
        write(label,navfitStandards.grades[grade],176,top+8,157,8,19,{font:'bold'});
        write(label,trait.standards[grade],176,top+23,155,6,bottom-top-23,{font:'times',leading:1.05});
        write(label,grade.toFixed(1),308,bottom-20,29,grade?10:8,0,{font:'bold'});
        for (let i=1;i<=3;i++) writeNarrative(write,r,key+'DN'+i,341,top+8+(i-1)*49);
    }

    function performance(front,back,r,kind) {
        if (kind==='Chief') {
            const tops=[417,571,725,879,1035], rear=[97,251,405,559];
            for (let i=0;i<4;i++) chiefTrait(front,r,33+i,tops[i],tops[i+1]);
            for (let i=0;i<3;i++) chiefTrait(back,r,37+i,rear[i],rear[i+1]);
            return;
        }
        const y=[546,662,780,897,1013,...(kind==='Eval'?[159,328]:[245,378])];
        for (let i=0;i<7;i++) {
            const block=33+i;
            const gradeX=[102,281,331,i<5?520:(kind==='Eval'?522:521),571,762];
            mark(i<5?front:back,r,navfitStandards.traits[kind][block].key,gradeX,y[i],'Block '+block+' trait grade',20,17);
        }
    }

    function summaryCounts(write,counts,kind) {
        const chief=kind==='Chief';
        const x=chief?[178,258,328,400,474]:[183,253,324,395,465];
        const y=chief?815:kind==='Eval'?852:850;
        countKeys.forEach((key,i)=>write('Summary group breakdown',counts?.[key],x[i],y,
            chief?40:70,12,chief?20:36,{centered:true}));
    }

    function remainingBlocks(write,r,kind,score) {
        const observed=!checked(r.NOB) && Number(r.PromotionRecom)>0;
        // NAVFIT98A prints the five totals stored on the saved report.
        const counts=r;
        if (observed && (!score.groupSize || (score.memberAverage && !score.groupAverage)))
            throw new PrintDataError('Check the summary group for report '+r.ReportID+' before printing. '+(score.warnings[0] || 'The summary group is incomplete.'));
        const member=score.memberAverage, group=score.groupAverage;
        const otherSenior=r.RSInfo || [combineName(r.RRSLastName,r.RRSFI,r.RRSMI),r.RRSGrade,r.RRSCommand,r.RRSUIC].filter(present).join(' ');
        if (kind==='Chief') {
            writeNarrative(write,r,'Comments',26,590);
            const rec=['NOB','Significant Problems','Progressing','Promotable','Must Promote','Early Promote'];
            write('Block 41 recommendation',present(r.PromotionRecom)?rec[r.PromotionRecom]:null,112,752,159,9);
            if (observed) {
                write('Block 42 ranking',r.SummaryRank,132,773,40,10,17,{centered:true});
                write('Block 42 summary group size',score.groupSize,227,773,40,10,17,{centered:true});
            }
            write('Block 43 member trait average',member,310,761,50,12,30,{centered:true});
            write('Block 44 RSCA',present(r.RSCA) && Number.isFinite(Number(r.RSCA)) ? Number(r.RSCA).toFixed(2) : r.RSCA,487,748,40,10,17,{centered:true});
            write('Block 45 summary group average',group,487,773,40,10,17,{centered:true});
            write('Block 46 career recommendation',r.RecommendA,600,750,184,10,20);
            write('Block 47 career recommendation',r.RecommendB,600,775,184,10,20);
            summaryCounts(write,counts,kind);
            checks(write,r,[['StatementYes',325,858],['StatementNo',435,858]]);
            write('Block 51 reporting senior address',address(r,kind),501,915,279,10,55);
            write('Block 51 phone',r.RSPhone,561,975,220,10);
            write('Block 51 DSN',r.RSDSN,561,995,220,10);
            write('Block 52 regular reporting senior',otherSenior,24,965,475,10,40);
            return;
        }
        const evalForm=kind==='Eval';
        if (evalForm) write('Member trait average',member,60,408,50,12,18,{centered:true});
        else write('Member trait average',member,143,951,84);
        write('Summary group average',group,evalForm?570:330,evalForm?932:951,83);
        write('First career recommendation',r.RecommendA,evalForm?156:512,evalForm?394:405,evalForm?145:123,10,50);
        write('Second career recommendation',r.RecommendB,evalForm?304:644,evalForm?394:405,evalForm?145:123,10,50);
        writeNarrative(write,r,'Comments',35);
        mark(write,r,'PromotionRecom',[112,183,253,324,395,465],evalForm?819:817,'Promotion recommendation',70,33);
        summaryCounts(write,counts,kind);
        if (evalForm) {
            write('Block 42 rater',r.Rater,449,413,333);
            writeNarrative(write,r,'Qualifications',28,748);
            checks(write,r,[['RetentionNo',634,797],['RetentionYes',745,797],['StatementYes',167,979,34],['StatementNo',378,979,34]]);
            write('Block 48 reporting senior address',address(r,kind),538,837,245,9,51,{leading:1});
            write('Block 49 senior rater',r.SeniorRater,28,937,346);
            write('Block 52 regular reporting senior',otherSenior,427,979,356,10,32);
        } else {
            checks(write,r,[['StatementYes',538,912,34,15],['StatementNo',748,912,34,15]]);
            write('Block 44 reporting senior address',address(r,kind),538,803,235,9,82);
            write('Block 47 regular reporting senior',otherSenior,28,1016,753,10);
        }
    }

    async function generate(db, rows, folderRows = rows) {
        if (!rows.length) throw new PrintDataError('This folder contains no reports.');
        const scores=ReportScoring.analyze(folderRows,db.folders,db.edition);
        const PDFLib = await loadLibrary();
        const doc=await PDFLib.PDFDocument.create();
        const fonts={courier:await doc.embedFont(PDFLib.StandardFonts.Courier),times:await doc.embedFont(PDFLib.StandardFonts.TimesRoman),
            bold:await doc.embedFont(PDFLib.StandardFonts.TimesRomanBold)};
        const pagesByReport = new Map();
        for (const r of rows) {
            try {
                if (!ReportTextLayout.supports(r,db.edition)) throw new PrintDataError('This report form or edition has no supported PDF layout.');
                const kind=reportKind(r.ReportType);
                if (!pagesByReport.has(r)) {
                    // One copy operation shares the static form streams while each page gets its own overlay.
                    const sameForm = rows.filter(row => reportKind(row.ReportType) === kind);
                    const template = await PDFLib.PDFDocument.load(await loadTemplate(kind));
                    const copies = await doc.copyPages(template,sameForm.flatMap(() => [0,1]));
                    sameForm.forEach((row,i) => pagesByReport.set(row,copies.slice(2*i,2*i+2)));
                }
                const pages = pagesByReport.get(r);
                pages.forEach(page=>doc.addPage(page));
                const [front,back]=pages.map(page=>pageWriter(page,fonts));
                administration(front,r,kind); header(back,r,kind,false);
                performance(front,back,r,kind);
                remainingBlocks(back,r,kind,scores.get(String(r.ReportID)));
            } catch (error) {
                if (!(error instanceof PrintDataError)) throw error;
                const name=r.FullName || combineName(r.LastName,r.FirstName,r.MI,r.Suffix);
                throw new PrintDataError('Report '+r.ReportID+(name ? ' ('+name+')' : '')+'. '+error.message);
            }
        }
        doc.setTitle(rows.length===1 ? ReportScoring.reportTypeLabel(rows[0].ReportType) : 'NAVFIT reports');
        doc.setCreator('NAVFIT99');
        return doc.save();
    }

    async function createReport(db,reportID) {
        const allRows = Object.values(db.reports);
        const report=allRows.find(r=>String(r.ReportID)===String(reportID));
        if (!report) throw new PrintDataError('Select a saved report to print.');
        const parent = reportFolderID(report.Parent);
        return generate(db,[report],allRows.filter(row => reportFolderID(row.Parent) === parent));
    }

    async function createFolder(db,folderID) {
        const rows=Object.values(db.reports).filter(r=>reportFolderID(r.Parent)===Number(folderID));
        rows.sort((a,b)=>String(a.FullName || a.LastName || '').localeCompare(String(b.FullName || b.LastName || '')) || Number(a.ReportID)-Number(b.ReportID));
        return generate(db,rows);
    }
    return {PrintDataError,supports:ReportTextLayout.supports,createReport,createFolder,pageWriter,dateValue,checked,loadLibrary,loadTemplate};
})();
