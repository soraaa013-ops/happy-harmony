"""Check compiled App Pack contents against the release project and export manifest."""
import json
import sys
from io import BytesIO
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parent.parent
MANIFEST = Path('scripts/device-project-files.txt')
RAW = Path('harmony/entry/src/main/resources/rawfile')
RESOURCES = Path('harmony/entry/src/main/resources')
PRIVATE_DIRECTORIES = {'.git', '.demo', '.release', '.hvigor', '.idea', 'node_modules', 'oh_modules',
                       'test-results', 'artifacts', 'build', '__pycache__'}


def manifest_paths(root):
    names = (root / MANIFEST).read_text().splitlines()
    seen = set()
    for name in names:
        if not name or name.startswith('#'):
            continue
        rel = Path(name)
        if rel.is_absolute() or '..' in rel.parts or rel.as_posix() != name or name in seen:
            raise ValueError('Invalid or duplicate export path: ' + name)
        if (PRIVATE_DIRECTORIES.intersection(rel.parts) or rel.name in {'local.properties', 'keystore.password', '.env', 'HANDOFF.md'} or
                rel.name.startswith('.env.') or rel.suffix.lower() in {'.p12', '.pfx', '.p7b', '.jks', '.key', '.csr'}):
            raise ValueError('Private or generated path in public export manifest: ' + name)
        seen.add(name)
    return sorted(seen)


def regular_source(root, relative):
    file = root / relative
    if not file.is_file() or file.resolve() != root.resolve() / relative:
        raise ValueError('Missing release source or symbolic link: ' + str(relative))
    return file


def export_files(root):
    names = manifest_paths(root)
    for name in names:
        regular_source(root, name)
    return names


def check_zip(archive, expected, label):
    names = archive.namelist()
    if len(set(names)) != len(names):
        raise ValueError(label + ' contains duplicate entries')
    if set(names) != expected:
        raise ValueError(f'{label} entries differ from release inputs. Extra: {sorted(set(names)-expected)}. '
                         f'Missing: {sorted(expected-set(names))}.')
    damaged = archive.testzip()
    if damaged:
        raise ValueError(f'{label} checksum mismatch: {damaged}')


def verify_pack(root, path):
    files = [Path(name) for name in manifest_paths(root)]
    app_config = json.loads(regular_source(root, 'harmony/AppScope/app.json5').read_text())['app']
    sources = {f'resources/{file.relative_to(RESOURCES).as_posix()}': regular_source(root, file) for file in files
               if file.is_relative_to(RAW) or file.is_relative_to(RESOURCES / 'base/media')
               or file.is_relative_to(RESOURCES / 'base/profile')}
    with ZipFile(path) as app:
        check_zip(app, {'pack.info', 'entry-default.hap'}, 'App Pack')
        metadata = json.loads(app.read('pack.info'))
        hap_bytes = app.read('entry-default.hap')
    with ZipFile(BytesIO(hap_bytes)) as hap:
        check_zip(hap, {'module.json', 'resources.index', 'ets/modules.abc', 'pack.info', *sources}, 'HAP')
        info = metadata['summary']['app']
        expected_version = {'code': app_config['versionCode'], 'name': app_config['versionName']}
        module = json.loads(hap.read('module.json'))
        app = module['app']
        if (json.loads(hap.read('pack.info')) != metadata or info['bundleName'] != app_config['bundleName']
                or app['bundleName'] != app_config['bundleName'] or info['version'] != expected_version
                or app['versionCode'] != expected_version['code'] or app['versionName'] != expected_version['name']
                or app['buildMode'] != 'release' or app['debug'] is not False
                or module['module']['type'] != 'entry' or module['module']['name'] != 'entry'
                or not hap.getinfo('ets/modules.abc').file_size):
            raise ValueError('Unexpected App Pack identity, version, module or build mode.')
        for name, source in sources.items():
            bundled = hap.read(name)
            original = source.read_bytes()
            if name.startswith('resources/base/profile/') and name.endswith('.json'):
                matches = json.loads(bundled) == json.loads(original)
            else:
                matches = bundled == original
            if not matches:
                raise ValueError('Bundled resource differs from client build: ' + name)
    return hap_bytes


def publish_atomic(destination, data):
    with NamedTemporaryFile(dir=destination.parent, delete=False) as file:
        temp = Path(file.name)
    try:
        temp.write_bytes(data)
        temp.chmod(0o644)
        temp.replace(destination)
    finally:
        temp.unlink(missing_ok=True)


if __name__ == '__main__':
    pack, destination = map(Path, sys.argv[1:])
    encoded = pack.read_bytes()
    hap_bytes = verify_pack(ROOT, BytesIO(encoded))
    if destination.suffix != '.app':
        raise SystemExit('Expected an App Pack destination.')
    publish_atomic(destination.with_suffix('.hap'), hap_bytes)
    publish_atomic(destination, encoded)
