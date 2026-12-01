// The toasts of the crm come from the shared package @lab/toast (packages/jsr/toast): a title and a description, bottom right, gone after 4.5 s;
// a click closes one, a swipe to the left too. `toast(...)` from anywhere; the look is `.crm-toasts` / `.crm-toast` of styles/crm.css.
import { createToasts } from '@lab/toast'
import { tr } from '../../core/i18n'

export const { toast, toastOk, toastFail, clearToasts, Toasts } = createToasts({ tr, variant: 'plain', prefix: 'crm' })
