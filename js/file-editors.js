// The current editor is displayed separately and is always included in the replacement list.
function setupEditorManagement(identity) {
    const dialog = document.getElementById('editors-dialog');
    const input = document.getElementById('editor-ids');
    const submit = document.getElementById('apply-editors');
    const reload = document.getElementById('reload-editors');
    const cancel = document.getElementById('cancel-editors');
    const error = document.getElementById('editors-error');
    let revision;
    let busy = false;

    function showError(message) {
        error.textContent = message;
        error.hidden = !message;
    }

    async function requestEditors(editors) {
        if (busy) return;
        const saving = Boolean(editors);
        const data = {fileUUID: currentFileUUID};
        if (saving) {
            data.editors = JSON.stringify(editors);
            data.baseDigest = revision;
        } else {
            revision = null;
        }

        busy = true;
        input.readOnly = submit.disabled = cancel.disabled = reload.disabled = true;
        submit.textContent = saving ? 'Saving…' : 'Loading…';
        showError('');
        try {
            const response = await backendRequest('/fileEditors', {type: 'POST', data, timeout: 20000});
            if (response.Status !== 0 || !Array.isArray(response.NavFitDatabase) ||
                !response.NavFitDatabase.includes(identity.dodId) || !response.Digest) {
                throw new Error('Invalid editor list.');
            }
            revision = response.Digest;
            if (saving) {
                dialog.close();
                showSuccessAlertWithText('Editor access updated.');
            } else {
                input.value = response.NavFitDatabase.filter(id => id !== identity.dodId).join('\n');
            }
        } catch (failure) {
            const messages = {
                400: 'Enter a list of up to 256 distinct 10-digit DoD IDs, including your own.',
                401: 'Your session expired. Sign in again to manage editors.',
                403: 'Your account cannot manage editors for this NAVFIT.',
                404: 'This NAVFIT could not be found.',
                409: 'Another editor changed this list. Copy any changes you want to keep, then reload the editors and reapply your changes.'
            };
            revision = null;
            showError(messages[failure.status] || (saving ? 'Could not confirm the change. Reload the editors to check their access.' : 'Could not load the editors. Try again.'));
        } finally {
            busy = false;
            submit.textContent = 'Save editors';
            input.readOnly = submit.disabled = !revision;
            cancel.disabled = reload.disabled = false;
            reload.hidden = Boolean(revision);
        }
    }

    document.getElementById('current-editor-id').textContent = identity.dodId;
    $('#manage-editors-btn').prop('hidden', false).on('click', function() {
        input.value = '';
        reload.hidden = true;
        dialog.showModal();
        requestEditors();
    });
    $('#editors-form').on('submit', function(event) {
        event.preventDefault();
        if (busy || !revision) return;
        const entered = input.value.trim();
        const others = entered ? entered.split(/[,\n]\s*/).map(id => id.trim()) : [];
        const editors = [identity.dodId, ...others];
        let message;
        if (others.some(id => !/^[0-9]{10}$/.test(id))) {
            message = 'Enter 10-digit DoD IDs separated by commas or line breaks.';
        } else if (new Set(editors).size !== editors.length) {
            message = 'Enter each other editor once. Your own DoD ID is already included.';
        } else if (editors.length > 256) {
            message = 'A NAVFIT can have up to 256 editors, including you.';
        }
        if (message) {
            showError(message);
            input.focus();
            return;
        }
        requestEditors(editors);
    });
    reload.addEventListener('click', () => requestEditors());
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
}
