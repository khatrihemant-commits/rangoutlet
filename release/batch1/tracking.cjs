const tracking = new Set(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid']);
module.exports = function trackingOnly(query) {
  return query.split('&').every(pair => {
    const eq = pair.indexOf('=');
    return eq > 0 && tracking.has(pair.slice(0, eq)) && /^[A-Za-z0-9_.~+%-]+$/.test(pair.slice(eq+1)) && !/%(?![0-9a-fA-F]{2})/.test(pair.slice(eq+1));
  });
};
