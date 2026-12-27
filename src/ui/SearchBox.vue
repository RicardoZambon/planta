<script setup lang="ts">
import { tr, ui } from './app'
import Icon from './Icon.vue'
const typing = () => { if (ui.query) { ui.view = 'things'; ui.thingId = null; ui.sheet = false } }
</script>
<template>
  <div class="box"><Icon name="search" :size="18" /><input v-model="ui.query" type="search" :placeholder="tr('Onde está…? furadeira, pilha, caixa azul', 'Where is…? drill, batteries, blue box')" :aria-label="tr('Procurar uma coisa', 'Find a thing')" @input="typing" @keydown.stop /></div>
</template>
<style scoped>.box { position: relative; } .box svg { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--ink2); } input { padding-left: 36px; }</style>
