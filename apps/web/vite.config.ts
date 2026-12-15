import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
    // Relative, so the same build works from any path and inside a Capacitor WebView.
    base: './',
    server: {
        port: 5173,
        proxy: { '/api': 'http://127.0.0.1:3000' },
    },
    plugins: [
        svelte(),
        VitePWA({
            registerType: 'prompt',
            injectRegister: false,
            // Behind a proxy with basic auth, browsers fetch the manifest without the password.
            useCredentials: true,
            workbox: {
                // Only the app shell. Data lives in IndexedDB, so /api is never cached.
                globPatterns: ['**/*.{js,css,html,svg,png}'],
                navigateFallbackDenylist: [/\/api\//],
            },
            manifest: {
                name: 'Cuaderno de inglés',
                short_name: 'Cuaderno',
                description: 'Vocabulario y lecciones de inglés, también sin conexión',
                lang: 'es',
                start_url: './',
                scope: './',
                display: 'standalone',
                background_color: '#f4f7f8',
                theme_color: '#f4f7f8',
                icons: [
                    { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
                    { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
                    {
                        src: 'icon-maskable-512.png',
                        sizes: '512x512',
                        type: 'image/png',
                        purpose: 'maskable',
                    },
                ],
            },
        }),
    ],
});
