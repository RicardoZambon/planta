<script setup lang="ts">
import { ref } from 'vue'
import { createHome, offerFile, problemText, setLang, tr, ui } from './app'
import { shared } from './shared'
import Icon from './Icon.vue'
import Tape from './Tape.vue'
const problem = ref('')
const begin = async (k: 'empty' | 'demo') => { await createHome(k); ui.ready = true; if (k === 'empty') { ui.view = 'plan'; ui.tool = 'room' } }
async function load(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (!f) return
  try { await offerFile(f) } catch (x) { problem.value = problemText(x) }
}
</script>
<template>
  <div class="welcome">
    <svg viewBox="-20 -34 560 330" aria-hidden="true">
      <g fill="#fff" stroke="none"><path d="M0 0H520V270H0Z" /></g>
      <path d="M30 40H210V130H30Z" fill="#efdcbb" /><path d="M330 175H400V240H330Z" fill="#a9c4dc" />
      <path d="M0 0H520V270H0ZM10 10V260H250V10ZM262 10V150H510V10ZM262 162V260H510V162Z" fill="#17302a" fill-rule="evenodd" />
      <path d="M249 60H263V130H249Z" fill="#edf3f0" /><path d="M262 130A70 70 0 0 0 192 60" fill="none" stroke="#5c736c" stroke-dasharray="5 4" />
      <path d="M480 5V80H420V156H290V250" fill="none" stroke="#1f6fc4" stroke-width="4" /><path d="M5 200H120V265" fill="none" stroke="#7a35a8" stroke-width="4" stroke-dasharray="8 6" />
      <Tape :a="{ x: 10, y: -20 }" :b="{ x: 510, y: -20 }" :k="1" text="5,00 m" />
    </svg>
    <div class="stack text">
      <h1>Planta</h1>
      <p class="lead">{{ tr('Desenhe sua casa, anote o que passa dentro das paredes e ache cada coisa guardada.', 'Draw your home, record what is inside the walls, and find every thing you keep.') }}</p>
      <button v-if="shared.server" class="main" @click="ui.dialog = 'family'">{{ shared.user ? tr('Abrir a casa compartilhada', 'Open the shared home') : tr('Entrar na casa compartilhada', 'Sign in to the shared home') }}</button>
      <button :class="{ main: !shared.server }" @click="begin('empty')">{{ tr('Começar minha casa', 'Start my home') }}</button>
      <button @click="begin('demo')">{{ tr('Ver a casa de exemplo', 'See the example home') }}</button>
      <label class="file"><Icon name="image" />{{ tr('Abrir um arquivo exportado', 'Open an exported file') }}<input type="file" accept=".json,.txt,application/json,text/plain" @change="load" /></label>
      <p v-if="problem" class="bad">{{ problem }}</p>
      <p class="small muted">{{ shared.server ? tr('Uma casa fica só neste aparelho, até você tocar em Compartilhar. Então ela vai para o servidor da sua casa, e para nenhum outro lugar.', 'A home stays on this device until you tap Share. Then it goes to the server in your home, and nowhere else.') : tr('Tudo fica neste aparelho. O Planta não envia nada para a internet. Exporte a casa de vez em quando, para ter uma cópia.', 'Everything stays on this device. Planta sends nothing to the internet. Export the home from time to time, to have a copy.') }}</p>
      <button class="link" @click="setLang(ui.lang === 'pt' ? 'en' : 'pt')">{{ ui.lang === 'pt' ? 'English' : 'Português' }}</button>
    </div>
  </div>
</template>
<style scoped>
.welcome { height: 100dvh; overflow: auto; display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(300px, 1fr); align-items: center; gap: 5vw; padding: 5vw; }
svg { width: 100%; } .file svg { width: 20px; } h1 { font-size: 52px; } .lead { font-size: 19px; }
.text { max-width: 380px; }
.file { position: relative; display: flex; gap: 8px; align-items: center; justify-content: center; border: 1px solid var(--line); border-radius: 6px; padding: 8px; background: var(--paper); } .file input { position: absolute; inset: 0; opacity: 0; height: 100%; cursor: pointer; } .file:focus-within { outline: 3px solid var(--tape); }
@media (max-width: 760px) { .welcome { grid-template-columns: 1fr; align-content: start; gap: 18px; padding: 20px; } h1 { font-size: 38px; } .text { max-width: none; } }
</style>
