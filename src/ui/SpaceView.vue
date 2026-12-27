<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref, shallowRef, toRaw, watch } from 'vue'
import { Scene3D, type WallMode } from '../three/scene'
import { floor, goWall, home, select, touched, tr, ui } from './app'
import Icon from './Icon.vue'

const canvas = ref<HTMLCanvasElement>()
const scene = shallowRef<Scene3D | null>(null)
const failed = ref(false)
const opt = reactive({ walls: 'faded' as WallMode, ceiling: false, allFloors: false, walk: false })
let watcher: ResizeObserver | null = null
let waiting = 0
const draw = () => scene.value?.update(toRaw(home.value), { floorId: floor.value.id, walls: opt.walls, ceiling: opt.ceiling, allFloors: opt.allFloors, furniture: ui.furniture, layers: ui.layers, circuit: ui.circuit, selected: ui.sel?.id ?? null })
const drawSoon = () => { clearTimeout(waiting); waiting = window.setTimeout(draw, 30) }

onMounted(() => {
  try { scene.value = new Scene3D(canvas.value!) } catch { failed.value = true; return }
  const s = scene.value
  s.onPick = (h, twice) => {
    if (h?.type === 'wall' && twice && h.at) { goWall(h.id, h.at.side, { s: h.at.s, z: h.at.z }); return }
    if (h) select(h.type, h.id)
    else { ui.sel = null; ui.sheet = false }
  }
  let first = true
  watcher = new ResizeObserver(() => {
    const r = canvas.value!.parentElement!.getBoundingClientRect()
    if (!r.width) return
    s.resize(r.width, r.height)
    if (!first) return
    first = false
    draw()
    if (ui.fly) s.flyTo(ui.fly.target, ui.fly.thing)
    else s.overview()
  })
  watcher.observe(canvas.value!.parentElement!)
  window.addEventListener('keydown', key); window.addEventListener('keyup', key); window.addEventListener('blur', still)
})
onBeforeUnmount(() => {
  clearTimeout(waiting); watcher?.disconnect(); scene.value?.dispose(); ui.fly = null
  window.removeEventListener('keydown', key); window.removeEventListener('keyup', key); window.removeEventListener('blur', still)
})
watch([touched, () => ui.sel?.id, opt, () => ui.layers, () => ui.furniture, () => ui.circuit], drawSoon, { deep: true })
watch(() => floor.value.id, () => { draw(); if (!ui.fly) scene.value?.overview() })
watch(() => ui.fly, f => { if (f) { draw(); scene.value?.flyTo(f.target, f.thing); opt.walk = false } else scene.value?.forget() })
watch(() => opt.walk, w => { if (w) { opt.walls = 'solid'; opt.ceiling = true; ui.fly = null } else { opt.ceiling = false; opt.walls = 'faded' } scene.value?.setWalk(w); if (!w && !ui.fly) scene.value?.overview() })
const still = () => { for (const k of KEYS) scene.value?.key(k, false) }
const KEYS = ['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']
function key(e: KeyboardEvent) {
  const k = e.key.toLowerCase()
  if (!opt.walk || !KEYS.includes(k) || (e.target as Element).closest?.('input, select, textarea') || e.ctrlKey) return
  scene.value?.key(k, e.type === 'keydown')
  e.preventDefault()
}
const hold = (k: string, on: boolean) => scene.value?.key(k, on)
const from = (kind: 'overview' | 'above') => { opt.walk = false; ui.fly = null; queueMicrotask(() => scene.value?.[kind]()) }
</script>
<template>
  <div class="space">
    <p v-if="failed" class="bad" style="margin: 20px">{{ tr('Este navegador não abriu o 3D. A planta e a busca continuam funcionando.', 'This browser could not open 3D. The plan and the search still work.') }}</p>
    <canvas ref="canvas" tabindex="0" :aria-label="tr('A casa em 3D', 'The home in 3D')" />
    <div class="bar">
      <div class="seg">
        <button @click="from('overview')">{{ tr('Geral', 'Overview') }}</button><button @click="from('above')">{{ tr('De cima', 'From above') }}</button>
        <button :class="{ on: opt.walk }" @click="opt.walk = !opt.walk"><span class="row" style="gap: 4px"><Icon name="walk" :size="17" />{{ tr('Andar', 'Walk') }}</span></button>
      </div>
      <label class="pick"><span class="label">{{ tr('Paredes', 'Walls') }}</span><select v-model="opt.walls"><option value="solid">{{ tr('Inteiras', 'Solid') }}</option><option value="faded">{{ tr('Transparentes', 'Faded') }}</option><option value="low">{{ tr('Cortadas', 'Cut low') }}</option></select></label>
      <label class="check"><input v-model="opt.ceiling" type="checkbox" /><span>{{ tr('Teto', 'Ceiling') }}</span></label>
      <label v-if="home.floors.length > 1" class="check"><input v-model="opt.allFloors" type="checkbox" /><span>{{ tr('Todos os andares', 'All floors') }}</span></label>
    </div>
    <div v-if="opt.walk" class="pad">
      <button v-for="[k, i, c] in [['w', 'up', 'n'], ['q', 'left', 'w'], ['s', 'down', 's'], ['e', 'right', 'e']]" :key="k" :class="c" :aria-label="{ w: tr('Para frente', 'Forward'), q: tr('Virar à esquerda', 'Turn left'), s: tr('Para trás', 'Back'), e: tr('Virar à direita', 'Turn right') }[k]" @pointerdown.prevent="hold(k, true)" @pointerup="hold(k, false)" @pointerleave="hold(k, false)" @pointercancel="hold(k, false)"><Icon :name="i" /></button>
    </div>
    <p class="tip">{{ opt.walk ? tr('Arraste para olhar. Ande com as setas ou W A S D.', 'Drag to look. Walk with the arrows or W A S D.') : tr('Toque em algo para ver os detalhes. Toque duas vezes na parede para furar.', 'Tap something for details. Tap a wall twice to drill.') }}</p>
  </div>
</template>
<style scoped>
.space { position: relative; height: 100%; } canvas { width: 100%; height: 100%; display: block; touch-action: none; }
.bar { position: absolute; left: 12px; top: 12px; display: flex; gap: 12px; align-items: center; flex-wrap: wrap; background: var(--paper); border: 1px solid var(--line); border-radius: 8px; padding: 8px 12px; max-width: calc(100% - 24px); }
.pick { display: flex; gap: 6px; align-items: center; } .pick .label { margin: 0; } .pick select { width: auto; }
.tip { position: absolute; left: 12px; bottom: 12px; background: #ffffffd9; padding: 5px 10px; border-radius: 4px; font-size: 13px; max-width: calc(100% - 24px); }
.pad { position: absolute; right: 16px; bottom: 16px; display: grid; grid-template: ". n ." 52px "w s e" 52px / 52px 52px 52px; gap: 5px; } .pad button { display: grid; place-items: center; padding: 0; touch-action: none; user-select: none; } .n { grid-area: n; } .w { grid-area: w; } .s { grid-area: s; } .e { grid-area: e; }
@media (max-width: 760px) { .bar { left: 8px; top: 8px; gap: 10px; padding: 6px 8px; flex-wrap: nowrap; overflow-x: auto; max-width: calc(100% - 16px); white-space: nowrap; } .bar > * { flex: none; } .tip { display: none; } }
</style>
