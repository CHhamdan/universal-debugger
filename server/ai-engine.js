'use strict';
const https = require('https');
const http = require('http');

const PROVIDER = process.env.FLOWGUARD_AI_PROVIDER || 'ollama'; // 'ollama' | 'openai' | 'gemini'
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const OPENAI_KEY = process.env.OPENAI_API_KEY || '';
const GEMINI_KEY = process.env.GEMINI_API_KEY || '';

/**
 * AI Fix Suggestion Engine
 * On error events, sends stack trace + context to AI and returns a fix suggestion.
 */
class AIEngine {
  static async suggestFix(event) {
    if (!event || event.severity !== 'error' && event.severity !== 'critical') return null;

    const prompt = buildPrompt(event);

    try {
      if (PROVIDER === 'ollama') return await ollamaComplete(prompt);
      if (PROVIDER === 'openai' && OPENAI_KEY) return await openaiComplete(prompt);
      if (PROVIDER === 'gemini' && GEMINI_KEY) return await geminiComplete(prompt);
    } catch (e) {
      return null;
    }
    return null;
  }
}

function buildPrompt(event) {
  return `You are a senior software debugger. Analyze this error and give a SHORT, actionable fix suggestion (max 5 lines of code or text).

Error Type: ${event.type}
Source: ${event.source || 'web'}
Message: ${event.message || ''}
Route: ${event.context && event.context.route || ''}
Stack Trace:
${(event.stack || 'no stack').slice(0, 500)}

Respond with ONLY: 1 sentence explaining the likely cause, then 1-5 lines of code or config fix. No preamble.`;
}

async function ollamaComplete(prompt) {
  return new Promise((resolve) => {
    const body = JSON.stringify({ model: 'mistral', prompt, stream: false });
    const req = http.request(OLLAMA_URL + '/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    }, (res) => {
      let data = '';
      res.on('data', d => data += d);
      res.on('end', () => {
        try { resolve(JSON.parse(data).response || null); }
        catch (e) { resolve(null); }
      });
    });
    req.on('error', () => resolve(null));
    req.setTimeout(8000, () => { req.destroy(); resolve(null); });
    req.write(body);
    req.end();
  });
}

async function openaiComplete(prompt) {
  return new Promise((resolve) => {
    const body = JSON.stringify({
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 250,
    });
    const req = https.request('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + OPENAI_KEY,
        'Content-Length': Buffer.byteLength(body),
      }
    }, (res) => {
      let data = '';
      res.on('data', d => data += d);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve(parsed.choices && parsed.choices[0] && parsed.choices[0].message && parsed.choices[0].message.content || null);
        } catch (e) { resolve(null); }
      });
    });
    req.on('error', () => resolve(null));
    req.setTimeout(10000, () => { req.destroy(); resolve(null); });
    req.write(body);
    req.end();
  });
}

async function geminiComplete(prompt) {
  return new Promise((resolve) => {
    const body = JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] });
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_KEY}`;
    const req = https.request(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    }, (res) => {
      let data = '';
      res.on('data', d => data += d);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          const text = parsed.candidates && parsed.candidates[0] && parsed.candidates[0].content && parsed.candidates[0].content.parts && parsed.candidates[0].content.parts[0].text;
          resolve(text || null);
        } catch (e) { resolve(null); }
      });
    });
    req.on('error', () => resolve(null));
    req.setTimeout(10000, () => { req.destroy(); resolve(null); });
    req.write(body);
    req.end();
  });
}

module.exports = AIEngine;
