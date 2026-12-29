import { defineConfig, type Plugin } from 'vite'
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { execFile } from 'node:child_process'

/**
 * Dev server only: Capture and run recordings are POSTed here and written to
 * recordings/ (git-ignored), where they can be analysed. WAVs are turned into
 * FLAC (lossless, about half the size) when the flac tool is installed. The
 * deployed site has no server, so there the browser downloads the files.
 */
function recordings(): Plugin {
  return {
    name: 'recordings',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__recordings/', (req, res) => {
        const name = decodeURIComponent((req.url ?? '').replace(/^\//, ''))
        if (req.method !== 'POST' || !/^(capture|run)-[\w-]+\.(wav|json)$/.test(name)) return void res.writeHead(400).end('bad request')
        const chunks: Buffer[] = []
        req.on('data', c => chunks.push(c))
        req.on('end', () => {
          mkdirSync('recordings', { recursive: true })
          const path = 'recordings/' + name
          writeFileSync(path, Buffer.concat(chunks))
          res.writeHead(204).end()
          if (!name.endsWith('.wav')) return server.config.logger.info(`saved ${path}`)
          const flac = path.replace(/\.wav$/, '.flac')
          execFile('flac', ['--best', '--silent', '--force', '-o', flac, path], err => {
            if (err) return server.config.logger.warn(`saved ${path} (flac failed or not installed: ${err.message})`)
            unlinkSync(path)
            server.config.logger.info(`saved ${flac}`)
          })
        })
      })
    },
  }
}

/**
 * The Basic Pitch model (two files: the graph and its weights, which it
 * finds by relative path) is served at basic-pitch/ in dev and copied there
 * in the build, for the import page.
 */
function basicPitchModel(): Plugin {
  const dir = 'node_modules/@spotify/basic-pitch/model/'
  const files = ['model.json', 'group1-shard1of1.bin']
  return {
    name: 'basic-pitch-model',
    configureServer(server) {
      server.middlewares.use('/basic-pitch/', (req, res, next) => {
        const f = (req.url ?? '').replace(/^\//, '').split('?')[0]
        if (!files.includes(f)) return next()
        res.setHeader('Content-Type', f.endsWith('.json') ? 'application/json' : 'application/octet-stream')
        res.end(readFileSync(dir + f))
      })
    },
    generateBundle() {
      for (const f of files) this.emitFile({ type: 'asset', fileName: 'basic-pitch/' + f, source: readFileSync(dir + f) })
    },
  }
}

// GitHub Pages serves the site under /<repo>/, so CI sets VITE_BASE_PATH.
export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [recordings(), basicPitchModel()],
  // three.js is most of the game's bundle (~600 kB). TensorFlow.js and Basic Pitch (~1 MB) load only on the import page.
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1100,
    // The printable note guide and the importer are their own pages.
    rollupOptions: { input: { main: 'index.html', guide: 'guide.html', import: 'import.html' } },
  },
})
