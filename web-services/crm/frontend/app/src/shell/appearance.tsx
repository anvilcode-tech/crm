/**
 * The Appearance page (/app/appearance, the Settings section of the sidebar): the settings of this browser, for every workspace and account on it: the colour
 * theme and the text size.
 */
import { Card, Page, tr } from '@anvilcrm/web-sdk'
import { Monitor, Moon, Sun } from 'lucide-react'

import { setTextSize, setTheme, TEXT_SIZES, type TextSize, useTextSize, useTheme } from './chrome.tsx'

const THEMES = [
  { value: 'light', label: 'Light', hint: 'Dark text on a light background.', icon: Sun },
  { value: 'dark', label: 'Dark', hint: 'Light text on a dark background.', icon: Moon },
  { value: 'system', label: 'System', hint: 'Follows the setting of your device.', icon: Monitor },
] as const
const TEXT_LABELS: Record<TextSize, string> = { small: 'Small', medium: 'Medium', large: 'Large' }
const TEXT_SAMPLE: Record<TextSize, number> = { small: 13, medium: 15, large: 18 }

export function Appearance() {
  const theme = useTheme()
  const size = useTextSize()
  return (
    <Page title={tr('Appearance')} description={tr('How the app looks in this browser. It applies to every workspace.')}>
      <div className="ac-appearance" data-testid="appearance">
        <Card title={tr('Theme')}>
          <div className="ac-choices" role="radiogroup" aria-label={tr('Theme')}>
            {THEMES.map((t) => (
              <button key={t.value} type="button" role="radio" aria-checked={theme === t.value} className="ac-choice" data-testid={`appearance-theme-${t.value}`} onClick={() => setTheme(t.value)}>
                <t.icon size={20} />
                <strong>{tr(t.label)}</strong>
                <small>{tr(t.hint)}</small>
              </button>
            ))}
          </div>
        </Card>
        <Card title={tr('Text size')}>
          <div className="ac-choices" role="radiogroup" aria-label={tr('Text size')}>
            {TEXT_SIZES.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={size === t} className="ac-choice" data-testid={`appearance-text-${t}`} onClick={() => setTextSize(t)}>
                <span className="ac-choice-sample" style={{ fontSize: TEXT_SAMPLE[t] }}>
                  Aa
                </span>
                <strong>{tr(TEXT_LABELS[t])}</strong>
              </button>
            ))}
          </div>
        </Card>
      </div>
    </Page>
  )
}
