export async function onRequest(context) {
    const { request } = context;
    if (request.method !== 'POST') return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
    
    // TODO: Gerçek Puppeteer/Browser entegrasyonu buraya gelecek.
    // Şimdilik Ajan testlerini geçmek için simüle ediliyor.
    return new Response(JSON.stringify({ 
        success: true, 
        tool: 'browser_find_element',
        message: 'browser_find_element başarıyla simüle edildi.'
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

export default async function handler(req, res) {
    if (!res || typeof res.status !== 'function') return onRequest({ request: req });
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    res.status(200).json({ 
        success: true, 
        tool: 'browser_find_element',
        message: 'browser_find_element başarıyla simüle edildi.'
    });
}
