import { rolldown } from 'rolldown';
import type { Plugin } from 'vite';

const QUERY = '?worker-source';

/**
 * Vite plugin for worker threads: `import source from './some-worker?worker-source'` gives the module bundled with
 * everything it imports as one CommonJS script, for `new Worker(source, { eval: true })`. A worker started from a file
 * of its own would fail in production, because the server's build does not put that file into .output.
 */
export function workerSource(): Plugin {
    return {
        name: 'worker-source',
        enforce: 'pre',
        async resolveId(id, importer) {
            if (!id.endsWith(QUERY)) {
                return;
            }
            const resolved = await this.resolve(id.slice(0, -QUERY.length), importer);
            return resolved && `${resolved.id}${QUERY}`;
        },
        async load(id) {
            if (!id.endsWith(QUERY)) {
                return;
            }
            const input = id.slice(0, -QUERY.length);
            this.addWatchFile(input);
            const bundle = await rolldown({ input, platform: 'node' });
            try {
                const { output } = await bundle.generate({ format: 'cjs', codeSplitting: false });
                return { code: `export default ${JSON.stringify(output[0].code)};`, moduleType: 'js' };
            } finally {
                await bundle.close();
            }
        }
    };
}
