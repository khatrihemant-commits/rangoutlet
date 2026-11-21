#!/usr/bin/env bash
set -euo pipefail
rm -rf public
mkdir -p public/_private
cp admin.html public/_private/admin.html
cp index.html shop.html public/
cp -r assets images img public/ 2>/dev/null || cp -r assets public/
[ -d content ] && cp -r content public/ || true
# Generate the Worker-facing normalized catalog (source of truth remains assets/catalog.json).
node -e "const fs=require('fs');const c=require('./assets/catalog.json');const out=c.map(p=>{const v=p.variants[0]||{};return{id:p.id,slug:p.id,name:p.title,brand:p.vendor,type:p.type,category:p.type,size:(v.options||[]).filter(Boolean).join(' / '),price:v.price||0,image:p.photos[0]?.local||p.photos[0]?.src||'',status:p.status}});fs.writeFileSync('public/products.json',JSON.stringify(out,null,2))"
# Never ship the authoring admin page at the public root.
test ! -e public/admin.html
test -f public/_private/admin.html
