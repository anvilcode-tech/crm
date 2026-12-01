// The shared UI of the prototypes (see ../README.md): the Date field, its popup and the Calendar of the ui-kit standard, and the day helpers they use.
// The styles are `@lab/ui/date-picker.css` and `@lab/ui/avatar-crop.css` (import them once in main.tsx); the app calls `configureUi({ tr, locale })` before the first render.
export { configureUi, type UiHost, type UiTr } from './host'
export { DatePicker, DatePopup, type DatePickerProps } from './DatePicker'
export { Calendar, type CalendarMode } from './Calendar'
export { addDays, addMonths, fieldDateLabel, fullDateLabel, monthShortName, monthYearTitle, parseYmd, pad, today, weekdayName, weekStart, ymd } from './date'
export { AvatarCrop, AvatarCropDialog, AvatarRemoveButton, AvatarRemoveConfirm, AvatarRemoveDialog, encodeSquare, type AvatarCropClasses, type AvatarCropProps, type AvatarRemoveProps } from './AvatarCrop'
