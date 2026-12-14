// Folder and report IDs always refer to records in the open Access database.
let activeFolderID = null;
let activeReportID = null;
let editingReport = false;
let printing = false;
const collapsedFolders = new Set();
let reportSort = 'name';
let sortDirection = 1;

function currentFolder() {
    return folders.find(folder => String(folder.FolderID) === activeFolderID);
}

function folderReports(folderID) {
    return Object.values(reports).filter(report => String(reportFolderID(report.Parent)) === String(folderID));
}

function reportName(report) {
    return report.FullName || report.Name || [report.LastName,report.FirstName,report.MI].filter(Boolean).join(' ') ||
        'Unnamed ' + (ReportScoring.reportTypeLabel(report.ReportType) || 'report');
}

function sortValue(report) {
    if (reportSort==='rate') return report.Rate || '';
    if (reportSort==='ssn') return String(report.SSN ?? '').replace(/-/g,'');
    if (reportSort==='type') return ReportScoring.reportTypeLabel(report.ReportType);
    if (reportSort==='ending') return ReportScoring.endDate(report.ToDate) || String(report.ToDate || '');
    return reportName(report);
}

function foldersByParent() {
    const children = new Map();
    for (const folder of folders) {
        const parent = String(folder.Parent);
        if (!children.has(parent)) children.set(parent, []);
        children.get(parent).push(folder);
    }
    return children;
}

function processFolders() {
    const folderIDs = new Set(folders.map(folder => String(folder.FolderID)));
    const children = foldersByParent();
    const seen = new Set();
    function branch(list, folder) {
        const id = String(folder.FolderID);
        if (seen.has(id)) return;
        seen.add(id);
        const item = $('<li>').appendTo(list);
        const line = $('<div>').addClass('folder-entry').appendTo(item);
        const nested = (children.get(id) || []).filter(child => !seen.has(String(child.FolderID)));
        if (nested.length) {
            const expanded = !collapsedFolders.has(id);
            const toggle = $('<button type="button">').addClass('btn btn-sm folder-toggle').attr({
                'aria-controls':'folder-children-'+id,'aria-expanded':String(expanded),
                'aria-label':'Subfolders of '+(folder.FolderName || 'unnamed folder')
            }).text(expanded ? '▾' : '▸').appendTo(line);
            const group = $('<ul>').addClass('folder-list').attr('id','folder-children-'+id)
                .prop('hidden',!expanded).appendTo(item);
            toggle.on('click', () => {
                const open = group.prop('hidden');
                group.prop('hidden',!open);
                if (open) collapsedFolders.delete(id); else collapsedFolders.add(id);
                toggle.attr('aria-expanded',String(open)).text(open ? '▾' : '▸');
            });
            nested.forEach(child => branch(group,child));
        } else line.append($('<span>').addClass('folder-toggle-spacer'));
        $('<button type="button">').addClass('btn btn-sm folder-title')
            .attr({id:'folderTitle'+id,'aria-current':String(id===activeFolderID)})
            .text(folder.FolderName || '(Unnamed folder)').appendTo(line)
            .on('click',() => selectFolder(id));
    }
    const list = $('<ul>').addClass('folder-list');
    folders.filter(f => !folderIDs.has(String(f.Parent)) || String(f.Parent)===String(f.FolderID))
        .forEach(f => branch(list,f));
    folders.forEach(f => branch(list,f));
    $('#folders-container').empty().append(list);
    if (!folderIDs.has(activeFolderID)) {
        const first = folders.find(f => String(f.Parent)==='0') || folders[0];
        activeFolderID = first ? String(first.FolderID) : null;
    }
    selectFolder(activeFolderID,activeReportID);
}

function renderFolderHeading() {
    const folder = currentFolder();
    const name = folder ? folder.FolderName || '(Unnamed folder)' : 'N/A';
    const heading = $('#folder-heading').empty();
    const label = editingReport
        ? $('<button type="button" id="back-to-reports" class="btn btn-link p-0 border-0 text-left">')
            .attr('aria-label','Back to reports in '+name).appendTo(heading)
        : heading;
    const icon = editingReport ? 'arrow-left' : 'folder2';
    label.append('<svg class="action-icon mr-1" width="1em" height="1em" aria-hidden="true" focusable="false">' +
        '<use href="assets/img/bootstrap-icons.svg#'+icon+'"></use></svg>', document.createTextNode(name));
}

function selectFolder(folderID, preferredReportID) {
    document.getElementById('folderTitle'+activeFolderID)?.setAttribute('aria-current','false');
    activeFolderID = folderID == null ? null : String(folderID);
    editingReport = false;
    openedReportZeroSummary = false;
    const button = document.getElementById('folderTitle'+activeFolderID);
    if (button) $(button).attr('aria-current','true');
    const folder = currentFolder();
    renderFolderHeading();
    $('#create-folder-btn').prop('disabled',!fileEdition);
    $('#edit-folder-btn,#create-report-btn').prop('disabled',!folder);
    $('#editing-name').prop('hidden',true);
    $('#detail-container').empty();
    $('#report-list,#create-report-dropdown').prop('hidden',false);
    const rows = folder ? folderReports(activeFolderID) : [];
    rows.sort((a,b) => {
        const byID = Number(a.ReportID) - Number(b.ReportID);
        if (reportSort === 'id') return sortDirection * byID;
        return sortDirection * sortValue(a).localeCompare(sortValue(b)) || byID;
    });
    const elements = rows.map(report => {
        const row = $('<tr>').attr({id:'report'+report.ReportID, 'data-report-id':report.ReportID});
        const name = $('<button type="button">').addClass('btn btn-link report-title')
            .attr('aria-pressed','false').text(reportName(report));
        row.append($('<td>').text(report.Rate || '—'), $('<td>').append(name));
        const toDate = String(report.ToDate || '').split(/[ T]/)[0];
        for (const value of [report.SSN, ReportScoring.reportTypeLabel(report.ReportType), toDate, report.ReportID]) {
            row.append($('<td>').text(String(value ?? '') || '—'));
        }
        return row[0];
    });
    $('#reports-container').empty().append(elements);
    $('#report-count').text('('+rows.length+')');
    $('#no-reports').text(folder ? 'No reports in this folder.' : 'No folder selected. Create a folder to store reports.')
        .prop('hidden',!!rows.length || !fileEdition);
    const preferred = rows.find(row => String(row.ReportID)===String(preferredReportID));
    selectReport(preferred ? preferred.ReportID : rows[0]?.ReportID);
}

function selectReport(id) {
    $('#report-guidance').prop('hidden',true);
    $(document.getElementById('report'+activeReportID)).removeClass('report-selected').find('.report-title').attr('aria-pressed','false');
    activeReportID = id == null ? null : String(id);
    const row = document.getElementById('report'+activeReportID);
    if (row) $(row).addClass('report-selected').find('.report-title').attr('aria-pressed','true');
    const report=reports[activeReportID];
    $('#selected-details,#report-actions').prop('hidden',!report);
    if (report) {
        $('#selected-senior').text(report.ReportingSenior || report.RSLastName || '—');
        const rec=['NOB','Significant Problems','Progressing','Promotable','Must Promote','Early Promote'];
        $('#selected-recommendation').text(rec[report.PromotionRecom] || '—');
    }
    updateSaveButton();
}

function refreshPrintButtons() {
    const report = reports[activeReportID];
    const current = fileEdition==='v33.2';
    const busy = Boolean(saveRequest) || printing || !fileDigest;
    const renderer = typeof NavfitPDF !== 'undefined';
    const supported = report && current && renderer && NavfitPDF.supports(report,fileEdition);
    // A nonempty folder always has a selected report, including when the report list is hidden.
    const hasRows = !!report;
    $('#print-folder-btn,#print-summary-btn').prop('hidden',editingReport);
    $('#print-report-btn').parent().toggleClass('btn-group',!editingReport);
    $('#print-report-btn').prop('disabled',busy || !supported)
        .attr('title',report && !supported ? 'Download the .accdb file to print this report in NAVFIT98A.' : 'Print Report');
    $('#print-folder-btn').prop('disabled',busy || !current || !hasRows || !renderer);
    $('#print-summary-btn').prop('disabled',busy || !current || !hasRows || typeof ReportSummaryPDF==='undefined');
}

function chooseSummaryProfile(profiles) {
    if (!profiles.length) return Promise.resolve({});
    const dialog = document.getElementById('summary-profile-dialog');
    const select = $('#summary-profile').empty().append($('<option>').val('').text('No profile'));
    profiles.forEach((profile,index) => select.append($('<option>').val(index).text(profile.ProfileName || 'Unnamed profile '+(index+1))));
    dialog.returnValue='';
    return new Promise(resolve => {
        dialog.addEventListener('close',() => {
            if (dialog.returnValue!=='print') {resolve(null);return;}
            resolve(select.val()==='' ? {} : profiles[Number(select.val())]);
        },{once:true});
        dialog.showModal();
    });
}

function editSelectedReport() {
    if (!reports[activeReportID]) return;
    editingReport = true;
    openedReportZeroSummary = reportSummaryWasCleared(reports[activeReportID]);
    $('#report-list,#create-report-dropdown').prop('hidden',true);
    renderFolderHeading();
    $('#editing-name').prop('hidden',false);
    $('#editing-name').text(reportName(reports[activeReportID]));
    showReportDetail(activeReportID);
    updateSaveButton();
    $('#editing-name').trigger('focus');
}

function updateReportElement(report) {
    const name = reportName(report);
    const row = document.getElementById('report'+report.ReportID);
    if (row) $(row).find('.report-title').text(name);
    if (editingReport && String(report.ReportID)===activeReportID) $('#editing-name').text(name);
}

function reloadUIForFolderOrReport(object) {
    if (object.ReportID != null && reports[object.ReportID]) {
        selectFolder(reportFolderID(object.Parent),object.ReportID);
        editSelectedReport();
    } else {
        if (object.FolderID!=null) activeFolderID=String(object.FolderID);
        processFolders();
    }
}

function folderDialog(creating) {
    const folder = currentFolder();
    if (!creating && !folder) return;
    const dialog = document.getElementById('folder-dialog');
    $('#folder-dialog-heading,#apply-folder').text(creating ? 'Create Folder' : 'Edit Folder');
    if (!creating) $('#apply-folder').text('Apply changes');
    $('#folder-parent').prop('hidden',!creating || !folder).text('Parent folder · '+(folder?.FolderName || ''));
    $('#folder-name').val(creating ? '' : folder.FolderName);
    $('#auto-summary-field').prop('hidden',fileEdition!=='v33.2');
    $('#folder-auto-summary').prop('checked',creating || ReportScoring.autoSummaryEnabled(folder, fileEdition));
    $('#delete-folder-btn').prop('hidden',creating);
    $('#folder-form').off('submit').on('submit',event => {
        event.preventDefault();
        const name = $('#folder-name').val();
        if (!name.trim()) {$('#folder-name')[0].setCustomValidity('Enter a folder name.');$('#folder-name')[0].reportValidity();return;}
        const target = creating ? createNewFolderMap(folder?.FolderID ?? 0) : folder;
        target.FolderName=name;
        if (fileEdition==='v33.2') target.AutoSummary=$('#folder-auto-summary').prop('checked');
        if (creating) {
            folders.push(target);
            if (folder) collapsedFolders.delete(String(folder.FolderID));
        }
        dialog.close();
        logPendingChange(EditScopeEnum.folder,creating?EditOpEnum.new:EditOpEnum.update,target);
        document.getElementById('folderTitle'+target.FolderID)?.focus();
    });
    $('#folder-name')[0].setCustomValidity('');
    dialog.showModal();
    $('#folder-name').trigger('focus');
}

function showSelectedReportJSON() {
    const original = reports[activeReportID];
    if (!original) return;
    showTextAreaAlertWithTextWithData('Report JSON · '+reportName(original),JSON.stringify(original,null,2));
    $('#textarea-save-btn').prop('disabled',false).off('click').on('click',() => {
        try {
            const updated = JSON.parse($('#textarea-data').val());
            if (String(updated.ReportID)!==String(original.ReportID)) throw new Error('The report ID cannot be changed.');
            const parent = folders.find(f=>String(f.FolderID)===String(reportFolderID(updated.Parent)));
            if (!parent) throw new Error('Select an existing parent folder.');
            validateChangedReportText(updated,original);
            let zeroSummary;
            if (ReportScoring.autoSummaryEnabled(parent,fileEdition)) {
                const changedRec = String(original.PromotionRecom) !== String(updated.PromotionRecom);
                const changedNob = !!original.NOB !== !!updated.NOB;
                if (changedRec || changedNob) {
                    zeroSummary = (changedRec && String(updated.PromotionRecom) === '0') || (changedNob && !!updated.NOB);
                    if (zeroSummary) Object.assign(updated,ReportScoring.promotionSummary(updated,reports,true));
                }
            }
            reports[updated.ReportID]=updated;
            textAreaCloseButtonClicked();
            logPendingChange(EditScopeEnum.report,EditOpEnum.update,updated,true,zeroSummary);
        } catch (error) {showErrorAlertWithText(error.message);}
    });
}

async function printSelection(scope) {
    if (printing || saveRequest || !fileDigest) return;
    const folderID=activeFolderID, reportID=activeReportID, wasEditing=editingReport;
    const heading={report:'Print Report',folder:'Print Folder',summary:'Print Summary'}[scope];
    $('#report-guidance').prop('hidden',true);
    const needsSave = pendingChanges.size > 0 || reportSummaryNeedsSaving();
    if (needsSave && !window.confirm('Save your changes and preview the PDF?')) return;
    printing=true;
    refreshPrintButtons();
    try {
        if (needsSave) {
            const response=await executePendingChanges();
            if (!response || response.Status!==0 || !response.Digest) return;
            if (pendingChanges.size) throw new Error('The database changed while it was saving. Save the new changes and print again.');
        }
        const snapshot=savedDatabase;
        if (!snapshot) throw new Error('Reopen this database before printing.');
        let bytes, caption;
        if (scope==='report') {
            const report=snapshot.reports.find(row=>String(row.ReportID)===reportID);
            if (!report) throw new Error('Select a saved report to print.');
            bytes=await NavfitPDF.createReport(snapshot,reportID);
            caption=ReportScoring.reportTypeLabel(report.ReportType)+' · '+reportName(report);
        } else {
            const folder=snapshot.folders.find(row=>String(row.FolderID)===folderID);
            if (!folder) throw new Error('Select a saved folder to print.');
            if (scope==='summary') {
                const profile=await chooseSummaryProfile(snapshot.summary);
                if (profile===null) return;
                bytes=await ReportSummaryPDF.generate(snapshot,folderID,profile);
            } else {
                bytes=await NavfitPDF.createFolder(snapshot,folderID);
            }
            caption=folder.FolderName || 'Folder';
        }
        const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
        const dialog=document.getElementById('pdf-dialog');
        $('#pdf-heading').text(heading); $('#pdf-caption').text(caption);
        $('#download-pdf').attr({href:url,download:(scope==='report'?'NAVFIT-report':scope==='folder'?'NAVFIT-folder':'NAVFIT-summary')+'.pdf'});
        $('#pdf-preview').attr('src',url);
        dialog.addEventListener('close',()=>{
            $('#download-pdf').removeAttr('href');$('#pdf-preview').attr('src','about:blank');URL.revokeObjectURL(url);
        },{once:true});
        dialog.showModal();
    } catch (error) {
        if (error instanceof NavfitPDF.PrintDataError) {
            if (activeFolderID !== folderID || editingReport !== wasEditing || (scope==='report' && activeReportID !== reportID)) return;
            if (editingReport) selectFolder(folderID,reportID);
            $('#print-guidance-heading').text(heading);
            $('#print-guidance-message').text(error.message);
            $('#organize-reports-btn').prop('hidden',!error.canOrganize);
            $('#report-guidance').prop('hidden',false).trigger('focus');
        } else if (error instanceof Error) {
            showErrorAlertWithText(error.message);
        }
    } finally {printing=false;refreshPrintButtons();}
}

function setupWorkspace() {
    $('#reports-container').on('click dblclick keydown', 'tr', function(event) {
        if (event.type === 'keydown') {
            if (event.key !== 'Enter' || !event.target.closest('.report-title')) return;
            event.preventDefault();
        }
        selectReport(this.dataset.reportId);
        if (event.type !== 'click') editSelectedReport();
    });
    $('th [data-sort]').on('click',function() {
        const column=this.dataset.sort;
        sortDirection=column===reportSort ? -sortDirection : 1;
        reportSort=column;
        $('#report-table th').removeAttr('aria-sort');
        $(this).closest('th').attr('aria-sort',sortDirection===1 ? 'ascending' : 'descending');
        selectFolder(activeFolderID,activeReportID);
    });
    $('#create-folder-btn').on('click',()=>folderDialog(true));
    $('#edit-folder-btn').on('click',()=>folderDialog(false));
    $('#cancel-folder').on('click',()=>document.getElementById('folder-dialog').close());
    $('#folder-name').on('input',function(){this.setCustomValidity('');});
    $('#delete-folder-btn').on('click',()=>{
        if (window.confirm('Delete this folder, its subfolders and their reports?')) {
            document.getElementById('folder-dialog').close();
            deleteFolderTree(activeFolderID);
        }
    });
    $('[data-report-type]').on('click',function(){if(currentFolder()) createNewReportMap(currentFolder().FolderID,this.dataset.reportType);});
    $('#edit-report-btn').on('click',editSelectedReport);
    $('#folder-heading').on('click','#back-to-reports',()=>{selectFolder(activeFolderID,activeReportID);$('#reports-container .report-selected button').trigger('focus');});
    $('#report-json-btn').on('click',showSelectedReportJSON);
    $('#delete-report-btn').on('click',()=>{
        const report=reports[activeReportID];
        if (!report || !window.confirm(`Delete report “${reportName(report)}” (Record ID ${report.ReportID})?`)) return;
        delete reports[activeReportID];
        logPendingChange(EditScopeEnum.report,EditOpEnum.delete,report);
        selectFolder(activeFolderID);
    });
    $('#organize-reports-btn').on('click',()=>separatePrintGroups(activeFolderID));
    $('#print-report-btn').on('click',()=>printSelection('report'));
    $('#print-folder-btn').on('click',()=>printSelection('folder'));
    $('#print-summary-btn').on('click',()=>printSelection('summary'));
    $('#close-pdf').on('click',()=>document.getElementById('pdf-dialog').close());
}
