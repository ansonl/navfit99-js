const currentFileUUID = parseFileReference(window.location.href);
var folders = []; //array
var reports = {}; //map
var fileEdition;
var summaryProfiles = [];
var fileDigest;
var saveRequest = null;

const pendingChanges = new Map();
var openedReportZeroSummary = false;
var savedDatabase;
// Unedited fields in imported drafts can exceed current print limits, just as in a freshly opened file.
const importedDrafts = new Map();

function enableFileActions() {
	enableMainUI();
	updateSaveButton();
}

function changeKey(scope, item) {
    if (scope === EditScopeEnum.report) return 'report:' + item.ReportID;
    if (scope === EditScopeEnum.folder) return 'folder:' + item.FolderID;
    return 'navfit';
}

function reportSummaryWasCleared(report) {
    if (!report.NOB && String(report.PromotionRecom) !== '0') return false;
    const key = changeKey(EditScopeEnum.report, report);
    return pendingChanges.get(key)?.zeroSummary ?? (editingReport && String(report.ReportID) === activeReportID && openedReportZeroSummary);
}

function activeAutoSummaryReport() {
    const report = editingReport && reports[activeReportID];
    return report && reportKind(report.ReportType) && ReportScoring.autoSummaryEnabled(currentFolder(), fileEdition) ? report : null;
}

// NAVFIT98A refreshes stored folder counts when a report is saved, including a reopened report.
function reportSummaryNeedsSaving() {
    const report = activeAutoSummaryReport();
    if (!fileDigest || !report) return false;
    const peers = folderReports(activeFolderID);
    const counts = ReportScoring.promotionSummary(report, peers, reportSummaryWasCleared(report));
    const fields = Object.keys(promotionCounts);
    return peers.some(peer => fields.some(key =>
        String(peer[key] ?? '') !== String(counts[key] ?? '')));
}

function updateSaveButton() {
	const saving = Boolean(saveRequest);
	const count = pendingChanges.size;
	const refreshSummary = !count && reportSummaryNeedsSaving();
	const hasChanges = count > 0 || refreshSummary;
	$('#save-counter').text(count ? '('+count+')' : '');
	if (hasChanges || saving) window.addEventListener('beforeunload', beforeFileUnload);
	else window.removeEventListener('beforeunload', beforeFileUnload);
	if (fileDigest) {
		const status = $('#save-status').text(saving ? 'Saving...' : count ? 'Unsaved changes' : refreshSummary ? 'Save to update folder totals' : 'All changes saved');
		if (saving || hasChanges) status.removeClass('text-success');
	}
	$('#share-menu,#send-link-btn').prop('disabled', !fileDigest);
	refreshPrintButtons();
	$('#merge-btn,#navfit-json-btn,#delete-btn').prop('disabled',!fileDigest || saving);
	const canSave = hasChanges && !saving && Boolean(fileDigest);
	$('#save-btn').prop('disabled', !canSave)
		.toggleClass('btn-primary', canSave)
		.toggleClass('btn-outline-primary', !canSave);
	$('#export-btn').prop('disabled', saving || !fileDigest || hasChanges)
		.attr('title', hasChanges ? 'Save before exporting the database' : 'Export Access database');
}

function logPendingChange(scope, type, updatedObj, refreshUI, zeroSummary) {
	const key = changeKey(scope, updatedObj);
	const change = {};
	if (scope === EditScopeEnum.report && (type === EditOpEnum.new || type === EditOpEnum.delete)) {
		importedDrafts.delete(String(updatedObj.ReportID));
	}
	if (scope === EditScopeEnum.report && type !== EditOpEnum.delete) {
		change.reportID = updatedObj.ReportID;
		change.zeroSummary = zeroSummary ?? reportSummaryWasCleared(updatedObj);
		if (editingReport && String(change.reportID) === activeReportID) openedReportZeroSummary = change.zeroSummary;
	}
	// Keep the last edit in order. A distinct change object also protects edits made during a save.
	pendingChanges.delete(key);
	pendingChanges.set(key, change);
	updateSaveButton();
	if (type === EditOpEnum.delete) return;
	if (refreshUI !== false) {
		reloadUIForFolderOrReport(updatedObj);
	} else if (scope === EditScopeEnum.report) {
		updateReportElement(updatedObj);
	}
}

const legacyFolderDefaults = {
    TAR: false, SummaryMP: "", Regular: false, Concurrent: false,
    Periodic: false, SeniorRaterDate: null, StatementNo: false, ShipStation: "",
    Name: null, RaterDate: null, OpsCdr: false, AutoSummary: true,
    BilletSubcat: "", StatementYes: false, Special: false, SummaryEP: "",
    NOB: false, RSDesig: "", DetInd: false, Duties: "",
    RSTitle: "", Rate: "", RSSSN: null, EO: null,
    PromotionRecom: null, UIC: "", RSInfo: "", RetentionNo: false,
    MIL: null, Active: false, Achievements: "", MIS: null,
    RecommendA: "", FromDate: null, RecommendB: "", Qualifications: "",
    Rater: "", ReportingSenior: "", Parent: 0, DateReported: null,
    SummaryProm: "", FolderID: null, FolderName: "new folder", SummarySP: "",
    SummaryProg: "", RSAddress: "", SeniorRater: "", ATADSW: false,
    PhysicalReadiness: "", DateCounseled: "", PromotionStatus: "", Inactive: false,
    UserComments: null, RSUIC: "", Comments: "", RSGrade: "",
    QUAL: null, CommentsPitch: "", SSN: null, Frocking: false,
    RetentionYes: false, PA: null, PrimaryDuty: "", TAC: null,
    ToDate: null, TEAM: null, PROF: null, Desig: "",
    Counseler: "", LEAD: null
};

const legacyReportDefaults = {
    TAR: false, SummaryMP: "1", Regular: false, Concurrent: false,
    ReportID: null, Periodic: false, SeniorRaterDate: null, StatementNo: false,
    ShipStation: "", Name: null, RaterDate: null, OpsCdr: false,
    BilletSubcat: "", StatementYes: false, Special: false, SummaryEP: "0",
    NOB: false, RSDesig: "", DetInd: false, Duties: "",
    RSTitle: "", Rate: null, RSSSN: null, EO: null,
    PromotionRecom: 0, UIC: "", RSInfo: "", RetentionNo: false,
    MIL: null, Active: false, Achievements: "", MIS: null,
    RecommendA: "", FromDate: null, RecommendB: "", Qualifications: null,
    Rater: null, ReportingSenior: "", Parent: null, DateReported: null,
    SummaryProm: "0", SummarySP: "0", SummaryProg: "0", RSAddress: "",
    SeniorRater: null, ATADSW: false, PhysicalReadiness: "", DateCounseled: "",
    PromotionStatus: "", Inactive: false, ReportType: "FitRep", Password: null,
    UserComments: null, RSUIC: "", Comments: "", RSGrade: "",
    QUAL: null, CommentsPitch: "10 POINT", SSN: null, Frocking: false,
    RetentionYes: false, PA: null, PrimaryDuty: "", TAC: null,
    ToDate: null, TEAM: null, PROF: null, Desig: "",
    Counseler: "", LEAD: null
};

function nextFolderID() {
    return folders.reduce((highest, folder) => Math.max(highest, Number(folder.FolderID) || 0), 0) + 1;
}

function createNewFolderMap(parentID) {
    const folder = fileEdition === 'v33.2' ? {AutoSummary:true} : {...legacyFolderDefaults};
    return Object.assign(folder, {FolderID:nextFolderID(), Parent:parentID, FolderName:'new folder'});
}

function createNewReportMap(parentID, reportType = 'FitRep') {
	const id = Object.values(reports).reduce((highest,row) => Math.max(highest,Number(row.ReportID)),0) + 1;
	const report = fileEdition === 'v33.2' ? {} : {...legacyReportDefaults};
	Object.assign(report, {Parent:'a '+parentID, ReportID:id, ReportType:reportType, PromotionRecom:0});
	for (const field of Object.keys(promotionCounts)) report[field] = null;
	reports[id] = report;
	logPendingChange(EditScopeEnum.report,EditOpEnum.new,report);
	return report;
}

function deleteFolderTree(folderID) {
	const ids = new Set([String(folderID)]);
	const children = foldersByParent();
	// Set iteration visits newly added descendants and skips IDs already seen.
	for (const id of ids) {
		for (const child of children.get(id) || []) ids.add(String(child.FolderID));
	}
	folders = folders.filter(folder => !ids.has(String(folder.FolderID)));
	for (const [id, report] of Object.entries(reports)) {
		if (ids.has(String(reportFolderID(report.Parent)))) delete reports[id];
	}
	logPendingChange(EditScopeEnum.folder, EditOpEnum.delete, {FolderID: folderID});
	processFolders();
}

// An imported draft may already exceed a printable field. Validate edits without
// preventing the user from saving changes to unrelated fields in that draft.
function validateChangedReportText(report, previous) {
    if (!ReportTextLayout.supports(report, fileEdition)) return;
    const sameForm = previous && previous.ReportType === report.ReportType &&
        ReportTextLayout.supports(previous, fileEdition);
    for (const key of Object.keys(report)) {
        const value = report[key];
        if (value == null || value === '') continue;
        const samePitch = key !== 'Comments' || previous?.CommentsPitch === report.CommentsPitch;
        if (sameForm && samePitch && value === previous[key]) continue;
        const field = ReportTextLayout.measure(report, key, value);
        if (field?.error) {
            throw new Error('Report ' + report.ReportID + ' (' + reportName(report) + ') — ' + field.error);
        }
    }
}

function setFileData(data, validateEdits = false) {
	if (!Array.isArray(data.folders) || !Array.isArray(data.reports) || !Array.isArray(data.summary)) {
		throw new Error('Folders, reports and summary profiles must be arrays.');
	}
	if (data.edition !== 'legacy' && data.edition !== 'v33.2') throw new Error('Unknown NAVFIT edition.');
	var indexed = Object.create(null);
	data.reports.forEach(function(report) {
		if (report.ReportID == null || indexed[report.ReportID]) throw new Error('Each report needs a unique ID.');
		if (validateEdits) validateChangedReportText(report, reports[report.ReportID]);
		indexed[report.ReportID] = report;
	});
	fileEdition = data.edition;
	folders = data.folders;
	reports = indexed;
	summaryProfiles = data.summary;
	collapsedFolders.clear();
	processFolders();
}

function showFileOpenError(message) {
	$('#save-status').text('Could not open database');
	showErrorAlertWithText(message);
}

function loadFoldersFromServer(identity) {
	if (fileEdition) {
		processFolders();
		return;
	}
	$('#content-loader-overlay').show();
	backendRequest(backendFileHandler, {
		type: 'POST',
		data: {fileUUID: currentFileUUID, type: 0}
	}).done(function(data) {
		try {
			if (data.Status !== 0 || !data.Digest) throw new Error(data.StatusData || 'Could not load the complete NAVFIT.');
			savedDatabase = structuredClone(data.NavFitDatabase);
			setFileData(data.NavFitDatabase);
			fileDigest = data.Digest;
			if (!identity) {
				$('#manage-editors-btn').removeClass('action-btn').prop({hidden: false, disabled: true});
			} else if (data.CanManageEditors === true) {
				setupEditorManagement(identity);
			}
			updateSaveButton();
		} catch (error) {
			showFileOpenError(error.message);
		}
	}).fail(function(xhr) {
		var errors = {
			400: invalidFileIDMessage,
			401: 'Sign in with CAC to open this NAVFIT.',
			403: 'Your CAC does not have access to this NAVFIT.',
			404: 'NAVFIT not found. Check the ID or access URL and try again.'
		};
		if (errors[xhr.status]) {
			returnHomeWithFileError(errors[xhr.status]);
			return;
		}
		showFileOpenError('Could not open the NAVFIT. Refresh this page to try again.');
	}).always(function() { $('#content-loader-overlay').hide(); });
}

function currentFileData() {
    return {edition: fileEdition, folders, reports: Object.values(reports), summary: summaryProfiles};
}

function separatePrintGroups(folderID) {
	const parentID = Number(folderID);
	const rows = Object.values(reports).filter(report => reportFolderID(report.Parent) === parentID);
	const plan = ReportScoring.printGroups(rows, folders, fileEdition);
	var moves = plan.moves.filter(function(move) {
		return String(move.sourceFolderID) === String(folderID);
	});
	if (!moves.length) return;
	const parent = folders.find(folder => String(folder.FolderID) === String(folderID));
	let nextID = nextFolderID();
	moves.forEach(function(move) {
		var folder = Object.assign({}, parent, {Parent: parent.FolderID, FolderID: nextID++, FolderName: move.name});
		folders.push(folder);
		move.reportIDs.forEach(function(id) { reports[id].Parent = 'a ' + folder.FolderID; });
	});
	logPendingChange(EditScopeEnum.navfit, EditOpEnum.update, {}, false);
	activeFolderID = String(folderID);
	processFolders();
	showSuccessAlertWithText('Reports moved into subfolders. Save your changes before printing.');
}

function executePendingChanges() {
	if (saveRequest || !fileDigest) return saveRequest;
	if (!pendingChanges.size && !reportSummaryNeedsSaving()) return;
	const sent = new Map(pendingChanges);
	const active = activeAutoSummaryReport();
	const savedReports = Array.from(sent.values()).filter(change => change.reportID != null && reports[change.reportID] &&
		String(change.reportID) !== String(active?.ReportID));
	if (active) savedReports.push({reportID: active.ReportID, zeroSummary: reportSummaryWasCleared(active)});
	const data = currentFileData();
	if (fileEdition === 'v33.2' && savedReports.length) {
		data.savedReportIDs = savedReports.map(change => change.reportID);
		data.zeroSummaryReportIDs = savedReports.filter(change => change.zeroSummary).map(change => change.reportID);
	}
	const previous = new Map(savedDatabase.reports.map(row => [String(row.ReportID), row]));
	try {
		for (const report of data.reports) validateChangedReportText(report, importedDrafts.get(String(report.ReportID)) || previous.get(String(report.ReportID)));
	} catch (error) {
		showErrorAlertWithText(error.message);
		return;
	}
	saveRequest = saveSnapshot(sent, data).finally(function() {
		saveRequest = null;
		updateSaveButton();
	});
	updateSaveButton();
	return saveRequest;
}

async function saveSnapshot(sent, data) {
	try {
		const body = new URLSearchParams({
			fileUUID: currentFileUUID, editScope: 0, editOp: 2, baseDigest: fileDigest, navfitNewData: JSON.stringify(data)
		}).toString();
		// Keep only the submitted values that the server can recalculate while the user is editing.
		const computedFields = [...Object.keys(promotionCounts), 'IsValidated'];
		const submitted = new Map();
		for (const report of data.reports) {
			const values = {};
			for (const field of computedFields) values[field] = report[field];
			submitted.set(String(report.ReportID), {report, values});
		}
		// URLSearchParams produces ASCII, so this length is also the keepalive payload size in bytes.
		const result = await fetch(backendBaseURL + backendEditHandler, {
			method: 'POST', headers: {...sessionHeaders(), 'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},
			body, keepalive: body.length <= 64 * 1024
		});
		if (result.status === 409) {
			showErrorAlertWithText('Another editor saved a newer version. Copy your pending edits before reopening this file.');
			return null;
		}
		if (!result.ok) throw new Error('Save failed');
		const response = await result.json();
		if (response?.Status !== 0 || !response.Digest || !Array.isArray(response.NavFitDatabase?.reports)) {
			showErrorAlertWithText(response?.StatusData || 'Could not save the NAVFIT.');
			return null;
		}
		fileDigest = response.Digest;
		savedDatabase = response.NavFitDatabase;
		importedDrafts.clear();
		for (const row of response.NavFitDatabase.reports) {
			const current = reports[row.ReportID];
			const previous = submitted.get(String(row.ReportID));
			// Deleting and recreating a report can reuse its Record ID during a save.
			if (!previous || current !== previous.report) continue;
			for (const field of computedFields) {
				if (Object.hasOwn(row, field) && current[field] === previous.values[field]) {
					current[field] = row[field];
				}
			}
		}
		for (const [key, change] of sent) {
			if (pendingChanges.get(key) === change) pendingChanges.delete(key);
		}
		$('#save-status').addClass('text-success');
		return response;
	} catch {
		showErrorAlertWithText('Save failed. Your pending edits are still here.');
		return null;
	}
}

async function saveBeforeLeaving() {
	if (saveRequest && !await saveRequest) return false;
	while (pendingChanges.size || reportSummaryNeedsSaving()) {
		const active = activeAutoSummaryReport();
		if (!await executePendingChanges()) return false;
		// A response may arrive after further edits, which need their own save with the new digest.
		if (!pendingChanges.size && active === activeAutoSummaryReport() && reportSummaryNeedsSaving()) {
			showErrorAlertWithText('Folder totals could not be saved. Review the active report before leaving.');
			return false;
		}
	}
	return true;
}

function beforeFileUnload(event) {
	event.preventDefault();
	event.returnValue = true;
	void saveBeforeLeaving();
}

function canReplaceFileView(action) {
	const invalid = document.querySelector('#detail-container input[aria-invalid="true"]');
	if (invalid) {
		invalid.focus();
		invalid.reportValidity();
		return false;
	}
	const json = document.getElementById('textarea-data');
	if ($('#textarea-alert').is(':visible') && json.value !== json.defaultValue) {
		showErrorAlertWithText('Apply your JSON changes or close the JSON editor before ' + action + '.');
		json.focus();
		return false;
	}
	return true;
}

async function addMergeFile(batch, file) {
    try {
        const data = new FormData();
        data.append('file', file);
        const decoded = await backendRequest('/decode', {
            type: 'POST', data, processData: false, contentType: false, timeout: 60000
        });
        if (decoded?.Status !== 0) throw new Error(decoded?.StatusData || 'Could not read this NAVFIT database.');
        batch.add(decoded.NavFitDatabase);
    } catch (error) {
        const messages = {
            400: 'Choose a supported NAVFIT .accdb database.',
            401: 'Your session expired. Sign in again to merge a NAVFIT.',
            413: 'The uploaded NAVFIT exceeds the server upload limit.'
        };
        const reason = messages[error.status] || error.message || error.responseJSON?.StatusData || 'Could not read this NAVFIT database.';
        throw new Error('Could not merge "' + file.name + '". ' + reason + ' No files were added.');
    }
}

async function mergeNavfits(files) {
    const workspace = document.querySelector('.file-workspace');
    if (!files.length || !fileDigest || workspace.inert || !canReplaceFileView('merging')) return;
    workspace.inert = true;
    try {
        if (saveRequest && !await saveRequest) return;
        errorCloseButtonClicked();
        successCloseButtonClicked();
        const destination = currentFileData();
        const batch = new NavFitMerge.MergeBatch(destination);
        const status = $('#save-status').removeClass('text-success');
        for (const [index, file] of files.entries()) {
            status.text('Reading .accdb ' + (index + 1) + ' of ' + files.length + '...');
            await addMergeFile(batch, file);
        }

        // Leaving the page can start an autosave while /decode is pending.
        if (saveRequest && !await saveRequest) return;
        const merged = batch.database;
        if (merged.reports.length === destination.reports.length && merged.folders.length === destination.folders.length) {
            showSuccessAlertWithText('No new folders or reports to add.');
            return;
        }
        const wasEditing = editingReport;
        setFileData(merged);
        for (const report of merged.reports.slice(destination.reports.length)) {
            importedDrafts.set(String(report.ReportID), structuredClone(report));
        }
        if (wasEditing) editSelectedReport();
        textAreaCloseButtonClicked();
        logPendingChange(EditScopeEnum.navfit, EditOpEnum.update, {}, false);
        const source = files.length > 1 ? ' from ' + files.length + ' files' : '';
        showSuccessAlertWithText('Merged folders and reports' + source + '. Save your changes to keep them.');
    } catch (error) {
        showErrorAlertWithText(error.message);
    } finally {
        workspace.inert = false;
        updateSaveButton();
    }
}

async function exportNavfit() {
	$('#export-btn').prop('disabled', true);
	try {
		var file = await downloadNavfit(currentFileUUID);
		var objectURL = URL.createObjectURL(file);
		var link = document.createElement('a');
		link.href = objectURL;
		link.download = 'NAVFIT.accdb';
		document.body.appendChild(link);
		link.click();
		link.remove();
		setTimeout(function() { URL.revokeObjectURL(objectURL); }, 1000);
	} catch (error) {
		showErrorAlertWithText(error.message);
	} finally {
		updateSaveButton();
	}
}

function executeDeleteNavFit() {
    disableMainUI();
    backendRequest(backendEditHandler, {
        type: 'POST',
        data: {fileUUID:currentFileUUID,editScope:EditScopeEnum.navfit-1,editOp:EditOpEnum.delete},
        cache: false,
        success: function(response) {
            if (response.Status === 0) {
                window.removeEventListener('beforeunload', beforeFileUnload);
                document.location.replace(sessionStorage.getItem(sessionTokenKey) ? frontendUserNavfitListHandler : '/');
                return;
            }
            enableFileActions();
            showErrorAlertWithText(response.StatusData || 'Could not delete the NAVFIT.');
        },
        error: function() {
            enableFileActions();
            showErrorAlertWithText('Could not delete the NAVFIT.');
        }
    });
}

function showCurrentLocalNavFitJSON() {
	if (!fileEdition) return;
	showTextAreaAlertWithTextWithData('NAVFIT JSON', JSON.stringify(currentFileData(), null, 2));
	$('#textarea-save-btn').prop('disabled', false).off('click').on('click', function() {
		try {
			var data = JSON.parse($('#textarea-data').val());
			if (data.edition !== fileEdition) throw new Error('The file edition cannot be changed.');
			setFileData(data, true);
			logPendingChange(EditScopeEnum.navfit, EditOpEnum.update, {}, false);
			textAreaCloseButtonClicked();
		} catch (error) {
			showErrorAlertWithText(error.message);
		}
	});
}

$(document).ready(function() {
	if (!currentFileUUID) {
		returnHomeWithFileError(invalidFileIDMessage);
		return;
	}
	loadSession(setupFilePage, function() {
		$('#save-status').text('Could not open database');
		showSessionError();
	});
});

function confirmGuestHome() {
	const dialog = document.getElementById('leave-file-dialog');
	const input = document.getElementById('leave-file-url');
	input.value = editorURL(currentFileUUID);
	document.getElementById('leave-file-copy-status').textContent = '';
	dialog.returnValue = '';
	return new Promise(resolve => {
		dialog.addEventListener('close', () => resolve(dialog.returnValue === 'home'), {once: true});
		dialog.showModal();
		input.select();
	});
}

function setupFilePage(identity) {
	setupWorkspace();
	let leaving = false;
	async function leaveFile(action) {
		if (leaving) return;
		leaving = true;
		try {
			if (!await saveBeforeLeaving()) return;
			if (!canReplaceFileView('leaving')) return;
			if (!identity && !await confirmGuestHome()) return;
			action();
		} finally {
			leaving = false;
		}
	}
	$('#file-brand').on('click', function(event) {
		if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		leaveFile(() => document.location.replace(this.href));
	});

	loadFoldersFromServer(identity);
	setupUserNavfitListButton(identity, () => leaveFile(() => document.location.replace(frontendUserNavfitListHandler)));
	setupLogoutButton(identity, () => leaveFile(signOut));

	function signOut() {
		// Once the save is confirmed, prevent further edits while the session is being revoked.
		const workspace = document.querySelector('.file-workspace');
		workspace.inert = true;
		logout(() => document.location.replace('/')).always(() => { workspace.inert = false; });
	}

	const mergeButton = $('#merge-btn');
	setupActionPopover(mergeButton, 'Add reports and merge folders from one or more .accdb files to this NAVFIT database.');
	mergeButton.on('click', function() {
		mergeButton.popover('hide');
		$('#merge-file-input').trigger('click');
	});
	$('#merge-file-input').on('change', function() {
		const files = Array.from(this.files);
		this.value = '';
		void mergeNavfits(files);
	});
	$('#navfit-json-btn').on('click', showCurrentLocalNavFitJSON);
	$('#export-btn').on('click', exportNavfit);
	$('#send-link-btn').on('click', function() {
		showWarnAlertWithTextWithLink('NAVFIT access link', editorURL(currentFileUUID));
	});
	$('#delete-btn').on('click', function() {
		if (window.confirm('Delete this NAVFIT database and all its reports?')) executeDeleteNavFit();
	});
	$('#save-btn').on('click', executePendingChanges);
	updateSaveButton();
	setupDisclaimer(false, enableFileActions);
}
