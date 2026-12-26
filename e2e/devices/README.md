# Portable journeys

The same journey, run on desktop browsers, phone-sized windows, simulators and real devices, with one kind of record for all of them.

```
npm run test:e2e:devices                             # the usual targets
npm run test:e2e:devices -- chrome-desktop           # only these
npm run test:e2e:devices -- --list                   # every target
npm run test:e2e:devices -- --dist <dir>             # a build made by an earlier run
```

Records (`.json`) and pictures go to `e2e/devices/.output/`. Everything is served from this computer by a stand-in server (`e2e/journeys/standin.mjs`); no other site is contacted.

## What each target needs

| Target | Needs |
|---|---|
| `chrome-*`, `edge-desktop` | Chrome or Edge on this computer |
| `webkit-*`, `firefox-desktop` | `npx playwright-core install webkit firefox` |
| `android-chrome` | An Android emulator or phone listed by `adb devices`. Set `ADB_PATH` if `adb` is not on the path, and `ANDROID_SERIAL` if there is more than one |
| iOS simulator, iPhone | A Mac; there is no driver here yet |

A target that is missing gives a record in which every check is `not-run`.

## Reading a record

- `target` and `settings` are what the browser or the device said about itself during the run, not the name of the target.
- `emulated-viewport` is a desktop browser with a phone's size. It says nothing about a phone's browser, keyboard, voice or screen reader.
- `app.dirty: true` means the build cannot be tied to a commit. Such a record is for trying things out and is not evidence.
- `not-run` and `error` are kept in the record; they are not passes.
- A record never closes a checklist item. A person does that.

## Writing a journey

`reply-survives.mjs` is the example.

- Find controls by role and name, and text by its words.
- Wait for what the person would see, not for a number of milliseconds.
- Ask the stand-in server what it received; do not read the app's own state.
- Use made-up words only. Records may not hold tokens, personal data or real documents.
- Export `name`, `checks`, `items`, `notCovered`, `flags` and `run`, and add the journey to `JOURNEYS` in `run.mjs`.
