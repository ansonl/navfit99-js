function processNavfitList(navfitList) {
    const buttons = navfitList.map(id =>
        $('<button>', {type: 'button', class: 'btn btn-primary filelist-btn'})
            .append($('<span>', {class: 'filename', text: id}))
            .on('click', () => document.location.replace(editorURL(id)))[0]);
    $('#filelist-entries').empty().append(buttons.length ? buttons : $('<p>').text('No private NAVFITs for your DoD ID.'));
    $('#filelist h2').prop('hidden', false);
}

function showLoginLink() {
	$('#filelist').empty().append($('<a>').addClass('btn btn-primary')
		.attr('href', authBaseURL + authVerifyHandler).text('Log in with CAC'));
}

function loadEditorNavfitsFromServer() {
	$('#filelist-loader-aspect').show();

  backendRequest(backendEditorHandler, {
    type: 'POST',
    cache: false,
    success: function(data, textStatus, jqXHR)
    {
    	if (data['Status'] == 0) {
        processNavfitList(data['NavFitDatabase']);
    	} else {
    		showErrorAlertWithText(data['StatusData']);
    	}
    },
    error: function(jqXHR, textStatus, errorThrown)
    {
      if (jqXHR.status === 401) showSessionError();
      else showErrorAlertWithText('Could not load your NAVFIT list.');
    },
    complete(jqXHR, textStatus) {

    	$('#filelist-loader-aspect').hide();
    }
	});
}

$(document).ready(function() { loadSession(setupUserPage); });

function setupUserPage(identity) {
	setupUserNavfitListButton(identity);
	if (!identity) {
		showLoginLink();
		return;
	}
	setupLogoutButton(identity, () => logout(() => document.location.replace('/')));
	loadEditorNavfitsFromServer();
	enableMainUI();

	setupStartEditingActions();
}
