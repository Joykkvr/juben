import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app.tsx'
import './styles/index.css'

// 文件拖歪了、没落在能放的地方时，不让浏览器离开页面去打开它。选文件的输入框除外。
for (const name of ['dragover', 'drop'] as const) {
  window.addEventListener(name, (event) => {
    const hasFiles = event.dataTransfer?.types.includes('Files')
    if (hasFiles && !(event.target instanceof HTMLInputElement)) event.preventDefault()
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
