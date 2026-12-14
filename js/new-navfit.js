function setupStartEditingActions() {
    $('#new-file-btn').on('click', newFileButtonClicked);
    const picker = $('#file-input');
    $('#import-btn').on('click', () => picker.val('').trigger('click'));
    picker.on('change', function() { uploadFile(this.files[0]); });

    const input = $('#edit-uuid-text');
    $('#edit-btn').on('click', function() {
        disableMainUI();
        $('#error-alert').hide();
        $('#edit-alert').show();
        input.trigger('focus').trigger('select');
    });
    $('#edit-close-btn').on('click', function() {
        $('#edit-alert').hide();
        enableMainUI();
    });
    $('#edit-form').on('submit', function(event) {
        event.preventDefault();
        const id = parseFileReference(input.val());
        if (!id) {
            returnHomeWithFileError(invalidFileIDMessage);
            return;
        }
        window.location.assign(editorURL(id));
    });
}

function newFileButtonClicked() {
    requestNewNavfit(backendNewFileHandler, 'new-file');
}

function requestNewNavfit(endpoint, action, options = {}) {
    const loader = $('#' + action + '-loader-aspect');
    disableMainUI();
    loader.show();

    function showFailure(message) {
        enableMainUI();
        showErrorAlertWithText(message);
        loader.hide();
    }

    backendRequest(endpoint, {
        type: 'POST',
        cache: false,
        dataType: 'json',
        ...options,
        success: function(result) {
            if (result.Status != 0) {
                showFailure(result.StatusData);
                return;
            }
            $('#' + action + '-btn').text('Loading');
            document.location.replace(editorURL(result.StatusData));
        },
        error: function(xhr, textStatus) {
            showFailure(textStatus);
        }
    });
}

function uploadFile(file) {
    if (!file) return;
    const data = new FormData();
    data.append('0', file);
    requestNewNavfit(backendUploadHandler, 'import', {
        data,
        processData: false,
        contentType: false
    });
}
