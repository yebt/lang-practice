import './app.css';
import { mount } from 'svelte';
import App from './App.svelte';
import { registerServiceWorker } from './lib/service-worker';
import { connection } from './lib/state/connection.svelte';
import { knowledge } from './lib/state/knowledge.svelte';
import { orders } from './lib/state/orders.svelte';
import { router } from './lib/state/router.svelte';
import { appUpdate } from './lib/state/update.svelte';

router.start();
knowledge.start(connection.afterWrite);
connection.start();
orders.start();
mount(App, { target: document.getElementById('app')! });

void registerServiceWorker((apply) => appUpdate.offer(apply));
