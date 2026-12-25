# Atelier 1.8.0-dev.16 — preview candidate

This is a standalone workbench preview. It is not the stable `1.7.0` release, a Suite migration, or a recommendation to replace a working installation. The manifest admits DSH `0.3.0-rc.2 || ^0.3.0-rc.3`. The local desktop bundle was verified on `0.3.0-rc.4`; the public-format package was checked separately with `0.3.0-rc.5`.

## Changes

- Reply suggestions should name the next task; bare continuation filler is discarded without an extra model call. A draft still only inserts text and never sends it or grants permission. Automatic suggestions still default to on after five idle seconds and can incur API fees.
- A composer-level observer attempts to retain a supported explicit effort after a same-provider model switch. It checks the native selection and skips incompatible effort levels or stale operations.
- Includes the stock model-name opener cleanup for the generic identity preset and the smaller default draft context and stage-specific timeout diagnostics from dev.14.

## Deployment and acceptance

- The Windows daily profile has the private local `@local/dsh-atelier@1.8.0-dev.16` build enabled. Its 19 installed files matched the reviewed local archive, and the persistent carry observer was registered. The private dev.14 rollback package was retained. This does not verify installation of the separate public npm artifact.
- 378 offline tests passed on the deployed source, with no failures across 380 fixed-output checks over 100 synthetic dialogue cases. A real draft attempt completed, but that sample does not establish model quality or prove the timeout no longer occurs.
- The separate `dsh-atelier-plugin@1.8.0-dev.16` archive installed in a clean `0.3.0-rc.5` Web profile using declared dependencies and no installation scripts. The Host entry imported and the DSH configuration composed with the preview present. This was not a live Web UI test, and public-package rollback has not been exercised. Do not run the public and local bundles together: they share storage, projections and tool registrations.
- The actual desktop model-switch readback and full composer-input matrix remain open.
- Stable npm `latest`, the main branch and the community market entry are separate release targets. Do not promote this preview to stable without completing the acceptance checks in the [roadmap](ROADMAP.md).

## Reviewed public-format archive

- File: `dsh-atelier-plugin-1.8.0-dev.16.tgz` (43 files, 267856 bytes)
- SHA-256: `080274a489450770c761ee9aef0dc27fe41c26380f32e50857098f6eff79fa5d`
- npm integrity: `sha512-nhz0qBRoDiYz7xTpYp/H5ziyj2odQCkRrsGmgk1viajSkXoJdfspk1YxcaUoJ8u9X4Q3BNv5iltwqFGFYQs8tg==`
