'use strict';

const LEAK_PATTERNS = [
  // AWS — must start with AKIA exactly
  { name: 'AWS Access Key',  re: /\bAKIA[0-9A-Z]{16}\b/ },
  // AWS secret — only flag if preceded by secret/key context keyword
  { name: 'AWS Secret Key',  re: /(?:aws_secret|SecretAccessKey)[=:"\s]+([A-Za-z0-9+/]{40})/ },
  { name: 'Private Key',     re: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  // Bearer only — not supabase apikey query param
  { name: 'Bearer Token',    re: /Authorization:\s*Bearer\s+[A-Za-z0-9\-._~+/]{20,}=*/i },
  // Supabase key — only flag if it appears in a non-Authorization context (e.g. hardcoded in code)
  // Skip apikey= query params — those are expected public anon keys
  { name: 'Supabase Key',    re: /(?:supabaseKey|SUPABASE_KEY|service_role)[=:"\s]+eyJ[A-Za-z0-9_-]{30,}/ },
  { name: 'Firebase Key',    re: /AIza[0-9A-Za-z\-_]{35}/ },
  { name: 'Stripe Live Key', re: /\bsk_live_[0-9a-zA-Z]{24,}\b/ },
  { name: 'Stripe Test Key', re: /\bsk_test_[0-9a-zA-Z]{24,}\b/ },
  { name: 'GitHub Token',    re: /\bghp_[A-Za-z0-9]{36}\b/ },
  // Password — only in JSON payloads with actual values, not variable names
  { name: 'Password Field',  re: /[\"']password[\"']\s*:\s*[\"'][^\"']{6,}[\"']/ },
  // Credit card — must match Luhn-like structure with separators
  { name: 'Credit Card',     re: /\b(?:4[0-9]{3}[- ]?[0-9]{4}[- ]?[0-9]{4}[- ]?[0-9]{4}|5[1-5][0-9]{2}[- ]?[0-9]{4}[- ]?[0-9]{4}[- ]?[0-9]{4})\b/ },
  { name: 'US SSN',          re: /\b\d{3}[-]\d{2}[-]\d{4}\b/ },
  // JWT — only flag if it's a 3-part JWT outside of expected supabase/auth URLs
  { name: 'JWT (non-auth)',  re: /(?<![?&=])eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}(?!\w)/ },
  { name: 'Twilio SID',      re: /\bAC[a-fA-F0-9]{32}\b/ },
  { name: 'Sendgrid Key',    re: /\bSG\.[A-Za-z0-9_\-]{22,}\.[A-Za-z0-9_\-]{22,}\b/ },
  { name: 'OpenAI Key',      re: /\bsk-[A-Za-z0-9]{32,}\b/ },
];

// URLs that are expected to contain tokens — skip scanning their query strings
const SAFE_URL_PATTERNS = [
  /supabase\.co\/realtime/,
  /supabase\.co\/rest/,
  /supabase\.co\/auth/,
  /supabase\.co\/storage/,
  /googleapis\.com/,
  /localhost:\d+\/ingest/,
];

class SecurityScanner {
  scan(text) {
    if (!text || typeof text !== 'string' || text.length > 20000) return null;
    // Skip scanning known-safe infrastructure URLs
    for (const safe of SAFE_URL_PATTERNS) {
      if (safe.test(text) && text.length < 500) return null;
    }
    for (const p of LEAK_PATTERNS) {
      if (p.re.test(text)) return p.name;
    }
    return null;
  }

  scanEvent(event) {
    // Don't scan API call URLs — apikey in query params is expected
    if (event.type === 'api') return null;

    const fields = [
      event.message,
      event.stack,
    ];
    // Only scan data/context if they look like code output, not network payloads
    const dataStr = JSON.stringify(event.data || {});
    if (!dataStr.includes('supabase') && !dataStr.includes('realtime')) {
      fields.push(dataStr);
    }
    for (const f of fields) {
      const leak = this.scan(f);
      if (leak) return leak;
    }
    return null;
  }
}

module.exports = SecurityScanner;
