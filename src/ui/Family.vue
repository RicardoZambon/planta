<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { home, say, tr, ui } from './app'
import { momentText } from './dates'
import { addPerson, enroll, isShared, login, logout, oldVersions, openShared, refreshShared, removePerson, removeShared, saveOldVersion, shareHome, shared, unlink, type OldVersion } from './shared'
import { sharedText } from './sharedText'

/** The shared home of the household: signing in, homes, people and older versions. */
const form = reactive({ name: shared.user ?? '', password: '', code: '' })
const useCode = ref(false), sure = ref(''), busy = ref(false), adding = ref(false)
const versions = ref<OldVersion[] | null>(null)
const secure = window.isSecureContext
onMounted(refreshShared)
async function run(f: () => Promise<unknown>) { busy.value = true; try { await f() } finally { busy.value = false; sure.value = '' } }
const enter = () => run(async () => {
  const ok = shared.first || useCode.value ? await enroll(form.name, form.password, form.code) : await login(form.name, form.password)
  form.password = ''; if (ok) { form.code = ''; useCode.value = false }
})
const add = () => run(async () => { if (await addPerson(form.name, form.password)) { say(tr(`${form.name} já pode entrar, com o nome e a senha que você escreveu.`, `${form.name} can sign in now, with the name and password that you wrote.`)); adding.value = false } form.password = '' })
const change = () => run(async () => { if (await addPerson(shared.user!, form.password)) say(tr('Senha trocada. Os outros aparelhos precisam entrar de novo.', 'Password changed. The other devices must sign in again.')); form.password = '' })
</script>
<template>
  <form v-if="!shared.user" class="stack" @submit.prevent="enter">
    <p v-if="shared.state === 'offline'" class="warn">{{ tr('O servidor não respondeu. O que está neste aparelho continua funcionando.', 'The server did not answer. What is on this device goes on working.') }}</p>
    <p>{{ shared.first ? tr('Crie a primeira conta. O código está na página do aplicativo no Umbrel, onde aparece como senha.', 'Make the first account. The code is on the page of the app in Umbrel, shown there as the password.') : useCode ? tr('Escolha uma senha nova. O código está na página do aplicativo no Umbrel, onde aparece como senha.', 'Choose a new password. The code is on the page of the app in Umbrel, shown there as the password.') : tr('Entre para usar a mesma casa no computador e no celular.', 'Sign in to use the same home on the computer and on the phone.') }}</p>
    <label><span>{{ tr('Seu nome', 'Your name') }}</span><input v-model="form.name" autocomplete="username" required maxlength="40" /></label>
    <label><span>{{ shared.first || useCode ? tr('Senha nova, com 8 letras ou mais', 'New password, 8 letters or more') : tr('Senha', 'Password') }}</span><input v-model="form.password" type="password" :autocomplete="shared.first || useCode ? 'new-password' : 'current-password'" required /></label>
    <label v-if="shared.first || useCode"><span>{{ tr('Código do servidor', 'Code of the server') }}</span><input v-model="form.code" type="password" autocomplete="off" required /></label>
    <button class="main" :disabled="busy">{{ shared.first ? tr('Criar conta', 'Make the account') : useCode ? tr('Trocar a senha e entrar', 'Change the password and sign in') : tr('Entrar', 'Sign in') }}</button>
    <button v-if="!shared.first" type="button" class="link" @click="useCode = !useCode">{{ useCode ? tr('Voltar', 'Back') : tr('Esqueci a senha', 'I forgot the password') }}</button>
  </form>
  <template v-else>
    <template v-if="ui.ready">
      <template v-if="isShared">
        <p :class="shared.state === 'ok' ? '' : 'warn'"><b>{{ home.name }}</b>: {{ sharedText }}</p>
        <template v-if="shared.state === 'gone'"><button class="main" :disabled="busy" @click="run(shareHome)">{{ tr('Pôr esta casa no servidor de novo', 'Put this home on the server again') }}</button><button @click="unlink(home.id)">{{ tr('Deixar só neste aparelho', 'Keep it on this device only') }}</button></template>
      </template>
      <template v-else><p>{{ tr(`"${home.name}" está só neste aparelho.`, `"${home.name}" is only on this device.`) }}</p><button class="main" :disabled="busy" @click="run(shareHome)">{{ tr('Compartilhar esta casa', 'Share this home') }}</button></template>
    </template>
    <p v-if="!secure" class="warn">{{ tr('Neste endereço, a página já aberta funciona sem conexão, mas ela não abre de novo sem conexão. Para isso, use um endereço que começa com https.', 'At this address, a page that is open works without a connection, but it does not open again without one. For that, use an address that starts with https.') }}</p>
    <h3>{{ tr('Casas no servidor', 'Homes on the server') }}</h3>
    <p v-if="!shared.homes.length" class="muted">{{ tr('Nenhuma ainda. Abra uma casa e toque em Compartilhar.', 'None yet. Open a home and tap Share.') }}</p>
    <div v-for="h in shared.homes" :key="h.id" class="stack one">
      <div class="row"><span class="grow"><b>{{ h.name }}</b><br /><span class="small muted">{{ momentText(h.saved) }}, {{ h.by }}</span></span>
        <button v-if="!ui.ready || h.id !== home.id || !isShared" class="main" :disabled="busy" @click="run(() => openShared(h.id))">{{ tr('Abrir', 'Open') }}</button>
        <template v-else><button :disabled="busy" @click="run(async () => { versions = versions ? null : await oldVersions(h.id) })">{{ tr('Versões', 'Versions') }}</button></template></div>
      <template v-if="versions && h.id === home.id">
        <p class="small muted">{{ tr('Baixe uma versão e abra o arquivo. O Planta mostra as diferenças antes de trocar.', 'Download a version and open the file. Planta shows the differences before it replaces anything.') }}</p>
        <div class="versions"><button v-for="v in versions" :key="v.rev" class="row" :disabled="busy" @click="run(() => saveOldVersion(h.id, v))"><span class="grow">{{ momentText(v.saved) }}, {{ v.by }}</span>{{ tr('Baixar', 'Download') }}</button></div>
        <button v-if="sure !== h.id" class="danger" @click="sure = h.id">{{ tr('Tirar do servidor', 'Remove from the server') }}</button>
        <div v-else class="bad stack"><p>{{ tr('A casa sai do servidor. Cada aparelho fica com a cópia que tem, e elas não se juntam mais.', 'The home leaves the server. Each device keeps its own copy, and they are not joined any more.') }}</p><button class="danger" :disabled="busy" @click="run(() => removeShared(h.id))">{{ tr('Tirar do servidor agora', 'Remove from the server now') }}</button></div>
      </template>
    </div>
    <h3>{{ tr('Pessoas', 'People') }}</h3>
    <p class="small muted">{{ tr('Cada pessoa vê e muda todas as casas do servidor.', 'Each person sees and changes all homes on the server.') }}</p>
    <div v-for="p in shared.people" :key="p" class="row"><span class="grow">{{ p }}{{ p === shared.user ? tr(' (você)', ' (you)') : '' }}</span>
      <template v-if="p !== shared.user"><button v-if="sure !== `p ${p}`" class="bare danger" @click="sure = `p ${p}`">{{ tr('Remover', 'Remove') }}</button><button v-else class="danger" :disabled="busy" @click="run(() => removePerson(p))">{{ tr(`Remover ${p} agora`, `Remove ${p} now`) }}</button></template></div>
    <button v-if="!adding" @click="adding = true; form.name = ''; form.password = ''">{{ tr('Adicionar pessoa ou trocar minha senha', 'Add a person or change my password') }}</button>
    <form v-else class="stack one" @submit.prevent="form.name ? add() : change()">
      <label><span>{{ tr('Nome da pessoa. Deixe vazio para trocar a sua senha', 'Name of the person. Leave it empty to change your own password') }}</span><input v-model="form.name" autocomplete="off" maxlength="40" /></label>
      <label><span>{{ tr('Senha, com 8 letras ou mais', 'Password, 8 letters or more') }}</span><input v-model="form.password" type="password" autocomplete="new-password" required minlength="8" /></label>
      <button class="main" :disabled="busy">{{ form.name ? tr(`Adicionar ${form.name}`, `Add ${form.name}`) : tr('Trocar a minha senha', 'Change my password') }}</button>
    </form>
    <hr />
    <button v-if="sure !== 'out'" @click="sure = 'out'">{{ tr('Sair', 'Sign out') }}</button>
    <div v-else class="stack one"><button :disabled="busy" @click="run(() => logout(false))">{{ tr('Sair e deixar as casas neste aparelho', 'Sign out and keep the homes on this device') }}</button><button class="danger" :disabled="busy" @click="run(() => logout(true))">{{ tr('Sair e apagar deste aparelho as casas compartilhadas', 'Sign out and delete the shared homes from this device') }}</button></div>
  </template>
</template>
<style scoped>
.one { gap: 8px; padding: 10px 0; border-top: 1px solid var(--line2); } .versions { max-height: 190px; overflow: auto; display: flex; flex-direction: column; gap: 4px; } .versions button { text-align: left; font-size: 14px; flex: none; }
</style>
