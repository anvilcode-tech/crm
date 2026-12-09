// Connects the shared admin (packages/jsr/admin, mounted at /app/admin) to this app: its translation, its language, its one fetch with the bearer token of the
// session. The cabinet and the admin share that session (src/shell/auth.tsx keeps the token of a sign-in). Imported first by src/main.tsx.
import { api, ApiError, getToken, setLang, setToken, tr, useLang } from '@anvilcrm/web-sdk'
import { configureAdmin } from '@lab/admin'

configureAdmin({
  tr,
  useLang,
  saveVisitorLang: setLang,
  useLocale: () => ({ choose: setLang }),
  // the admin calls `/admin/...` with `{ from, body, query }` (`from` names the screen for the traces of the prototypes; the real API does not need it)
  api: (method, path, { body, query }) => api(path, { method, body, query }),
  ApiError: ApiError as never,
  getToken,
  setToken,
  themeKey: 'anvilcrm.admin.theme',
})
