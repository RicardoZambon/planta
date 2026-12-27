import { createApp } from 'vue'
import App from './ui/App.vue'
import './ui/style.css'
import { start } from './ui/app'

void start().then(() => createApp(App).mount('#app'))
