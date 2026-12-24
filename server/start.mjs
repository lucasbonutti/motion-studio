import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { extname, join } from 'node:path'
import { createProjects, readVideo } from './projects.mjs'
import { createReferences } from './references.mjs'
import { createCompatibility } from './compat.mjs'
import { createPreview } from './preview.mjs'
import { createVoice } from './voice.mjs'
import { createReview } from './review.mjs'
import { createProduction } from './production.mjs'
import { createVersions } from './versions.mjs'
import { createPointer } from './pointer.mjs'
import { createSpeech } from './speech.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}
const fail = (statusCode, message) => {
  throw Object.assign(new Error(message), { statusCode })
}

export function studio({
  channelsPath = join(root, 'channels'),
  refsPath = join(root, 'references'),
  cachePath = join(root, '.studio', 'preview'),
  demoPath = join(root, 'demo'),
} = {}) {
  const projects = createProjects(channelsPath)
  const library = createReferences(refsPath)
  const compatibility = createCompatibility(cachePath, (id) => library.videoPath(id))
  const routes = [
    createPreview({ channelsPath, demoPath }),
    createVoice(channelsPath),
    createReview(channelsPath, async (req, channel, video, note, folder) => {
      const { reviewStill } = await import('./render.mjs')
      const { format, duration } = await readVideo(folder, video)
      return reviewStill(
        'http://127.0.0.1:' + req.socket.localPort,
        channel + '/' + video,
        note,
        format,
        duration,
      )
    }),
    createProduction(channelsPath),
    createVersions(channelsPath),
    createPointer(channelsPath),
    createSpeech(channelsPath),
    projects,
    library,
    compatibility,
  ]
  return createServer(async (req, res) => {
    try {
      const port = req.socket.localPort
      const host = req.headers.host
      if (!['127.0.0.1:' + port, 'localhost:' + port].includes(host)) fail(403, 'Host inválido.')
      const origin = 'http://' + host
      const url = new URL(req.url, origin)
      // The isolated preview has an opaque origin. Only its signed local asset path accepts this.
      const assetRequest =
        ['GET', 'HEAD'].includes(req.method) &&
        /^\/api\/preview\/(?:demo|[\da-f-]+\/[\da-f-]+(?:\/versions\/[\da-f-]+)?)\/files\/~[\da-f]{32}\//.test(
          url.pathname,
        ) &&
        (!req.headers.origin || req.headers.origin === 'null')
      if (
        url.origin !== origin ||
        (!assetRequest &&
          ((req.headers.origin && req.headers.origin !== origin) ||
            (['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']) &&
              (req.headers['sec-fetch-mode'] !== 'navigate' || url.pathname.startsWith('/api/')))))
      )
        fail(403, 'Esta operação é local.')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
      res.setHeader('X-Frame-Options', 'SAMEORIGIN')
      if (!['GET', 'HEAD'].includes(req.method)) {
        if (!['POST', 'PATCH'].includes(req.method)) fail(405, 'Método não permitido.')
        if (
          req.headers.origin !== origin ||
          req.headers['content-type']?.split(';')[0] !==
            (url.pathname.startsWith('/api/voice/') ? 'application/octet-stream' : 'application/json')
        )
          fail(403, 'A alteração precisa ser feita pelo Motion Studio.')
      }
      if (url.pathname === '/stage' && req.method === 'GET') {
        const runtime = await readFile(join(root, 'server', 'stage.js'), 'utf8')
        const local = origin + '/api/preview/'
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy':
            "sandbox allow-scripts; default-src 'none'; " +
            "script-src 'unsafe-inline' 'wasm-unsafe-eval' blob: " +
            local +
            '; ' +
            'img-src data: blob: ' +
            local +
            '; font-src data: ' +
            local +
            "; style-src 'unsafe-inline' " +
            local +
            '; media-src blob: ' +
            local +
            '; connect-src ' +
            local +
            '; worker-src blob: ' +
            local +
            '; base-uri ' +
            origin +
            "; frame-ancestors 'self'; form-action 'none'",
        })
        return res.end(
          '<!doctype html><html><head><meta charset="utf-8"></head><body><script>' +
            runtime +
            '</script></body></html>',
        )
      }
      if (url.pathname === '/api/status') {
        if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'Método não permitido.')
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        return res.end(JSON.stringify({ app: 'motion-studio-local', channelsPath }))
      }
      for (const handler of routes) if (await handler(req, res, url)) return
      // Serve only the built client. No access to project files or server sources.
      if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'Método não permitido.')
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
      const type = types[extname(file)]
      if (!type || !/^(?:assets\/)?[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(file))
        fail(404, 'Página não encontrada.')
      const data = await readFile(join(root, 'dist', file))
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': data.length,
        'Cache-Control': 'no-cache',
        'Content-Security-Policy':
          "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
      })
      res.end(data)
    } catch (e) {
      if (res.headersSent) return res.destroy()
      const status = e.statusCode || (e.code === 'ENOENT' ? 404 : 500)
      if (status >= 500) console.error(e)
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(
        JSON.stringify({
          error: e.statusCode
            ? e.message
            : status === 404
              ? 'Arquivo não encontrado.'
              : 'Não foi possível concluir a operação local.',
        }),
      )
    }
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4317)
  if (process.argv.includes('--dev')) {
    const { build } = await import('vite')
    const watcher = await build({
      build: { watch: { exclude: ['**/references/**', '**/channels/**', '**/.studio/**'] } },
    })
    await new Promise((ok, err) =>
      watcher.on('event', (e) => (e.code === 'END' ? ok() : e.code === 'ERROR' && err(e.error))),
    )
  }
  // A second copy of the app, such as a branch under trial, can use the same channels and library.
  const data = process.env.STUDIO_DATA || root
  const app = studio({
    channelsPath: join(data, 'channels'),
    refsPath: join(data, 'references'),
    cachePath: join(data, '.studio', 'preview'),
  })
  app.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? 'A porta ' + port + ' já está em uso.' : e)
    process.exit(1)
  })
  app.listen(port, '127.0.0.1', () => console.log('Motion Studio  ·  http://127.0.0.1:' + port))
}
