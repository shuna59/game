import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const { CODESPACE_NAME, GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN } = process.env;

function portOptions(port) {
    const allowedHosts = CODESPACE_NAME && GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
        ? [`${CODESPACE_NAME}-${port}.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`]
        : [];

    return { host: '0.0.0.0', port, strictPort: true, allowedHosts };
}

export default defineConfig({
    plugins: [
        viteSingleFile({ useRecommendedBuildConfig: false }),
    ],
    build: {
        modulePreload: false,
        rolldownOptions: {
            output: { codeSplitting: false },
        },
    },
    server: portOptions(5173),
    preview: portOptions(4173),
});
