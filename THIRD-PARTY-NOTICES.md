# Sources and licenses

## CodexHost extension and artwork

This project separates the Pet Companion extension originally submitted in [CodexHost #1312](https://github.com/BytePioneer-AI/codex-host/pull/1312), commit `b36ed5153f2ff226d3c66b3abb3625ac1ab29f4a`. It uses the public Host services merged by [#1332](https://github.com/BytePioneer-AI/codex-host/pull/1332); Host implementation files are not bundled.

The extension source and the CodexHost otter are distributed under **LGPL-3.0-only**, as in [the upstream project](https://github.com/BytePioneer-AI/codex-host). `LICENSE` contains the full LGPL v3 terms.

`assets/codexhost-otter.svg` combines the upstream colored otter and light interior backing from `packages/renderer-extension/src/assets/codexhost-otter-color.svg` and `codexhost-otter-dark.svg`. The renderer adds motion without changing the brand silhouette. `assets/codex.png` is the existing Codex App mark used in the upstream Web sidebar; it identifies official Codex sessions. Product names and marks identify their respective projects.

`assets/codexhost-otter-3d.png` is an AI-assisted adaptation of the CodexHost otter generated through the configured Lingfaku `gpt-image-2` workflow. `scripts/assemble-otter.py` assembles its nine action poses and nine working frames into a 3×6 sheet. The built-in otter renderer uses this sheet for the translucent cyan display, tapping, blinking and tail movement.

`assets/otter-maid-scenes.webp` is project artwork generated with AI assistance through the project's configured Lingfaku image workflow and assembled into a custom 4×7 scene sheet by `scripts/assemble-maid.py`. The sheet contains idle, wave, repair, cry and celebrate scenes. It is not supplied by CodexHost, is not part of the upstream otter artwork, and has no separate artwork license declaration. The bundled metadata identifies it as project artwork; do not attribute it to the upstream CodexHost contributors or apply the upstream otter license to it.

## Bundled image decoders

`vendor/` contains generated JavaScript bundles and unmodified WASM encoded as base64 ES modules from pinned npm packages. The installer accepts standard module and text files; no runtime fetch or npm installation is required.

| Component | Version | Source | License files |
| --- | --- | --- | --- |
| jSquash PNG | 3.1.1 | https://github.com/jamsinclair/jSquash/tree/main/packages/png | `vendor/png.LICENSE.txt`, `vendor/png.codec.LICENSE.txt` |
| jSquash WebP | 1.5.0 | https://github.com/jamsinclair/jSquash/tree/main/packages/webp | `vendor/webp.LICENSE.txt`, `vendor/webp.codec.LICENSE.txt` |

The JavaScript wrappers are Apache-2.0; accompanying codec notices are retained verbatim. Bundles are produced with esbuild by `scripts/build-codecs.mjs`, without editing decoder source. The WASM executes only in the Node backend. Frontend modules use no third-party runtime libraries.

## Market pets

Downloaded pets are not redistributed in this repository or its ZIP. The library retains each market's author, source URL, supplied license and license text from the archive. These assets remain subject to their respective terms. A missing license is shown as missing and is not treated as a grant of redistribution rights.
