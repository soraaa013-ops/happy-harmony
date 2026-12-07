# Third-party notices

This is an independent, unofficial project. It is not affiliated with or endorsed by Happy Engineering or Huawei.

## Happy

The wire-protocol and cryptographic layouts in `client/src/crypto.js` and `client/src/happy-client.js` are adapted from and informed by [slopus/happy](https://github.com/slopus/happy), MIT licensed.

Copyright (c) 2026 Happy Coder Contributors

The full upstream MIT notice is preserved in [docs/upstream-license.txt](docs/upstream-license.txt). Inspected source paths and the upstream commit are recorded in [docs/upstream.json](docs/upstream.json). The upstream repository is not vendored or modified.

The relay voice grant and client tool contracts follow the mobile client's [VoiceApi and VoiceTools](https://github.com/slopus/happy/tree/fba6d9b339ed57baa563082828ab3746d28f0b5d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/voice). The legacy voice agent ID is the public ID in that revision's Android build configuration.

## Bundled runtime dependencies

- ElevenLabs JavaScript SDK 1.39.0 (MIT) and its WebRTC transport LiveKit (Apache-2.0). Their bundled notices are in [elevenlabs-runtime.txt](docs/licenses/elevenlabs-runtime.txt).
- TweetNaCl.js 1.0.3: Unlicense.
- @noble/hashes 1.8.0: MIT.
- @noble/ciphers 1.3.0: MIT.
- socket.io-client 4.8.1 and associated Engine.IO/parser packages: MIT.
- qrcode-generator 1.4.4: MIT.

`package-lock.json` pins the dependency graph. License files are included under `docs/licenses/` and embedded source notices are retained by esbuild. Build tooling and test-only dependencies are not included in the app's runtime.

Agent workspace changes use jsdiff (BSD-3-Clause). The license is included in [diff-LICENSE.txt](docs/licenses/diff-LICENSE.txt).

The rich document editor uses Yjs and its lib0 and isomorphic.js dependencies. Their MIT license notices are included in `docs/licenses/`.

The optional Agent v1 transport includes a Go WebAssembly client built with slopus/tailcat at e00cdde6ff787f801361ff85ed085775c775d4c5 and Go 1.27.2. See [runtime license texts](docs/licenses/tailcat-runtime.txt) and [build script](scripts/build-tailcat.sh).

Markdown messages use markdown-it and its dependencies. License texts are collected in [Markdown runtime notices](docs/licenses/markdown-runtime.txt).

Interface translations for common Happy actions are adapted from the official Android string resources. Version 0.4.1 also incorporates the newer Agent and team messaging terminology. [Original mobile baseline](https://github.com/slopus/happy/tree/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/res) · [0.4.1 mobile review](https://github.com/slopus/happy/tree/9c627dd71e3499f0faad3bb984a7581beef4e2d5/packages/happy-android/app/src/main/res) · [Happy license](docs/upstream-license.txt)

The bundled Mermaid 11.17.2 browser renderer is copied from the published npm archive, verified against its registry SHA-512 integrity. It is distributed under the [Mermaid license](docs/licenses/mermaid-LICENSE.txt). The upstream mobile release notes were taken from the original mobile baseline.

## Welcome screen artwork

Happy wordmarks are copied from the Android drawable resources. Four scenes (alien monster, wand, robot and sparkles) are rendered from the Happy Coder Contributors' MIT animations. Their notice is in [happy-start-scenes.txt](docs/licenses/happy-start-scenes.txt). The [upstream provenance record](https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-ios/Sources/HappyUI/Resources/Animations/PROVENANCE.md) identifies the source of each scene.

The sky and cloud stills are rendered from Happy's ports of Grain Gradient and Liquid Metal. Powered by Paper Shaders: https://shaders.paper.design

The TV, llama, lock and open hands are unmodified Google Noto Emoji PNG artwork from [Noto Emoji v2.042](https://github.com/googlefonts/noto-emoji/tree/d79d23e6822e0f6e5731b114cbfb26b2a4e380da/png/128). The Paper shaders and Noto images use [Apache License 2.0](docs/licenses/start-art-apache-2.0.txt).
