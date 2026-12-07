"""Sign and verify the locally built AppGallery release App Pack."""
import argparse
import hashlib
import json
import os
import re
import ssl
import subprocess
import tempfile
import time
from pathlib import Path

from release_artifacts import ROOT, verify_pack


def materials(release):
    result = {}
    problems = []
    for name in ['happy-harmony-release.p12', 'keystore.password', '*.cer', '*.p7b']:
        paths = [p for p in release.glob(name) if p.is_file() and not p.is_symlink()]
        if len(paths) != 1:
            problems.append(f'{name} (expected one file, found {len(paths)})')
        else:
            result[name] = paths[0]
    if problems:
        raise ValueError('Missing or ambiguous local release materials: ' + ', '.join(problems)
                         + '. See docs/resume-release-setup.md.')
    return result


def sdk_sign_tool(jar, args, password=None):
    # The Linux JVM reads its argument file from stdin, keeping passwords out of ps.
    params = ['-jar', str(jar), *map(str, args)]
    if password is not None:
        params += ['-keystorePwd', password, '-keyPwd', password]
    if any(not p or any(c in p for c in '\r\n\x00') for p in params):
        raise ValueError('Empty argument or unsupported control character in signing inputs.')
    argfile = '\n'.join('"' + p.replace('\\', '\\\\').replace('"', '\\"') + '"' for p in params)
    proc = subprocess.run(['java', '@/dev/stdin'], input=argfile, text=True,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    if proc.returncode:
        raise ValueError(f'Huawei SDK {args[0]} failed (exit {proc.returncode}).')


def openssl_public_key(data):
    return subprocess.check_output(['openssl', 'x509', '-inform', 'DER', '-pubkey', '-noout'], input=data)


def certificate_chain(path):
    pem = subprocess.check_output(['keytool', '-printcert', '-rfc', '-file', path], text=True)
    blocks = re.findall(r'-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----', pem, re.S)
    return [ssl.PEM_cert_to_DER_cert(block) for block in blocks]


def validate_profile(result, bundle, now):
    if result.get('verifiedPassed') is not True:
        raise ValueError('Huawei SDK did not verify the release Profile.')
    content = result['content']
    info = content['bundle-info']
    if (content['type'] != 'release' or content['app-distribution-type'] != 'app_gallery'
            or info['bundle-name'] != bundle):
        raise ValueError(f'Expected an app_gallery release Profile for {bundle}.')
    if not content['validity']['not-before'] <= now < content['validity']['not-after']:
        raise ValueError('Release Profile is outside its validity period.')
    return ssl.PEM_cert_to_DER_cert(info['distribution-certificate'])


def verify_profile_authority(profile, work):
    # The SDK checks the CMS signature. Establish which service signed it.
    signer = work / 'profile-signer.pem'
    root_ca = ROOT / 'scripts/pki/huawei-cbg-root-g2.pem'
    args = ['openssl', 'cms', '-verify', '-binary', '-inform', 'DER', '-in', profile, '-purpose', 'any',
            '-no-CApath', '-no-CAstore', '-signer', signer, '-out', os.devnull]
    verify = subprocess.run([*args, '-CAfile', root_ca], capture_output=True)
    if verify.returncode == 0 and signer.read_text().count('-----BEGIN CERTIFICATE-----') == 1:
        identity = subprocess.check_output(['openssl', 'x509', '-in', signer, '-noout',
                                            '-nameopt', 'RFC2253', '-subject', '-issuer'], text=True).splitlines()
        if identity == ['subject=CN=HOS Profile Management,OU=HOS AppGallery,O=Huawei,C=CN',
                        'issuer=CN=Huawei CBG Software Signing Service CA,OU=Huawei CBG,O=Huawei,C=CN']:
            return hashlib.sha256(ssl.PEM_cert_to_DER_cert(signer.read_text())).hexdigest()

    # A release operator can independently pin a rotated AGC Profile signer.
    # The entire end-entity certificate is trusted; no subject-name matching is used here.
    known = os.environ.get('HAPPY_HARMONY_AGC_PROFILE_SIGNER_PEM')
    if known:
        pinned = Path(known).read_text().strip()
        if pinned.count('-----BEGIN CERTIFICATE-----') != 1:
            raise ValueError('Expected one independently trusted AGC Profile signing certificate.')
        expected_der = ssl.PEM_cert_to_DER_cert(pinned)
        constraints = subprocess.check_output(['openssl', 'x509', '-in', known, '-noout', '-ext', 'basicConstraints'],
                                              text=True, stderr=subprocess.DEVNULL)
        if 'CA:TRUE' in constraints:
            raise ValueError('Pin the independently verified Profile signer leaf, not a CA certificate.')
        verify = subprocess.run([*args, '-CAfile', known, '-partial_chain', '-nointern', '-certfile', known],
                                capture_output=True)
        if verify.returncode == 0 and signer.read_text().count('-----BEGIN CERTIFICATE-----') == 1:
            if ssl.PEM_cert_to_DER_cert(signer.read_text()) == expected_der:
                return hashlib.sha256(expected_der).hexdigest()
    raise ValueError('Release Profile did not verify under a trusted AppGallery Profile signing authority.')


def validate_cert_dates(cert_der, now):
    dates = subprocess.check_output(['openssl', 'x509', '-inform', 'DER', '-noout', '-dates'], input=cert_der)
    fields = dict(line.split('=', 1) for line in dates.decode('ascii').splitlines())
    if not ssl.cert_time_to_seconds(fields['notBefore']) <= now < ssl.cert_time_to_seconds(fields['notAfter']):
        raise ValueError('Release certificate is outside its validity period.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--channel', choices=('store', 'invitation'), default='store')
    parser.add_argument('--check', action='store_true', help='verify inputs only')
    args = parser.parse_args()
    publisher_ready = True
    if args.channel == 'store':
        publisher_ready = subprocess.run(['node', 'scripts/publisher.mjs', '--check'], cwd=ROOT).returncode == 0
    if subprocess.run(['node', 'scripts/billing-settings.mjs'], cwd=ROOT).returncode:
        raise ValueError('AppGallery billing configuration did not pass validation.')
    files = materials(ROOT / '.release')
    if not publisher_ready:
        raise ValueError('Commercial publisher configuration did not pass validation.')
    cert, profile = files['*.cer'], files['*.p7b']
    store, password_file = files['happy-harmony-release.p12'], files['keystore.password']
    alias = 'happy_harmony_release'
    jar = Path(os.environ['DEVECO_SDK_HOME']) / 'default/openharmony/toolchains/lib/hap-sign-tool.jar'
    if not jar.is_file():
        raise ValueError('Huawei SDK hap-sign-tool.jar is unavailable.')
    expected = json.loads((ROOT / 'harmony/AppScope/app.json5').read_text())['app']['bundleName']
    artifacts = ROOT / 'artifacts'
    artifacts.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=artifacts) as temp:
        work = Path(temp)
        decoded = work / 'verified.json'
        signer_digest = verify_profile_authority(profile, work)
        print('Verified AGC Profile signer SHA-256: ' + signer_digest)
        sdk_sign_tool(jar, ['verify-profile', '-inFile', profile, '-outFile', decoded])
        now = time.time()
        cert_der = validate_profile(json.loads(decoded.read_text()), expected, now)
        validate_cert_dates(cert_der, now)
        if cert_der not in certificate_chain(cert):
            raise ValueError('Release certificate differs from the Profile distribution certificate.')
        stored = subprocess.check_output(['keytool', '-exportcert', '-keystore', store, '-alias', alias,
                                          '-storepass:file', password_file])
        if openssl_public_key(stored) != openssl_public_key(cert_der):
            raise ValueError('Release certificate public key differs from the project keystore.')
        password = password_file.read_text().rstrip('\r\n')
        if not password or any(c in password for c in '\r\n\x00'):
            raise ValueError('The keystore password file must contain a single nonempty line.')
        if args.check:
            print(f'Local {args.channel} signing inputs verified for {expected}.')
            return
        subprocess.run(['bash', 'scripts/build-hap.sh', work], cwd=ROOT, check=True)
        name = ('happy-harmony-release-signed.app' if args.channel == 'store'
                else 'happy-harmony-invitation-signed.app')
        signed = work / name
        embedded = work / 'profile.p7b'
        source = work / 'happy-harmony-unsigned.app'
        sdk_sign_tool(jar, ['sign-app', '-mode', 'localSign', '-signAlg', 'SHA256withECDSA',
                            '-keyAlias', alias, '-keystoreFile', store, '-appCertFile', cert,
                            '-profileFile', profile, '-inFile', source, '-outFile', signed], password)
        sdk_sign_tool(jar, ['verify-app', '-inFile', signed, '-outCertChain', work / 'chain.cer',
                            '-outProfile', embedded])
        if cert_der not in certificate_chain(work / 'chain.cer') or embedded.read_bytes() != profile.read_bytes():
            raise ValueError('The signed App Pack contains a different certificate or Profile.')
        if verify_pack(ROOT, signed) != (work / 'happy-harmony-unsigned.hap').read_bytes():
            raise ValueError('The signed App Pack contains a different entry HAP.')
        digest = hashlib.sha256(signed.read_bytes()).hexdigest()
        signed.replace(artifacts / name)
        print(f'Verified {artifacts / name}\nSHA-256 {digest}')


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        raise SystemExit(str(error))
