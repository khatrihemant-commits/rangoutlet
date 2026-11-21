const lookup = require('../release/batch1/map');
module.exports = function router(previewOrigin, arenaOrigin) {
  // Host alone never selects a destination. Known preview origins simulate www;
  // explicit historical authorities are exercised locally, not through public DNS.
  const hosts = new Set(['rangoutlet.com','www.rangoutlet.com',new URL(previewOrigin).host]);
  if (arenaOrigin) hosts.add(new URL(arenaOrigin).host);
  return (method, host, rawTarget) => (method === 'GET' || method === 'HEAD') && hosts.has((host || '').toLowerCase())
    ? lookup(rawTarget) : null;
};
