var folders = []; //array
var reports = {}; //map
var fileEdition;
var summaryProfiles = [];
var fileDigest;
var saving = false;

var pendingChanges = {};
var initialFolderReportsLoaded = false;

function disableMainUI() {
	$('.action-btn').prop('disabled', true);
}

function enableMainUI() {
	$('.action-btn').prop('disabled', false);
}

function createChangeID(scope, type, updatedObj) {
	var objectKeyword;

	switch (scope) {
		case EditScopeEnum.navfit:
			objectKeyword = 'navfit';
			break;
		case EditScopeEnum.folder:
			objectKeyword = 'folder' + updatedObj[folderIDKey];
			break;
		case EditScopeEnum.report:
			objectKeyword = 'report' + updatedObj[reportIDKey];
			break;
		default:
			console.log('Unknown scope' + scope);
	}

	//return 'scope' + scope + 'type' + type + 'object' + objectKeyword;
	//Type does not matter because operations of different types should overwrite each other. Latest operation for an ID takes precedence
	return 'scope' + scope + 'object' + objectKeyword;
}

function getMaskedReportSSN(reportMap) {
	if (reportMap[reportSSNKey])
		return 'XXX-XX-' + reportMap[reportSSNKey].substr(reportMap[reportSSNKey].length - 4);

	return "No SSN";
}

function getReportTitleText(reportMap) {
	const name = reportMap.FullName || reportMap.Name || [reportMap.LastName, reportMap.FirstName].filter(Boolean).join(', ');
	return [reportMap.Rate, name || ((reportMap.ReportType || 'Unspecified report') + ' ' + reportMap.ReportID)].filter(Boolean).join(' ');
}

function updateReportElement(reportMap) {
	var reportElement = $('#report' + reportMap[reportIDKey]);

	if (reportElement.length == 0)
		return;

	reportElement.find('.report-title').text(getReportTitleText(reportMap));
	reportElement.find('.report-comment').text(getMaskedReportSSN(reportMap));
}

function reloadUIForFolderOrReport(object) {
	if (object[folderIDKey] != null) {
		processFolders(folders);
		selectFolderTitle(object[folderIDKey]);
		loadReportsForFolderFromServer(object[folderIDKey]);
	} else if (object[reportIDKey] != null && reports[object[reportIDKey]]) {
		var parent = reportFolderID(object[reportParentIDKey]);
		selectFolderTitle(parent);
		loadReportsForFolderFromServer(parent);
		showReportDetail(object[reportIDKey]);
	} else {
		processFolders(folders);
	}
}

function updateSaveButton() {
	var count = Object.keys(pendingChanges).length;
	$('#save-counter').text(count).toggle(count > 0);
	$('#save-btn').prop('disabled', saving || !fileDigest || count === 0);
	$('#export-btn').prop('disabled', saving || !fileDigest || count > 0)
		.attr('title', count ? 'Save pending edits before exporting' : 'Export Access database');
}

function logPendingChange(scope, type, updatedObj, refreshUI) {
	var key = createChangeID(scope, type, updatedObj);
	// A new object marks edits made while an earlier save is in flight.
	pendingChanges[key] = {};
	updateSaveButton();
	if (type === EditOpEnum.delete) return;
	if (refreshUI !== false) {
		reloadUIForFolderOrReport(updatedObj);
	} else if (scope === EditScopeEnum.report) {
		updateReportElement(updatedObj);
	}
}

function createNewFolderMap(parentID) {
	//find the highest folderID existing
	var highestFolderID = 0;
	for (var i = 0; i < folders.length; i++) {
		if (folders[i][folderIDKey] > highestFolderID)
			highestFolderID = Number(folders[i][folderIDKey]);
	}

	var newFolderMap = fileEdition === 'v33.2' ? {AutoSummary:true} : JSON.parse(blankFolderString);
	newFolderMap[folderParentKey] = parentID;
	newFolderMap[folderIDKey] = highestFolderID + 1;
	newFolderMap[folderNameKey] = "new folder";

	return newFolderMap;	
}



function createNewReportMap(parentID, reportType = 'FitRep') {
	const id = Object.values(reports).reduce((highest,row) => Math.max(highest,Number(row.ReportID)),0) + 1;
	const report = fileEdition === 'v33.2' ? {} : JSON.parse(blankReportString);
	Object.assign(report, {Parent:'a '+parentID, ReportID:id, ReportType:reportType, PromotionRecom:0});
	for (const field of Object.keys(promotionCounts)) report[field] = null;
	reports[id] = report;
	logPendingChange(EditScopeEnum.report,EditOpEnum.new,report);
	return report;
}

function deleteFolderTree(folderID) {
	var ids = new Set([String(folderID)]);
	var children = [folderID];
	while (children.length) {
		var parent = children.pop();
		folders.forEach(function(folder) {
			var id = String(folder.FolderID);
			if (String(folder.Parent) === String(parent) && !ids.has(id)) {
				ids.add(id);
				children.push(folder.FolderID);
			}
		});
	}
	folders = folders.filter(function(folder) { return !ids.has(String(folder.FolderID)); });
	Object.keys(reports).forEach(function(id) {
		if (ids.has(String(reportFolderID(reports[id].Parent)))) delete reports[id];
	});
	logPendingChange(EditScopeEnum.folder, EditOpEnum.delete, {FolderID: folderID});
	initialFolderReportsLoaded = false;
	$('#detail-container, #reports-container').empty();
	processFolders(folders);
}

function createFolderElement(folderMap) {
	//Folder main div container
		var singleFolderElement = jQuery('<div/>', {
			class: 'folder-row',
			id: 'folder' + folderMap[folderIDKey],
		});

		var folderTopBar = jQuery('<div/>', {
			class: 'folder-top-bar',
			id: 'folderTopBar' + folderMap[folderIDKey],
		});

		//Folder collapse button
		var collapseButton = jQuery('<button/>', {
			class: 'btn btn-info folder-collapse-button',
			'data-toggle': 'collapse',
			'data-target': '#folder' + folderMap[folderIDKey] + 'interior',
			'aria-expanded': 'true',
			'aria-controls': '#folder' + folderMap[folderIDKey] + 'interior',
			text: String.fromCharCode(9660),
			click: function(e) {
				if ($(this).html() == String.fromCharCode(9660))
					$(this).html(String.fromCharCode(9654));
				else if ($(this).html() == String.fromCharCode(9654))
					$(this).html(String.fromCharCode(9660));	
			}
		});

		//Folder title span
		var title = jQuery('<span/>', {
			class: 'folder-title',
			id: 'folderTitle' + folderMap[folderIDKey],
			text: folderMap[folderNameKey],
		});

		if (title.text().length == 0)
			title.text('[blank]');

		//Folder comment span
		var comment = jQuery('<span/>', {
			class: 'folder-comment',
			text: ' - ' 
		});

		//Folder actions container
		var floatRightElement = jQuery('<span/>', {
			class: 'folder-float-right-element'
		});

		var actionsDropdownGroup = jQuery('<div/>', {
			class: 'btn-group folder-actions-group',
		});

		var actionsDropdownBtn = jQuery('<button/>', {
			class: 'btn btn-default dropdown-toggle hierarchy-actions-button',
			'data-toggle': 'dropdown',
			'aria-haspopup': 'true',
			'aria-expanded': 'false',
		});
		actionsDropdownBtn.html('<span class="glyphicon glyphicon-option-horizontal" aria-hidden="false">&nbsp;<span class="caret"></span>');

		var actionList = jQuery('<ul/>', {
			class: 'dropdown-menu file-drop-menu'
		});

		//Add folder icon
		var elementAdd = jQuery('<li/>', {
			class: 'btn-primary'
		});
		elementAdd.html('<span class="glyphicon glyphicon-plus" aria-hidden="false"></span><span class="glyphicon glyphicon-folder-close" aria-hidden="false"></span> SubFolder');

		const reportActions = [['FitRep','FITREP'], ['Eval','EVAL'], ['Chief','CHIEFEVAL']].map(([type,label]) => {
			const button = $('<button type="button">').addClass('btn btn-link').text('New '+label);
			button.on('click',function(event) {
				event.stopPropagation();
				actionsDropdownGroup.removeClass('open');
				createNewReportMap(folderMap[folderIDKey],type);
			});
			return $('<li>').append(button);
		});

		//Delete folder icon
		var elementDelete = jQuery('<li/>', {
			class: 'btn-danger'
		});
		elementDelete.html('<span class="glyphicon glyphicon-trash" aria-hidden="false"></span> Delete');

		var elementHandle = jQuery('<span/>', {
			class: 'elementHandle' + 'folder' + folderMap[folderIDKey] + 'handle'
		});
		elementHandle.html('<span class="glyphicon glyphicon-menu-hamburger" aria-hidden="true"></span>')

		//Folder interior
		var interior = jQuery('<div/>', {
			class: 'collapse in folder-interior',
			id: 'folder' + folderMap[folderIDKey] + 'interior'
		});

		//create folder title click element
  	(function(folderID, element){
      element.click(function(e) {
      	e.stopPropagation();

      selectFolderTitle(folderID);
      	loadReportsForFolderFromServer(folderID, null);
  		});
    })(folderMap[folderIDKey], title);
    

    //create add sub folder element handler
  	(function(parentID, element){
      element.click(function(e) {
      	e.stopPropagation();

      	//create new folder struct and add
      	var newFolderMap = createNewFolderMap(parentID);

      	folders.push(newFolderMap);

      	$('#folder' + folderMap[folderIDKey] + 'interior').append(createFolderElement(newFolderMap))

      	logPendingChange(EditScopeEnum.folder, EditOpEnum.new, newFolderMap);

      });
  	})(folderMap[folderIDKey], elementAdd);

  	//create delete element handler
  	(function(folderID, element, containingDivToRemove){
      element.click(function(e) {
      	e.stopPropagation();

			deleteFolderTree(folderID);
      });
  	})(folderMap[folderIDKey], elementDelete, singleFolderElement);

		folderTopBar.append(collapseButton);
		folderTopBar.append(title);

		reportActions.forEach(item => actionList.append(item));
		actionList.append(elementAdd, elementDelete);
		actionsDropdownGroup.append(actionsDropdownBtn);
		actionsDropdownGroup.append(actionList);

		floatRightElement.append(actionsDropdownGroup, elementHandle);
		folderTopBar.append(floatRightElement);
		singleFolderElement.append(folderTopBar);
		singleFolderElement.append(interior);

		return singleFolderElement;
}

function createReportElement(reportMap) {
	//report main div container
		var singleReportElement = jQuery('<div/>', {
			class: 'report-row',
			id: "report" + reportMap[reportIDKey],
		});

		var reportTopBar = jQuery('<div/>', {
			class: 'report-top-bar',
			id: reportMap[reportIDKey],
		});

		//report title span
		var title = jQuery('<span/>', {
			class: 'report-title',
			text: getReportTitleText(reportMap),
		});

		//report comment span
		var comment = jQuery('<span/>', {
			class: 'report-comment',
			text: getMaskedReportSSN(reportMap)
		});

		//report actions container
		var floatRightElement = jQuery('<span/>', {
			class: 'report-float-right-element'
		});

		var actionsDropdownGroup = jQuery('<div/>', {
			class: 'btn-group report-actions-group',
		});

		var actionsDropdownBtn = jQuery('<button/>', {
			class: 'btn btn-default dropdown-toggle hierarchy-actions-button',
			'data-toggle': 'dropdown',
			'aria-haspopup': 'true',
			'aria-expanded': 'false',
		});
		actionsDropdownBtn.html('<span class="glyphicon glyphicon-option-horizontal" aria-hidden="false">&nbsp;<span class="caret"></span>');

		var actionList = jQuery('<ul/>', {
			class: 'dropdown-menu'
		});

		//Edit raw JSON
		var elementRaw = jQuery('<li/>', {
			class: 'btn-warning'
		});
		elementRaw.html('<span class="glyphicon glyphicon-pencil" aria-hidden="false"></span> Edit Raw JSON Data');

		//Delete report icon
		var elementDelete = jQuery('<li/>', {
			class: 'btn-danger'
		});
		elementDelete.html('<span class="glyphicon glyphicon-trash" aria-hidden="false"></span> Delete');

		//create report title click element
  	(function(reportID, element){
      element.click(function(e) {
      	e.stopPropagation();

      	if ($('.report-selected').length > 0)
      		$('.report-selected').removeClass('report-selected');
      	element.addClass('report-selected');

      	//load report in detail view

      	
      	showReportDetail(reportID);


  		});
    })(reportMap[reportIDKey], title);

    //create 'edit raw json' element handler
  	(function(reportID, element){
      element.click(function(e) {
      	e.stopPropagation();

      	showTextAreaAlertWithTextWithData(reports[reportID][reportNameKey] + ' JSON data: ', JSON.stringify(reports[reportID], null, 2));

			$('#textarea-save-btn').off('click').on('click', function(e) {
      		try {
      			var updatedReport = JSON.parse($('#textarea-data').val());
					if (String(updatedReport.ReportID) !== String(reportID)) throw new Error('The report ID cannot be changed.');
      			reports[reportID] = updatedReport;
      			textAreaCloseButtonClicked();

      			logPendingChange(EditScopeEnum.report, EditOpEnum.update, reports[reportID]);
      			reloadUIForFolderOrReport(reports[reportID]);
      		} catch(e) {
      			alert(e);
      		}
      	});

      });
  	})(reportMap[reportIDKey], elementRaw);

  	//create delete element handler
  	(function(reportID, element, containingDivToRemove){
      element.click(function(e) {
      	e.stopPropagation();

			var removedReport = reports[reportID];

			logPendingChange(EditScopeEnum.report, EditOpEnum.delete, removedReport);
			$('#detail-container').empty();

      	delete reports[reportID];

      	//Delete div for report in question
      	containingDivToRemove.remove();
      });
  	})(reportMap[reportIDKey], elementDelete, singleReportElement);

		reportTopBar.append(title, jQuery('<br/>'), comment);

		actionList.append(elementRaw, elementDelete);
		actionsDropdownGroup.append(actionsDropdownBtn);
		actionsDropdownGroup.append(actionList);

		floatRightElement.append(actionsDropdownGroup);
		reportTopBar.append(floatRightElement);
		singleReportElement.append(reportTopBar);

		return singleReportElement;
}

function processFolders(data) {
	folders = data;

	console.log(data);

	if (folders.length == 0) {
		showWarnAlertWithTextWithLink('No folders in NAVFIT database, click \'</>\' to see your NAVFIT database data. ', null);
		setTimeout(warnCloseButtonClicked, 5000);
	}

	$('#folders-container').empty();

	// Access row order does not guarantee that a parent precedes its children.
	var elements = new Map(data.map(function(folder) {
		return [String(folder.FolderID), createFolderElement(folder)];
	}));
	data.forEach(function(folder) {
		var element = elements.get(String(folder.FolderID));
		var parent = elements.get(String(folder.Parent));
		var container = parent && parent !== element ? parent.find('#folder' + folder.Parent + 'interior') : $('#folders-container');
		container.append(element);
	});

	loadInitialFolderReportsIfNeeded();
}



function selectFolderTitle(folderID) {
	if ($('.folder-selected').length > 0)
		$('.folder-selected').removeClass('folder-selected');

	$('#folderTitle' + folderID).addClass('folder-selected');
}

function getDefaultInitialFolderID() {
	if (folders.length == 0)
		return null;

	for (var i = 0; i < folders.length; i++) {
		if (folders[i][folderParentKey] == 0)
			return folders[i][folderIDKey];
	}

	return folders[0][folderIDKey];
}

function loadInitialFolderReportsIfNeeded() {
	if (initialFolderReportsLoaded)
		return;

	var folderID = getDefaultInitialFolderID();
	if (folderID == null)
		return;

	initialFolderReportsLoaded = true;
	selectFolderTitle(folderID);
	loadReportsForFolderFromServer(folderID, null);
}

function setFileData(data) {
	if (!Array.isArray(data.folders) || !Array.isArray(data.reports) || !Array.isArray(data.summary)) {
		throw new Error('Folders, reports and summary profiles must be arrays.');
	}
	if (data.edition !== 'legacy' && data.edition !== 'v33.2') throw new Error('Unknown NAVFIT edition.');
	var indexed = Object.create(null);
	data.reports.forEach(function(report) {
		if (report.ReportID == null || indexed[report.ReportID]) throw new Error('Each report needs a unique ID.');
		indexed[report.ReportID] = report;
	});
	fileEdition = data.edition;
	folders = data.folders;
	reports = indexed;
	summaryProfiles = data.summary;
	initialFolderReportsLoaded = false;
	$('#reports-container, #detail-container').empty();
	processFolders(folders);
}

function loadFoldersFromServer() {
	if (fileEdition) {
		processFolders(folders);
		return;
	}
	$('#content-loader-overlay').show();
	backendRequest(backendFileHandler, {
		type: 'POST',
		data: {fileUUID: getFileUUID(), type: 0}
	}).done(function(data) {
		try {
			if (data.Status !== 0 || !data.Digest) throw new Error(data.StatusData || 'Could not load the complete NAVFIT.');
			setFileData(data.NavFitDatabase);
			fileDigest = data.Digest;
			updateSaveButton();
		} catch (error) {
			showErrorAlertWithText(error.message);
		}
	}).fail(function(xhr) {
		showErrorAlertWithText(xhr.responseJSON && xhr.responseJSON.StatusData || 'Could not open the NAVFIT.');
	}).always(function() { $('#content-loader-overlay').hide(); });
}

function loadReportsForFolderFromServer(folderID) {
	var container = $('#reports-container').empty();
	Object.values(reports).forEach(function(report) {
		if (String(reportFolderID(report.Parent)) === String(folderID)) {
			container.append(createReportElement(report));
		}
	});
}

function fileDataForSave() {
	// Snapshot each row so edits made while this save is in flight stay local.
	var rows = Object.values(reports).map(function(report) { return Object.assign({}, report); });
	return {edition: fileEdition, folders: folders, reports: rows, summary: summaryProfiles};
}

function separatePrintGroups(folderID) {
	var plan = ReportScoring.printGroups(reports, folders, fileEdition);
	var moves = plan.moves.filter(function(move) {
		return folderID == null || String(move.sourceFolderID) === String(folderID);
	});
	if (!moves.length) return;
	var nextID = Math.max(0, ...folders.map(function(folder) { return Number(folder.FolderID); })) + 1;
	moves.forEach(function(move) {
		var parent = folders.find(function(folder) { return String(folder.FolderID) === String(move.sourceFolderID); });
		var folder = Object.assign({}, parent, {Parent: parent.FolderID, FolderID: nextID++, FolderName: move.name});
		folders.push(folder);
		move.reportIDs.forEach(function(id) { reports[id].Parent = 'a ' + folder.FolderID; });
	});
	logPendingChange(EditScopeEnum.navfit, EditOpEnum.update, {}, false);
	var selected = folderID == null ? moves[0].sourceFolderID : folderID;
	processFolders(folders);
	selectFolderTitle(selected);
	loadReportsForFolderFromServer(selected);
	$('#detail-container').empty();
	showSuccessAlertWithText('Print groups separated. Save to include the new folders in your export.');
}

function reviewPrintFolders() {
	var plan = ReportScoring.printGroups(reports, folders, fileEdition);
	if (!plan.issues.length) return Promise.resolve(true);
	var dialog = $('<dialog>').attr('aria-labelledby','print-group-title');
	dialog.append($('<h3>').attr('id','print-group-title').text('Review folders before printing'));
	var list = $('<ul>');
	plan.issues.forEach(function(issue) {
		var folder = folders.find(function(row) { return String(row.FolderID) === String(issue.folderID); });
		list.append($('<li>').text((folder ? folder.FolderName + ' — ' : '') + issue.message));
	});
	dialog.append(list);
	var form = $('<form method="dialog">');
	if (plan.moves.length) form.append($('<button>').addClass('btn btn-primary').val('separate').text('Separate print groups'));
	form.append($('<button>').addClass('btn btn-default').val('export').text('Export with existing folders'));
	form.append($('<button>').addClass('btn btn-default').val('cancel').text('Cancel'));
	dialog.append(form).appendTo(document.body);
	return new Promise(function(resolve) {
		dialog.one('close', function() {
			var choice = this.returnValue;
			dialog.remove();
			if (choice === 'separate') separatePrintGroups();
			resolve(choice === 'export');
		});
		dialog[0].showModal();
	});
}

function executePendingChanges() {
	if (saving || !fileDigest || !Object.keys(pendingChanges).length) return;
	var sent = Object.assign({}, pendingChanges);
	var data = fileDataForSave();
	saving = true;
	updateSaveButton();
	$('#save-loader-aspect').show();
	return backendRequest(backendEditHandler, {
		type: 'POST',
		data: {fileUUID: getFileUUID(), editScope: 0, editOp: 2, baseDigest: fileDigest, navfitNewData: JSON.stringify(data)}
	}).done(function(response) {
		if (response.Status !== 0 || !response.Digest) {
			showErrorAlertWithText(response.StatusData || 'Could not save the NAVFIT.');
			return;
		}
		fileDigest = response.Digest;
		// Refresh only server-computed values the user hasn't edited since submitting.
		var submitted = new Map(data.reports.map(function(row) { return [String(row.ReportID), row]; }));
		response.NavFitDatabase.reports.forEach(function(row) {
			var current = reports[row.ReportID];
			var previous = submitted.get(String(row.ReportID));
			if (!current || !previous) return;
			Object.keys(promotionCounts).concat('IsValidated').forEach(function(field) {
				if (Object.hasOwn(row, field) && current[field] === previous[field]) current[field] = row[field];
			});
		});
		Object.keys(sent).forEach(function(key) {
			if (pendingChanges[key] === sent[key]) delete pendingChanges[key];
		});
		showSuccessAlertWithText('Changes saved.');
	}).fail(function(xhr) {
		showErrorAlertWithText(xhr.status === 409
			? 'Another editor saved a newer version. Copy your pending edits before reopening this file.'
			: 'Save failed. Your pending edits are still here.');
	}).always(function() {
		saving = false;
		updateSaveButton();
		$('#save-loader-aspect').hide();
	});
}

function executeDeleteNavFit() {
	disableMainUI();
	$('#delete-loader-aspect').show();

	backendRequest(backendEditHandler, {
	  type: 'POST',
	  data: {
      'fileUUID': getFileUUID(),
	  	'editScope': EditScopeEnum.navfit - 1,
	  	'editOp': EditOpEnum.delete,
	  },
	  cache: false,
	  success: function(data, textStatus, jqXHR)
	  {
	  	console.log(data);
	  	if (data['Status'] == 0) {
	  		console.log('success');
	  		$('#delete-loader-aspect').hide();
	  		showSuccessAlertWithText(data['StatusData'] + ' Hang tight...');
	  		
			if (sessionStorage.getItem(sessionTokenKey))
	  			document.location.replace(frontendUserNavfitListHandler);
	  		else
	  			document.location.replace('/');
	  	} else {
	  		enableMainUI();
	  		showErrorAlertWithText(data['StatusData']);
	  		$('#delete-loader-aspect').hide();
	  	}

	  	
	  },
	  error: function(jqXHR, textStatus, errorThrown)
	  {
	  	enableMainUI();
	    showErrorAlertWithText(textStatus);
	    $('#delete-loader-aspect').hide();
	  },
	  complete(jqXHR, textStatus) {
	  	
	  }
	});
}

function showCurrentLocalNavFitJSON() {
	if (!fileEdition) return;
	showTextAreaAlertWithTextWithData('NAVFIT JSON', JSON.stringify(fileDataForSave(), null, 2));
	$('#textarea-save-btn').prop('disabled', false).off('click').on('click', function() {
		try {
			var data = JSON.parse($('#textarea-data').val());
			if (data.edition !== fileEdition) throw new Error('The file edition cannot be changed.');
			setFileData(data);
			logPendingChange(EditScopeEnum.navfit, EditOpEnum.update, {});
			textAreaCloseButtonClicked();
		} catch (error) {
			showErrorAlertWithText(error.message);
		}
	});
}

$(document).ready(function() { loadSession(setupFilePage); });

function setupFilePage(identity) {
	console.log(getFileUUID());

	loadFoldersFromServer();

	setupUserNavfitListButton(identity);

	setupNavFitJSONButton();

	setupExportButton();
	updateSaveButton();

	setupShareButton();

	setupDeleteNavFitButton();

	setupDisclaimer(false);

	$("#save-btn").on('click', executePendingChanges);

	$('#error-close-btn').click(errorCloseButtonClicked);
	$('#success-close-btn').click(successCloseButtonClicked);

	$('#save-counter').text('0');
}
