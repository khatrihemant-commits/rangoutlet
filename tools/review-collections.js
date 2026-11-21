// Used only by the password-protected review server. No prefix fallback, guessed
// memberships, inventory imports, redirects, or changes to the production sitemap.
const { collections } = require('../rangoutlet-historical-clothing-collections.json');
const catalog = new Map(require('../assets/catalog.json').map(p => [p.id, p]));
const { shell, photo } = require('../server/discovery');
const { escape: e } = require('../server/information');
const productPage = require('./review-products');
const pages = new Map(), redirects = new Map();
for (const collection of collections) {
  if (!collection.members.length || collection.restoration !== 'isolated_preview_same_path') continue;
  const cards = [];
  for (const member of collection.members) {
    const p = catalog.get(member.catalogId);
    if (member.catalogId && (!p || p.title !== member.title)) throw Error('Historical collection identity needs review: ' + member.path);
    const state = p ? (p.status === 'archived' ? 'Archived catalogue piece' : 'In the clothing catalogue') : 'Historical listing only';
    cards.push(`<a class="piece-card" href="${e(member.path)}">${p ? photo(p) : ''}<small>${state}</small><strong>${e(member.title)}</strong></a>`);
    const target = '/products/' + member.handle;
    if (member.path !== collection.path + target || !p || !productPage(target)?.includes(`data-catalog-id="${e(p.id)}"`) || redirects.has(member.path))
      throw Error('Unverified nested redirect: ' + member.path);
    redirects.set(member.path, target);
  }
  pages.set(collection.path, shell(collection.title, 'Collection archive · Preview',
    'Pieces documented in historical RangOutlet records. This selection is not a complete inventory or a statement of current availability.',
    `<div class="piece-grid">${cards.join('')}</div>`));
}
module.exports = path => pages.get(path) ?? null;
module.exports.redirect = path => redirects.get(path) ?? null;
