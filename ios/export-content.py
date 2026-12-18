"""Export the canonical PWA learning data and scoring vocabulary for iOS."""
import argparse
import json
from pathlib import Path
import re

parser = argparse.ArgumentParser()
parser.add_argument('--check', action='store_true')
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
html = (root / 'index.html').read_text()


def read_json(pattern):
    match = re.search(pattern, html)
    if not match:
        raise ValueError(f'Missing PWA data: {pattern}')
    return json.loads(match[1])


data = {
    'version': re.search(r'name="ej-release" content="([^"]+)"', html)[1],
    'chunks': read_json(r'\nconst CHUNKS=(\[.*?\]);'),
    'scenes': read_json(r'const EJ_QUALITY_APPROVED=Object\.freeze\((\{.*?\})\);'),
    'intents': read_json(r'const EJ_INTENTS\s*=\s*(\{.*?\});'),
    'contractions': read_json(r'function ejScoreWords\(s\)\{const expansions=(\{.*?\});'),
}
assert len(data['chunks']) == 100
assert len(data['scenes']) == 488
assert sum(map(len, data['intents'].values())) == 31
output = root / 'ios/EnglishJourney/LearningContent.json'
serialized = json.dumps(data, ensure_ascii=False, sort_keys=True, indent=2) + '\n'
if args.check:
    assert output.read_text() == serialized, 'Run python3 ios/export-content.py'
else:
    output.write_text(serialized)
