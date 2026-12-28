# Portable journeys

The same journey, run on desktop browsers, phone-sized windows, simulators and real devices, with one kind of record for all of them.

```
npm run test:e2e:devices                             # the usual targets
npm run test:e2e:devices -- chrome-desktop           # only these
npm run test:e2e:devices -- --journeys keyboard      # only these journeys
npm run test:e2e:devices -- --list                   # every target and journey
npm run test:e2e:devices -- --dist <dir>             # a build made by an earlier run
```

Records (`.json`) and pictures go to `e2e/devices/.output/`, or to `--out <dir>`.

## Where a run takes place

| Place | Who answers | How |
|---|---|---|
| Stand-in (the default) | A server of our own on this computer (`e2e/journeys/standin.mjs`). It can lose a connection without a sign. No other site is contacted | nothing to add |
| Isolated staging | The real API and the real pages on this computer, with made-up accounts | `--environment staging --base-url http://localhost:<port> --people <file.mjs> [--dist <the build it serves>]` |

Only an address on this computer is accepted. The `--people` file exports `person(name, flags)`, which makes an account and gives `{ access, refresh }`, `apiCommit` and `isolation`. The steps of a journey are the same in both places. A check that only the stand-in can make is `not-run` in staging, with the reason.

## What each target needs

| Target | Needs |
|---|---|
| `chrome-*`, `edge-desktop` | Chrome or Edge on this computer |
| `webkit-*`, `firefox-desktop` | `npx playwright-core install webkit firefox` |
| `android-chrome` | An Android emulator or phone listed by `adb devices`. Set `ADB_PATH` if `adb` is not on the path, and `ANDROID_SERIAL` if there is more than one |
| `ios-simulator-safari`, `iphone-safari` | A Mac, and a driver that is not written yet. What it must give is in `targets.mjs` |

A target that is missing gives a record in which every check is `not-run`.

### A new Android device

Chrome shows its welcome screens the first time, and nothing can drive it until they are gone. Open Chrome once by hand, choose "Use without an account" and "No thanks", and then run `adb shell am set-debug-app --persistent com.android.chrome`. Until that is done the checks are `not-run`, after a minute and a half.

## Reading a record

- `target` and `settings` are what the browser or the device said about itself during the run, not the name of the target.
- `emulated-viewport` is a desktop browser with a phone's size. It says nothing about a phone's browser, keyboard, voice or screen reader.
- `app.dirty: true` means the build cannot be tied to a commit. Such a record is for trying things out and is not evidence.
- `environment` says who answered: `stand-in` or `staging`. The two are different evidence.
- `outside_addresses_asked_for` lists every other site a page asked for.
- `not-run` and `error` are kept in the record; they are not passes. A check that this place or device cannot make does not make the run fail. One that turned out not to be possible while the journey ran (`cannotHere`) does: somebody has to look at it.
- A record never closes a checklist item. A person does that.

## Writing a journey

Each file in `journeys/` is one; `show-large.mjs` is the shortest. `journey.mjs` has the rules and the frame.

- Find controls by role and name, and text by its words.
- Wait for what the person would see, not for a number of milliseconds.
- For a notice that matters use `inSight`, not only `appears`: a browser calls a notice visible that is off the screen or behind something else. `typeIn(box)` brings up the on-screen keyboard first: the device's own on Android, and at a phone's size on a desktop a stand-in that covers the lower part of the page. A stand-in keyboard is not a phone's keyboard.
- Ask the server what it received (`site.received`); do not read the app's own state.
- A journey that signs to the camera sets `build: "signs"`. It runs on a build of its own, in which the hand tracker and the sign model are stand-ins, and makes its signs with `window.__tmSign` (`e2e/journeys/signs/world.js`): the one place where a journey reaches into the page. Its record names the exchanged files (`app.exchanged_for_stand_ins`). It shows what the page does with an answer, never how often the answers are right. It presses a button only once the camera has shown the whole movement, and a device that is too slow for it is recorded as not run (`cannotHere`), with its pictures a second.
- Use made-up words only. Records may not hold tokens, personal data or real documents.
- Say for each part which checklist items it is about and what it does not cover, and with `needs` where it cannot be checked. Add the journey to `JOURNEYS` in `run.mjs`.
