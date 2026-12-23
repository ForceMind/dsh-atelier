# Atelier1.7.0 publication record

Verified2026-11-05. Release source commit: `b9a7343bf9083dcc1f0fa0b120eee63dbd31ec8e`.

## Published and verified

- npm package: `dsh-atelier-plugin@1.7.0`; public registry `latest` resolves1.7.0.
- GitHub tag/release: https://github.com/ForceMind/dsh-atelier/releases/tag/v1.7.0
- Public asset: https://github.com/ForceMind/dsh-atelier/releases/download/v1.7.0/dsh-atelier-plugin-1.7.0.tgz
-153 local regression tests passed. Release commit/tag CI passed on Node22 and24: https://github.com/ForceMind/dsh-atelier/actions/runs/41981324008
- Exact reviewed tarball installed with official CLI into a fresh isolated rc.5 profile and booted successfully: Host buildatelier-1.7.0, one Client entry, context policyv2, latest candidate cache/hit-area/click-through controls. No paid model request was sent for release testing. Fixture Host stopped and collected.

## Artifact identity

39 package files; compressed171681bytes. npm registry download and GitHub public download are byte-identical to the reviewed local archive. Experiments, fixture profile data, logs and credentials are excluded from npm files.

```
SHA-256 6cc38d364a1fa764d229efc19c5543572ad505e2d2fc2e0d752f763ee103bba8
npm integrity sha512-EIJCmwEb6QFZnCSXqCkY8x8b1dNLpDyjCzmbu8B7PKc0kfYCyvLjiS/tocIWHI0Zu6Z1/jsPQrD6ZW9K0detSQ==
```

Publishing initially required refreshed npm authentication and then EOTP browser/terminal confirmation, completed privately by the maintainer. An intermediate registry404 was not treated as success; subsequent metadata and downloaded bytes were verified. No credential or authentication URL is included here.

## Marketplace

- Updated only this plugin's entry in the owned catalog fork; pinned asset changes from1.5.0 to1.7.0 and descriptions disclose default-on automatic suggestions/API fees.
- PR: https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/12218
- Rechecked 2026-12-23: the PR merged on 2026-11-05. The [public catalog index](https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json) advertises `dsh-atelier-plugin@1.7.0`, and npm `latest` is `1.7.0`. Entries below are historical observations made before the merge/index refresh.
- Follow-up2026-11-05 15:18 Asia/Shanghai: PR remains OPEN, merge state CLEAN, both `check` and `Submission gate` completed SUCCESS; no reviews or comments requesting changes. The upstream main entry still pins1.5.0, and the configured unversioned catalog still advertises1.6.0. No revision or review ping is needed. Submission is NOT merger, and npm publication is NOT market index refresh.
- Follow-up2026-11-05 15:28 Asia/Shanghai: PR still OPEN/CLEAN, both checks SUCCESS, no review comments; diff touches only `data/plugins/ForceMind__dsh-atelier.yml`. Configured market target remains1.6.0. Verified upstream [build workflow](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/.github/workflows/build-site.yml): site deployment on pushes is separate from npm catalog publication, which runs on schedule (`23 2 * * *`, UTC) or maintainer dispatch. Merge alone does not prove CDN/default target refresh; no workflow was dispatched and no review ping posted.
- Autonomous follow-up rounds1–3: unchanged OPEN/CLEAN, both checks SUCCESS, no comments/reviews, upstream main still pins1.5.0, configured target remains1.6.0. Latest published catalog `2026.1105.15517` (published2026-11-05T04:41:31.678Z) was also read by its immutable versioned URL and contains only Atelier1.6.0, ruling out merely a local unversioned-cache issue. Progress requires upstream maintainer review/merge and a subsequent catalog publication; stop repeated polling rather than posting duplicate pings or dispatching workflows.
- This follow-up did not switch, disable, uninstall or modify the daily local Atelier installation; no scheduled task was created.
- Direct install while indexing is pending: `dsh-atelier-plugin@1.7.0`.

## Release boundaries

Automatic suggestions default ON/5seconds; dedicated available Luna/low route, bounded recent dialogue and possible API fees. Click/keyboardTab accepts only; nativeSend remains the sole submission path. Editing hides cached suggestion and clearing restores it without generation. Body capture remains opt-in/OFF; prior profile settings preserved. RequiresDSH>=0.2.1-rc.5<0.3.0.

Real paid Luna quality, full physical mouse/IME/attachment matrix and all operating systems are not claimed. Browser extension overlay blocked some automated physical clicks; native hit-testing, keyboard/button activation and edit-clear restoration were verified locally and user accepted the local version.

Suite consolidation is experimental, not shipped as npm dependencies; BRE/context stay separate, BrowserSkill independent. Permanent deletion and Saturn Host modifications remain deferred. Daily profile installation was not switched from local to public package.
