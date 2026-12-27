import { createApp } from 'vue'
import App from './ui/App.vue'
import './ui/style.css'
import { start } from './ui/app'
import { startOffline } from './ui/offline'

void start().then(() => createApp(App).mount('#app'))
void startOffline()
