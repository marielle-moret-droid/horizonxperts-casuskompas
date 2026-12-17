// De waarden staan in Netlify bij Environment variables:
//   ANTHROPIC_API_KEY                    de sleutel voor Claude
//   CASUSKOMPAS_SHARED_SECRET            de toegangscode voor de website
//   CASUSKOMPAS_CODE_LEIDINGGEVENDEN     de toegangscode voor leidinggevenden
// Elke variabele waarvan de naam begint met CASUSKOMPAS_CODE_ telt als geldige toegangscode.
// Een gewijzigde waarde werkt pas nadat de site opnieuw live is gezet. Laatst gedaan: 17 december 2026, 20.50 uur.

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

function geldigeCodes() {
  return Object.keys(process.env)
    .filter((naam) => naam === 'CASUSKOMPAS_SHARED_SECRET' || naam.startsWith('CASUSKOMPAS_CODE_'))
    .map((naam) => (process.env[naam] || '').trim())
    .filter((code) => code !== '');
}

function codeKlopt(ontvangen, codes) {
  let code;
  try {
    code = decodeURIComponent(ontvangen).trim();
  } catch {
    return false;
  }
  const hash = (tekst) => createHash('sha256').update(tekst).digest();
  const ingevuld = hash(code);
  return codes.map((geldig) => timingSafeEqual(ingevuld, hash(geldig))).includes(true);
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  if (event.httpMethod !== 'POST') {
    return json(405, { error: { message: 'Method not allowed' } });
  }

  // Zonder ingestelde toegangscode blijft de tool dicht, zodat niemand ongemerkt op onze kosten werkt.
  const codes = geldigeCodes();
  if (codes.length === 0) {
    return json(503, { error: { message: 'Er is nog geen toegangscode ingesteld.' } });
  }
  const headers = event.headers || {};
  const ontvangen = headers['x-casuskompas-key'] || headers['X-Casuskompas-Key'] || '';
  if (!codeKlopt(ontvangen, codes)) {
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
