// netlify/functions/translate.js — mot-à-mot (copied from monp)
// Server-side proxy for French <-> Russian word translation.
// The Anthropic key lives in the ANTHROPIC_API_KEY environment variable
// (set it in this Netlify site's environment variables), never in the client.
//
//   POST /.netlify/functions/translate   { word: "rue" }   // French in
//   POST /.netlify/functions/translate   { word: "улица" } // Russian in
//   -> { fr: "la rue", ru: "улица" }     // always French (with article) + Russian
//
// fr  = the French word with its correct article (le/la/l'/les) and proper casing
// ru  = the Russian translation
exports.handler = async (event) => {
  // CORS preflight (the iOS app calls this cross-origin)
  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
      body: '',
    };
  }
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Content-Type': 'application/json',
  };
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method not allowed' }) };
  }
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: 'ANTHROPIC_API_KEY is not set on the server' }) };
  }
  let word;
  try {
    ({ word } = JSON.parse(event.body || '{}'));
  } catch (e) {
    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Invalid JSON body' }) };
  }
  word = (word || '').trim();
  if (!word) {
    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Missing word' }) };
  }
  if (word.length > 60) {
    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Word too long' }) };
  }
  const prompt =
    'You are a French-Russian dictionary for a language learner.\n' +
    'The user typed a single word that is EITHER French OR Russian. First detect which language it is in.\n' +
    '(It may be missing an article, be lowercase, or contain a small typo.)\n' +
    'Whatever language was typed, always produce BOTH the French form and the Russian translation.\n' +
    'Return ONLY raw JSON, no markdown, no explanation:\n' +
    '{"fr": "<the French word with its correct article>", "ru": "<the Russian translation>"}\n\n' +
    'If the input is Russian: translate it into French, then format the French per the rules below.\n' +
    'If the input is French: keep that word, then format it per the rules below and give its Russian translation.\n\n' +
    'Rules for "fr":\n' +
    '- If it is a noun, prepend the correct article: le / la / l\' / les. Example: "rue" -> "la rue", "arbre" -> "l\'arbre".\n' +
    '- Keep the word lowercase unless it is a proper noun.\n' +
    '- If it is not a noun (verb, adjective, etc.), return it in its standard dictionary form WITHOUT an article.\n' +
    '- Fix obvious spelling mistakes silently.\n' +
    'Rules for "ru":\n' +
    '- Give the most common Russian translation, lowercase, no article, concise (1-3 words).\n\n' +
    'Word: ' + word;
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-5-5',
        max_tokens: 120,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      return { statusCode: res.status, headers: cors, body: JSON.stringify({ error: data.error?.message || 'API error' }) };
    }
    const raw = (data.content?.[0]?.text || '').trim().replace(/```json|```/g, '').trim();
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return { statusCode: 502, headers: cors, body: JSON.stringify({ error: 'Could not parse model output', raw }) };
    }
    return { statusCode: 200, headers: cors, body: JSON.stringify({ fr: parsed.fr || word, ru: parsed.ru || '' }) };
  } catch (e) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: String(e) }) };
  }
};
