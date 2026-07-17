import chatStreamHandler from './api/chat/stream.js';
import configHandler from './api/config.js';
import searchHandler from './api/search.js';
import ttsHandler from './api/tts.js';
import analyzeImageHandler from './api/analyze-image.js';
import imageProxyHandler from './api/image-proxy.js';
import uploadProxyHandler from './api/upload-proxy.js';
import voicesHandler from './api/voices.js';
import * as downloadFileRoute from './api/download_file.js';
import * as storageRoute from './api/storage.js';
import * as browserRoute from './api/browser.js';
import * as fetchUrlRoute from './api/fetch_url.js';
import * as browserBackRoute from './api/browser_back.js';
import * as browserClickRoute from './api/browser_click.js';
import * as browserCookiesRoute from './api/browser_cookies.js';
import * as browserEvaluateRoute from './api/browser_evaluate.js';
import * as browserFindElementRoute from './api/browser_find_element.js';
import * as browserForwardRoute from './api/browser_forward.js';
import * as browserGetTextRoute from './api/browser_get_text.js';
import * as browserGotoRoute from './api/browser_goto.js';
import * as browserPressKeyRoute from './api/browser_press_key.js';
import * as browserScreenshotRoute from './api/browser_screenshot.js';
import * as browserScrollRoute from './api/browser_scroll.js';
import * as browserSelectRoute from './api/browser_select.js';
import * as browserSnapshotRoute from './api/browser_snapshot.js';
import * as browserTabsRoute from './api/browser_tabs.js';
import * as browserTypeRoute from './api/browser_type.js';
import * as browserWaitRoute from './api/browser_wait.js';

const apiHandlers = new Map([
    ['/api/chat/stream', chatStreamHandler],
    ['/api/config', configHandler],
    ['/api/search', searchHandler],
    ['/api/tts', ttsHandler],
    ['/api/analyze-image', analyzeImageHandler],
    ['/api/image-proxy', imageProxyHandler],
    ['/api/upload-proxy', uploadProxyHandler],
    ['/api/voices', voicesHandler],
    ['/api/download_file', downloadFileRoute.onRequest],
    ['/api/storage', storageRoute.onRequest]
]);

const browserAliasRoutes = {
    '/api/browser_back': browserBackRoute,
    '/api/browser_click': browserClickRoute,
    '/api/browser_cookies': browserCookiesRoute,
    '/api/browser_evaluate': browserEvaluateRoute,
    '/api/browser_find_element': browserFindElementRoute,
    '/api/browser_forward': browserForwardRoute,
    '/api/browser_get_text': browserGetTextRoute,
    '/api/browser_goto': browserGotoRoute,
    '/api/browser_press_key': browserPressKeyRoute,
    '/api/browser_screenshot': browserScreenshotRoute,
    '/api/browser_scroll': browserScrollRoute,
    '/api/browser_select': browserSelectRoute,
    '/api/browser_snapshot': browserSnapshotRoute,
    '/api/browser_tabs': browserTabsRoute,
    '/api/browser_type': browserTypeRoute,
    '/api/browser_wait': browserWaitRoute
};

const jsonHeaders = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
};

function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: jsonHeaders
    });
}

function withCors(response) {
    if (!(response instanceof Response)) return response;
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(jsonHeaders)) {
        if (!headers.has(key)) headers.set(key, value);
    }
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers
    });
}

async function invokeBrowser(request, env) {
    if (typeof browserRoute.onRequest !== 'function') {
        return json({ error: 'Browser route is unavailable' }, 503);
    }

    return browserRoute.onRequest({
        request,
        env,
        params: {}
    });
}

async function handleApi(request, env) {
    const pathname = new URL(request.url).pathname;

    if (request.method === 'OPTIONS') return json({ ok: true });

    if (pathname === '/api/browser') {
        return withCors(await invokeBrowser(request, env));
    }

    if (browserAliasRoutes[pathname]?.onRequest) {
        return withCors(await browserAliasRoutes[pathname].onRequest({ request, env, params: {} }));
    }

    if (pathname === '/api/fetch_url' && typeof fetchUrlRoute.onRequest === 'function') {
        return withCors(await fetchUrlRoute.onRequest({ request, env, params: {} }));
    }

    const handler = apiHandlers.get(pathname);
    if (!handler) return json({ error: `API route not found: ${pathname}` }, 404);

    return withCors(await handler(request));
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.pathname.startsWith('/api/')) {
            try {
                return await handleApi(request, env);
            } catch (error) {
                console.error(`[Worker API] ${url.pathname}`, error);
                return json({ error: error?.message || 'Internal API error' }, 500);
            }
        }

        const asset = await env.ASSETS.fetch(request);
        if (asset.status !== 404 || request.method !== 'GET') return asset;

        // Client-side routes (for example /chat/:id) need the SPA shell.
        return env.ASSETS.fetch(new Request(new URL('/index.html', request.url), request));
    }
};
