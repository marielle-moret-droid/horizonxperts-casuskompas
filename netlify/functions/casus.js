// ANTHROPIC_API_KEY en CASUSKOMPAS_SHARED_SECRET staan in Netlify bij Environment variables.
// Een gewijzigde waarde werkt pas nadat de site opnieuw live is gezet. Laatst gewijzigd: 17 december 2026.
const { createHash, timingSafeEqual } = require('node:crypto');

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-casuskompas-key',
  'Access-Control-Expose-Headers': 'x-casuskompas-fout',
};

function json(statusCode, obj) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json', ...CORS_HEADERS },
    body: JSON.stringify(obj),
  };
}

function codeKlopt(ontvangen, verwacht) {
  let code;
  try {
    code = decodeURIComponent(ontvangen);
  } catch {
    return false;
  }
  const hash = (tekst) => createHash('sha256').update(tekst).digest();
  return timingSafeEqual(hash(code), hash(verwacht.trim()));
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  if (event.httpMethod !== 'POST') {
    return json(405, { error: { message: 'Method not allowed' } });
  }

  // Zonder ingestelde toegangscode blijft de tool dicht, zodat niemand ongemerkt op onze kosten werkt.
  const verwacht = process.env.CASUSKOMPAS_SHARED_SECRET;
  if (!verwacht) {
    return json(503, { error: { message: 'Er is nog geen toegangscode ingesteld.' } });
  }
  const headers = event.headers || {};
  const ontvangen = headers['x-casuskompas-key'] || headers['X-Casuskompas-Key'] || '';
  if (!codeKlopt(ontvangen, verwacht)) {
    const antwoord = json(401, { error: { message: 'De toegangscode klopt niet.' } });
    antwoord.headers['x-casuskompas-fout'] = 'code';
    return antwoord;
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return json(400, { error: { message: 'Invalid JSON body' } });
  }

  const { system, messages } = body;
  if (typeof system !== 'string' || !Array.isArray(messages) || messages.length === 0) {
    return json(400, { error: { message: '"system" (string) en "messages" (niet-lege array) zijn verplicht' } });
  }

  let anthropicRes;
  try {
    anthropicRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-opus-5',
        max_tokens: 2048,
        system,
        messages,
      }),
    });
  } catch (err) {
    return json(502, { error: { message: 'Kon Anthropic API niet bereiken: ' + err.message } });
  }

  const data = await anthropicRes.json();
  return json(anthropicRes.status, data);
};
