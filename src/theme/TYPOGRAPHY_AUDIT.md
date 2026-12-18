# Typography audit: text that follows the person's text size (T-1)

Deaf-first closure, 2026-12-17. Owner decision T-1: implement the promised application-wide text size, audit the fixed-pixel font sizes, move text styles to shared scalable tokens, and leave sizes that are not text alone.

## What changed

- **Tokens.** `src/theme/typography.css` defines `--tm-font-9` to `--tm-font-42` in rem. The number is the px size at the default 16 px root, so every page looks exactly as before until someone asks for larger text. The older `--font-size-xs` to `--font-size-4xl` variables in `index.css` (px, 19 uses) now point at the same tokens.
- **Two routes to larger text, both followed:** the Text size preference (Accessibility settings, flag `preferences`, scales the root font size) and the browser's own font-size setting (Chrome Settings > Appearance > Font size, and the same in other browsers), with or without the flag.
- **antd.** `readingTokens` gives antd a font size from the root font size whenever it differs from 16 px, with the flag off too (before, only with the flag on). Control heights grow with the text (32 px at 14 px text, never smaller), so larger text is not squeezed into a box sized for 14 px.
- **Guard.** `src/theme/typography.test.js` fails when a px font size appears in CSS outside the non-text list below, when a text size is kept in a px variable or a keyword, when an inline style sets a px text size on anything but an icon, or when a token is used but not defined.

## Counts

| Where | Found | To a token | Capped / floored | Kept in px (not text) |
|---|---|---|---|---|
| CSS `font-size: Npx` | 213 | 180 | 2 / 1 | 30 |
| CSS px text variables (`--font-size-*`) | 8 (19 uses) | 8 | 0 | 0 |
| CSS keyword size (`x-large`) | 1 | 1 | 0 | 0 |
| Inline JSX `fontSize` | 110 | 67 | 0 | 43 |

Not changed and not counted: sizes already in rem or em, caption sizes (Conversation Mode and the video captions have their own Caption size setting and divide the text scale back out), and the size samples on the Accessibility settings page (fixed on purpose so each choice shows its own size).

## Capped and floored

- `components/Layout/mobile.css` `.tm-tabbar__label`: 13 px -> `min(var(--tm-font-13), 15px)`. Phone tab bar: grows with text size up to 15 px so the five tabs keep their names (D-26: 72 px tabs at 390 px).
- `components/Layout/mobile.css` `.tm-topbar__brand`: 19 px -> `min(var(--tm-font-19), 20px)`. The TalkMotion name in the phone top bar is a logo word; it also ends in "..." before the buttons beside it are pushed off a 320 px screen (with Extra large text and the notices button the bar was 7 px too wide). The link keeps its name, "TalkMotion, go to Home".
- `components/Layout/mobile.css` phone text fields (`input`, `textarea`, `select`, `.ant-input`, `.ant-input-number-input`, `.ant-select`, `.ant-select-selection-search-input`, `.ant-picker-input > input`): 16 px -> `max(16px, var(--tm-font-16))`. Phone fields: at least 16 px, or iOS zooms into the field.

## Kept in px (not text)

| File | Selector or element | px | Why |
|---|---|---|---|
| `components/Layout/mobile.css` | `.tm-tabbar__icon` | 22 | icon glyph in a fixed box |
| `components/Layout/mobile.css` | `.tm-more__icon` | 19 | icon glyph in a fixed box |
| `components/Layout/mobile.css` | `.tm-more__chev` | 13 | chevron icon |
| `components/Layout/mobile.css` | `.tm-tr-player-bar .ant-btn, .tm-viewer-toolbar .ant-btn` (phones) | 18 | icon-only buttons (touch size in landscape phones) |
| `features/account/auth.css` | `.tm-auth__point-icon` | 20 | icon glyph in a fixed box |
| `features/account/auth.css` | `.tm-auth__done-icon` | 56 | icon glyph in a fixed box |
| `features/account/auth.css` | `.tm-acct__avatar.ant-avatar` | 32 | avatar initial in a fixed circle (the name is shown as text beside it) |
| `features/account/auth.css` | `.tm-acct__h2-icon` | 18 | icon glyph in a fixed box |
| `features/destinations/destinations.css` | `.tm-hub__icon, .tm-pinned__icon` | 20 | icon glyph in a fixed box |
| `features/home/home.css` | `.tm-task__icon` | 26 | icon glyph in a fixed box |
| `features/home/home.css` | `.tm-home--phone .tm-task__icon` | 26 | icon glyph in a fixed box |
| `features/launcher/launcher.css` | `.tm-launcher__icon` | 20 | icon glyph in a fixed box |
| `features/launcher/launcher.css` | `.tm-launcher-btn--compact.ant-btn` | 20 | icon-only button |
| `features/signBoard/signBoard.css` | `.tm-board-row.is-done .tm-board-row-rank` | 22 | tick icon shown in place of a number |
| `features/teach/teach.css` | `.tm-choice__icon` | 24 | icon glyph in a fixed box |
| `features/teach/teach.css` | `.tm-choice__check` | 18 | tick icon |
| `features/teach/teach.css` | `.tm-action__icon` | 28 | icon glyph in a fixed box |
| `features/teach/teach.css` | `.tm-lesson-icon` | 20 | icon glyph in a fixed box |
| `features/teach/teach.css` | `.tm-thumb__icon` | 44 | icon glyph in a fixed box |
| `features/teach/teach.css` | `.tm-thumb--large .tm-thumb__icon` | 72 | icon glyph in a fixed box |
| `features/teach/teach.css` | `.tm-thumb__play` | 40 | play icon on a picture |
| `features/teach/teach.css` | `.tm-how__icon` | 22 | icon glyph in a fixed box |
| `features/teach/teach.css` | `.tm-cover__letter` | 64 | decorative letter on a course cover picture |
| `features/teach/teach.css` | `.tm-welcome__play` | 34 | play icon on a picture |
| `features/teach/teach.css` | `.tm-welcome-invite__icon` | 26 | icon glyph in a fixed box |
| `features/teach/teach.css` | `.tm-empty-people__faces > .tm-empty-people__plus` | 20 | plus icon in a fixed circle |
| `features/teach/teach.css` | `.tm-course-pic__icon` | 18 | icon glyph in a fixed box |
| `features/teach/teach.css` | `.tm-course-pic__lesson.is-done .tm-course-pic__num` | 26 | tick icon shown in place of a number |
| `features/teach/teach.css` | `.tm-course-pic__play` | 22 | play icon on a picture |
| `features/teach/teach.css` | `.tm-learner-note__icon` | 20 | icon glyph in a fixed box |
| `components/Layout/Header.jsx:82` | `<Col>` | 18 | menu fold/unfold icon |
| `components/Layout/Layout.jsx:17` | `antd token` | 16 | antd component token (number) for the phone switch |
| `components/ui/AIContentGenerator.jsx:226` | `<RobotOutlined` | 18 | icon |
| `components/ui/ApproveClassroomRequest.jsx:92` | `<LoadingOutlined` | 24 | icon |
| `components/ui/CreateClassroomModal.jsx:204` | `<InboxOutlined` | 48 | icon |
| `components/ui/DashboardStatsCard.jsx:6` | `<TeamOutlined` | 24 | icon |
| `components/ui/DashboardStatsCard.jsx:7` | `<BookOutlined` | 24 | icon |
| `components/ui/DashboardStatsCard.jsx:8` | `<VideoCameraOutlined` | 24 | icon |
| `components/ui/DashboardStatsCard.jsx:9` | `<TrophyOutlined` | 24 | icon |
| `components/ui/DashboardStatsCard.jsx:45` | `<TeamOutlined` | 24 | icon |
| `components/ui/EditCourseModal.jsx:247` | `<InboxOutlined` | 48 | icon |
| `components/ui/LearningProgressWidget.jsx:74` | `<FireOutlined` | 20 | icon |
| `components/ui/NewCourseModal.jsx:209` | `<InboxOutlined` | 48 | icon |
| `components/ui/NotificationsPanel.jsx:182` | `<BellOutlined` | 20 | icon |
| `components/ui/NotificationsPanel.jsx:183` | `<BellOutlined` | 20 | icon-only button (bell) |
| `components/ui/UserMenu.jsx:142` | `<span` | 18 | wrapper of an icon |
| `pages/ContactUs.jsx:63` | `<MailOutlined` | 32 | icon |
| `pages/Dashboard.jsx:100` | `<PlayCircleOutlined` | 32 | icon |
| `pages/Dashboard.jsx:107` | `<VideoCameraOutlined` | 32 | icon |
| `pages/Dashboard.jsx:114` | `<TeamOutlined` | 32 | icon |
| `pages/Dashboard.jsx:121` | `<BookOutlined` | 32 | icon |
| `pages/Dashboard.jsx:128` | `<TranslationOutlined` | 32 | icon |
| `pages/Dashboard.jsx:138` | `<VideoCameraOutlined` | 32 | icon |
| `pages/Dashboard.jsx:145` | `<TeamOutlined` | 32 | icon |
| `pages/Dashboard.jsx:152` | `<BookOutlined` | 32 | icon |
| `pages/Dashboard.jsx:159` | `<PlayCircleOutlined` | 32 | icon |
| `pages/Dashboard.jsx:166` | `<TranslationOutlined` | 32 | icon |
| `pages/Dashboard.jsx:173` | `<TeamOutlined` | 32 | icon |
| `pages/Dashboard.jsx:183` | `<FileTextOutlined` | 32 | icon |
| `pages/Dashboard.jsx:190` | `<VideoCameraOutlined` | 32 | icon |
| `pages/Dashboard.jsx:197` | `<FileTextOutlined` | 32 | icon |
| `pages/Dashboard.jsx:204` | `<FileTextOutlined` | 32 | icon |
| `pages/Dashboard.jsx:211` | `<FileTextOutlined` | 32 | icon |
| `pages/Dashboard.jsx:218` | `<VideoCameraOutlined` | 32 | icon |
| `pages/Dashboard.jsx:228` | `<VideoCameraOutlined` | 32 | icon |
| `pages/Dashboard.jsx:235` | `<PlayCircleOutlined` | 32 | icon |
| `pages/Dashboard.jsx:242` | `<VideoCameraOutlined` | 32 | icon |
| `pages/Dashboard.jsx:249` | `<TranslationOutlined` | 32 | icon |
| `pages/Dashboard.jsx:259` | `<TranslationOutlined` | 32 | icon |
| `pages/Dashboard.jsx:267` | `<PlayCircleOutlined` | 32 | icon |
| `pages/Dashboard.jsx:275` | `<UserOutlined` | 32 | icon |
| `pages/Dashboard.jsx:283` | `<SettingOutlined` | 32 | icon |
| `pages/Dashboard.jsx:465` | `<MenuOutlined` | 20 | icon |

## Moved to tokens

CSS (file, selector, px -> token):

- `components/Layout/mobile.css` (6): `.tm-more-root .ant-drawer-title` 22; `.tm-more__close` 17; `.tm-more__heading` 14; `.tm-more__label` 17; `.ant-tag` 13; `.tm-lib-duration` 13
- `components/Layout/sidebar.css` (2): `.tm-sidebar-menu .ant-menu-item` 15; `.tm-sidebar-menu .ant-menu-item-group-title` 12
- `features/account/auth.css` (24): `.tm-auth__headline` 32; `.tm-auth-pic` 15; `.tm-auth-pic__bar` 13; `.tm-auth-pic__msg--them` 17; `.tm-auth-pic__who` 12; `.tm-auth-pic__spoken` 12; `.tm-auth__points li` 15; `.tm-auth__points strong` 17; `.tm-auth__title` 32; `.tm-auth__lead` 17; `.tm-auth__footer` 16; `.tm-auth .ant-form-item-label > label, .tm-acct .ant-form-item-label > label` 16; `.tm-auth .ant-input-affix-wrapper-lg, .tm-auth .ant-input-lg` 17; `.tm-auth .ant-form-item-extra` 14; `.tm-auth__submit.ant-btn` 17; `.tm-auth__alt.ant-btn` 16; `.tm-auth__forgot` 15; `.tm-auth__title` 28; `.tm-acct__title` 30; `.tm-acct__name` 22; `.tm-acct__username` 15; `.tm-acct__h2` 20; `.tm-acct__lead` 15; `.tm-acct__more-label` 16
- `features/conversation/conversation.css` (1): `.conv-chips-note` 13
- `features/destinations/destinations.css` (7): `.tm-hub__title` 28; `.tm-hub__intro` 16; `.tm-hub__heading` 18; `.tm-hub__name` 17; `.tm-hub__desc, .tm-hub__hint` 15; `.tm-hub__pin, .tm-hub__pinned-actions button, .tm-hub__reset` 15; `.tm-pinned__heading` 18
- `features/explain/explain.css` (4): `.ex-summary` 20; `.ex-answer` 18; `.ex-action` 17; `.ex-tap-hint` 13
- `features/home/home.css` (11): `.tm-home__title` 30; `.tm-home__sub` 17; `.tm-home__section` 20; `.tm-task__label` 18; `.tm-task__hint` 15; `.tm-home__row` 16; `.tm-home-continue__eyebrow` 14; `.tm-home--phone .tm-home__title` 28; `.tm-home--phone .tm-task__label` 17; `.tm-home--phone .tm-tasks__more` 16; `.tm-home--phone .tm-home-continue .tm-banner__title.ant-typography` 26
- `features/launcher/launcher.css` (8): `.tm-launcher .ant-modal-title` 20; `.tm-launcher__input` 18; `.tm-launcher__status` 14; `.tm-launcher__heading` 14; `.tm-launcher__name` 17; `.tm-launcher__desc` 14; `.tm-launcher__where` 13; `.tm-launcher__keys` 13
- `features/learn/learn.css` (2): `.learn-tip` 17; `.learn-note` 13
- `features/signBoard/signBoard.css` (17): `.tm-board-header h1` 30; `.tm-board-intro` 16; `.tm-board-stat-value` 28; `.tm-board-stat-label` 14; `.tm-board-row-rank` 16; `.tm-board-row-word` 24; `.tm-board-row-impact` 15; `.tm-board-example` 15; `.tm-board-example cite` 13; `.tm-board-skip-why` 13; `.tm-board-drawer-title` 18; `.tm-board-lead` 16; `.tm-board-word` 34; `.tm-board-replay-caption, .tm-board-avatar figcaption` 14; `.tm-board-avatar-tag` 12; `.tm-board-version-credit` 12; `.tm-board-username` 12
- `features/signInput/signInput.css` (1): `.tm-si-autospeak` 14
- `features/speakingForMe/speakingForMe.css` (2): `.sfm-board-foot` 13; `.sfm-read-aloud` 16
- `features/teach/teach.css` (74): `.tm-teach` 16; `.tm-teach-title.ant-typography` 28; `.tm-teach-help.ant-typography` 17; `.tm-teach-section__title.ant-typography` 20; `.tm-teach .ant-btn-lg` 16; `.tm-card__title` 18; `.tm-card__desc` 15; `.tm-card__meta` 14; `.tm-video-pick__title` 16; `.tm-role` 13; `.tm-choice__title` 17; `.tm-choice__help` 15; `.tm-action__title` 18; `.tm-action__help` 15; `.tm-waiting` 16; `.tm-list .ant-list-item-meta-title` 16; `.tm-step-body .ant-form-item-label > label` 16; `.tm-checklist__title.ant-typography` 20; `.tm-checklist__count` 15; `.tm-checklist__mark` 14; `.tm-checklist__label` 16; `.tm-eyebrow` 12; `.tm-thumb__num` 14; `.tm-thumb__signer-label` 9; `.tm-thumb--large .tm-thumb__signer-label` 11; `.tm-thumb__missing` 12; `.tm-how__step strong` 15; `.tm-how__text` 14; `.tm-start__title` 26; `.tm-start__desc` 16; `.tm-signed-pill` 13; `.tm-lesson-card__title` 17; `.tm-lesson-card__desc` 14; `.tm-lesson-status` 13; `.tm-signer-chip` 13; `.tm-hero__title` 42; `.tm-hero__lead` 18; `.tm-hero__steps li` 15; `.tm-hero__title` 30; `.tm-demo__caption` 15; `.tm-demo__signer .tm-thumb__signer-label` 11; `.tm-chip` 15; `.tm-chip__count` 13; `.tm-note` 15; `.tm-class-card__title` 19; `.tm-class-card__desc` 15; `.tm-class-card__meta` 14; `.tm-banner__chip` 13; `.tm-banner__title.ant-typography` 40; `.tm-banner__desc` 17; `.tm-banner__title.ant-typography` 30; `.tm-welcome__caption` 14; `.tm-welcome__warn` 14; `.tm-welcome-invite` 15; `.tm-welcome-invite strong` 18; `.tm-panel__title` 18; `.tm-panel__stat` 16; `.tm-course-card__title` 20; `.tm-course-card__desc` 15; `.tm-banner__note` 16; `.tm-empty-lead` 17; `.tm-path__eyebrow` 13; `.tm-path__title` 28; `.tm-path__text` 16; `.tm-path .tm-hero__steps li` 14; `.tm-open__title` 22; `.tm-hero--inline .tm-hero__title` 36; `.tm-pill` 14; `.tm-course-pic__name` 17; `.tm-course-pic__count` 13; `.tm-course-pic__num` 14; `.tm-course-pic__shared` 14; `@media (max-width: 640px) { .tm-hero--inline .tm-hero__title` 28; `.tm-learner-note__text` 16
- `features/translator/translator.css` (4): `.tm-tr-notready` 15; `.tm-tr-allsigns` 14; `.tm-tr-attribution` 12; `.tm-tr-switch .ant-segmented-item-label` 16
- `features/videoSubtitles/videoSubtitles.css` (5): `.tm-lib-list-title.ant-typography` 22; `.tm-lib-card .ant-card-body .ant-typography strong` 15; `.tm-viewer-avatar-tag, .tm-viewer-avatar-word, .tm-viewer-avatar-wait` 12; `_title.ant-typography, .tm-viewer-more__title.ant-typography` 18; `.tm-viewer-about .tm-viewer-description` 16
- `index.css` (10): `.text-16px` 16; `.statuses > div > p` 14; `.btn-pay` 18; `h3.product-title` 28; `h4.product-price` 24; `.course-summary-header h2` 36; `.course-summary-header p` 18; `.course-summary-section h3` 24; `.course-summary-section li` 18; `.sidebar-header` 24
- `theme/themeSwitch.css` (2): `.tm-theme-switch__legend` 15; `.tm-theme-switch__options .ant-radio-wrapper` 16

Inline JSX (file: count):

`components/ui/AILearningInsights.jsx` 2; `components/ui/AIPreferences.jsx` 8; `components/ui/AIRecommendations.jsx` 1; `components/ui/AITutor.jsx` 1; `components/ui/ActiveClassroomsWidget.jsx` 6; `components/ui/ActivityFeedWidget.jsx` 1; `components/ui/CardSection.jsx` 1; `components/ui/CommunitySpotlightWidget.jsx` 4; `components/ui/CopyMoveFolderModal.jsx` 1; `components/ui/CreateClassroomModal.jsx` 1; `components/ui/DashboardStatsCard.jsx` 1; `components/ui/EditCourseModal.jsx` 1; `components/ui/FolderPermissionsModal.jsx` 1; `components/ui/LanguageSelector.jsx` 1; `components/ui/LearningProgressWidget.jsx` 10; `components/ui/NewCourseModal.jsx` 1; `components/ui/NotificationsPanel.jsx` 2; `components/ui/PendingRequestsCard.jsx` 3; `components/ui/RecentVideosWidget.jsx` 3; `components/ui/UserMenu.jsx` 2; `components/ui/UserMenuProfileItem.jsx` 1; `pages/ClassroomDetail.jsx` 1; `pages/CourseTreeManager.jsx` 7; `pages/Dashboard.jsx` 6; `pages/DashboardNew.jsx` 1

## Removed later

WP4-R5 (2026-12-18) deleted the 11 unrouted page files in `src/pages` (Classroom, ClassroomDetail, Classrooms, ClassroomsRedesigned, CourseDetail, Courses, CourseTreeManager, DashboardNew, FolderManager, StaffClassrooms, StaffRooms) and the 37 components and hooks only they used, among them `ApproveClassroomRequest`, `CreateClassroomModal`, `DashboardStatsCard`, `EditCourseModal`, `LearningProgressWidget`, `NewCourseModal` and the `AI*` widgets listed above. The counts and lists above describe T-1 as done on 2026-12-17 and are not rewritten.
