function disableMainUI() {
	$('.action-btn').prop('disabled', true);
}

function enableMainUI() {
	$('.action-btn').prop('disabled', false);
}

function editButtonClicked() {
	disableMainUI();
	$('#edit-alert').show();
}

function editFormSubmitted() {
	$('.action-btn:not(#edit-btn)').removeClass('btn-primary btn-warning');

	$('#edit-close-btn').hide();
	$('#edit-uuid-text').prop('readonly', true);
	$('#edit-submit-btn').prop('disabled', true);
}

function editSubmitButtonClicked() {
	editFormSubmitted();
	$('#edit-form').submit();
}

function editCloseButtonClicked() {
	enableMainUI();
	$('#edit-alert').hide();
}


function logout(successCallback) {
	$('#logout-loader-aspect').show();
	$('#logout-btn').prop('disabled', true);
	$.ajax({
		url: authBaseURL + authLogoutHandler,
		type: 'POST',
		headers: sessionHeaders(),
		success: loggedOut,
		error: function(xhr) {
			if (xhr.status === 401) {
				loggedOut();
			} else {
				showErrorAlertWithText('Logout failed. Please try again.');
				$('#logout-btn').prop('disabled', false);
			}
		},
		complete: function() { $('#logout-loader-aspect').hide(); }
	});

	function loggedOut() {
		sessionStorage.removeItem(sessionTokenKey);
		successCallback();
	}
}

function setupLogoutButton(identity, successCallback) {
	if (!identity) {
		$('#logout-btn').hide();
		return;
	}
	$('#logout-btn').append(document.createTextNode(' ' + identity.commonName))
		.css('display', 'inline').prop('disabled', false)
		.click(function() { logout(successCallback); });
}

function setupUserNavfitListButton(identity) {
	var button = $('#user-btn').css('display', 'inline').prop('disabled', false);
	if (identity) {
		button.attr('title', 'NAVFITs for ' + identity.commonName);
	} else {
		button.html('<span class="glyphicon glyphicon-home" aria-hidden="false"></span> NAVFIT99');
	}
	button.click(function() {
		document.location.replace(identity ? frontendUserNavfitListHandler : '/');
	});
}

function setupNavFitJSONButton() {
	$('#navfit-json-btn').prop('disabled', false);

	$('#navfit-json-btn').click(function(e) {
		$('#navfit-json-loader-aspect').show();
		showCurrentLocalNavFitJSON();
		$('#navfit-json-loader-aspect').hide();
	});
}

function setupExportButton() {
	$('#export-btn').prop('disabled', false).click(async function() {
		$('#export-btn').prop('disabled', true);
		$('#export-loader-aspect').show();
		try {
			if (!await reviewPrintFolders()) return;
			var file = await downloadNavfit(getFileUUID());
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
			$('#export-loader-aspect').hide();
			updateSaveButton();
		}
	});
}

function setupShareButton() {
	$('#send-link-btn').prop('disabled', false);

	$('#send-link-btn').click(function(e) {
		showWarnAlertWithTextWithLink('NAVFIT access link', document.location.protocol + '//' + document.location.host + frontendFileHandler + '?' + fileUUIDKey + '=' + encodeURIComponent(getFileUUID()));
	});
}

function setupDeleteNavFitButton() {
	$('#delete-btn').prop('disabled', false);

	$('#delete-btn').click(function(e) {
		executeDeleteNavFit();
	});
}
