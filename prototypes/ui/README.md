# `prototypes/ui` - the shared UI of the prototypes

Generic components of the `ui-kit` standard (`docs/design-system.md`) as React code that every prototype imports instead of copying: the **Date field**, its popup and the
**Calendar**, with the day helpers they use, and the **crop window of a profile photo** (`AvatarCrop`). It is the reference implementation of the standard for the prototypes; the same names and test ids as in the standard.
Like `../../packages/jsr/admin` it has no build of its own: an app resolves `@lab/ui` to `ui/src`.

Used by: `../realplan` (the date of birth, the goal deadline, the task date, the date navigator, the profile photo) and `web-services/realplan/frontend`, `web-services/teamfind/frontend` (the profile photo).

## Use it in an app

1. `vite.config.ts`: `import { uiAlias } from '../ui/vite.js'` and `resolve: { ...adminCoreResolve(), alias: { ...adminCoreResolve().alias, ...uiAlias } }` (React is taken from the app: `dedupe`).
2. `tsconfig.json` `paths`: `"@lab/ui": ["../ui/src/index.ts"]`, `"@lab/ui/*": ["../ui/src/*"]`.
3. `main.tsx`: `import '@lab/ui/date-picker.css'` and, before the first render, `configureUi({ tr, locale: () => (lang === 'ru' ? 'ru-RU' : 'en-US') })` (the translation function of the app,
   English texts are the keys: "Select a date", "Calendar", "Today", "Clear", ...; and the Intl locale of the page; month and weekday names come from Intl, nothing to translate).
4. The app defines the **ui-kit tokens** the stylesheet uses (below). `realplan/src/styles/tokens.css` is the reference; an app with other variable names (teamfind has `--ink-900`, `--primary-600`)
   adds a small bridge block that maps the contract names onto its own, e.g. `:root { --color-ink-900: var(--ink-900); --color-brand-600: var(--primary-600); ... }`.

```tsx
import { DatePicker } from '@lab/ui'
<DatePicker testid="goal-deadline" value={deadline} onChange={setDeadline} clearable min={today()} placeholder={tr('No deadline')} />
```

`DatePicker` props: `value` (YYYY-MM-DD or ''), `onChange(value)`, `min`, `max`, `clearable`, `placeholder`, `size` (`sm | md | lg`), `disabled`, `invalid`, `testid`, `id`, `className`, `mode` (`day | week | month`, how a pick highlights),
`aria-label`. Also exported: `DatePopup` (the placement, the outside click, Escape, the bottom sheet), `Calendar` (the grid alone: `value`, `onSelect`, `min`, `max`, `isDisabled`, `mode`, `onClear`...), and the day helpers
(`ymd`, `parseYmd`, `today`, `addDays`, `addMonths`, `weekStart`, `weekdayName`, `monthShortName`, `monthYearTitle`, `fieldDateLabel`, `fullDateLabel`).

**Inside a floating label field** (the label in the corner of the box, the value under it, as the inputs of the profile form and the goal dialogs) the field is drawn by the app: the shared stylesheet is
the standard box (label above in normal flow); `realplan/src/styles/round2.css` has the rule that gives it the box of its inputs (`:is(.profile-edit__field, .input-field) .dp-field`). Copy that rule when an app has such inputs.

**Tokens the stylesheet reads** (the ui-kit contract names): `--color-brand-{50,100,600,700}`, `--color-danger-500`, `--color-ink-{300,400,500,700,900}`, `--color-line-{200,300}`, `--color-overlay-backdrop`,
`--color-surface-{white,alt,sunken,pressed}`, `--font-family-base`, `--font-size-{body,body-lg,caption}`, `--font-weight-{medium,semibold}`, `--radius-{card,control,dialog,pill}`, `--shadow-card`, `--size-control-{sm,md,lg}`, `--space-{4,8,12,16,24,48}`.

## The profile photo (`AvatarCrop`)

`import '@lab/ui/avatar-crop.css'` once, then:

```tsx
import { AvatarCrop, AvatarCropDialog } from '@lab/ui'
// in a dialog of the app (teamfind): only the content, with the button classes of the app
<Dialog title={tr('Crop the photo')} onClose={close}><AvatarCrop file={file} saving={busy} onCancel={close} onSave={upload} classes={{ button: 'btn outline', primary: 'btn primary', zoom: 'btn outline small icon' }} /></Dialog>
// or with a dialog of its own (realplan)
{file && <AvatarCropDialog file={file} saving={busy} onCancel={close} onSave={upload} />}
```

Any picture the browser opens is taken, of any size. It is shown in a 280 px square window with the round avatar marked on it (the rest dimmed); the person drags it (the mouse, one finger)
and zooms (1x to 4x): on a touch screen (`pointer: coarse`) with a two-finger pinch around the point between the fingers, and the slider row is hidden there; elsewhere with the slider, the wheel, the - and + buttons (the point under the centre stays). Save draws the square into a 512 x 512 picture and compresses it (WebP, or JPEG on
white where the browser cannot write WebP; the quality goes down from 0.86 until the data URL is under 300 KB) and calls `onSave(dataUrl)`. The server checks it again and keeps a small square
(`packages/cargo/avatar`). Also exported: `encodeSquare(img, sx, sy, size)`. Texts (through `configureUi`): "Crop the photo", "Drag the photo to place it in the circle and zoom in if needed.", "Drag the photo to place it in the circle; pinch with two fingers to zoom.",
"This picture cannot be opened. Try a PNG, JPEG or WebP picture.", "Zoom", "Zoom in", "Zoom out", "Cancel", "Save", "Saving…", "Close". Test ids: `avatar-crop`, `avatar-crop-view`,
`avatar-crop-zoom`, `avatar-crop-zoom-in`, `avatar-crop-zoom-out`, `avatar-crop-save`, `avatar-crop-cancel`, `avatar-crop-error`, `avatar-crop-dialog`.

**Removing the photo**: `AvatarRemoveButton` is a 24 px round × at the top right of the current photo, on the circle at 45 degrees (show it only when there is a photo; its parent is
`position: relative`: `.avatar-remove-wrap` around the avatar, or the app's own wrapper; aria-label "Remove the photo", test id `avatar-remove` or the `testid` prop). It opens the question
`AvatarRemoveConfirm` (in the app's dialog, titled "Remove photo?") or `AvatarRemoveDialog` (a dialog of its own): "The photo is removed from your profile; your initials are shown instead.",
Cancel (`avatar-remove-cancel`) and Remove (`avatar-remove-ok`, "Removing…" while it works). The app removes it through its route (teamfind `DELETE /api/me/avatar`, realplan
`PUT /api/planner/avatar` with `null`); the photo is a data URL in the user row, so that clears it and every avatar falls back to the initials.

## The specification

The `ui-kit` generic components Date field and Calendar, built in `src/components/DatePicker.tsx` (`DatePicker`, `DatePopup`) and `Calendar.tsx`, styles `src/styles/date-picker.css`,
only the tokens of `tokens.css` (light and Dark orange follow by themselves). Every date of the prototype uses it: the date navigator (popup under the date, mode day / week /
month like the real `CalendarPopup`), the task dialog date, the goal deadline (optional: Clear), the birthday (max today).

**Date field** (`DatePicker`, test id `date-field`, or the `testid` prop; `data-value` = YYYY-MM-DD): a button, label above it is the form's. Anatomy: value (Intl `Nov 12, 2026`, or the
placeholder "Select a date" in `ink.400`) and a Lucide `calendar` icon 16 px at the right in `ink.500`; gap 8. Height 32 / 40 (default) / 48 (sm / md / lg), horizontal padding 8 / 12 / 16,
radius `radius.control`, border 1 px `line.300`, fill `surface.white`, text `ink.900` 14 px (lg 16). States in order: default; hover: border `ink.300`, fill `surface.sunken`; pressed:
fill `surface.pressed`; focus (and open): 3 px ring `brand.600` at 40 %, border `brand.600`; disabled: fill `surface.sunken`, border `line.200`, text and icon `ink.300`; invalid: border `danger.500`.

**Popup** (test id `date-popup`, `role="dialog"`): width 284 (7 x 36 + 2 x 16 padding), padding `space.16`, `radius.card`, border 1 px `line.300`, fill `surface.white`, `shadow.card`. Header 32 px: previous
and next buttons 32 x 32 (`radius.control`, Lucide `chevron-left` / `chevron-right`, `ink.700`; hover `surface.alt`, pressed `surface.pressed`, disabled `ink.300`) and the title button
"November 2026" (semibold, Lucide `chevron-down` 16 px that turns over when open) between them. Weekday row 32 px (Mon first, Intl short names, 12 px medium `ink.500`), six week rows of cells 36 x 36
(round, `radius.pill`; 14 px tabular numbers): default `ink.900`; hover `brand.50`; pressed `brand.100`; focus 3 px ring; days of other months `ink.400`; today: inset 1 px `brand.600` and semibold (`aria-current="date"`);
selected: fill `brand.600`, text `surface.white`, semibold (`aria-selected`); disabled (outside min / max): `ink.300`, struck through, no hover. Week mode (date navigator): the whole week on `brand.100`, rounded at its ends.
Chooser: the title button switches days -> 12 months of the year (title = the year, arrows step a year) -> 12 years (title = the range, arrows step 12 years); 3 columns, items 40 px high, gap 4, same states.
Footer: a 1 px `line.200` rule, then "Today" (text button 32 px, `brand.700`, 14 px medium, disabled when today is outside min / max) at the left and "Clear" (`ink.500`, only for an optional date with a value) at the right.
Every control has a 3 px focus ring; the order of the states is default, hover, pressed, focus, disabled.

**Placement**: `position: fixed` in a portal on `<body>` (z-index above dialogs), top-left from the field's own bounding box, 4 px under it, flipped above when there is more room there, kept 8 px inside the window
(it may cover the field when neither side fits), recomputed on resize and on any scroll. At 600 px and below it is a bottom sheet: full width, `radius.dialog` on top, a 48 x 4 `line.300` handle, `overlay.backdrop` scrim,
day cells fill the row and are 40 high, month and year items 48 high.

**Behaviour**: opens on click, Enter, Space or Arrow Down on the field; focus goes to the selected day (else today). Grid keys: Left / Right a day, Up / Down a week, PageUp / PageDown a month (Shift: a year),
Home / End the Monday / Sunday of the week, Enter or Space selects (the popup closes, the focus returns to the field); Escape closes and returns the focus; Tab stays inside the popup. An outside click closes it. On a touch screen a horizontal swipe over the calendar (40 px or more, mostly sideways) goes to the next (swipe left) or previous (swipe right) month, year or block of years, the same as the arrows (they stay; a disabled arrow stops the swipe too).
Roles: `grid` > `row` > `gridcell` (`aria-selected`, `aria-current="date"`, `aria-disabled`, the full date as `aria-label`), one tab stop (the day of the cursor). Test ids: `date-field`, `date-popup`, `date-day-YYYY-MM-DD`,
also `date-title`, `date-prev-month`, `date-next-month`, `date-today`, `date-clear`, `date-month-YYYY-MM`, `date-year-YYYY`. Month and weekday names come from Intl in the language of the page (`src/lib/time.ts`).

## Files

```
src/index.ts          the exports
src/host.ts           configureUi: the translation and the locale of the app
src/date.ts           the day helpers and the Intl labels
src/DatePicker.tsx    the Date field and the popup (DatePopup)
src/Calendar.tsx      the Calendar
src/date-picker.css   the styles (only the tokens above)
src/AvatarCrop.tsx    the crop window of a profile photo (AvatarCrop, AvatarCropDialog, encodeSquare)
src/avatar-crop.css   its styles (the tokens above, each with a fallback)
vite.js, vite.d.ts    uiAlias for the vite config of an app
```

Rule for growth (the design system, "Rules for growth"): a new generic component starts in the product that needs it; when a second product needs it, it is written into the standard (`docs/design-system.md`) and put here.
