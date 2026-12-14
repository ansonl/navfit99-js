function loginButtonClicked() {
  disableMainUI();
  $('#login-loader-aspect').show();
  document.location.assign(authBaseURL + authVerifyHandler);
}

function setupLoginLogoutUI(identity) {
  $('#login-btn').click(loginButtonClicked);
  setupLogoutButton(identity, () => logout(() => document.location.reload()));
  setupUserNavfitListButton(identity);
  if (identity) {
    $('#login-btn').hide();
  } else {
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

$(document).ready(function() {
  var openError = sessionStorage.getItem(fileOpenErrorKey);
  if (openError) {
    sessionStorage.removeItem(fileOpenErrorKey);
    showErrorAlertWithText(openError);
  }
  loadSession(function(identity) {
    setupHomePage(identity, openError);
  });
});

function setupHomePage(identity, openError) {
  disableMainUI();
  setupDisclaimer(!openError);
  setupStartEditingActions();

  setupLoginLogoutUI(identity);
  checkForAuthError();
}
