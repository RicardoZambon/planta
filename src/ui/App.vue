<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted } from 'vue'
import { late, canRedo, canUndo, commit, floor, floorsSorted, home, openHome, photoUrl, redo, saveNow, say, setTool, tr, ui, undo, type Tool, type View } from './app'
import { updateReady, useNewVersion } from './offline'
import { isShared, shared } from './shared'
import { sharedShort, sharedText } from './sharedText'
import CareView from './CareView.vue'
import Dialogs from './Dialogs.vue'
import Icon from './Icon.vue'
import Inspector from './Inspector.vue'
import Layers from './Layers.vue'
import PlanView from './PlanView.vue'
import SearchBox from './SearchBox.vue'
import ThingsView from './ThingsView.vue'
import WallView from './WallView.vue'
import Welcome from './Welcome.vue'
const SpaceView = defineAsyncComponent(() => import('./SpaceView.vue'))

const views = computed<{ view: View; icon: string; text: string }[]>(() => [
  { view: 'things', icon: 'things', text: tr('Coisas', 'Things') }, { view: 'plan', icon: 'plan', text: tr('Planta', 'Plan') },
  { view: 'space', icon: 'space', text: '3D' }, { view: 'wall', icon: 'drill', text: tr('Furar', 'Drill') },
  { view: 'care', icon: 'care', text: tr('Prazos', 'Due') },
])
const tools = computed<{ tool: Tool; icon: string; text: string }[]>(() => [
  { tool: 'select', icon: 'select', text: tr('Escolher', 'Select') }, { tool: 'room', icon: 'room', text: tr('Cômodo', 'Room') }, { tool: 'wall', icon: 'wall', text: tr('Parede', 'Wall') },
  { tool: 'opening', icon: 'opening', text: tr('Porta e janela', 'Door, window') }, { tool: 'furniture', icon: 'furniture', text: tr('Móveis', 'Furniture') },
  { tool: 'route', icon: 'route', text: tr('Canos e fios', 'Pipes, wires') }, { tool: 'point', icon: 'point', text: tr('Tomadas e pontos', 'Sockets, points') }, { tool: 'measure', icon: 'measure', text: tr('Trena', 'Measure') },
])
const media = matchMedia('(max-width: 760px)')
const setPhone = () => { ui.phone = media.matches }
setPhone()
media.addEventListener('change', setPhone)
if (ui.phone) ui.view = 'things'
const panel = computed(() => (ui.view === 'plan' || ui.view === 'space' || (ui.view === 'wall' && ui.tool !== 'drill' && ui.sel !== null)) && (!ui.phone || ui.sheet))
const go = (v: View) => {
  // A second tap on the tab goes back to its first page.
  if (v === 'things' && ui.view === v) Object.assign(ui, { open: null, thingId: null, query: '', lent: false })
  ui.view = v; ui.sheet = false; ui.careId = null; if (v !== 'plan' && v !== 'wall') setTool('select'); if (v === 'wall') ui.tool = 'drill'; if (v === 'plan') ui.tool = 'select' }
onMounted(() => window.addEventListener('pointerdown', e => {
  // A message must not cover what comes next.
  if (ui.toast && Date.now() - ui.toast.at > 400 && !(e.target as Element).closest?.('.toast')) ui.toast = null
}, true))
onMounted(() => window.addEventListener('keydown', e => {
  const typing = (e.target as Element).closest?.('input, textarea, select')
  if (e.key === 'Escape' && ui.photo) { ui.photo = null; return }
  if (typing || !(e.ctrlKey || e.metaKey)) return
  const k = e.key.toLowerCase()
  if (k === 'z') { if (e.shiftKey) redo(); else undo(); e.preventDefault() } else if (k === 'y') { redo(); e.preventDefault() }
}))
/** On a wide screen the options of a drawing tool take the place of the details. */
const toolOpen = computed(() => !ui.phone && ui.view === 'plan' && ui.tool !== 'select' && ui.tool !== 'drill' && !ui.sel)
const saveText = computed(() => ({ saved: tr('Salvo neste aparelho', 'Saved on this device'), saving: tr('Salvando…', 'Saving…'), error: tr('Não salvou', 'Not saved'), conflict: tr('Aberto em outra aba', 'Open in another tab'), memory: tr('Este navegador não salva', 'This browser does not save') }[ui.save]))
/** The page reloads, so everything must be saved before. */
async function update() {
  await saveNow()
  if (ui.ready && ui.save !== 'saved' && !confirm(tr('A última mudança não foi salva e será perdida. Atualizar mesmo assim?', 'The last change is not saved and will be lost. Update anyway?'))) return
  useNewVersion()
}
function dropPhoto() {
  const p = ui.photo
  if (!p) return
  p.ids.splice(p.at, 1)
  ui.photo = null
  commit()
  say(tr('Foto removida.', 'Photo removed.'), true)
}
</script>
<template>
  <Welcome v-if="!ui.ready" />
  <div v-else class="app" :class="{ phone: ui.phone }">
    <header class="top">
      <button class="bare homebtn" @click="ui.dialog = 'homes'"><Icon name="home" /><span class="title">{{ home.name }}</span><Icon name="down" :size="14" /></button>
      <button v-if="ui.view !== 'things' && ui.view !== 'care' && (floorsSorted.length > 1 || !ui.phone)" class="floorbtn" @click="ui.dialog = 'floors'"><Icon name="layers" :size="16" />{{ floor.name }}</button>
      <nav v-if="!ui.phone" class="seg" :aria-label="tr('Vistas', 'Views')"><button v-for="v in views" :key="v.view" :class="{ on: ui.view === v.view }" :aria-current="ui.view === v.view" @click="go(v.view)"><span class="row"><Icon :name="v.icon" :size="17" />{{ v.text }}<i v-if="v.view === 'care' && late" class="count" :title="tr('Vencidos ou para hoje', 'Late or for today')">{{ late }}</i></span></button></nav>
      <SearchBox v-if="!ui.phone" class="find" />
      <button class="bare sq" :disabled="!canUndo" :aria-label="tr('Desfazer', 'Undo')" :title="tr('Desfazer (Ctrl+Z)', 'Undo (Ctrl+Z)')" @click="undo"><Icon name="undo" /></button>
      <button class="bare sq" :disabled="!canRedo" :aria-label="tr('Refazer', 'Redo')" :title="tr('Refazer (Ctrl+Y)', 'Redo (Ctrl+Y)')" @click="redo"><Icon name="redo" /></button>
      <button v-if="ui.view !== 'things' && ui.view !== 'care'" class="bare sq" :class="{ on: ui.showLayers }" :aria-label="tr('Camadas', 'Layers')" :title="tr('Camadas', 'Layers')" @click="ui.showLayers = !ui.showLayers"><Icon name="eye" /></button>
      <button v-if="isShared" class="bare small link" :class="{ off: shared.state !== 'ok' }" :title="sharedText" :aria-label="sharedShort" @click="ui.dialog = 'family'"><i /><span>{{ sharedShort }}</span></button>
      <span v-if="!ui.phone" class="small save" :class="ui.save" role="status">{{ saveText }}</span>
    </header>
    <div v-if="home.clashes.length" class="warn strip">{{ home.clashes.length === 1 ? tr('Duas pessoas mudaram a mesma coisa.', 'Two people changed the same thing.') : tr(`Duas pessoas mudaram as mesmas ${home.clashes.length} coisas.`, `Two people changed the same ${home.clashes.length} things.`) }} <button @click="ui.dialog = 'clashes'">{{ tr('Escolher', 'Choose') }}</button></div>
    <div v-else-if="ui.save === 'conflict' && !isShared" class="bad strip">{{ tr('Esta casa mudou em outra aba. Para não apagar aquele trabalho, esta aba parou de salvar.', 'This home changed in another tab. To protect that work, this tab stopped saving.') }} <button @click="openHome(home.id)">{{ tr('Carregar a versão salva', 'Load the saved version') }}</button></div>
    <div v-else-if="ui.save === 'error'" class="bad strip">{{ tr('A última mudança não foi salva. O aparelho pode estar sem espaço. Exporte a casa para não perder nada.', 'The last change was not saved. The device may be out of space. Export the home to keep your work.') }} <button @click="saveNow()">{{ tr('Tentar de novo', 'Try again') }}</button> <button @click="ui.dialog = 'homes'">{{ tr('Exportar', 'Export') }}</button></div>
    <div v-else-if="updateReady" class="warn strip">{{ tr('Há uma versão nova do Planta. Sua casa continua salva.', 'There is a new version of Planta. Your home stays saved.') }} <button @click="update">{{ tr('Atualizar agora', 'Update now') }}</button></div>
    <nav v-if="ui.view === 'plan'" class="rail" :aria-label="tr('Ferramentas', 'Tools')">
      <button v-for="x in tools" :key="x.tool" :class="{ on: ui.tool === x.tool }" @click="setTool(x.tool)"><Icon :name="x.icon" :size="22" /><span>{{ x.text }}</span></button>
    </nav>
    <main>
      <PlanView v-if="ui.view === 'plan'" />
      <SpaceView v-else-if="ui.view === 'space'" />
      <WallView v-else-if="ui.view === 'wall'" />
      <CareView v-else-if="ui.view === 'care'" />
      <ThingsView v-else />
      <Layers v-if="ui.showLayers && ui.view !== 'things' && ui.view !== 'care'" />
    </main>
    <aside v-if="panel" class="panel" :aria-label="tr('Detalhes', 'Details')"><div id="tool-options"></div><Inspector v-if="!toolOpen" :key="ui.sel?.id ?? floor.id" /></aside>
    <nav v-if="ui.phone" class="tabs"><button v-for="v in views" :key="v.view" class="bare" :class="{ on: ui.view === v.view }" :aria-current="ui.view === v.view" @click="go(v.view)"><Icon :name="v.icon" :size="22" /><span>{{ v.text }}<i v-if="v.view === 'care' && late" class="count">{{ late }}</i></span></button></nav>
  </div>
  <Dialogs />
  <div v-if="ui.toast" class="toast" role="status">{{ ui.toast.text }} <button v-if="ui.toast.undo" class="bare" @click="undo(); ui.toast = null">{{ tr('Desfazer', 'Undo') }}</button></div>
  <div v-if="ui.photo" class="viewer" role="dialog" :aria-label="tr('Foto', 'Photo')" @click.self="ui.photo = null">
    <img v-if="photoUrl(ui.photo.ids[ui.photo.at])" :src="photoUrl(ui.photo.ids[ui.photo.at])" alt="" />
    <div class="row wrap">
      <button v-if="ui.photo.ids.length > 1" @click="ui.photo.at = (ui.photo.at + 1) % ui.photo.ids.length">{{ tr('Próxima', 'Next') }} ({{ ui.photo.at + 1 }}/{{ ui.photo.ids.length }})</button>
      <button class="danger" @click="dropPhoto">{{ tr('Remover foto', 'Remove photo') }}</button>
      <button autofocus @click="ui.photo = null">{{ tr('Fechar', 'Close') }}</button>
    </div>
  </div>
</template>
<style scoped>
.app { height: 100dvh; display: grid; grid-template: "top top top" 54px "strip strip strip" auto "rail main panel" 1fr / auto 1fr auto; }
.top { grid-area: top; display: flex; align-items: center; gap: 8px; padding: 0 12px; background: var(--paper); border-bottom: 1px solid var(--line); min-width: 0; }
.homebtn { display: flex; gap: 8px; align-items: center; padding: 6px 8px; font-family: var(--num); font-size: 18px; font-weight: 600; min-width: 0; } .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }
.floorbtn { display: flex; gap: 6px; align-items: center; white-space: nowrap; }
.find { flex: 1; min-width: 120px; max-width: 460px; margin: 0 auto; } .sq { padding: 0; width: 38px; height: 38px; display: grid; place-items: center; flex: none; }
.save { min-width: 128px; white-space: nowrap; color: var(--ink2); } .save.error, .save.conflict, .save.memory { color: var(--brick); font-weight: 600; }
.strip { grid-area: strip; } .link { display: flex; align-items: center; gap: 6px; white-space: nowrap; text-decoration: none; } .link i { width: 9px; height: 9px; border-radius: 50%; background: var(--green); } .link.off { color: var(--brick); font-weight: 600; } .link.off i { background: var(--brick); } .count { font-style: normal; background: var(--brick); color: #fff; border-radius: 9px; padding: 0 6px; font-size: 12px; margin-left: 4px; }
.rail { grid-area: rail; width: 84px; background: var(--paper); border-right: 1px solid var(--line); display: flex; flex-direction: column; padding: 8px 6px; gap: 3px; overflow: auto; }
.rail button { border-color: transparent; padding: 7px 2px; display: flex; flex-direction: column; align-items: center; gap: 3px; font-size: 12px; line-height: 1.15; }
main { grid-area: main; position: relative; min-width: 0; min-height: 0; overflow: hidden; }
.panel { grid-area: panel; width: 316px; background: var(--paper); border-left: 1px solid var(--line); padding: 14px; overflow: auto; }
.phone.app { grid-template: "top" 50px "strip" auto "main" 1fr "rail" auto "tabs" auto / 100%; }
.phone .link span { display: none; } .phone .link.off i { width: 20px; height: 20px; color: #fff; font-size: 14px; font-weight: 700; line-height: 20px; font-style: normal; text-align: center; } .phone .link.off i::after { content: "!"; } .phone .link { padding: 6px; font-size: 13px; }
.phone .top { padding: 0 4px; gap: 2px; } .phone .homebtn { flex: 1; }
.phone .rail { width: auto; display: grid; grid-template-columns: repeat(4, 1fr); overflow: visible; border: 0; border-top: 1px solid var(--line); padding: 3px; gap: 2px; } .phone .rail button { min-height: 46px; font-size: 11px; padding: 3px 0; justify-content: center; gap: 1px; }
.phone .panel { grid-area: main; align-self: end; width: 100%; max-height: 62%; z-index: 7; border: 0; border-top: 2px solid var(--ink); box-shadow: 0 -4px 20px #17302a33; }
.tabs { grid-area: tabs; display: grid; grid-template-columns: repeat(5, 1fr); background: var(--paper); border-top: 1px solid var(--line); padding-bottom: env(safe-area-inset-bottom); }
.tabs button { display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: 12px; border-radius: 0; padding: 7px 0 6px; border: 0; border-top: 3px solid transparent; } .tabs button.on { background: none; color: var(--green); border-top-color: var(--tape); font-weight: 600; }
.toast { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); background: var(--ink); color: #fff; padding: 10px 14px; border-radius: 6px; z-index: 60; display: flex; gap: 10px; align-items: center; max-width: calc(100vw - 24px); width: max-content; } .toast button { color: var(--tape); min-height: 0; padding: 2px 6px; font-weight: 600; }
@media (max-width: 760px) { .toast { bottom: 76px; } }
.viewer { position: fixed; inset: 0; background: #0d1d19e6; z-index: 50; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 12px; } .viewer img { max-width: 100%; max-height: calc(100dvh - 100px); object-fit: contain; }
@media (max-width: 1150px) { .save { display: none; } .save.error, .save.conflict { display: inline; } }
</style>
