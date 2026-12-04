// Every story is drawn with the CSS of the app (the ui-kit look, the cabinet, the brand of the landing) in the language of the toolbar. The page stories mount the
// whole app themselves (src/stories/pages/demo.tsx: its router, its query client and the in-page backend).
import '../src/modules/admin/setup'
import type { Decorator, Preview } from '@storybook/react-vite'
import { configureUi } from '@lab/ui'
import { getLang, setLang, tr, type Lang } from '../src/core/i18n'
import '../src/styles/fonts.css'
import '../src/styles/ui-kit.css'
import '../src/styles/crm.css'
import '../src/styles/brand.css'
import '@lab/ui/date-picker.css'
import '@lab/admin/admin.css'

configureUi({ tr, locale: () => (getLang() === 'ru' ? 'ru-RU' : 'en-US') })

const withLangAndTheme: Decorator = (Story, ctx) => {
  setLang(ctx.globals.lang as Lang)
  // the classes the app's theme switch sets (src/core/auth/me.tsx), without its saved choice, which belongs to the app on the same host
  document.documentElement.classList.toggle('dark', ctx.globals.theme === 'dark')
  document.documentElement.classList.toggle('light', ctx.globals.theme !== 'dark')
  return <Story key={`${ctx.globals.lang}-${ctx.globals.theme}`} />
}

const preview: Preview = {
  decorators: [withLangAndTheme],
  globalTypes: {
    lang: { description: 'Language', toolbar: { title: 'Language', icon: 'globe', items: [{ value: 'en', title: 'English' }, { value: 'ru', title: 'Russian' }], dynamicTitle: true } },
    theme: { description: 'Theme', toolbar: { title: 'Theme', icon: 'mirror', items: [{ value: 'light', title: 'Light' }, { value: 'dark', title: 'Dark' }], dynamicTitle: true } },
  },
  initialGlobals: { lang: 'en', theme: 'light', viewport: { value: 'desktop', isRotated: false } },
  parameters: {
    layout: 'fullscreen',
    backgrounds: { disable: true },
    // the widths of the Penpot boards (file crm, page Cabinet: Cabinet / <Page> / 1440 | 768 | 375)
    viewport: {
      options: {
        phone: { name: 'Phone 375', styles: { width: '375px', height: '812px' }, type: 'mobile' },
        tablet: { name: 'Tablet 768', styles: { width: '768px', height: '1024px' }, type: 'tablet' },
        desktop: { name: 'Desktop 1440', styles: { width: '1440px', height: '900px' }, type: 'desktop' },
      },
    },
    a11y: { test: 'todo' },
  },
}
export default preview
