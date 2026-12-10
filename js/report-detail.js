function showReportDetail(reportID) {
    const report = reports[reportID];
    const page = $('<div>').addClass('report-page');
    $('#detail-container').empty().append(page);
    if (!report) return;
    const layout = reportLayout(report,fileEdition);
    if (!layout) {
        page.append($('<p>').text('This row has no supported report type. Its stored data is available in the report JSON.'));
        return;
    }
    const parentSelect = $('<select aria-label="Parent folder">').addClass('metadata-input-element');
    folders.forEach(folder => parentSelect.append($('<option>').val(folder.FolderID).text(folder.FolderName)));
    parentSelect.val(reportFolderID(report.Parent));
    const editionName = fileEdition === 'v33.2' ? 'May 2025 form · NAVFIT98A v33 Patch 2' : 'Legacy form';
    const meta = $('<div>').addClass('row metadata-row').append(
        $('<strong>').text(reportKind(report.ReportType).toUpperCase()+' · '+editionName),
        $('<label>').text('Parent folder ').append(parentSelect));
    const folder = folders.find(row => row.FolderID == reportFolderID(report.Parent));
    const autoToggle = $('<input type="checkbox" aria-label="Automatic promotion counts for this folder">');
    if (folder && fileEdition === 'v33.2') {
        autoToggle.prop('checked',!!folder.AutoSummary);
        meta.append($('<label>').append(autoToggle,document.createTextNode(' Automatic promotion counts for this folder')));
        autoToggle.on('change',() => {
            folder.AutoSummary=autoToggle.prop('checked');
            logPendingChange(EditScopeEnum.folder,EditOpEnum.update,folder,false);
            showReportDetail(reportID);
        });
    }
    page.append(meta);
    const warnings = $('<ul>').addClass('report-guidance');
    const separateGroups=$('<button type="button">').addClass('btn btn-default').text('Separate print groups').hide();
    separateGroups.on('click',()=>separatePrintGroups(folder.FolderID));
    page.append(warnings,separateGroups);
    for (const row of layout.rowContents) {
        const rowEl = $('<div>').addClass('row fields-row');
        row.forEach(number => rowEl.append(renderReportBlock(layout.blocks[number],report)));
        page.append(rowEl);
    }

    const evalForm = reportKind(report.ReportType) === 'Eval';
    const chief = reportKind(report.ReportType) === 'Chief';
    const countsBox = page.find('[data-score=counts]');
    const manual = !folder?.AutoSummary || fileEdition !== 'v33.2';
    const countBlock = layout.blocks[evalForm ? 46 : chief && fileEdition === 'v33.2' ? 48 : 43];
    Object.entries(promotionCounts).forEach(([field,label]) => {
        if (manual) {
            countsBox.append(reportField(countBlock,{key:field,label,type:'number',min:0,max:999,step:1},report[field]));
        } else {
            countsBox.append($('<div>').append(document.createTextNode(label+' '),$('<output>').attr('data-count',field)));
        }
    });
    if (!chief || fileEdition !== 'v33.2') {
        const totals=$('<div>').addClass('report-averages');
        if (!evalForm) totals.append(document.createTextNode('Member trait average '),$('<output data-score="memberAverage">'));
        totals.append(document.createTextNode(' Summary group average '),$('<output data-score="groupAverage">'));
        countsBox.after(totals);
    }
    if (fileEdition === 'v33.2' && (chief || evalForm)) {
        const host = page.find('#block'+(chief ? 44 : 43));
        appendRscaHelper(host,report,page,chief);
    }
    const updateScores = () => {
        const score=ReportScoring.analyze(reports,folders,fileEdition).get(String(reportID));
        if (!score) return;
        page.find('[data-score=memberAverage]').text(score.memberAverage ?? '—');
        page.find('[data-score=groupAverage]').text(score.groupAverage ?? '—');
        page.find('[data-score=groupSize]').text(score.groupSize ? ' of '+score.groupSize : ' of —');
        page.find('[data-count]').each(function() {
            $(this).text(score.fields[$(this).attr('data-count')] ?? '—');
        });
        const grade = ReportScoring.paygrade(report.Rate);
        if (evalForm) page.find('.rsca-history').toggle(['E5','E6'].includes(grade) && !report.NOB);
        const notes = score.warnings.slice();
        if (fileEdition === 'v33.2' && folder) {
            const printIssues = ReportScoring.printGroups(reports,folders,fileEdition).issues
                .filter(issue => String(issue.folderID) === String(folder.FolderID));
            notes.push(...printIssues.map(issue => issue.message));
            separateGroups.toggle(printIssues.some(issue => issue.actionAvailable));
        }
        if (fileEdition === 'v33.2') notes.push(...reportGuidance(report,grade));
        warnings.empty();
        notes.forEach(note => warnings.append($('<li>').text(note)));
        page.find('.rsca-history').trigger('recalculate');
    };
    page.on('input change','.report-input-element',function(event) {
        const input=$(this);
        if (event.type==='input' && input.is(':radio,:checkbox,select')) return;
        const key=input.attr('data-field');
        if (!updateReportInput(input,report,layout)) return;
        logPendingChange(EditScopeEnum.report,EditOpEnum.update,report,false);
        if (key === 'Desig' && fileEdition === 'v33.2' && reportKind(report.ReportType) === 'FitRep') {
            page.find('#block39').replaceWith(renderReportBlock(layout.blocks[39],report));
        }
        updateScores();
    });
    parentSelect.on('change',() => {
        report.Parent='a '+parentSelect.val();
        logPendingChange(EditScopeEnum.report,EditOpEnum.update,report);
    });
    updateScores();
}

function appendRscaHelper(host, report, page, chief) {
    const panel=$('<details>').addClass('rsca-history').append($('<summary>').text('Post-group RSCA'));
    const priorSum=$('<input type="number" min="0" step="1" aria-label="Prior graded-trait sum">');
    const priorCount=$('<input type="number" min="0" step="1" aria-label="Prior graded-trait count">');
    const projection=$('<output aria-label="Projected post-group RSCA">');
    const verified=$('<input type="number" min="1" max="5" step="0.01" aria-label="Verified RSCA for comments">');
    const useProjection=$('<button type="button">').text(chief ? 'Use projected RSCA' : 'Use projection in comments');
    const addLine=$('<button type="button">').text('Enter verified RSCA in comments');
    panel.append($('<label>').text('Prior graded-trait sum ').append(priorSum),$('<label>').text('Prior graded-trait count ').append(priorCount),
        $('<div>').append(document.createTextNode('Projected post-group RSCA '),projection),useProjection);
    if (!chief) panel.append($('<label>').text('Verified post-group RSCA ').append(verified),addLine);
    host.append(panel);
    const recalculate=()=>{
        const score=ReportScoring.analyze(reports,folders,fileEdition).get(String(report.ReportID));
        const value=ReportScoring.postGroupRSCA(priorSum.val(),priorCount.val(),score);
        projection.val(value ?? '—').text(value ?? '—');
        useProjection.prop('disabled',!value);
        addLine.prop('disabled',!verified.val() || !verified[0].validity.valid);
    };
    function apply(value) {
        if (chief) {
            page.find('[data-field=RSCA]').val(value).trigger('input');
        } else {
            const comments=page.find('[data-field=Comments]');
            const prior=comments.val().replace(/(?:^|\r?\n)(?:Reporting senior[’']s cumulative average|RSCA)\s*[:=]\s*\d(?:\.\d+)?\s*$/i,'').trimEnd();
            comments.val((prior ? prior+'\n' : '')+'RSCA: '+value).trigger('input');
        }
    }
    panel.on('recalculate',recalculate);
    panel.on('input', 'input',recalculate);
    useProjection.on('click',()=>apply(projection.val()));
    addLine.on('click',()=>apply(Number(verified.val()).toFixed(2)));
    recalculate();
}
