//js GET params
var fileUUIDKey = 'fileUUID';
var legacyFileUUIDKey = 'uuid';
var authErrorKey = 'authError';

var sessionTokenKey = 'token';

var authBaseURL = 'https://navfit99-auth.runs.io';
var authVerifyHandler = '/verify';
var authLogoutHandler = '/logout';

var backendBaseURL = 'https://navfit99.onrender.com';
var backendFileHandler = '/file';
var backendFileUUIDKey = 'fileUUID';

var backendEditHandler = '/edit';
var editScopeKey = 'editScope';
var editOpKey = 'editOp';
var newDataKey = 'navfitNewData';

var backendEditorHandler = '/editor';
var backendUploadHandler = '/upload';
var backendNewFileHandler = '/newFile';
var backendDownloadHandler = '/download';


var frontendUserNavfitListHandler = '/user.html';
var frontendFileHandler = '/file.html';

//UI storage var
var disclaimerKey = 'disclaimer';


var folderNameKey = 'FolderName';
var folderIDKey = 'FolderID';
var folderParentKey = 'Parent';

var reportIDKey = 'ReportID';
var reportParentIDKey = "Parent";
var reportNameKey = 'Name';
var reportRateKey = "Rate";
var reportDesigKey = "Desig";
var reportSSNKey = "SSN";





var blankFolderString = '{"TAR":false,"SummaryMP":"","Regular":false,"Concurrent":false,"Periodic":false,"SeniorRaterDate":null,"StatementNo":false,"ShipStation":"","Name":null,"RaterDate":null,"OpsCdr":false,"AutoSummary":true,"BilletSubcat":"","StatementYes":false,"Special":false,"SummaryEP":"","NOB":false,"RSDesig":"","DetInd":false,"Duties":"","RSTitle":"","Rate":"","RSSSN":null,"EO":null,"PromotionRecom":null,"UIC":"","RSInfo":"","RetentionNo":false,"MIL":null,"Active":false,"Achievements":"","MIS":null,"RecommendA":"","FromDate":null,"RecommendB":"","Qualifications":"","Rater":"","ReportingSenior":"","Parent":0,"DateReported":null,"SummaryProm":"","FolderID":null,"FolderName":"new folder", "SummarySP":"","SummaryProg":"","RSAddress":"","SeniorRater":"","ATADSW":false,"PhysicalReadiness":"","DateCounseled":"","PromotionStatus":"","Inactive":false,"UserComments":null,"RSUIC":"","Comments":"","RSGrade":"","QUAL":null,"CommentsPitch":"","SSN":null,"Frocking":false,"RetentionYes":false,"PA":null,"PrimaryDuty":"","TAC":null,"ToDate":null,"TEAM":null,"PROF":null,"Desig":"","Counseler":"","LEAD":null}';

var blankReportString = '{"TAR": false,"SummaryMP": "1","Regular": false,"Concurrent": false,"ReportID": null,"Periodic": false,"SeniorRaterDate": null,"StatementNo": false,"ShipStation": "","Name": null,"RaterDate": null,"OpsCdr": false,"BilletSubcat": "","StatementYes": false,"Special": false,"SummaryEP": "0","NOB": false,"RSDesig": "","DetInd": false,"Duties": "","RSTitle": "","Rate": null,"RSSSN": null,"EO": null,"PromotionRecom": 0,"UIC": "","RSInfo": "","RetentionNo": false,"MIL": null,"Active": false,"Achievements": "","MIS": null,"RecommendA": "","FromDate": null,"RecommendB": "","Qualifications": null,"Rater": null,"ReportingSenior": "","Parent": null,"DateReported": null,"SummaryProm": "0","SummarySP": "0","SummaryProg": "0","RSAddress": "","SeniorRater": null,"ATADSW": false,"PhysicalReadiness": "","DateCounseled": "","PromotionStatus": "","Inactive": false,"ReportType": "FitRep","Password": null,"UserComments": null,"RSUIC": "","Comments": "","RSGrade": "","QUAL": null,"CommentsPitch": "10 POINT","SSN": null,"Frocking": false,"RetentionYes": false,"PA": null,"PrimaryDuty": "","TAC": null,"ToDate": null,"TEAM": null,"PROF": null,"Desig": "","Counseler": "","LEAD": null}';

// Array Remove - By John Resig (MIT Licensed)
Array.prototype.remove = function(from, to) {
  var rest = this.slice((to || from) + 1 || this.length);
  this.length = from < 0 ? this.length + from : from;
  return this.push.apply(this, rest);
};

//EditScopeEnum constant values are offset by 1, minus 1 when using them
var EditScopeEnum = {
	navfit : 1,
	folder : 2,
	report : 3
}

var EditOpEnum = {
	new : 1,
	update : 2,
	delete : 3
}

// Consume the login fragment synchronously, before starting any API requests.
function consumeLoginCallback() {
	var url = new URL(window.location.href);
	sessionStorage.removeItem('user');
	if (!url.pathname.endsWith('/user.html') || !url.hash) return true;

	var tokens = new URLSearchParams(url.hash.slice(1)).getAll('token');
	url.hash = '';
	window.history.replaceState(window.history.state, '', url.href);
	if (tokens.length !== 1 || !/^[A-Za-z0-9._~+/-]+=*$/.test(tokens[0])) return false;
	sessionStorage.setItem(sessionTokenKey, tokens[0]);
	return true;
}

var validLoginCallback = consumeLoginCallback();

function sessionHeaders() {
	var token = sessionStorage.getItem(sessionTokenKey);
	return token ? {Authorization: 'Bearer ' + token} : {};
}

function backendRequest(endpoint, options) {
	return $.ajax(Object.assign({}, options, {
		url: backendBaseURL + endpoint,
		headers: sessionHeaders()
	}));
}

function showSessionError() {
	$('.disclaimer').hide();
	showErrorAlertWithText('Your session could not be verified. ');
	$('<a>').attr('href', authBaseURL + authVerifyHandler).text('Log in with CAC').appendTo('#error-text');
}

function loadSession(ready) {
	if (!validLoginCallback) {
		showSessionError();
		return;
	}
	if (!sessionStorage.getItem(sessionTokenKey)) {
		ready(null);
		return;
	}
	backendRequest('/me', {
		type: 'GET',
		dataType: 'json',
		cache: false,
		success: function(identity) {
			if (identity && typeof identity.commonName === 'string' &&
				typeof identity.pivId === 'string' && /^[0-9]{16}$/.test(identity.pivId)) {
				ready(identity);
			} else {
				showSessionError();
			}
		},
		error: showSessionError
	});
}

async function downloadNavfit(fileUUID) {
	var url = new URL(backendBaseURL + backendDownloadHandler);
	url.searchParams.set(backendFileUUIDKey, fileUUID);
	var response = await fetch(url, {headers: sessionHeaders(), cache: 'no-store'});
	if (response.status === 401) throw new Error('Your session expired. Log in again to download.');
	var contentType = response.headers.get('Content-Type') || '';
	if (contentType.includes('application/json')) {
		var error = await response.json();
		throw new Error(error.StatusData || 'Could not download the NAVFIT.');
	}
	if (!response.ok) throw new Error('Could not download the NAVFIT (HTTP ' + response.status + ').');
	return response.blob();
}

function getUrlParameter(name) {
	var value = new URLSearchParams(window.location.search).get(name);
	return value === null ? undefined : value;
}

function getFileUUID() {
	var fileUUID = getUrlParameter(fileUUIDKey);
	if (fileUUID === undefined || fileUUID === null || fileUUID === '') {
		fileUUID = getUrlParameter(legacyFileUUIDKey);
	}
	return fileUUID;
}
