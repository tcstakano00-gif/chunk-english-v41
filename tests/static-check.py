from html.parser import HTMLParser
from pathlib import Path
import json
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]


class Scripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts = []
        self.inside = False

    def handle_starttag(self, tag, attrs):
        if tag == 'script':
            self.inside = True

    def handle_endtag(self, tag):
        if tag == 'script':
            self.inside = False

    def handle_data(self, data):
        if self.inside:
            self.scripts.append(data)


html = (ROOT / 'index.html').read_text()
worker = (ROOT / 'sw.js').read_text()
parser = Scripts()
parser.feed(html)
assert parser.scripts
for source in [*parser.scripts, worker]:
    subprocess.run(['node', '--check'], input=source, text=True, check=True)

version = re.search(r'name="ej-release" content="v(\d+)\.(\d+)\.(\d+)-beta"', html).groups()
assert f"chunk-english-v41-{'-'.join(version)}'" in worker
assert f"sw.js?v={version[0]}{version[1]}{int(version[2]):02d}" in html
assets = re.search(r'const ASSETS=(\[[^\]]+\])', worker)[1]
for asset in json.loads(assets.replace("'", '"')):
    assert (ROOT / asset).exists(), asset
manifest = json.loads((ROOT / 'manifest.webmanifest').read_text())
assert all((ROOT / icon['src'].split('?')[0]).is_file() for icon in manifest['icons'])
for name in ['index.html', 'sw.js', 'manifest.webmanifest']:
    source = (ROOT / name).read_text()
    assert not re.search(r'-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:ghp_|ghu_|github_pat_|sk-proj-)[A-Za-z0-9_-]{20,}', source)
print(f'JavaScript構文、版・キャッシュ整合、PWA参照、公開テキストの限定的な鍵パターン検査: 合格')
