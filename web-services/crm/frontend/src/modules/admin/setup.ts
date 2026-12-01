// Connects the shared admin (`packages/jsr/admin`) to this app: its translation, its language, its one fetch with the bearer token. Imported first by src/main.tsx.
import { useQueryClient } from '@tanstack/react-query'
import { configureAdmin } from '@lab/admin'
import { saveVisitorLang, setLang, tr, useLang } from '../../core/i18n'
import { api, ApiError, getToken, setToken } from '../../core/api'
import { savePreferences } from '../../core/auth/me'

configureAdmin({
  tr,
  useLang,
  saveVisitorLang,
  // a signed-in person saves the language on the account too (the same as the EN | RU switch of the site)
  useLocale: () => {
    const qc = useQueryClient()
    return { choose: (l) => { setLang(l); void savePreferences(l, 'menu.user').then(() => qc.invalidateQueries({ queryKey: ['me'] })) } }
  },
  api,
  ApiError: ApiError as never,
  getToken,
  setToken,
  themeKey: 'crm.admin.theme',
})
