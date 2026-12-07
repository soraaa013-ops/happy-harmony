import {execFileSync} from 'node:child_process';
import test from 'node:test';

test('release export, App Pack contents and signing checks', () => {
  execFileSync('python3', ['tests/fixtures/release_artifacts_test.py'], {stdio: 'inherit'});
});
