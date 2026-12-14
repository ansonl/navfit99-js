function errorCloseButtonClicked() {
	$('#error-alert').hide();
}

function successCloseButtonClicked() {
	$('#success-alert').hide();
}

function warnCloseButtonClicked() {
	$('#warn-alert').hide();
}

function textAreaCloseButtonClicked() {
	$('#textarea-alert').hide();
}

function showErrorAlertWithText(text) {
	$('#error-alert').show();
	$('#error-text').text(text);
}

function showSuccessAlertWithText(text) {
	$('#success-alert').show();
	$('#success-text').text(text);
}

function showWarnAlertWithTextWithLink(text, link) {
	$('#warn-alert').show();
	$('#warn-text').text(text);
	$('#warn-link').val(link);
	$('#access-link-group').toggle(link != null);
	$('#copy-link-status').text('');
}

async function copyAccessLink(input, status) {
	try {
		await navigator.clipboard.writeText(input.value);
		status.textContent = 'Access link copied.';
	} catch {
		input.focus();
		input.select();
		status.textContent = 'Copy the selected link manually.';
	}
}

function showTextAreaAlertWithTextWithData(text, data) {
	$('#textarea-alert').show();
	$('#textarea-text').text(text);
	$('#textarea-data').prop('defaultValue', data).val(data);
}


$(document).ready(function() {
	$('#error-close-btn').click(errorCloseButtonClicked);
	$('#success-close-btn').click(successCloseButtonClicked);
	$('#warn-close-btn').click(warnCloseButtonClicked);
	$('#copy-link-btn').on('click', () => copyAccessLink(
		document.getElementById('warn-link'), document.getElementById('copy-link-status')));
	$('#copy-leave-file-url').on('click', () => copyAccessLink(
		document.getElementById('leave-file-url'), document.getElementById('leave-file-copy-status')));

	$('#textarea-close-btn').click(textAreaCloseButtonClicked);
});