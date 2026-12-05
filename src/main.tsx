import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/globals.css'
import './index.css'
import App from './App.tsx'

// Depois de um deploy, uma aba aberta ainda aponta para arquivos da versão anterior (que deixaram de existir).
// Quando o carregamento de uma tela falha por isso, recarrega a página uma vez para pegar a versão nova.
const RELOAD_KEY = 'f5_chunk_reload_at'
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0)
  if (Date.now() - last < 30000) return // já recarregou há pouco: não entra em laço
  event.preventDefault()
  sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
  window.location.reload()
})

// Armazenamento do navegador cheio não pode derrubar a tela: rascunhos e caches são dispensáveis, o servidor é a fonte
const rawSetItem = Storage.prototype.setItem
Storage.prototype.setItem = function (key: string, value: string) {
  try {
    rawSetItem.call(this, key, value)
  } catch (error) {
    console.warn(`Armazenamento do navegador cheio: "${key}" não foi salvo.`, error)
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
