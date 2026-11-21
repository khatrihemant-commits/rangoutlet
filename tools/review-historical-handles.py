"""Offline evidence supplement. Reads local files only; never writes a routing map."""
import argparse
import csv
import hashlib
import json
import re
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def signature(title, vendor, kind, variants):
    return title, vendor, kind, tuple((v['sku'], tuple(v['options'])) for v in variants)


def build(source, inventory, archive):
    current = load(inventory)
    catfile = ROOT / 'assets/catalog.json'
    catalogue = load(catfile)
    by_signature = defaultdict(list)
    clothing_skus = set()
    for p in catalogue:
        by_signature[signature(p['title'], p['vendor'], p['type'], p['variants'])].append(p)
        clothing_skus.update(v['sku'] for v in p['variants'])
    types = {p['type'] for p in catalogue}
    paths = {e['path'] for e in current['exactServerPaths']}
    prefixes = tuple(e['prefix'] for e in current['serverPathPatterns'])
    groups = defaultdict(list)
    with source.open(encoding='utf-8-sig', newline='') as f:
        for record, row in enumerate(csv.DictReader(f), start=1):
            groups[row['Handle']].append((record, row))

    clothing, ambiguous, perfume = [], [], {}
    per_sku = defaultdict(set)
    per_title = defaultdict(set)
    per_product = defaultdict(set)
    counts = Counter()
    for handle, rows in groups.items():
        parents = [(i, r) for i, r in rows if r['Title'].strip()]
        i, r = (parents or rows)[0]
        flags = []
        if len(parents) != 1:
            flags.append('missing_or_multiple_product_headers')
        if not re.fullmatch(r'[a-z0-9-]+', handle):
            flags.append('missing_or_nonstandard_handle')
        variants = []
        for idx, item in rows:
            if not any(item[key] for key in ('Variant Price', 'Variant SKU', 'Option1 Value', 'Option2 Value', 'Option3 Value')):
                counts['nonvariantRows'] += 1
                continue
            raw = item['Variant SKU']
            variants.append({'sourceRecord': idx, 'skuRaw': raw, 'sku': raw.removeprefix("'"),
                             'options': [item[f'Option{k} Value'] for k in (1, 2, 3)]})
        if not variants or any(not v['sku'] for v in variants):
            flags.append('missing_variant_or_sku')
        matches = by_signature[signature(r['Title'], r['Vendor'], r['Type'], variants)]
        cat = r['Product Category']; tags = {x.strip().lower() for x in r['Tags'].split(',')}
        scent = (cat.endswith(' > Perfumes & Colognes') or bool(tags & {'perfume for women', 'cologne for men'}))
        apparel = r['Type'] in types or cat.startswith('Apparel & Accessories')
        skus = {v['sku'] for v in variants}
        if not flags and scent and not (apparel or matches or skus & clothing_skus):
            perfume['/products/' + handle] = skus
            counts['fragranceVariantRecords'] += len(variants)
            continue
        entry = {'handle': handle, 'shopifyPath': '/products/' + handle if handle else None,
                 'headerRecord': i, 'title': r['Title'], 'vendor': r['Vendor'], 'type': r['Type'],
                 'category': cat, 'publishedField': r['Published'], 'statusField': r['Status'],
                 'optionNames': [r[f'Option{k} Name'] for k in (1, 2, 3)], 'variants': variants,
                 'flags': flags, 'approval': 'not_approved'}
        if len(matches) != 1 or scent or flags:
            flags.append('conflicting_or_insufficient_classification_evidence')
            entry['possibleCatalogIds'] = [p['id'] for p in matches]
            ambiguous.append(entry)
            continue
        p = matches[0]
        entry['catalogId'] = p['id']
        entry['classificationEvidence'] = 'unique_catalogue_title_vendor_type_and_ordered_sku_option_tuple_match'
        if r['Status'] != p['status'] or entry['optionNames'] != p['options']:
            flags.append('catalog_metadata_disagreement')
        for j, v in enumerate(variants):
            v['catalogVariantIndex'] = j
            per_sku[v['sku']].add(handle)
        if len(variants) != len(skus):
            flags.append('sku_reused_within_handle_check_options')
        per_product[p['id']].add(handle)
        per_title[r['Title']].add(handle)
        clothing.append(entry)

    historical = {x['shopifyPath']: x for x in clothing}
    uncertain = {x['shopifyPath'] for x in ambiguous}
    for x in clothing:
        shared = sorted({v['sku'] for v in x['variants'] if len(per_sku[v['sku']]) > 1})
        if shared:
            x['flags'].append('sku_shared_across_handles'); x['sharedSkus'] = shared
        if len(per_title[x['title']]) > 1:
            x['flags'].append('title_shared_across_handles')
        if len(per_product[x['catalogId']]) > 1:
            x['flags'].append('multiple_handles_match_catalog_product')
        x['presentInCurrentServerInventory'] = x['shopifyPath'] in paths or x['shopifyPath'].startswith(prefixes)
    intersections = []; totals = {}; mixed_hits = Counter(); identity_hits = Counter(); perfume_owners = set()
    with zipfile.ZipFile(archive) as z:
        manifest = json.loads(z.read('manifest.json'))
        assert manifest['reviewOnly'] and not manifest['deployable']
        for name in ('candidates.jsonl', 'unresolved.jsonl', 'conflicts.jsonl'):
            n = 0; sha = hashlib.sha256()
            with z.open(name) as lines:
                for raw in lines:
                    n += 1; sha.update(raw); row = json.loads(raw)
                    assert row['approval'] == 'not_approved'
                    path = row['sourcePath']; owners = set(row.get('ownerIds') or [])
                    if row['kind'] == 'product': perfume_owners.update(owners)
                    if path in historical or path in uncertain or path in paths or path.startswith(prefixes):
                        intersections.append({'file': name, 'record': n, 'host': row['sourceHost'],
                                              'path': path, 'identity': row['identity'], 'approval': 'not_approved'})
                    if path in perfume: mixed_hits[name] += 1
                    if owners & per_sku.keys(): identity_hits[name] += 1
            assert manifest['outputs'][name] == {'rows': n, 'sha256': sha.hexdigest()}
            totals[name] = n
    fragrance_skus = set().union(*perfume.values()) if perfume else set()
    count = {'sourceRecords': sum(map(len, groups.values())), 'distinctHandles': len(groups),
             'clothingHandles': len(clothing), 'clothingCatalogueIds': len(per_product),
             'clothingVariantRecords': sum(len(x['variants']) for x in clothing), 'distinctClothingSkus': len(per_sku),
             'clothingMissingFromCurrentServerRoutes': sum(not x['presentInCurrentServerInventory'] for x in clothing),
             'clothingByPublishedField': dict(Counter(x['publishedField'] for x in clothing)),
             'clothingByStatusField': dict(Counter(x['statusField'] for x in clothing)),
             'clothingByFlag': dict(Counter(flag for x in clothing for flag in x['flags'])),
             'clothingWithAnyFlag': sum(bool(x['flags']) for x in clothing), 'ambiguousClassifications': len(ambiguous),
             'fragranceHandlesExcluded': len(perfume), **counts}
    assert len(groups) == len(clothing) + len(ambiguous) + len(perfume)
    return {'schemaVersion': 1, 'purpose': 'historical clothing ownership evidence supplement; offline review only',
            'deployable': False, 'approvedRows': 0,
            'inputs': {'csv': {'file': source.name, 'sha256': digest(source)},
                       'clothingInventory': {'file': inventory.name, 'sha256': digest(inventory), 'sourceCommit':current['sourceCommit']},
                       'catalogSha256': digest(catfile), 'perfumeZipSha256':digest(archive),
                       'perfumeExportSourceCommit':manifest['sourceCommit']},
            'interpretation': ['Shopify paths are derived only from literal export handles. These are clothing reservations, not live routes, redirects or observed historical HTTP responses.',
              'Published and Status describe this export, not its historical host, publication dates or locale. Keep archived products reserved. No host, Spanish, collection, query or slash aliases inferred.',
              'Record numbers are 1-based CSV data records excluding the header, not physical line numbers. Option slot order and source SKU strings are retained. One leading spreadsheet apostrophe is removed only for SKU comparison.',
              'Classify by product header and catalogue identity, never handle text. Fragrance exclusion requires perfume taxonomy or explicit fragrance tags and no clothing evidence. Missing category alone is not ambiguity.',
              'Identity flags prohibit title-only or SKU-only resolution. Catalogue variant indices refer to the current clothing catalogue, not Shopify numeric variant IDs.'],
            'counts':count, 'clothingHandles':clothing, 'ambiguousRecords':ambiguous,
            'perfumeReview': {'join':'exact sourcePath across all source hosts, locales and review files; no translation or heuristic aliases',
              'verifiedFileRowCounts':totals, 'clothingOrUncertainOrReservedPathIntersections':intersections,
              'clothingSkuToPerfumeOwnerRowHits':sum(identity_hits.values()),'excludedFragranceExactPathRowHits':sum(mixed_hits.values()),
              'excludedFragranceDistinctSkus':len(fragrance_skus),'excludedFragranceSkusInPerfumeOwnerIds':len(fragrance_skus & perfume_owners),
              'note':'SKU overlap is an investigation lead, not path equivalence or destination verification. No source row modified.'}}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('csv', 'clothing_inventory', 'perfume_zip', 'output'):
        parser.add_argument(arg, type=Path)
    a = parser.parse_args()
    report = build(a.csv, a.clothing_inventory, a.perfume_zip)
    a.output.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(json.dumps(report['counts'], indent=2)); print(report['perfumeReview'])
