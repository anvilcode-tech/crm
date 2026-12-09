import './admin-setup.ts' // the shared admin (/app/admin) gets its host before anything of it renders
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { modules } from './modules.ts'
import { createApp } from './shell/app.tsx'
import { getTextSize, getTheme, setTextSize, setTheme } from './shell/chrome.tsx'
// the lab's ui-kit (the shadcn new-york markup of the crm cabinet), the AnvilCode brand of the cabinet, the cabinet's own rules, then the admin (scoped under .adm)
import './styles/ui-kit.css'
import './styles/brand.css'
import './styles/app.css'
import '@lab/admin/admin.css'

setTheme(getTheme())
setTextSize(getTextSize())

const App = createApp(modules)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
