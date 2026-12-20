import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/schibsted-grotesk'
import { App } from './ui/App'

if (import.meta.env.MODE === 'e2e') void import('./e2eCore')

// ask the browser not to delete our records when space runs low; it may refuse, and that is fine
try {
  void Promise.resolve(navigator.storage?.persist?.()).catch(() => {})
} catch {
  // storage API missing or blocked
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
