import { createApp } from 'vue'
import App from './ui/App.vue'
import './ui/style.css'
import { start } from './ui/app'
import { startOffline } from './ui/offline'
import { startShared } from './ui/shared'

void start().then(() => startShared()).then(() => createApp(App).mount('#app'))
void startOffline()
