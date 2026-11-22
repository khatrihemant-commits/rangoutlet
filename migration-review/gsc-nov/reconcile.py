"""Offline reconciliation. Run from repository root. Never infer a product from a slug."""
import csv
from brand_patterns import select
import json
import re
import zipfile
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent

def jsonl(path):
    return [json.loads(line) for line in Path(path).read_text().splitlines()]

def read_rows(filename):
    with (HERE / filename).open() as f:
        return list(csv.DictReader(f))

reports = [('review.csv', read_rows('crawled.csv')),
           ('supplement-review.csv', read_rows('supplement.csv'))]
paths = {urlsplit(r['url']).path for _, rows in reports for r in rows}
history = defaultdict(list)
with zipfile.ZipFile('perfume-migration-review.zip') as archive:
    for filename in ['candidates.jsonl', 'unresolved.jsonl', 'conflicts.jsonl']:
        for line in archive.open(filename):
            record = json.loads(line)
            if record['sourcePath'] in paths:
                history[record['sourcePath']].append(record)

batch = jsonl('migration-review/batch1/candidate-routes.jsonl')
checked = {(r['expectedSku'], r['candidateDestination']) for r in batch}
held = jsonl('migration-review/batch1/excluded-missing.jsonl')
blocked_paths = {r['sourcePath'] for r in held}
blocked_targets = {r['expectedCanonical'] for r in held}
clothing = {r['shopifyPath'] for r in json.loads(Path('rangoutlet-historical-clothing-ownership.json').read_text())['clothingHandles']}
with zipfile.ZipFile('rangoutlet-batch1-kv-seed.zip') as archive:
    baseline = {k:v for shard in json.load(archive.open('seed.json')) for k,v in json.loads(shard['value']).items()}

aliases, pending = {}, {}
first_report = set()
report_data = {}
for filename, rows in reports:
    supplemental = filename == 'supplement-review.csv'
    report_data[filename] = []
    for row in rows:
        u = urlsplit(row['url']); p = u.path
        assert u.netloc in ('rangoutlet.com','www.rangoutlet.com') and not u.fragment
        identity = (p, u.query)
        matches = history[p]
        identities = {(r['identity'], r['destination']) for r in matches}
        sku = dest = name = ''
        decision = 'hold: no exact archive record'
        if len(identities) == 1:
            sku, dest = next(iter(identities))
            name = (matches[0].get('variant') or {}).get('name', '')
            decision = 'hold: destination not verified' if dest else 'hold: no unique catalogue destination'
            if matches[0]['kind'] != 'product': sku = ''
        elif len(identities) > 1:
            decision = 'hold: conflicting identities'
        if u.query:
            decision, sku, dest, name = 'hold: query-specific URL', '', '', ''
        elif p == '/products/maison-alhambra-b-a-d-homme-by-maison-alhambra-3-4-oz':
            decision = 'keep existing B.A.D Homme edge exception'
        elif p in baseline:
            kind, dest, *_ = baseline[p]; decision = 'keep existing ' + kind
            if kind != 'perfume': dest = ''
        elif p.endswith('/') and '/products' + p[:-1] in clothing:
            dest = '/products' + p[:-1]; decision = 'clothing alias'; aliases[p] = ['nested', dest]
        elif p.startswith('/products/michael-kors-'):
            decision = 'hold: preserve Michael Kors edge exception'
        elif p in blocked_paths or dest in blocked_targets or p in clothing:
            decision = 'hold: reserved or known missing'
        elif (len(identities) == 1 and dest and name and sku and re.fullmatch(r'/products/[a-z0-9-]+',p)
              and re.fullmatch(r'https://www\.perfumeregistry\.com/products/[a-z0-9-]+',dest)
              and {m['sourceHost'] for m in matches} == {'www.rangoutlet.com','rangoutlet.com'}
              and all(m['locale']=='en' and m.get('ownerIds')==[sku] and not m['clothingConflict'] for m in matches)):
            if (sku, dest) in checked:
                decision = 'perfume alias: previously checked SKU + canonical'; aliases[p] = ['perfume',dest]
            else:
                pending[p] = dict(sourcePath=p, candidateDestination=dest, expectedSku=sku, expectedName=name, approval='not_approved')
        report_data[filename].append([row['url'], row['last_crawled'], decision, dest, sku, name] + ([identity in first_report] if supplemental else []))
        if not supplemental:
            first_report.add(identity)

def write_rows(name, data):
    (HERE/name).write_text(''.join(json.dumps(data[k])+'\n' for k in sorted(data)))

write_rows('before-pattern.jsonl', pending)
live_rejected = jsonl(HERE / 'live-rejected.jsonl')
queue, reheld, reasons = select([pending[k] for k in sorted(pending)], live_rejected)
selected = {r['sourcePath']:r for r in queue}
assert not ({r['sourcePath'] for r in reheld} & set(selected)), 'A live rejection was selected again'
for path, row in selected.items():
    assert path not in aliases and row == pending[path]
    del pending[path]
    aliases[path] = ['perfume', row['candidateDestination']]
write_rows('pattern-routes.jsonl', selected)
write_rows('live-rejected.jsonl', {r['sourcePath']:r for r in live_rejected})
for filename, data in report_data.items():
    with (HERE/filename).open('w') as f:
        out = csv.writer(f, lineterminator='\n')
        out.writerow(['url','last_crawled','decision','destination_or_candidate','expected_sku','expected_name'] +
                     (['also_in_first_report'] if filename == 'supplement-review.csv' else []))
        for row in data:
            url = urlsplit(row[0])
            if not url.query and url.path in {r['sourcePath'] for r in reheld}:
                assert row[2] == 'hold: destination not verified'
                row[2] = 'hold: destination failed the live gate on this revision'
            elif not url.query and url.path in selected:
                assert row[2] == 'hold: destination not verified'
                row[2] = ('pattern alias: unique archived full name and SKU; live check outstanding'
                          if reasons[url.path] == 'full name and SKU' else
                          'pattern alias: unique archived SKU; live check outstanding')
            out.writerow(row)
(HERE/'aliases.json').write_text(json.dumps(aliases,sort_keys=True,indent=1)+'\n')
(HERE/'pending-products.jsonl').write_text(''.join(json.dumps(pending[k])+'\n' for k in sorted(pending)))
