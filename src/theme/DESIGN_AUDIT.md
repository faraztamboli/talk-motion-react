# Design audit (Deaf-first Phase 1, WP2)

**Taken:** 2026-12-13, at web main `dede997`. **Scope:** read-only inventory of `src/`; nothing was changed while auditing. **Purpose:** the starting point for semantic tokens and light, dark and high-contrast themes (owner decision D-10: themes through tokens, never through global CSS overrides).

## 1. Theme plumbing today

**antd theme providers.** There are three `ConfigProvider`s, and none sets a colour algorithm.

| Where | What it passes |
|---|---|
| `App.jsx:65` | `direction` only |
| `components/Layout/Layout.jsx:59` | `PHONE_THEME` on phones: Switch `fontSize 16`, `lineHeight 1.75`, `controlHeight 56`, `fontSizeSM 14` |
| `features/translator/TranslatorPage.jsx:170` | `colorPrimary`/`colorLink` `#0b57d0`, `colorError` `#b42318` |

**Consequences for dark mode and theming:**
- No `darkAlgorithm`, no `cssVar`. So the `--ant-*` variables read by CSS (`--ant-color-primary`, `--ant-color-border`, `--ant-color-bg-layout`) always fall back to their hard-coded values.
- No `data-theme`. The JS helpers `prefersDarkMode`, `prefersHighContrast` and `prefersReducedMotion` (`utils/accessibility.js:85-99`) are never called.

**The dark-mode trap in `index.css`:**

| Lines | Block |
|---|---|
| 63–74 | `@media (prefers-contrast: high) :root` |
| 89–100 | `@media (prefers-color-scheme: dark) :root` |
| 102–199 | Plain `:root` with the full token set |

- The plain `:root` comes last with the same specificity, so it wins. Dark mode changes only `--color-text`, which nothing reads outside the high-contrast rule. High contrast loses its `--color-primary`.
- **Simply reordering the blocks would half-enable dark mode for every dark-mode phone**, on pages full of hard-coded white surfaces (section 4).

**Existing patterns to reuse:**
- `.conv-root[data-text-size=s|m|l|xl]` (`conversation.css:21-24`) shows the attribute pattern for preferences.
- Reduced-motion media queries already exist in about 12 places.

## 2. Variables in use

Defined in `index.css` unless noted:

| Prefix | Defined | Uses |
|---|---|---|
| `--color-*` | primary ±hover/active/light, neutral-50…900, success/error/warning/info ±light, bg-primary/secondary/tertiary/dark | 212 |
| `--spacing-*` | xs 4 … 3xl 64 | 119 |
| `--font-size-*`, `--font-weight-*` | 12…36; 400…900 | 28 |
| `--radius-*` | sm 4 … full | 35 |
| `--line-height-*`, `--shadow-*`, `--transition-*` | | 6 / 4 / 19 |
| `--z-*` | 1000…1070 | 0 |
| Local `--tm-*` | `mobile.css`, `signBoard.css`, `teach.css`, `studio.css` | 86 |

**Used but never defined:**
- `--color-text-secondary` (25 uses, 22 without a fallback)
- `--color-surface` (5)
- `--color-text-primary` (4)
- `--conv-muted-bg`, `--conv-accent`

## 3. Hard-coded colour

**874 literals:** 729 hex and 145 rgb/hsl.

**Top files:**

| File | Literals |
|---|---|
| `teach.css` | 228 |
| `index.css` | 104 |
| `videoSubtitles.css` | 59 |
| `studio.css` | 48 |
| `translator.css` | 43 |
| `auth.css` | 35 |
| `conversation.css` | 29 |
| `Dashboard.jsx` | 29 |
| `signBoard.css` | 26 |
| `mobile.css` | 25 |
| `signInput.css` | 23 |
| `home.css` | 20 |

**Most frequent values:**

| Value | Uses |
|---|---|
| `#fff` | 104 |
| `#1677ff` | 48 |
| `#e5e7eb` | 33 |
| `#111827` | 33 |
| `#4b5563` | 28 |
| `#52c41a` | 19 |
| `#ffffff` | 17 |
| `#1890ff` | 16 |
| `#0b57d0` | 14 |
| `#f3f4f6` | 14 |

**Three palettes are mixed:**
- antd blue
- Tailwind greys
- Google blue (Translator)

**Inline styles:** 89 colour literals in 607 `style={{}}` blocks. Most are in pages that are no longer routed: `CourseTreeManager`, the `Dashboard*` widgets.

## 4. Light surfaces that break in dark mode

There are 78 in total. Grouped by area:

- **Shell:**
  - `.site-layout-background` (`index.css:839`, the main content)
  - `.tm-tabbar` and More sheet (`mobile.css:22, 170, 203, 224`)
  - `.sidebar` (`index.css:1564`)
- **Conversation:**
  - `.conv-caption` `#fff` (`conversation.css:67`)
  - `.conv-mine` `#eef4ff` (78)
  - turn states (127, 133)
- **Sign input:** tray and chips (`signInput.css:29-183`)
- **Video:** viewer and status panels (`videoSubtitles.css:102-777`), studio panels
- **Cards:** 17 `#fff` card or panel classes in `teach.css`, plus `auth.css`, `home.css:42` and `signBoard.css`
- **Payments:** `.StripeElement` white (`index.css:1397`)

**Already dark, and should stay dark in every theme** (video stages and caption overlays):
- `videoSubtitles.css:78, 458, 464, 553-554`: caption `#fff` on `rgba(0,0,0,.78)`
- `translator.css:201-270`
- `studio.css:195-333`
- the three.js scene in `AvatarStage.jsx:62`

## 5. Type and spacing

- **Font sizes:**
  - 412 literal `font-size` declarations against 23 token uses.
  - px and rem are mixed, with off-scale values (13, 15, 17, 22, 28).
  - Google Fonts (Anek Telugu, Raleway) are imported but never used.
- **Spacing:**
  - The scale exists, but about 890 CSS and about 357 inline margin/padding/gap values are literal.
  - A rem utility set (`index.css:276-665`) ignores the scale.

## 6. Components

**Live shared pieces:**

| Area | Components |
|---|---|
| Connection status | `ConnectionBanner`, `StatusParts` |
| Errors and loading | `ErrorBoundary`, `Spinner`, `AuthPagesLoader` |
| Empty states | `EmptyStates` (teach), `MyVideosEmpty` |
| Language and nav | `LanguageSelector`, `Sidebar`, `MobileTabBar`, `Header`, `SkipLink` |
| Captions | `CaptionStream`, `PlainLanguage` |
| Video | `SubtitledVideoPlayer`, `RecordingViewer`, `StagePlayer`, `SignVideoPlayer` |
| Conversation | `ComposeTray`, `SpeakDraft` |

**Present but never imported:**
- `accessibility/AccessibleModal.jsx` (focus trap and announce)
- `LiveRegion.jsx`, `VisualNotification.jsx`
- `ui/CardSection.jsx`, `ui/FolderContent.jsx`, `ui/UserInfoImg.jsx`
- `utils/contrastChecker.js`

**Missing entirely:** a shared button, tabs or search component. antd is used directly.

**Contrast tooling:** `contrastChecker.js` exports:
- `getContrastRatio(c1, c2)`, which takes 6-digit hex only and returns 0 otherwise
- `meetsContrastStandard(fg, bg, level, largeText)`
- `getContrastInfo`
- `checkAppContrast`

`utils/accessibility.js:160,196` duplicate the first two without a null guard.

## 7. Plan that follows from this

1. **Semantic tokens** in `src/theme/tokens.js`: one source for the light, dark and high-contrast values.
   - Emitted as CSS variables under `:root[data-theme=…]`.
   - Fed to antd through `ConfigProvider` (the algorithm plus mapped tokens) at the root, merged with `PHONE_THEME`.
   - The undefined variables in section 2 become defined aliases.
2. **The theme is chosen explicitly.**
   - Choices: system, light, dark, high contrast.
   - `data-theme` is set by an inline script in `index.html` before first paint, so there is no flash.
   - The choice is persisted, in localStorage now and in preferences (WP3) later.
   - The three `index.css` media blocks are removed, never reordered.
3. **Dark and high contrast are released only after every surface in section 4 reads a token.**
   - Until then the choice stays behind a flag (`theme_choice`, off), and light is the default.
   - So no existing page becomes unreadable (owner rule).
4. **A contrast unit test** over every token pair in every theme, using `contrastChecker.js`. Minimums:
   - AA for text
   - 3:1 for non-text
   - AAA target in high contrast
5. **Video stages and caption overlays stay dark in all themes**, with their own tokens (`--tm-video-*`, `--tm-caption-*`).

## 8. Progress (2026-12-13, part 2 on 2026-12-15)

| Step | State |
|---|---|
| 1. Tokens, antd mapping, undefined variables defined | Done: `tokens.js` (`antdTokens`, `antdComponents`), `index.css` aliases. `PHONE_THEME` still nested; antd merges it with the root theme |
| 2. Explicit choice, no flash, persisted | Done (localStorage; preferences in WP3). Dark media block removed. The "no flash" claim was wrong until 2026-12-16: see section 10. The old `prefers-contrast: high` block never matched any browser and is removed (section 10) |
| 3. Surfaces read tokens | Done. Part 1: shell, Conversation Mode, sign input, Home, `teach.css` shared cards and checklist, Translator, account page. Part 2: the video page's About box, the studio (steps, timeline, playhead, hints, save status), Signs to record, and every antd preset tag and off switch. Classrooms, courses, the library, My videos, folders, My sign models and the store already read correctly through the shared cards and the mapped `--color-*` variables; the browser check confirms it. The flag stays off until the owner releases it |
| 4. Contrast test | Done: every pair, every theme (`theme.contrast.test.js`); `themeCss.test.js` guards the CSS |
| 5. Video stages stay dark | Done for the surfaces above (stage, captions and hints untouched) |

Browser check: `node e2e/layout/run.mjs themes`, which covers Home, Talk, Translate, Understand a letter, My account and the phone More sheet at 320 to 1440 px in 3 themes.
- Before the fixes: 594 low-contrast text items in dark and high contrast.
- After: 0, of 108 pages.
- The check runs in desktop Chrome with device emulation, not on phones.
- It skips text over pictures and gradients, so the screenshots were looked at too.

Part 2 (2026-12-15): the same check over 24 pages (the 5 above plus My classrooms, a classroom, Find a classroom, join requests, New classroom, My courses, a course, the video library, a video, My videos, Make a video (new and an existing one), folders, Signs to record, My sign models, the store, cart, purchases, Learn signs at home) at 320, 390 and 1440 px in 3 themes. Pass the page list as `THEME_PAGES` and widths as `THEME_WIDTHS` (JSON).
- First pass over the new pages: 40 low-contrast items in dark and high contrast on the pages that rendered, and the studio editor, sign board and store had not rendered (wrong video, no board data in the mock, store flag off). With those fixed in the check, the sign board added 17 per view.
- After the fixes: 219 page views, 0 failed, 0 low-contrast items in dark and high contrast. In light, 3 (the classes count, 4.47:1) before the last fix, then 0.
- The check now blends semi-transparent backgrounds and skips text clipped out of view (an antd switch keeps its other label there). The "1:00" duration badges over thumbnails were false positives before that.

Deliberate light changes, visible with the flag off:
- the skip link (7:1, was 4.1:1);
- antd empty-state text (7:1, was 1.8:1);
- antd preset tags in green, orange, gold and red ("Public", "Needs a signer", "You can watch this course") use the status token pairs (was about 3.4:1);
- off switches get a pale track with a visible edge and dark label (antd's was a 1.8:1 grey track with a white label);
- small fixes: Signs to record rank numbers (5.8:1, was 3.7:1) and done tick (6.5:1, was 3.0:1), the studio's save status (was 3.2:1), the classes count on Find a classroom (6.2:1, was 4.47:1).

## 9. Shared accessible components (2026-12-15)

| Piece | What it does | Tests |
|---|---|---|
| `components/accessibility/announcer.js` | Two lasting live regions (polite, assertive), created empty at start-up (`main.jsx`); `announce()` changes their text, clearing it first so a repeat is read again. `announceToScreenReader` now uses it: it used to add a region already holding its text, which screen readers often skip | `announcer.test.js` (9) |
| `hooks/useMessageApi.js` (correction 2026-12-16: on #76 only the routed Contact and Dashboard pages used it, not 41 screens; the live screens moved in WP3, #77) | A notice stays up for its reading time (4 s, 8 s for errors and warnings, up to 20 s for long sentences; antd pauses it under the pointer), not a fixed 2.5 s. Only text is announced | `useMessageApi.test.jsx` (3; 2 fail on the old hook) |
| `components/accessibility/AccessibleModal.jsx` (correction 2026-12-16: imported by no live screen on #76; dialogs are migrated in the closure work, section 10) | antd's Modal with the defaults every dialog here should have: one close handler, no close on a click outside, contents removed when closed. antd already traps focus, closes on Escape and returns focus; the old wrapper's own trap took the first dialog on the page and added a hidden duplicate title with a fixed id | `AccessibleModal.test.jsx` (3; 2 fail on the old component) |
| `utils/contrastChecker.js` | The one contrast calculation (`utils/accessibility.js` re-exports it); reads 3-digit colours | `contrastChecker.test.js` (4) |
| `VisualNotification.jsx` | Removed: unused, closed itself after 5 s even for errors, and duplicated the notices above | — |

Not built, on purpose: a shared button, tabs or search component. antd's are used directly and the registry launcher (#70) is the search; a wrapper would add a second way to do the same thing.

## 10. Review corrections (2026-12-16)

The independent review of #76 at a8b132e (`talkmotion-review-evidence/web76-a8b132e/REVIEW.md`) found statements here that were not true. Corrected:

- **"Light keeps the values above" does not mean the light theme is unchanged by the flag.** Each CSS file's dark/high-contrast block leaves that file's light rules alone, which is true. But turning `theme_choice` on also passes the token theme to antd in light, so antd parts change (primary buttons go from 4.10:1 to passing contrast). The flag is not light-neutral.
- **"No flash" was not true.** With the flag coming from `/me`, every load painted dark (first-paint script), then light (React started with the flag still off), then dark again when `/me` answered: 0.5 to 1.8 s. With a build-wide flag the page was white for about 200 ms because the token CSS was injected by JavaScript. Fixed (finding P1-2):
  - the token variables are a static stylesheet (`tokens.css`, generated from `tokens.js` by `node scripts/gen-theme-css.mjs`, checked by `themeCss.test.js`), so the build puts them in a `<link>` in `<head>` and the first paint has them;
  - `tm_theme_resolved` is `{"t": theme, "u": account id or null}`; the first-paint script uses it only for the account whose session is stored on the device (`startupTheme.js`; `startupTheme.test.js` runs the inline script itself);
  - `ThemeProvider` keeps the theme already on the page while a stored session is being checked or the API cannot be reached, and writes the record only once the user's flags are known;
  - antd always gets a theme object, so the flags arriving no longer remounts the app.
- **Shared components:** `useMessageApi` and `AccessibleModal` existed and were tested in isolation, but live screens did not use them (section 9 corrected).

### First paint and a Content-Security-Policy

There is no CSP today. A CSP that blocks inline scripts must allow the first-paint script in `index.html` by its hash, computed from the built file (line endings change the hash, so compute it on the build machine):

```
node -e "const h=require('fs').readFileSync('dist/index.html','utf8');const s=[...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(x=>x.includes('tm_theme_resolved'));console.log(\"'sha256-\"+require('crypto').createHash('sha256').update(s).digest('base64')+\"'\")"
```

and add the printed value to `script-src`. Any edit to the script changes the hash.

### What changes with the flags off (owner decision D-10, revised 2026-12-16)

D-10 allows narrowly scoped, application-wide accessibility corrections through the shared design system when they improve existing controls, flag or not, and does not allow global overrides that force a theme onto existing pages. Everything below applies to every user in the light theme as soon as #69/#76 merge. Each is one component and one defect; nothing changes layout.

| Change | Where | Before -> after (light) |
|---|---|---|
| Off switches: visible edge, dark label | `theme/components.css` (moved from `index.css`) | track 1.8:1, white label -> edge 4.8:1, label 15.7:1 |
| Status tags (green, orange/gold, red) | `theme/components.css` (moved from `index.css`) | about 3.4:1 -> 4.5:1 or more |
| Empty-state text | `theme/components.css` (moved from `index.css`) | 1.8:1 -> 7:1 |
| Segmented controls: chosen option has a 2px edge | `theme/components.css` | background tint only -> tint plus edge (P1-3) |
| Keyboard focus ring on antd buttons, menus and menu items, segmented options, tabs, collapse headers, pagination, switches, checkboxes, radios, radio buttons, breadcrumb links, dialog close buttons, slider handles | `theme/components.css` | antd's pale 4px tint, 1.6:1 -> 2px focus token, 6.4:1 on white (white ring on the navy sidebar) (P2-4) |
| Keyboard focus ring on text boxes, selects, number boxes and date pickers (on the visible box) | `theme/components.css` | border colour plus a 1.1:1 glow -> 2px focus token outside the box |
| Home task cards, Translator transcript: focus ring colour | `features/home/home.css`, `features/translator/translator.css` | the card's own accent (1.9:1 on some cards), fixed #0b57d0 -> focus token (same colour in light) |
| Focus in forced colours (Windows contrast themes) on those controls and antd inputs, selects, pickers, sliders | `theme/components.css` | none -> system Highlight outline |
| Danger buttons ("Discard", "Delete", about 80 uses): filled and outlined | `theme/components.css` | white on #ff4d4f 3.27:1 (2.56:1 on hover), #ff4d4f on white 3.27:1 -> error token pair, 5.8:1 filled, 6.6:1 outlined (dark 9.6:1, high contrast 10.4:1 filled); hover underlines instead of lightening |
| Studio record bar below 860 px: the record button takes its own row | `features/videoSubtitles/studio.css` | 768-830 px with the sidebar scrolled sideways (782 px of content) -> fits; the only layout change in this list |
| Language selector edge | `components/ui/LanguageSelector.css` | 1.32:1 -> 4.8:1 (P3-9) |
| Contact page intro | `pages/ContactUs.jsx` | `#666` (5.7:1) -> muted text token (7:1) (P2-7) |
| Skip link, Signs to record rank and tick, studio save status, classes count | as section 8 | as section 8 |
| Screen-reader announcer: no empty alert on load | `components/accessibility/announcer.js` | one empty alert event per page load -> none (P3-10) |
| `prefers-contrast: high` block removed | `index.css` | never matched any browser: no visible change |
| `.converter-btns` edge when the device asks for more contrast | `index.css` | the query used `high` and never matched -> `more` |

Not changed with the flag off: page surfaces, text colours outside the rows above, antd's own token values, the sidebar and header colours. "Nothing changes layout" above has one exception: the studio record bar row.

**Specificity.** antd 5 injects its styles after ours and some of its rules are four or five classes deep (a focused select's box gets `outline: 0`; a collapse header `outline: none`). The shared rules repeat a class where needed to win. A page's own focus rule that must win over the shared one repeats classes too (the white ring on dark classroom banners, `teach.css`).

**Browser re-check, 2026-12-16** (headless Chrome, build of the fixed tree, phones emulated; `deaf-first-evidence/closure/out-fix/fixcheck2.json`): 6 pages (Home, a course, Translate, account, Signs to record, models) x 4 settings (flag off, light, dark, high contrast) x 390 and 1440 px, 40 Tab stops each: 1836 focused stops, none with a ring under 3:1 against what is behind it, none without a ring. Forced colours (emulated), flag off and on: 288 stops, all with an outline. Studio at 641 to 1440 px: no sideways scroll.

## 11. Dialogs on live screens (2026-12-16, review finding P2-6)

The review counted 36 files with dialogs, none using `AccessibleModal`. Every one was read and sorted by what it holds.

**Holds typed or chosen information: moved to `AccessibleModal` (22 files, 27 dialogs).** First focus goes to the first field. Once something is typed or changed, a click outside does nothing, and Escape, the X and Cancel ask "Discard what you entered?" with first focus on "Keep editing". Nothing typed yet: they close as before.

| Workflow | Files |
|---|---|
| Teacher: classrooms | `components/ui/CreateClassroomModal`, `NewClassroom`, `UpdateClassroom`, `AddStudentToClass`, `AddTeacherToClass`, `RemoveStudentFromClass`, `RemoveTeacherFromClass`; `features/teach/ClassroomPage` (3 dialogs) |
| Teacher: courses | `features/teach/CoursesPage` (Make a course, `NameModal`), `features/teach/courseModals` (add videos, share, move), `components/ui/NewCourseModal`, `EditCourseModal`, `AddContentModal` |
| Creator: videos and folders | `components/ui/NewFolder`, `SaveFolderContent`, `FolderPermissionsModal`; `features/videoSubtitles/captions/CaptionStudio` (2 dialogs) |
| Sign models | `features/models/ModelFormModal`, `ConceptsTab`, `ConceptVideoModal`, `SettingsTab` |
| Signs to record (admins) | `features/signBoard/PeopleModal` |

**Read-only: kept on antd `Modal` (4 files).** They hold nothing that can be lost, so Escape, the X and a click outside close them straight away, as before: `features/conversation/components/ShareCodeModal` (join code), `components/ui/RequestClassroomAccess` (student asks to join), `components/ui/DeleteCourseModal`, `components/ui/CopyMoveFolderModal` (a choice made with one click, then a button).

**Confirmations: `Modal.confirm` (9 files, 12 calls).** Yes/no questions with no fields ("Remove this trainer?", "Make this recording public?"): Escape answers "no", which is the safe answer. `features/models/ConceptSamples`, `ConceptsTab` (3), `TrainTab`, `TrainersTab`; `features/store/PurchasesPage`; `features/teach/CourseLessons`, `CoursePage`; `features/videoSubtitles/designer/PublishStep`, `SubtitleDesigner`; `pages/CourseTreeManager` (2).

The 36th file is `AccessibleModal` itself.

Tests: `components/accessibility/AccessibleModal.test.jsx` (the component, 10) and `dialogWorkflows.test.jsx` (7, on the live components: Make a course, Create a model, new folder, the join-code dialog, ask to join). An explicit Cancel button inside a dialog's own footer still closes without asking: the person chose it. Not tested here: a real screen reader announcing the question (needs the owner's Narrator/NVDA session).

## 12. Larger text (T-1, 2026-12-17)

Owner decision T-1: the Text size setting must change text across the application, not only on some pages. The full audit of font sizes is `TYPOGRAPHY_AUDIT.md`. With the flags off, the same change follows the browser's own font-size setting; at the default 16 px every page is identical to before.

Larger text needs room, so these layout corrections apply to everyone (flag or not). Each one changes nothing while the text fits on one line; they only let it wrap where it was cut off or pushed the page wider than the screen:

| Change | Where | Before -> after |
|---|---|---|
| Card headers wrap (title and the buttons on its right) | `theme/components.css` section 8 | title cut with "...", or the header pushed the card wider than a phone -> title and buttons wrap |
| Large and full-width buttons wrap | `theme/components.css` section 9 | one line at a fixed height ("Take or choose a photo" pushed Explain wider than a 320 px phone) -> wraps; minimum height is antd's height in em, so it grows with the text |
| Sidebar menu names wrap, and the sidebar grows with the text | `components/Layout/sidebar.css`, `hooks/useMediaQueries.js` | cut with "..." at 1280 px with larger text -> wrap, at least 44 px tall; the open sidebar is 200 px at 16 px text and grows with it up to 320 px (300 px at a 24 px browser font), so "conversations" is not broken mid-word |
| Translator direction switch labels wrap | `features/translator/translator.css` | clipped by the segmented control -> wrap, at least 48 px tall |
| Signs to record list switch wraps onto a second row | `features/signBoard/signBoard.css` | scrolled sideways, hiding the chosen list -> second row |
| Phone top bar: the TalkMotion name grows to 20 px at most and gives way ("...") before the buttons | `components/Layout/mobile.css` | with the notices button and Extra large text the bar was 7 px wider than a 320 px screen -> fits |
| Phone tab names grow to 15 px at most | `components/Layout/mobile.css` | fixed 13 px -> up to 15 px (D-26: five 72 px tabs at 390 px) |
| antd text and control heights follow the root font size | `theme/ThemeProvider.jsx` | 14 px and 32 px whatever the browser setting -> scaled from the root size (unchanged at 16 px) |

The statement in section 10 that nothing in its list changes layout still holds for that list; this section's rows change layout only where larger text did not fit.
