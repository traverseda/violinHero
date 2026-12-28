import { defineConfig, type Plugin } from 'vite'
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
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

// GitHub Pages serves the site under /<repo>/, so CI sets VITE_BASE_PATH.
export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [recordings()],
  // three.js is most of the bundle; one ~600 kB file is fine for a single-page game.
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 800,
    // The printable note guide is its own page.
    rollupOptions: { input: { main: 'index.html', guide: 'guide.html' } },
  },
})
