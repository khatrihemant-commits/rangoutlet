"""Rank already SKU-joined GSC candidates; never build redirects from a pattern."""
import argparse
import csv
import json
import re
import sys
import unicodedata
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
PRODUCT = 'https://www.perfumeregistry.com/products/'


def slug(text):
    ascii_text = unicodedata.normalize('NFKD', text).encode('ascii', 'ignore').decode()
    return re.sub('[^a-z0-9]+', '-', ascii_text.lower()).strip('-')


def full_name(text):
    # Keep all identity tokens (tester, unboxed, concentration, size, etc.).
    return ' '.join(unicodedata.normalize('NFKC', text).lower().split())


def select(rows):
    queue, reasons = [], {}
    paths = {r['sourcePath'] for r in rows}
    variants, catalog = {}, defaultdict(set)
    by_name, by_sku = defaultdict(set), defaultdict(set)
    with zipfile.ZipFile('perfume-migration-review.zip') as archive:
        for line in archive.open('candidates.jsonl'):
            r = json.loads(line)
            dest = r.get('destination') or ''
            if r['kind'] != 'product' or not dest.startswith(PRODUCT):
                continue
            v = r['variant'] or {}
            if r['locale'] == 'en':
                by_sku[r['identity']].add(dest)
                if v.get('name'):
                    by_name[full_name(v['name'])].add((r['identity'], dest))
            if r['sourcePath'] in paths:
                variants[r['sourcePath']] = v
            # Include competing SKUs even when their URL omits the size or ends in -2.
            if v.get('size'):
                catalog[slug(v['size'])].add((dest.removeprefix(PRODUCT), r['identity']))

    counts = Counter()
    with (HERE / 'brand-pattern-review.csv').open('w') as f:
        out = csv.writer(f, lineterminator='\n')
        out.writerow(['source_path','candidate_destination_not_live_checked','expected_sku','pattern',
                      'normalized_prefix','archived_size_slug','source_numeric_suffix','matching_archived_skus','triage','name_pair_count','sku_target_count','selection'])
        for r in rows:
            p = r['sourcePath']; handle = p.removeprefix('/products/')
            v = variants[p]; brand = slug(v['brand']); size = slug(v['size'])
            pattern = 'doubled brand' if handle.startswith(f'{brand}-{brand}-') else 'other'
            prefix, ids, suffix, result = '', set(), '', 'manual'
            for b in dict.fromkeys([brand, slug(re.sub("['’]", '', v['brand']))]):
                core, sep, tail = handle.rpartition(f'-by-{b}-')
                if handle.endswith(f'-by-{b}') and handle.startswith(b+'-'):
                    pattern = 'brand before name, no source size'
                    break
                if not sep or not core.startswith(b+'-'):
                    continue
                double = core.startswith(f'{b}-{b}-')
                prefix = core[len(b)+1:] if double else core
                if pattern == 'other':
                    pattern = 'doubled brand (punctuation)' if double else 'single brand before name'
                m = re.fullmatch(re.escape(size) + r'(-\d+)?', tail) if size else None
                if not m:
                    break
                suffix = m[1] or ''  # never transfer an old variant suffix to a new URL
                ids = {sku for dest, sku in catalog[size] if (dest+'-').startswith(prefix+'-')}
                dest = r['candidateDestination'].removeprefix(PRODUCT)
                if (dest+'-').startswith(prefix+'-') and r['expectedSku'] in ids:
                    result = 'one archived SKU' if ids == {r['expectedSku']} else 'multiple archived SKUs'
                break
            pair = (r['expectedSku'], r['candidateDestination'])
            pairs = by_name[full_name(r['expectedName'])]
            targets = by_sku[r['expectedSku']]
            selection = 'held'
            if result == 'one archived SKU':
                selection = 'brand and size'
            elif pairs == {pair} and targets == {pair[1]}:
                selection = 'full name and SKU'
            out.writerow([p,pair[1],pair[0],pattern,prefix,size,suffix,';'.join(sorted(ids)),result,
                          len(pairs),len(targets),selection])
            counts[pattern,result] += 1
            if selection != 'held':
                queue.append(r)
                reasons[p] = selection
    for key, n in sorted(counts.items()):
        print(*key, n, sep=' | ', file=sys.stderr)
    return queue, reasons


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--queue', type=Path, help='Write the selected exact rows to a new checker input')
    args = parser.parse_args()
    rows = [json.loads(line) for line in (HERE / 'before-pattern.jsonl').read_text().splitlines()]
    queue, _ = select(rows)
    if args.queue:
        with args.queue.open('x') as f:
            for row in queue:
                print(json.dumps(row), file=f)



if __name__ == '__main__':
    main()
