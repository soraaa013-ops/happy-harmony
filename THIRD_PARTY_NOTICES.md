# Third-party notices

This is an independent, unofficial project. It is not affiliated with or endorsed by Happy Engineering or Huawei.

## Happy

The wire-protocol and cryptographic layouts in `client/src/crypto.js` and `client/src/happy-client.js` are adapted from and informed by [slopus/happy](https://github.com/slopus/happy), MIT licensed.

Copyright (c) 2026 Happy Coder Contributors

The full upstream MIT notice is preserved in [docs/upstream-license.txt](docs/upstream-license.txt). Inspected source paths and the upstream commit are recorded in [docs/upstream.json](docs/upstream.json). The upstream repository is not vendored or modified.

## Bundled runtime dependencies

- TweetNaCl.js 1.0.3: Unlicense.
- @noble/hashes 1.8.0: MIT.
- @noble/ciphers 1.3.0: MIT.
- socket.io-client 4.8.1 and associated Engine.IO/parser packages: MIT.
- qrcode-generator 1.4.4: MIT.

`package-lock.json` pins the dependency graph. License files are included under `docs/licenses/` and embedded source notices are retained by esbuild. Build tooling and test-only dependencies are not included in the app's runtime.
