/**
 * Registers the generated worker and reports when a new version is waiting. Done by hand because
 * the plugin's helper needs `workbox-window` as a dependency for little more than this.
 */
export async function registerServiceWorker(onUpdate: (apply: () => void) => void) {
    // Absent on plain http over the LAN and in Capacitor, where the shell is local anyway.
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    let registration: ServiceWorkerRegistration;
    try {
        registration = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    } catch (error) {
        console.info('No service worker', error);
        return;
    }

    const offer = (worker: ServiceWorker) =>
        onUpdate(() => {
            navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {
                once: true,
            });
            worker.postMessage({ type: 'SKIP_WAITING' });
        });

    if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);
    registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => {
            // Without a controller this is the first install, not an update.
            if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker);
        });
    });
    // An installed app may stay open for days.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void registration.update().catch(() => {});
    });
}
