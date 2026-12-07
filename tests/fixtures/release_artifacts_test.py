"""Exercise release checks with disposable packages and signing metadata."""
import importlib.util
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZipFile

SCRIPTS = Path(__file__).resolve().parents[2] / 'scripts'
sys.path.insert(0, str(SCRIPTS))
sys.dont_write_bytecode = True
from release_artifacts import MANIFEST, RAW, export_files, verify_pack


def module(name):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / (name + '.py'))
    target = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(target)
    return target


sign = module('sign-release')
device = module('package-device')


def zipped(entries):
    target = io.BytesIO()
    with ZipFile(target, 'w') as archive:
        for name, data in entries.items():
            archive.writestr(name, data)
    return target.getvalue()


class ReleaseChecks(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        source = {'bundleName': 'example.release', 'versionCode': 7, 'versionName': '1.0.0'}
        self.module = {'app': {**source, 'debug': False, 'buildMode': 'release'},
                       'module': {'type': 'entry', 'name': 'entry'}}
        self.metadata = json.dumps({'summary': {'app': {'bundleName': source['bundleName'],
                                                       'version': {'code': 7, 'name': '1.0.0'}}}})
        files = {str(RAW / 'app.js'): 'client', 'harmony/build-profile.json5': '{"app":{}}',
                 'harmony/AppScope/app.json5': json.dumps({'app': source}),
                 'docs/device-demo.md': 'guide', 'docs/resume-release-setup.md': 'release',
                 'scripts/start-codex.sh': '#!/bin/bash'}
        files[str(MANIFEST)] = '\n'.join(sorted([*files, str(MANIFEST)])) + '\n'
        for name, value in files.items():
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(value)

    def pack(self, extra=None):
        files = {'module.json': json.dumps(self.module), 'pack.info': self.metadata,
                 'resources.index': 'compiled', 'ets/modules.abc': 'code', 'resources/rawfile/app.js': 'client'}
        files.update(extra or {})
        hap = zipped(files)
        path = self.root / 'pack.app'
        path.write_bytes(zipped({'entry-default.hap': hap, 'pack.info': self.metadata}))
        return path

    def test_rejects_unexpected_hap_bytes_and_identity(self):
        self.assertTrue(verify_pack(self.root, self.pack()))
        for extra in [{'resources/rawfile/unknown.json': 'local state'},
                      {'resources/rawfile/app.js': 'old build'}, {'pack.info': '{}'}]:
            with self.subTest(extra=extra), self.assertRaises(ValueError):
                verify_pack(self.root, self.pack(extra))
        for key, value in [('versionCode', 6), ('debug', True), ('buildMode', 'debug')]:
            original = self.module['app'][key]
            self.module['app'][key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                verify_pack(self.root, self.pack())
            self.module['app'][key] = original

    def test_export_is_reproducible_and_excludes_private_files(self):
        (self.root / 'harmony' / 'private-settings.json').write_text('fixture only')
        out = self.root / 'export.zip'
        device.package(self.root, out)
        self.assertGreater(device.verify(self.root, out), 0)
        script = self.root / 'scripts/start-codex.sh'
        original = script.read_bytes()
        script.write_bytes(b'stale source file')
        with self.assertRaisesRegex(ValueError, 'differs'):
            device.verify(self.root, out)
        script.write_bytes(original)
        first = out.read_bytes()
        for file in self.root.rglob('*'):
            os.utime(file, (2000000000, 2000000000))
        device.package(self.root, out)
        self.assertEqual(out.read_bytes(), first)
        with ZipFile(out) as archive:
            self.assertNotIn('harmony/private-settings.json', archive.namelist())
            self.assertEqual(archive.getinfo('scripts/start-codex.sh').external_attr >> 16 & 0o777, 0o755)
        (self.root / 'harmony/build-profile.json5').write_text('{"app":{"signingConfigs":[{}]}}')
        with self.assertRaises(ValueError):
            device.package(self.root, out)
        self.assertEqual(out.read_bytes(), first)

    def test_rejects_private_paths_even_when_listed(self):
        manifest = self.root / MANIFEST
        original = manifest.read_text()
        for name in ['.release/notes.txt', '.demo/account.json', '.env.local', 'harmony/local.properties',
                     'scripts/fixture.p12', 'harmony/entry/build/signing-info.json']:
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, 'Private or generated'):
                manifest.write_text(original + name + '\n')
                export_files(self.root)

    def test_rejects_linked_input_and_missing_source(self):
        script = self.root / 'scripts/start-codex.sh'
        script.unlink()
        with self.assertRaises(ValueError):
            export_files(self.root)
        script.symlink_to(self.root / 'docs/device-demo.md')
        with self.assertRaises(ValueError):
            export_files(self.root)

    def test_requires_specific_release_profile_and_matching_period(self):
        profile = {'verifiedPassed': True, 'content': {'bundle-info': {'bundle-name': 'example.release',
                   'distribution-certificate': '-----BEGIN CERTIFICATE-----\nYQ==\n-----END CERTIFICATE-----'},
                   'type': 'release', 'app-distribution-type': 'app_gallery',
                   'validity': {'not-before': 100, 'not-after': 200}}}
        self.assertEqual(sign.validate_profile(profile, 'example.release', 199), b'a')
        with self.assertRaises(ValueError): sign.validate_profile(profile, 'wrong.bundle', 150)
        with self.assertRaises(ValueError): sign.validate_profile(profile, 'example.release', 200)
        profile['content']['app-distribution-type'] = 'enterprise_normal'
        with self.assertRaises(ValueError): sign.validate_profile(profile, 'example.release', 150)
        profile['content']['app-distribution-type'] = 'app_gallery'
        profile['verifiedPassed'] = 'false'
        with self.assertRaises(ValueError): sign.validate_profile(profile, 'example.release', 150)

    def test_profile_requires_trusted_signer_and_supports_an_independently_pinned_rotation(self):
        def openssl(args, payload=None):
            return subprocess.run(['openssl', *args], input=payload, cwd=self.root, capture_output=True, check=True)
        openssl(['req', '-new', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes',
                 '-days', '1', '-subj', '/CN=TestCA', '-keyout', 'ca.key', '-out', 'ca.pem'])
        openssl(['req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes',
                 '-subj', '/C=CN/O=Huawei/OU=HOS AppGallery/CN=HOS Profile Management', '-keyout', 'key',
                 '-out', 'cert.csr'])
        (self.root / 'extensions').write_text('basicConstraints=critical,CA:FALSE\nkeyUsage=digitalSignature\n')
        openssl(['x509', '-req', '-in', 'cert.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key',
                 '-extfile', 'extensions', '-days', '1', '-out', 'leaf.pem'])
        openssl(['cms', '-sign', '-binary', '-nodetach', '-signer', 'leaf.pem', '-inkey', 'key',
                 '-certfile', 'ca.pem', '-outform', 'DER', '-out', 'test.p7b'], b'{}')
        profile = self.root / 'test.p7b'
        option = 'HAPPY_HARMONY_AGC_PROFILE_SIGNER_PEM'
        with patch.dict(os.environ, {option: ''}), self.assertRaisesRegex(ValueError, 'trusted AppGallery'):
            sign.verify_profile_authority(profile, self.root)
        with patch.dict(os.environ, {option: str(self.root / 'ca.pem')}), self.assertRaisesRegex(ValueError, 'leaf'):
            sign.verify_profile_authority(profile, self.root)
        with patch.dict(os.environ, {option: str(self.root / 'leaf.pem')}):
            digest = sign.verify_profile_authority(profile, self.root)
            self.assertRegex(digest, '^[a-f0-9]{64}$')

    def test_npm_inputs_have_https_urls_and_integrity(self):
        lock = json.loads((SCRIPTS.parent / 'package-lock.json').read_text())
        for name, package in lock['packages'].items():
            if name:
                with self.subTest(package=name):
                    source = urlsplit(package['resolved'])
                    self.assertEqual(source.scheme, 'https')
                    self.assertIsNone(source.username)
                    self.assertTrue(package['integrity'].startswith('sha512-'))

    def test_all_materials_required(self):
        with self.assertRaisesRegex(ValueError, r'\.cer.*\.p7b'):
            sign.materials(self.root)


if __name__ == '__main__':
    unittest.main()
