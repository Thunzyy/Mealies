"""Rebuild the offline subset from the official Ciqual 2020 XML archive.

Usage: python scripts/import-ciqual.py path/to/XML_2020_07_07.zip
Source and licence are retained in the generated file. No recipe data is used.
"""
import hashlib
import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

archive = Path(sys.argv[1])
codes = {'328': 'calories', '25000': 'protein', '31000': 'carbs',
         '40000': 'fat', '34100': 'fiber', '32000': 'sugars', '10110': 'sodium'}

def rows(name):
    with zipfile.ZipFile(archive) as z:
        text = z.read(name + '_2020_07_07.xml').decode('cp1252').split('?>', 1)[1]
    # The publisher's XML contains unescaped < in food names and thresholds.
    text = re.sub(r'&(?!#?\w+;)', '&amp;', text)
    text = re.sub(r'<(?!/?[A-Za-z_])', '&lt;', text)
    return [{c.tag: (c.text or '').strip() for c in row} for row in ET.fromstring(text)]

foods = {r['alim_code']: {'id': r['alim_code'], 'fr': r['alim_nom_fr'],
          'en': r['alim_nom_eng'], 'nutrients': {k: None for k in codes.values()},
          'upperBounds': []} for r in rows('alim')}
for r in rows('compo'):
    key = codes.get(r['const_code'])
    if not key:
        continue
    text = r.get('teneur', '').replace(',', '.')
    match = re.fullmatch(r'(<\s*)?(\d+(?:\.\d+)?)', text)
    if match:
        food = foods[r['alim_code']]
        food['nutrients'][key] = float(match[2])
        if match[1]:
            food['upperBounds'].append(key)
data = {'version': 'ANSES-Ciqual 2020', 'source': 'https://www.data.gouv.fr/datasets/table-de-composition-nutritionnelle-des-aliments-ciqual-2020',
        'download': 'https://ciqual.anses.fr/cms/sites/default/files/inline-files/XML_2020_07_07.zip',
        'license': 'Licence Ouverte 2.0', 'licenseUrl': 'https://www.etalab.gouv.fr/licence-ouverte-open-licence/',
        'archiveSha256': hashlib.sha256(archive.read_bytes()).hexdigest(),
        'basis': 'per 100 g edible portion; kcal, g, sodium mg; null means unavailable or traces; upperBounds retain < thresholds',
        'foods': list(foods.values())}
dest = Path(__file__).resolve().parents[1] / 'src/data/ciqual.json'
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
print(f'{len(foods)} foods, {dest.stat().st_size} bytes')
