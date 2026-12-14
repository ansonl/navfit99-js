function disableMainUI() {
	$('.action-btn').prop('disabled', true);
}

function enableMainUI() {
	$('.action-btn').prop('disabled', false);
}

function logout(successCallback) {
	$('#logout-loader-aspect').show();
	$('#account-menu,#logout-btn').prop('disabled', true);
	return $.ajax({
		url: authBaseURL + authLogoutHandler,
		type: 'POST',
		headers: sessionHeaders(),
		success: loggedOut,
		error: function(xhr) {
			if (xhr.status === 401) {
				loggedOut();
			} else {
				showErrorAlertWithText('Logout failed. Please try again.');
				$('#account-menu,#logout-btn').prop('disabled', false);
			}
		},
		complete: function() { $('#logout-loader-aspect').hide(); }
	});

	function loggedOut() {
		sessionStorage.removeItem(sessionTokenKey);
		successCallback();
	}
}

function setupLogoutButton(identity, onLogout) {
	$('#account-dropdown').prop('hidden', !identity);
	if (!identity) return;
	$('#account-name').text(identity.commonName);
	$('#account-dod-id').text(identity.dodId);
	$('#account-menu,#logout-btn').prop('disabled', false);
	$('#logout-btn').on('click', onLogout);
}

function setupActionPopover(target, content) {
    target.popover({
        content,
        trigger: 'hover focus',
        customClass: 'action-help-popover',
        placement: 'bottom',
        container: 'body'
    }).on('keydown', function(event) {
        if (event.key === 'Escape') target.popover('hide');
    });
}

function setupUserNavfitListButton(identity, openList = () => document.location.replace(frontendUserNavfitListHandler)) {
    if (!identity) {
        const target = $('#user-btn-parent').attr({tabindex: 0, role: 'group', 'aria-labelledby': 'user-btn'});
        setupActionPopover(target, 'Login to list and delegate access to NAVFITs');
        return;
    }
    $('#user-btn').addClass('action-btn').prop('disabled', false)
        .attr('title', 'NAVFITs for ' + identity.commonName)
        .on('click', openList);
}
