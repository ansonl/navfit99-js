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
    const kind = reportKind(report.ReportType);
    const parentID = reportFolderID(report.Parent);
    const parentSelect = $('<select aria-label="Parent folder">').addClass('metadata-input-element');
    folders.forEach(folder => parentSelect.append($('<option>').val(folder.FolderID).text(folder.FolderName)));
    parentSelect.val(parentID);
    const editionName = fileEdition === 'v33.2' ? 'May 2025 form' : 'Legacy form';
    const meta = $('<div>').addClass('row metadata-row').append(
        $('<strong>').text(ReportScoring.reportTypeLabel(report.ReportType)+' · '+editionName),
        $('<label>').text('Parent folder ').append(parentSelect));
    const folder = folders.find(row => Number(row.FolderID) === parentID);
    page.append(meta);
    for (const row of layout.rowContents) {
        const rowEl = $('<div>').addClass('row fields-row');
        row.forEach(number => rowEl.append(renderReportBlock(layout.blocks[number],report)));
        page.append(rowEl);
    }

    const evalForm = kind === 'Eval';
    const chief = kind === 'Chief';
    const countsBox = page.find('[data-score=counts]');
    const manual = !ReportScoring.autoSummaryEnabled(folder, fileEdition);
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
    const updateRsca = fileEdition === 'v33.2' && (chief || evalForm)
        ? appendRscaHelper(page.find('#block'+(chief ? 44 : 43)),page,chief) : null;
    const updateScores = () => {
        // Both group scores and the saved promotion line use reports in this folder.
        const peers = folderReports(parentID);
        const score = ReportScoring.analyze(peers,folder ? [folder] : [],fileEdition).get(String(reportID));
        if (!score) return;
        page.find('[data-score=memberAverage]').text(score.memberAverage ?? '—');
        page.find('[data-score=groupAverage]').text(score.groupAverage ?? '—');
        page.find('[data-score=groupSize]').text(score.groupSize ? ' of '+score.groupSize : ' of —');
        const summaryLine = !manual && reportSummaryWasCleared(report)
            ? ReportScoring.promotionSummary(report, reports, true) : score.fields;
        page.find('[data-count]').each(function() {
            $(this).text(summaryLine[$(this).attr('data-count')] ?? '—');
        });
        const grade = ReportScoring.paygrade(report.Rate);
        if (evalForm) page.find('.rsca-history').toggle(['E5','E6'].includes(grade) && !report.NOB);
        if (updateRsca) updateRsca(score);
    };
    // Clicking an already-selected NOB recommendation also clears the summary line in NAVFIT98A.
    page.on('click', 'input[data-field=PromotionRecom][value="0"]', function() {
        if (!manual && report.PromotionRecom != null && Number(report.PromotionRecom) === 0)
            $(this).trigger('change');
    });
    page.on('input change','.report-input-element',function(event) {
        const input=$(this);
        if (event.type==='input' && input.is(':radio,:checkbox,select')) return;
        const key=input.attr('data-field');
        const fitrepGrade = key === 'Rate' && kind === 'FitRep';
        const previousForm = fitrepGrade && ReportTextLayout.supports(report,fileEdition);
        if (!updateReportInput(input,report,layout)) return;
        if (key === 'CommentsPitch') page.find('[data-field=Comments]').trigger('printlayoutchange');
        if (fitrepGrade && previousForm !== ReportTextLayout.supports(report,fileEdition)) {
            // The flag and W-1 FITREP forms have different narrative blocks.
            // Replace their controls from the stored text; keep the active grade input in place.
            page.find('textarea.report-input-element').closest('.field-block').each(function() {
                const blockNumber = this.id.slice('block'.length);
                $(this).replaceWith(renderReportBlock(layout.blocks[blockNumber],report));
            });
        }
        let zeroSummary;
        if (!manual && (key === 'NOB' || key === 'PromotionRecom')) {
            zeroSummary = key === 'NOB' ? report.NOB : Number(report.PromotionRecom) === 0;
            if (zeroSummary) Object.assign(report, ReportScoring.promotionSummary(report, reports, true));
        }
        logPendingChange(EditScopeEnum.report,EditOpEnum.update,report,false,zeroSummary);
        if (key === 'Desig' && fileEdition === 'v33.2' && kind === 'FitRep') {
            page.find('#block39').replaceWith(renderReportBlock(layout.blocks[39],report));
        }
        // Printable narrative fields cannot change the report or group scores.
        if (!input.hasClass('printable-text')) updateScores();
    });
    parentSelect.on('change',() => {
        report.Parent='a '+parentSelect.val();
        logPendingChange(EditScopeEnum.report,EditOpEnum.update,report);
    });
    updateScores();
}

function appendRscaHelper(host, page, chief) {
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
    let score;
    const recalculate=()=>{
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
    panel.on('input', 'input',recalculate);
    useProjection.on('click',()=>apply(projection.val()));
    addLine.on('click',()=>apply(Number(verified.val()).toFixed(2)));
    return groupScore => {
        score = groupScore;
        recalculate();
    };
}
