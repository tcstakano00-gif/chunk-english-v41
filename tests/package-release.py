import hashlib
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(sys.argv[3]).resolve() if len(sys.argv) > 3 else Path(__file__).resolve().parents[1]
destination = Path(sys.argv[1]).resolve()
destination.mkdir(parents=True, exist_ok=True)
html = (root / 'index.html').read_text()
version = re.search(r'name="ej-release" content="(v[\d.]+-beta)"', html)[1]
tracked = subprocess.check_output(['git', 'ls-files', '-z'], cwd=root).decode().split('\0')
sources = {name: (root / name).read_bytes() for name in sorted(filter(None, tracked))}
public = {
    name: data for name, data in sources.items()
    if '/' not in name and (
        Path(name).suffix in {'.png', '.webp', '.svg', '.wav'}
        or name in {'index.html', 'sw.js', 'manifest.webmanifest'}
    )
}
assert {'index.html', 'sw.js', 'manifest.webmanifest'} <= public.keys()


def ledger(files):
    return ''.join(f'{hashlib.sha256(data).hexdigest()}  {name}\n' for name, data in files.items()).encode()


def archive(label, files):
    folder = f'English-Journey-{version}-{label}'
    path = destination / f'{folder}.zip'
    entries = {f'{folder}/{name}': data for name, data in files.items()}
    with ZipFile(path, 'w', ZIP_DEFLATED) as output:
        for name, data in entries.items():
            output.writestr(name, data)
    with ZipFile(path) as output:
        assert output.testzip() is None
        assert output.namelist() == list(entries)
        assert ledger({name: output.read(name) for name in entries}) == ledger(entries)
    return path


release_marker = f'English Journey {version}\n'.encode()
public['VERSION.txt'] = release_marker
public_zip = archive('public', public)
backup = dict(sources)
backup['VERSION.txt'] = release_marker
with TemporaryDirectory() as scratch:
    bundle = Path(scratch) / f'English-Journey-{version}.bundle'
    # Include the complete ancestry of the packaged commit, without local refs or credentials.
    subprocess.run(['git', 'bundle', 'create', str(bundle), 'HEAD'], cwd=root, check=True)
    subprocess.run(['git', 'bundle', 'verify', str(bundle)], cwd=root, check=True)
    backup[bundle.name] = bundle.read_bytes()
backup['SOURCE-COMMIT.txt'] = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root)
if len(sys.argv) > 2:
    result = Path(sys.argv[2])
    backup['verification-results.txt'] = result.read_bytes()
backup[f'RESTORE-{version}.txt'] = (
    f'対象: English Journey {version}\n'
    '展開後、sha256sum -c SHA256SUMS.txt でファイルを検証します。\n'
    f'git clone English-Journey-{version}.bundle restored でGit履歴を展開します。\n'
    'SOURCE-COMMIT.txt のコミットを復旧先で確認してください。\n'
    '利用者の端末データは同梱していません。\n'
).encode()
backup['PUBLIC-SHA256SUMS.txt'] = ledger(public)
backup['SHA256SUMS.txt'] = ledger(backup)
backup_zip = archive('complete-backup', backup)
archives = [public_zip, backup_zip]
native = {name.removeprefix('ios/'): data for name, data in sources.items() if name.startswith('ios/')}
if native:
    native['VERSION.txt'] = release_marker
    archives.append(archive('ios-prototype', native))
checksums = ledger({path.name: path.read_bytes() for path in archives})
(destination / 'SHA256SUMS.txt').write_bytes(checksums)
print(checksums.decode(), end='')
