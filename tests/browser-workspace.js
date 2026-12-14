// Run against a disposable local Java/Redis stack with NAVFIT_TEST_API and NAVFIT_TEST_BROWSER=1.
// Install Playwright and its Chromium browser for testing, or set NAVFIT_PLAYWRIGHT and NAVFIT_BROWSER_CHANNEL.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const endpoint = process.env.NAVFIT_TEST_API;
const web = path.resolve(__dirname, '..');
const mime = {'.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css', '.pdf':'application/pdf',
    '.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff'};

const browserTestOptions = {skip: !(endpoint && process.env.NAVFIT_TEST_BROWSER === '1'), timeout: 180000};

async function openBrowserWorkspace(t) {
    const api = new URL(endpoint);
    assert.ok(['127.0.0.1','localhost','[::1]'].includes(api.hostname));
    const {chromium} = require(process.env.NAVFIT_PLAYWRIGHT || 'playwright');
    const browser = await chromium.launch({channel:process.env.NAVFIT_BROWSER_CHANNEL,headless:true});
    t.after(() => browser.close());
    const context = await browser.newContext({viewport:{width:1200,height:900},acceptDownloads:true});
    const errors = [];
    const files = new Set();
    const post = async (route, fields) => (await fetch(new URL(route,api),{method:'POST',body:new URLSearchParams(fields)})).json();
    t.after(async () => {for (const id of files) assert.equal((await post('/edit',{fileUUID:id,editScope:0,editOp:3})).Status,0);});
    context.on('page', tab => tab.on('pageerror',error => errors.push(error.message)));
    // Serve the working tree on the API's loopback origin. Every API request goes to the real server.
    await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.protocol==='chrome:' || url.protocol==='chrome-extension:') return route.continue();
        if (url.origin !== api.origin) {
            errors.push('Unexpected network origin '+url.origin);
            return route.abort();
        }
        if (!/^\/(?:$|(?:index|file|user)\.html$|(?:css|js|assets|fonts)\/)/.test(url.pathname)) return route.continue();
        const name = url.pathname === '/' ? '/index.html' : url.pathname;
        const bodyPath = path.join(web,name);
        let body;
        try {
            body = await fs.readFile(bodyPath);
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            errors.push('Missing frontend asset '+name);
            return route.fulfill({status:404,body:''});
        }
        if (name === '/js/constants.js') body = Buffer.concat([body,Buffer.from('\nbackendBaseURL = window.location.origin;\n')]);
        return route.fulfill({body,contentType:mime[path.extname(name)] || 'application/octet-stream'});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    return {api,context,page,post,files,errors};
}

// Follow the same navigation steps a user takes to reveal a command.
async function revealNavAction(page,selector) {
    const action=page.locator(selector);
    if (await action.isVisible()) return;
    if (await action.evaluate(el=>Boolean(el.closest('#navbarNav')))) {
        const toggle=page.getByRole('button',{name:'Toggle navigation'});
        if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded')==='false') await toggle.click();
    }
    const menu=await action.evaluate(el=>el.closest('.dropdown-menu')?.getAttribute('aria-labelledby'));
    if (menu && !(await action.isVisible())) await page.locator('#'+menu).click();
}

module.exports = {openBrowserWorkspace,browserTestOptions,revealNavAction};
