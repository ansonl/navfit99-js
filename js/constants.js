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

var backendEditHandler = '/edit';

var backendEditorHandler = '/editor';
var backendUploadHandler = '/upload';
var backendNewFileHandler = '/newFile';
var backendDownloadHandler = '/download';


var frontendUserNavfitListHandler = '/user.html';
var frontendFileHandler = '/file.html';

//UI storage var
var disclaimerKey = 'disclaimer';
var fileOpenErrorKey = 'fileOpenError';
var invalidFileIDMessage = 'Invalid NAVFIT ID. Enter a 36-character ID with hyphens or paste the complete access URL from Access > Access Link.';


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

function loadSession(ready, failed = showSessionError) {
	if (!validLoginCallback) {
		failed();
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
				typeof identity.dodId === 'string' && /^[0-9]{10}$/.test(identity.dodId)) {
				ready(identity);
			} else {
				failed();
			}
		},
		error: failed
	});
}

async function downloadNavfit(fileUUID) {
	var url = new URL(backendBaseURL + backendDownloadHandler);
	url.searchParams.set(fileUUIDKey, fileUUID);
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

const fileUUIDFormat = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseFileReference(value) {
    let id = value.trim();
    if (/^https?:\/\//i.test(id)) {
        try {
            const params = new URL(id).searchParams;
            const ids = params.getAll(fileUUIDKey).concat(params.getAll(legacyFileUUIDKey));
            if (ids.length !== 1) return null;
            id = ids[0];
        } catch {
            return null;
        }
    }
    return fileUUIDFormat.test(id) ? id.toLowerCase() : null;
}

function editorURL(fileID) {
    const url = new URL(frontendFileHandler, window.location.href);
    url.searchParams.set(fileUUIDKey, fileID);
    return url.href;
}

function returnHomeWithFileError(message) {
    sessionStorage.setItem(fileOpenErrorKey, message);
    window.location.replace('/');
}
