import puppeteer from '@cloudflare/puppeteer';

// Keep a browser/page alive between separate tool requests.
const browserSessions = new Map();
const captchaWaiters = new Map();

function looksLikeCaptcha(text = '') {
    return /captcha|recaptcha|verify you are human|prove you are human|i am not a robot|robot check|gÃ¼venlik doÄŸrulamasÄ±/i.test(text);
}

function waitForCaptchaResume(sessionId) {
    const existing = captchaWaiters.get(sessionId);
    if (existing) return existing.promise;
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    captchaWaiters.set(sessionId, { promise, resolve });
    return promise;
}

// Cloudflare verification pages often do not contain the word CAPTCHA.
// Keep these signals in the same handoff path.
function isVerificationPage(text = '') {
    return /captcha|recaptcha|hcaptcha|verify you are human|prove you are human|i am not a robot|robot check|cloudflare|checking your browser|just a moment|access denied|enable javascript/i.test(text);
}

async function launchSession(sessionId, env) {
    let browser;
    if (env.MYBROWSER && typeof env.MYBROWSER.fetch === 'function') {
        browser = await puppeteer.launch(env.MYBROWSER);
    } else {
        const localPuppeteer = (await import('puppeteer-core')).default;
        const fs = (await import('fs')).default;
        let executablePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
        if (!fs.existsSync(executablePath)) executablePath = "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
        // Local runs stay visible so the user can solve a CAPTCHA manually.
        // Set GAZIGPT_BROWSER_HEADLESS=true when a visible window is not wanted.
        const headless = process.env.GAZIGPT_BROWSER_HEADLESS !== 'false';
        browser = await localPuppeteer.launch({ executablePath, headless, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--hide-scrollbars', '--mute-audio'] });
    }
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
    await page.evaluateOnNewDocument(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        window.chrome = { runtime: {} };
        Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3] });
        Object.defineProperty(navigator, 'languages', { get: () => ['tr-TR', 'tr', 'en-US', 'en'] });
    });
    const session = { browser, page, lastUsed: Date.now() };
    browserSessions.set(sessionId, session);
    return session;
}

async function closeSession(sessionId) {
    const session = browserSessions.get(sessionId);
    if (!session) return;
    browserSessions.delete(sessionId);
    await session.browser.close().catch(() => {});
}

function withTimeout(task, milliseconds, fallback) {
    return Promise.race([
        task,
        new Promise(resolve => setTimeout(() => resolve(fallback), milliseconds))
    ]);
}

export default async function(req, res) {
    const context = {
        request: {
            method: req.method,
            json: async () => req.body || {}
        },
        env: process.env || {}
    };
    try {
        const response = await onRequest(context);
        const data = await response.json();
        res.status(response.status || 200).json(data);
    } catch(e) {
        res.status(500).json({ error: e.message });
    }
}

export async function onRequest(context) {
    const { request, env } = context;

    if (request.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
    }

    let body;
    try {
        body = await request.json();
    } catch (err) {
        return new Response(JSON.stringify({ error: 'Invalid JSON body' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }

    const action = body.action; // 'goto', 'click', 'read' vs.
    const sessionId = body.sessionId || 'default';
    const url = body.url;
    const selector = body.selector;

    if (!action) {
        return new Response(JSON.stringify({ error: 'Action is required' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }

    let browser = null;
    let activePage = null;
    try {
        if (action === 'close') {
            await closeSession(sessionId);
            return new Response(JSON.stringify({ ok: true, closed: true, sessionId }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }

        if (action === 'captcha_resume' || action === 'captcha_cancel') {
            const waiter = captchaWaiters.get(sessionId);
            if (waiter) {
                captchaWaiters.delete(sessionId);
                const session = browserSessions.get(sessionId);
                if (session && action === 'captcha_resume') session.keepCurrentPage = true;
                waiter.resolve(action === 'captcha_cancel' ? { cancelled: true } : { resumed: true });
            }
            return new Response(JSON.stringify({ ok: true, resumed: action === 'captcha_resume', cancelled: action === 'captcha_cancel', sessionId }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }

        if (action === 'captcha_release') {
            const session = browserSessions.get(sessionId);
            if (session) {
                session.verificationRequired = false;
                session.keepCurrentPage = false;
            }
            return new Response(JSON.stringify({ ok: true, released: true, sessionId }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }

        if (action === 'captcha_wait') {
            const result = await waitForCaptchaResume(sessionId);
            return new Response(JSON.stringify({ ok: true, ...result, sessionId }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }

        const session = browserSessions.get(sessionId) || await launchSession(sessionId, env);
        session.lastUsed = Date.now();
        browser = session.browser;
        const page = session.page;
        const protectedActions = ['goto', 'click', 'read', 'type', 'press'];
        if (session.verificationRequired && protectedActions.includes(action)) {
            return new Response(JSON.stringify({
                captcha: true,
                captchaMessage: 'CAPTCHA doğrulaması tamamlanmadan sayfa işlemi engellendi.',
                screenshot: await withTimeout(page.screenshot({ type: 'jpeg', quality: 88, encoding: 'base64' }).then(data => `data:image/jpeg;base64,${data}`), 5000, ''),
                url: page.url()
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        const navigateIfNeeded = async (targetUrl) => {
            if (session.keepCurrentPage) {
                session.keepCurrentPage = false;
                return;
            }
            const currentUrl = page.url();
            let sameOrigin = false;
            try { sameOrigin = currentUrl !== 'about:blank' && new URL(currentUrl).origin === new URL(targetUrl).origin; } catch (_) {}
            if (!sameOrigin || currentUrl !== targetUrl) {
                await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
            }
        };
        activePage = page;

        const capturePage = async () => `data:image/jpeg;base64,${await page.screenshot({ type: 'jpeg', quality: 88, encoding: 'base64' })}`;

        if (action === 'captcha_pointer') {
            const start = body.start || { x: body.x, y: body.y };
            const end = body.end || start;
            const sx = Number(start.x);
            const sy = Number(start.y);
            const ex = Number(end.x);
            const ey = Number(end.y);
            if (![sx, sy, ex, ey].every(Number.isFinite)) throw new Error('GeÃ§ersiz CAPTCHA koordinatÄ±');
            // Serialize pointer gestures and always release the button. A
            // re-render can otherwise send overlapping pointerup/down calls.
            session.pointerQueue = (session.pointerQueue || Promise.resolve()).catch(() => {}).then(async () => {
                await page.mouse.up().catch(() => {});
                await page.mouse.move(sx, sy);
                if (Math.abs(ex - sx) + Math.abs(ey - sy) < 8) {
                    await page.mouse.click(ex, ey);
                } else {
                    try {
                        await page.mouse.down();
                        await page.mouse.move(ex, ey, { steps: 18 });
                    } finally {
                        await page.mouse.up().catch(() => {});
                    }
                }
            });
            await session.pointerQueue;
            return new Response(JSON.stringify({ ok: true, screenshot: await capturePage(), url: page.url() }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }

        if (action === 'captcha_type') {
            await page.keyboard.type(String(body.text || ''), { delay: 35 });
            return new Response(JSON.stringify({ ok: true, screenshot: await capturePage(), url: page.url() }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }

        /*
        if (env.MYBROWSER && typeof env.MYBROWSER.fetch === 'function') {
            console.log(`[Browser] Launching Cloudflare Browser for action: ${action}`);
            browser = await puppeteer.launch(env.MYBROWSER);
        } else {
            console.log(`[Browser] Local dev detected! Falling back to local Chrome via puppeteer-core.`);
            const localPuppeteer = (await import('puppeteer-core')).default;
            const fs = (await import('fs')).default;
            
            let executablePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
            if (!fs.existsSync(executablePath)) {
                executablePath = "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";
            }

            browser = await localPuppeteer.launch({
                executablePath: executablePath,
                headless: "new",
                args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--hide-scrollbars', '--mute-audio']
            });
        }
        const page = await browser.newPage();
        */
        
        // Ã‡erÃ§eveye tam uymasÄ± iÃ§in ekran boyutunu (1280x800) ayarlÄ±yoruz.
        await page.setViewport({ width: 1280, height: 800 });
        
        // === BOT BYPASS OPTÄ°MÄ°ZASYONLARI ===
        await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
        await page.evaluateOnNewDocument(() => {
            Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
            window.chrome = { runtime: {} };
            Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3] });
            Object.defineProperty(navigator, 'languages', { get: () => ['tr-TR', 'tr', 'en-US', 'en'] });
            const originalQuery = window.navigator.permissions.query;
            window.navigator.permissions.query = (parameters) => (
                parameters.name === 'notifications' ?
                    Promise.resolve({ state: Notification.permission }) :
                    originalQuery(parameters)
            );
        });

        // Ekranda fareyi (Cursor) gÃ¶stermek iÃ§in yardÄ±mcÄ± fonksiyon
        const injectCursor = async (selector = null) => {
            await page.evaluate((sel) => {
                let x = Math.random() * (window.innerWidth - 100) + 50;
                let y = Math.random() * (window.innerHeight - 100) + 50;
                if (sel) {
                    const el = document.querySelector(sel);
                    if (el) {
                        const rect = el.getBoundingClientRect();
                        x = rect.x + rect.width / 2;
                        y = rect.y + rect.height / 2;
                    }
                }
                const cursor = document.createElement('div');
                cursor.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M5.5 3.21V20.8c0 .45.54.67.85.35l4.86-4.86a.5.5 0 0 1 .35-.15h6.87c.45 0 .67-.54.35-.85L6.35 2.86a.5.5 0 0 0-.85.35Z" fill="black" stroke="white" stroke-width="1.5"/></svg>';
                cursor.style.position = 'fixed';
                cursor.style.left = x + 'px';
                cursor.style.top = y + 'px';
                cursor.style.zIndex = '2147483647';
                cursor.style.pointerEvents = 'none';
                cursor.style.filter = 'drop-shadow(2px 2px 4px rgba(0,0,0,0.5))';
                document.body.appendChild(cursor);
            }, selector);
        };
        
        // GÃ¶rsel ve Video engellemesi (setRequestInterception) KADIRILDI! 
        // ArtÄ±k ajan sayfalarÄ± gÃ¶rselleriyle birlikte tam olarak yÃ¼kleyebilecek.
        
        // Retry DOM reads because some hotel sites keep redirecting after
        // DOMContentLoaded and destroy Puppeteer's execution context.
        const readPageText = async (limit = 2500) => {
            let lastError = null;
            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    await page.waitForFunction(() => Boolean(document.documentElement), { timeout: 8000 }).catch(() => {});
                    return await page.evaluate((maxLength) => {
                        const text = document.body?.innerText || document.documentElement?.innerText || '';
                        return text.replace(/\s+/g, ' ').trim().substring(0, maxLength);
                    }, limit);
                } catch (error) {
                    lastError = error;
                    await new Promise(resolve => setTimeout(resolve, 750));
                }
            }
            throw lastError || new Error('Sayfa metni okunamadÄ±');
        };

        let result = {};

        if (action === 'goto') {
            if (!url) throw new Error('URL is required for goto');
            console.log(`[Browser] Going to ${url}`);
            
            await navigateIfNeeded(url);
            // Dinamik yÃ¼klenen (lazy load) resimlerin gÃ¶rÃ¼nmesi iÃ§in Ã§ok kÄ±sa bir bekleme:
            await new Promise(r => setTimeout(r, 2500));
            
            const textContent = await readPageText(2500);
            await injectCursor().catch(() => {});
            const screenshot = await page.screenshot({ type: 'jpeg', quality: 88, encoding: 'base64' });
            
            result = {
                text: textContent,
                screenshot: `data:image/jpeg;base64,${screenshot}`,
                url: page.url()
            };
        } 
        else if (action === 'click') {
            if (!url || !selector) throw new Error('URL and selector required for click');
            await navigateIfNeeded(url);
            
            await Promise.all([
                page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 5000 }).catch(() => {}),
                page.click(selector).catch(e => console.log('Click error:', e.message))
            ]);

            // Yeni sayfadaki resimlerin gelmesi iÃ§in kÄ±sa bekleme
            await new Promise(r => setTimeout(r, 2500));

            const textContent = await readPageText(2500);
            await injectCursor().catch(() => {}); // Click sonrasÄ± yeni sayfanÄ±n rastgele bir yerinde dursun
            const screenshot = await page.screenshot({ type: 'jpeg', quality: 88, encoding: 'base64' });
            
            result = {
                text: textContent,
                screenshot: `data:image/jpeg;base64,${screenshot}`,
                url: page.url()
            };
        }
        else if (action === 'read') {
            if (!url) throw new Error('URL is required for read');
            await navigateIfNeeded(url);
            const textContent = await readPageText(2500);
            result = { text: textContent, url: page.url() };
        }
        else if (action === 'read_current') {
            const textContent = await withTimeout(readPageText(2500), 10000, '');
            const screenshot = await withTimeout(capturePage(), 5000, '');
            result = { text: textContent, screenshot, url: page.url(), ...(textContent ? {} : { warning: 'Sayfa metni zamanında okunamadı.' }) };
        }
        else if (action === 'type') {
            if (!url || !selector || !body.text) throw new Error('URL, selector, and text required for type');
            await navigateIfNeeded(url);
            await page.type(selector, body.text, { delay: 50 }).catch(e => console.log('Type error:', e.message));
            await injectCursor(selector).catch(() => {});
            const screenshot = await page.screenshot({ type: 'jpeg', quality: 88, encoding: 'base64' });
            result = { text: "YazÄ± yazÄ±ldÄ±.", screenshot: `data:image/jpeg;base64,${screenshot}`, url: page.url() };
        }
        else if (action === 'press') {
            if (!url || !body.key) throw new Error('URL and key required for press');
            await navigateIfNeeded(url);
            await page.keyboard.press(body.key).catch(e => console.log('Press error:', e.message));
            await injectCursor().catch(() => {});
            const screenshot = await page.screenshot({ type: 'jpeg', quality: 88, encoding: 'base64' });
            result = { text: `TuÅŸa basÄ±ldÄ±: ${body.key}`, screenshot: `data:image/jpeg;base64,${screenshot}`, url: page.url() };
        }
        else {
            throw new Error(`Unknown action: ${action}`);
        }

        const pageTitle = await page.title().catch(() => '');
        const captchaDom = await page.evaluate(() => {
            const nodes = document.querySelectorAll('iframe, [class*="captcha" i], [id*="captcha" i]');
            return Array.from(nodes).some(node => {
                const rect = node.getBoundingClientRect();
                const style = getComputedStyle(node);
                const source = node.getAttribute('src') || '';
                const visible = rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
                return visible && (source.includes('recaptcha') || source.includes('hcaptcha') || /captcha/i.test(node.outerHTML));
            });
        }).catch(() => false);
        if (captchaDom || looksLikeCaptcha(`${result.text || ''} ${result.url || ''} ${pageTitle}`) || isVerificationPage(`${result.text || ''} ${result.url || ''} ${pageTitle}`)) {
            session.verificationRequired = true;
            result.captcha = true;
            result.captchaMessage = 'CAPTCHA tespit edildi. KullanÄ±cÄ± doÄŸrulamasÄ± gerekiyor.';
        } else if (action === 'read_current') {
            session.verificationRequired = false;
        }
        return new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json' } });

    } catch (error) {
        console.error("[Browser API Error]", error);
        const verification = isVerificationPage(error.message || '');
        let screenshot = '';
        if (verification && activePage) {
            screenshot = `data:image/jpeg;base64,${await activePage.screenshot({ type: 'jpeg', quality: 88, encoding: 'base64' }).catch(() => '')}`;
        }
        return new Response(JSON.stringify({ error: error.message, ...(verification ? { captcha: true, captchaMessage: 'Güvenlik doğrulaması/Cloudflare sayfası tespit edildi.', screenshot } : {}) }), { status: verification ? 200 : 500, headers: { 'Content-Type': 'application/json' } });
    }
}
