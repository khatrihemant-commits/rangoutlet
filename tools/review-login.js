// Isolated preview only: a first-party form for browsers that suppress Basic auth prompts.
const { randomBytes, createHmac, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
module.exports = function reviewLogin(origin, matchesPassword, arenaOrigin) {
  const secure = origin.protocol === 'https:';
  const name = secure ? '__Host-rangReview' : 'rangReview';
  const sessions = new Map();
  const lifetime = 4 * 60 * 60;
  const signingKey = randomBytes(32);
  function signature(time) {
    return createHmac('sha256', signingKey).update(time).digest('hex');
  }
  function issuedForm(ticket) {
    const [time, mac] = (ticket || '').split('.');
    return /^\d{13}$/.test(time) && /^[0-9a-f]{64}$/.test(mac) &&
      Number(time) <= Date.now() && Number(time) > Date.now() - 30 * 60 * 1000 &&
      timingSafeEqual(Buffer.from(mac), Buffer.from(signature(time)));
  }
  function form(res, invalid = false, notice = '') {
    const time = String(Date.now());
    res.writeHead(invalid ? 401 : 200, { 'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'self' https://arena.ai https://*.arena.ai https://*.arena.site https://lmarena.ai https://*.lmarena.ai", 'Referrer-Policy': 'same-origin' });
    res.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Private RangOutlet preview</title><link rel="icon" href="data:,"><main><h1>Private RangOutlet preview</h1>${invalid ? '<p>That password didn’t match. Copy the preview password and try again.</p>' : ''}<p role="status">${notice}</p><form method="post" action="/review-login"><input type="hidden" name="ticket" value="${time}.${signature(time)}"><label>Preview password <input type="password" name="password" autocomplete="current-password" required></label> <button>Open preview</button><p>Can’t open the full store? Use the same preview password to browse without a session cookie.</p><button type="submit" name="mode" value="catalogue">Browse catalogue only</button></form></main></html>`);
  }
  return {
    accepts(cookie = '') {
      const token = cookie.split(';').map(s => s.trim()).find(s => s.startsWith(name + '='))?.slice(name.length + 1);
      return sessions.get(token) > Date.now();
    },
    async handle(req, res) {
      if (req.method === 'GET' && req.url === '/review-session-check') {
        if (this.accepts(req.headers.cookie)) return res.writeHead(303, { Location: '/' }).end();
        return form(res, false, 'The preview session cookie did not reach the store. Use Browse catalogue only below, or open the preview in a separate tab for cart and checkout.');
      }
      if (req.method === 'GET') return form(res);
      if (req.method !== 'POST') return res.writeHead(405, { Allow: 'GET, POST' }).end();
      if (req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') return res.writeHead(415).end();
      let body = '', size = 0;
      try {
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 2048) return res.writeHead(413).end();
          body += chunk.toString('ascii');
        }
      } catch { return res.destroy(); }
      const fields = new URLSearchParams(body);
      const from = req.headers.origin;
      const known = from === origin.origin || (arenaOrigin && from === arenaOrigin);
      // Arena may sandbox the form (opaque origin) or assign a new preview host.
      // In that case require proof the browser read this instance's login page.
      if (!known && !((!from || from === 'null' || /^https:\/\/sbx-[a-z0-9-]+\.arena\.site$/.test(from)) && issuedForm(fields.get('ticket')))) {
        res.statusCode = 403;
        return res.end('This sign-in form is out of date. Refresh the preview panel and try again.');
      }
      if (!matchesPassword(fields.get('password') || '')) return form(res, true);
      if (fields.get('mode') === 'catalogue') {
        res.writeHead(200, {'Content-Type':'text/html; charset=utf-8', 'Referrer-Policy':'no-referrer'});
        return fs.createReadStream(path.join(__dirname, '..', 'RangOutlet-Catalogue.html')).on('error', () => res.destroy()).pipe(res);
      }
      const token = randomBytes(32).toString('hex');
      if (sessions.size >= 64) sessions.delete(sessions.keys().next().value);
      sessions.set(token, Date.now() + lifetime * 1000);
      res.writeHead(303, { Location: '/review-session-check', 'Set-Cookie': `${name}=${token}; Path=/; Max-Age=${lifetime}; HttpOnly; ${secure ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Strict'}` }).end();
    }
  };
};
