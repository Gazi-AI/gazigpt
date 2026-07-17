export const config = {
  runtime: 'edge',
};

export default async function handler(req) {
  try {
    const url = new URL(req.url);
    const query = url.searchParams.get('q');

    if (!query) {
      return new Response(JSON.stringify({ error: 'No query provided' }), { status: 400 });
    }

    // Fetch DuckDuckGo Lite
    const ddgRes = await fetch(`https://lite.duckduckgo.com/lite/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
      },
      body: `q=${encodeURIComponent(query)}`
    });

    const html = await ddgRes.text();
    
    const decodeHtml = (value) => String(value || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
      .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
      .replace(/\s+/g, ' ')
      .trim();

    // Keep title, URL and snippet together. The previous implementation
    // returned snippets only, so the agent could not open an authoritative
    // page and read the actual benchmark values.
    const anchors = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)]
      .map(match => {
        const attrs = match[1] || '';
        const className = attrs.match(/\bclass=['"]([^'"]+)['"]/i)?.[1] || '';
        const href = attrs.match(/\bhref=['"]([^'"]+)['"]/i)?.[1] || '';
        return { className, href, title: decodeHtml(match[2]) };
      })
      .filter(item => item.href && /result-(?:link|title|url)/i.test(item.className));

    const snippets = [...html.matchAll(/<([a-z0-9]+)\b[^>]*class=['"][^'"]*result-snippet[^'"]*['"][^>]*>([\s\S]*?)<\/\1>/gi)]
      .map(match => decodeHtml(match[2]))
      .filter(Boolean);

    const sources = snippets.slice(0, 5).map((snippet, index) => {
      const link = anchors[index] || {};
      return {
        title: link.title || `Arama sonucu ${index + 1}`,
        url: link.href || '',
        snippet
      };
    });

    if (sources.length === 0) {
        // Fallback to Wikipedia logic if DDG blocks or fails
        const wikiRes = await fetch(`https://tr.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&utf8=&format=json&origin=*`);
        const wikiData = await wikiRes.json();
        if (wikiData.query?.search?.length > 0) {
            sources.push(...wikiData.query.search.slice(0, 5).map(item => ({
              title: item.title,
              url: `https://tr.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`,
              snippet: decodeHtml(item.snippet)
            })));
        }
    }

    const formattedResults = sources.map((item, index) => [
      `${index + 1}. ${item.title}`,
      item.url ? `URL: ${item.url}` : '',
      item.snippet
    ].filter(Boolean).join('\n')).join('\n\n');

    return new Response(JSON.stringify({ query, results: formattedResults, sources }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*'
      },
    });

  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }
}
