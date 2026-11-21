"""Produce a deterministic, reconciliation-only v1 handoff from the reviewed Shopify export."""
import argparse
import csv
import hashlib
import io
import json
import re
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LEDGER = ROOT / 'rangoutlet-historical-clothing-ownership.json'
VERSION = '1.0.0'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def build(source, output):
    ledger = json.loads(LEDGER.read_text())
    data = source.read_bytes()
    if digest(data) != ledger['inputs']['csv']['sha256'] or source.resolve() == output.resolve():
        raise ValueError('Expected the exact reviewed mixed CSV and a separate output')
    if ledger['ambiguousRecords']:
        raise ValueError('Unresolved classifications require manual review')
    clothing = ledger['clothingHandles']
    exclude = {p['handle'] for p in clothing}
    clothing_types = {p['type'] for p in clothing}
    clothing_skus = {v['sku'] for p in clothing for v in p['variants']}
    groups = defaultdict(list)
    for n, row in enumerate(csv.DictReader(io.StringIO(data.decode('utf-8-sig'), newline='')), 1):
        groups[row['Handle']].append((n, row))
    products, sku_freq = [], Counter()
    for handle, rows in groups.items():
        if handle in exclude:
            continue
        headers = [(n,r) for n,r in rows if r['Title'].strip()]
        if len(headers) != 1 or not re.fullmatch(r'[a-z0-9-]+', handle):
            raise ValueError(f'Ambiguous header or path: {handle}')
        header_record, r = headers[0]
        category = r['Product Category']
        tags = {x.strip().lower() for x in r['Tags'].split(',')}
        evidence = []
        if category.endswith(' > Perfumes & Colognes'):
            evidence.append('perfume_category')
        evidence.extend(sorted(tags & {'cologne for men', 'perfume for women'}))
        if not evidence or category.startswith('Apparel & Accessories') or r['Type'] in clothing_types:
            raise ValueError(f'Conflicting or missing fragrance evidence: {handle}')
        variants, other = [], []
        for n, v in rows:
            values = [v[f'Option{i} Value'] for i in (1, 2, 3)]
            if not any([*values, v['Variant Price'], v['Variant SKU']]):
                other.append(n)
                continue
            raw = v['Variant SKU']; sku = raw.removeprefix("'")
            if not sku or sku in clothing_skus:
                raise ValueError(f'Missing or conflicting SKU at {n}')
            variants.append({'sourceRecord': n, 'skuRaw': raw, 'sku': sku, 'optionValues': values,
                             'barcodesRaw': v['Variant Barcodes'], 'mpnRaw': v['Google Shopping / MPN']})
            sku_freq[sku] += 1
        if not variants:
            raise ValueError(f'No variants: {handle}')
        products.append({'handle': handle, 'shopifyPath': '/products/' + handle, 'title': r['Title'],
                         'vendor': r['Vendor'], 'type': r['Type'], 'category': category, 'tagsRaw': r['Tags'],
                         'classificationEvidence': evidence, 'headerRecord': header_record,
                         'publishedField': r['Published'], 'statusField': r['Status'],
                         'optionNames': [r[f'Option{i} Name'] for i in (1, 2, 3)], 'variants': variants,
                         'nonVariantRecords': other, 'approval': 'not_approved'})
    counts = {'sourceRecords': sum(map(len, groups.values())), 'sourceHandles': len(groups),
              'excludedClothingHandles': len(exclude), 'perfumeHandles': len(products),
              'variantRecords': sum(sku_freq.values()), 'distinctSkus': len(sku_freq),
              'multiVariantHandles': sum(len(p['variants']) > 1 for p in products),
              'handlesWithMultipleDistinctSkus': sum(len({v['sku'] for v in p['variants']}) > 1 for p in products)}
    if (len(exclude & groups.keys()),len(exclude),len(products),sum(sku_freq.values())) != (632,632,8138,9201):
        raise ValueError(f'Reviewed source totals changed: {counts}')
    payload = ''.join(json.dumps(p, ensure_ascii=False, separators=(',', ':')) + '\n' for p in products).encode()
    manifest = {'version': VERSION, 'schema': 'rangoutlet.historical-perfume-handles', 'reviewOnly': True,
                'deployable': False, 'source': {'filename': source.name, 'sha256': digest(data)},
                'clothingExclusionLedger': {'filename': LEDGER.name, 'sha256': digest(LEDGER.read_bytes())},
                'counts': counts, 'payload': {'filename': 'handles.jsonl', 'sha256': digest(payload)},
                'notes': ['Record numbers are 1-based CSV data records excluding the header (not physical lines).',
                          'Variants stay ordered under their literal handle; all option slots and raw SKU strings are retained. sku removes only one leading spreadsheet apostrophe. No canonical SKU or destination selected.',
                          'Paths are derived from literal Shopify handles. Host, dates, locale, query strings, Shopify numeric variant IDs, current availability and redirect destinations are not evidenced by this export.',
                          'Reconcile every variant independently. SKU matches are leads, not routing approvals; do not drop unmatched, shared, discontinued or archived identities.']}
    with zipfile.ZipFile(output, 'w') as z:
        for name, content in [('manifest.json', (json.dumps(manifest, indent=2)+'\n').encode()), ('handles.jsonl', payload)]:
            z.writestr(zipfile.ZipInfo(name), content, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    print(json.dumps(counts)); print(digest(output.read_bytes()), output)


if __name__ == '__main__':
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('source', type=Path); args.add_argument('output', type=Path)
    opts = args.parse_args(); build(opts.source, opts.output)
