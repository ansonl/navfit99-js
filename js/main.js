$(window).on("load", function(){

});

function editFormSubmitted() {
	$('.action-btn:not(#edit-btn)').removeClass('btn-primary btn-warning');

	$('#edit-close-btn').hide();
	$('#edit-uuid-text').prop('readonly', true);
	$('#edit-submit-btn').prop('disabled', true);
}

function loginButtonClicked() {
  disableMainUI();
  $('#login-loader-aspect').show();
  document.location.assign(authBaseURL + authVerifyHandler);
}

function setupLoginLogoutUI(identity) {
  $('#login-btn').click(loginButtonClicked);
  setupLogoutButton(identity, function() { document.location.reload(); });
  if (identity) {
    $('#login-btn').hide();
    setupUserNavfitListButton(identity);
  } else {
    $('#user-btn').hide();
    $('#login-btn').css('display', 'inline');
  }
}

function checkForAuthError() {
  var authError = getUrlParameter(authErrorKey);
  switch(parseInt(authError, 10)) {
    case 1:
      showErrorAlertWithText('No client certificate provided. Did you select a certificate? Restart browser to try again.');
      break;
    case 2: 
      showErrorAlertWithText('Your certificate could not be verified. Select the PIV Authentication certificate on your CAC and try again.');
      break;
    default:
      break;
  }
}

$(document).ready(function() { loadSession(setupHomePage); });

function setupHomePage(identity) {
  setupDisclaimer(true);

  $('#upload-btn').click(uploadFile);
  $('#edit-form').prop('action', frontendFileHandler);
  //$('#edit-form').on('submit', editFormSubmitted);

  $('#import-btn').click(importButtonClicked);

  $('#file-input').change( function() {
    uploadFile();
  });

  $('#new-file-btn').click(newFileButtonClicked);
  $('#edit-btn').click(editButtonClicked);

  $('#edit-submit-btn').click(editSubmitButtonClicked);
  $('#edit-close-btn').click(editCloseButtonClicked);

  

  disableMainUI();

  setupLoginLogoutUI(identity);
  checkForAuthError();
}
