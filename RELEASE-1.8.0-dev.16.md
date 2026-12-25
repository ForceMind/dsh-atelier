# Atelier 1.8.0-dev.16 — preview candidate

This is a standalone workbench preview for DSH `0.3.0-rc.4` on Windows Desktop. It is not the stable `1.7.0` release, a Suite migration, or a recommendation to replace a working installation. The development manifest admits `0.3.0-rc.2 || ^0.3.0-rc.3`; other hosts in the range have not been fully exercised with this build.

## Changes

- Reply suggestions should name the next task; bare continuation filler is discarded without an extra model call. A draft still only inserts text and never sends it or grants permission. Automatic suggestions still default to on after five idle seconds and can incur API fees.
- A composer-level observer attempts to retain a supported explicit effort after a same-provider model switch. It checks the native selection and skips incompatible effort levels or stale operations.
- Includes the stock model-name opener cleanup for the generic identity preset and the smaller default draft context and stage-specific timeout diagnostics from dev.14.

## Deployment and acceptance

- The Windows daily profile has the private local `@local/dsh-atelier@1.8.0-dev.16` build enabled. Its 19 installed files matched the reviewed local archive, and the persistent carry observer was registered. The private dev.14 rollback package was retained. This does not verify installation of the separate public npm artifact.
- 378 offline tests passed on the deployed source, with no failures across 380 fixed-output checks over 100 synthetic dialogue cases. A real draft attempt completed, but that sample does not establish model quality or prove the timeout no longer occurs.
- The actual desktop model-switch readback and full composer-input matrix remain open. Public-package clean-profile installation and rollback must be tracked separately from the daily deployment. Do not run the public and local bundles together: they share storage, projections and tool registrations.
- Stable npm `latest`, the main branch and the community market entry are separate release targets. Do not promote this preview to stable without completing the acceptance checks in the [roadmap](ROADMAP.md).
