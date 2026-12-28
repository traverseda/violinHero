// HTTPS dev server on the LAN. Browsers only give a page the microphone on
// https:// or localhost, so a phone or tablet on the same network needs TLS.
// The certificate is self-signed and cached; accept it once per device.
import { createServer } from 'vite'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const domain = process.env.DEV_DOMAIN ?? 'azrael.lan'
const port = Number(process.env.PORT ?? 8444)
const dir = join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'violinhero')
mkdirSync(dir, { recursive: true, mode: 0o700 })
const key = join(dir, 'lan-key.pem'), cert = join(dir, 'lan-cert.pem')

function valid() {
  try {
    execFileSync('openssl', ['x509', '-in', cert, '-checkend', '3600', '-noout'])
    return true
  } catch { return false }
}
if (!existsSync(key) || !existsSync(cert) || !valid()) {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
    '-nodes', '-days', '365', '-subj', '/CN=' + domain,
    '-addext', `subjectAltName=DNS:${domain},DNS:${domain.replace(/\.lan$/, '.local')},DNS:localhost,IP:127.0.0.1`,
    '-keyout', key, '-out', cert])
}

const server = await createServer({
  server: { host: '0.0.0.0', port, strictPort: true, https: { key, cert }, allowedHosts: [domain, domain.replace(/\.lan$/, '.local')] },
})
await server.listen()
server.printUrls()
console.log(`  LAN:     https://${domain}:${port}/`)
