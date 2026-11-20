"""Regenerate the public catalog: python3 tools/import_catalog.py products_export.csv"""
import csv
import json
import re
import sys
import unicodedata
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent


class PlainText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_data(self, text):
        self.parts.append(text)

    def handle_starttag(self, tag, attrs):
        if tag in ('br', 'p', 'li', 'div'):
            self.parts.append('\n')

    def handle_endtag(self, tag):
        if tag in ('p', 'li', 'div'):
            self.parts.append('\n')


def filename_part(text, limit):
    ascii_text = unicodedata.normalize('NFKD', text).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-zA-Z0-9]+', '-', ascii_text).strip('-').lower()[:limit].rstrip('-')


def catalog(source):
    # Mirror download-images.js: never resolve ambiguous basenames by guessing.
    paths, counts = {}, Counter()
    with (ROOT / 'image-urls.csv').open(encoding='utf-8-sig') as f:
        for row in csv.DictReader(f):
            url = row['url'].strip()
            if not url:
                continue
            name = unquote(urlsplit(url).path.split('/')[-1]); key = name.lower()
            counts[key] += 1
            paths.setdefault(url, 'images/' + (f'.duplicates/{counts[key]}/' if counts[key] > 1 else '') + name)
    products = []
    with open(source, encoding='utf-8-sig', newline='') as f:
        for row in csv.DictReader(f):
            if row['Title'].strip():
                text = PlainText(); text.feed(row['Body (HTML)']); text.close()
                description = '\n'.join(' '.join(line.split()) for line in ''.join(text.parts).splitlines() if line.strip())
                product = dict(id=f'p{len(products)+1}', title=row['Title'].strip(), type=row['Type'].strip(),
                               description=description, vendor=row['Vendor'], status=row['Status'],
                               options=[row[f'Option{i} Name'] for i in range(1, 4)], variants=[], photos=[])
                products.append(product)
            if not products:
                raise ValueError('A continuation row precedes the first product')
            if row['Variant Price'].strip():
                product['variants'].append(dict(sku=row['Variant SKU'].lstrip("'"), price=float(row['Variant Price']),
                    options=[row[f'Option{i} Value'] for i in range(1,4)], image=row['Variant Image']))
            url = row['Image Src'].strip()
            if url:
                product['photos'].append(dict(position=int(row['Image Position'] or len(product['photos'])+1),
                    src=url, local=paths.get(url), alt=row['Image Alt Text'] or product['title']))
    for p in products:
        p['photos'].sort(key=lambda x:x['position'])
        # Product IDs distinguish duplicate titles/SKUs in the same export.
        title = filename_part(p['title'], 80) or 'product'
        sku = filename_part(p['variants'][0]['sku'], 40) if p['variants'] else ''
        prefix = '-'.join(filter(None, (title, sku, p['id'])))
        for photo in p['photos']:
            extension = Path(unquote(urlsplit(photo['src']).path)).suffix
            photo['downloadName'] = f"{prefix}-image-{photo['position']:02d}{extension}"
    return products


if __name__ == '__main__':
    data = catalog(sys.argv[1])
    (ROOT / 'assets/catalog.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
    print(f"{len(data)} products, {sum(len(p['photos']) for p in data)} photos, {sum(len(p['variants']) for p in data)} variants")
