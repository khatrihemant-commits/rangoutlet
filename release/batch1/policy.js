// Opt-in RC only. Split before decoding: no alias normalization or untrusted destination building.
const lookup = require('./map');
const hosts = new Set(['rangoutlet.com', 'www.rangoutlet.com']);
const tracking = new Set(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid']);
exports.acceptHost = host => hosts.has((host || '').toLowerCase());
exports.destination = (method, raw) => {
  if (method !== 'GET' && method !== 'HEAD') return null;
  const i = raw.indexOf('?');
  if (i < 0) return lookup(raw);
  const destination = lookup(raw.slice(0, i));
  if (!destination) return null;
  // Literal, lower-case keys only. Reject ambiguous separators/encodings rather than
  // treating an identity selection as marketing. Never forward query values across sites.
  const valid = raw.slice(i + 1).split('&').every(pair => {
    const eq = pair.indexOf('=');
    return eq > 0 && tracking.has(pair.slice(0, eq)) && /^[A-Za-z0-9_.~+%-]+$/.test(pair.slice(eq+1)) && !/%(?![0-9a-fA-F]{2})/.test(pair.slice(eq+1));
  });
  return valid ? destination : null;
};
