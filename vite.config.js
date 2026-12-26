import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath } from 'node:url';

const { CODESPACE_NAME, GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN } = process.env;

function portOptions(port) {
    const allowedHosts = CODESPACE_NAME && GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
        ? [`${CODESPACE_NAME}-${port}.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`]
        : [];

    return { host: '0.0.0.0', port, strictPort: true, allowedHosts };
}

export default defineConfig({
    appType: 'mpa',
    base: './',
    plugins: [
        viteSingleFile({ useRecommendedBuildConfig: false }),
    ],
    build: {
        modulePreload: false,
        rolldownOptions: {
            input: [
                './index.html',
                './games/tetris/index.html',
                './games/typing/index.html',
                './games/apex/index.html',
            ].map(path => fileURLToPath(new URL(path, import.meta.url))),
        },
    },
    server: portOptions(5173),
    preview: portOptions(4173),
});
