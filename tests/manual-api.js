const form = document.querySelector('form');
const result = document.querySelector('#result');
form.addEventListener('submit', async event => {
    event.preventDefault();
    const token = document.querySelector('#test-token').value;
    const options = {method: 'POST', headers: token ? {Authorization: 'Bearer ' + token} : {}};
    const endpoint = form.dataset.endpoint;
    const url = new URL(endpoint, 'http://localhost:8000');
    const fields = new FormData(form);
    if (endpoint === '/download') {
        options.method = 'GET';
        url.search = new URLSearchParams(fields);
    } else {
        options.body = endpoint === '/upload' ? fields : new URLSearchParams(fields);
    }
    result.textContent = '';
    try {
        const response = await fetch(url, options);
        if (response.ok && endpoint === '/download' && response.headers.get('Content-Type') === 'application/msaccess') {
            const link = document.createElement('a');
            link.href = URL.createObjectURL(await response.blob());
            link.textContent = 'Download NAVFIT.accdb';
            link.download = 'NAVFIT.accdb';
            result.appendChild(link);
            link.addEventListener('click', () => setTimeout(() => URL.revokeObjectURL(link.href), 1000), {once: true});
        } else {
            result.textContent = response.status + ' ' + await response.text();
        }
    } catch (error) {
        result.textContent = error.message;
    }
});
form.querySelector('button').disabled = false;
