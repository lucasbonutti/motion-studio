// Publishes the real editor inside the site. The interface is the one in src/. Only the local
// server is replaced, by docs/editor/demo.js, which keeps a small project in memory.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { build } from 'vite'

const root = resolve(import.meta.dirname, '..')
const out = join(root, 'docs', 'editor')
const swap = (text, from, to) => {
  if (!text.includes(from)) throw Error('O código do editor mudou. Revise este ajuste: ' + from)
  return text.replaceAll(from, to)
}
const edits = {
  'src/main.tsx': [
    ["import '@fontsource-variable/inter'\n", ''],
    ['src="/motion.svg"', 'src="../assets/motion.svg"'],
  ],
  // GitHub Pages serves files only, so the isolated stage is a plain page beside the editor.
  'src/editor/Preview.tsx': [["view.src = '/stage'", "view.src = 'stage.html'"]],
  // The demo already ships with its thumbnails.
  'src/editor/Editor.tsx': [['const idle = t.ready', 'const idle = false && t.ready']],
}
await rm(join(out, 'assets'), { recursive: true, force: true })
await build({
  root,
  configFile: false,
  publicDir: false,
  base: './',
  logLevel: 'warn',
  plugins: [
    {
      name: 'site',
      enforce: 'pre',
      transform(code, id) {
        const file = Object.keys(edits).find((name) => id === join(root, name))
        return file && edits[file].reduce((text, [from, to]) => swap(text, from, to), code)
      },
      transformIndexHtml: {
        order: 'pre',
        handler: (html) =>
          swap(
            swap(html, 'href="/motion.svg"', 'href="../assets/motion.svg"'),
            '</head>',
            `  <style>
      @font-face {
        font-family: 'Inter Variable';
        src: url(../assets/inter.woff2) format('woff2');
        font-weight: 100 900;
      }
    </style>
    <script src="./demo.js"></script>
  </head>`,
          ),
      },
    },
  ],
  build: {
    outDir: out,
    emptyOutDir: false,
    rollupOptions: {
      output: { entryFileNames: 'assets/app.js', assetFileNames: 'assets/app[extname]' },
    },
  },
})

const stage = swap(
  await readFile(join(root, 'server', 'stage.js'), 'utf8'),
  "!url.pathname.startsWith('/api/preview/')",
  "!url.pathname.includes('/editor/cenas/')",
)
await writeFile(
  join(out, 'stage.html'),
  '<!doctype html><html><head><meta charset="utf-8"></head><body><script>\n' +
    stage +
    '</script></body></html>\n',
)
const scenes = join(out, 'cenas')
await rm(scenes, { recursive: true, force: true })
await cp(join(root, 'demo'), scenes, { recursive: true })
await rm(join(scenes, 'manifest.json'))
// The first cut of the opening scene, before the director's note about the outer ring.
await mkdir(join(scenes, 'antes'))
await cp(join(root, 'demo', 'abertura.js'), join(scenes, 'antes', 'abertura.js'))
await cp(join(root, 'demo', 'aneis.html'), join(scenes, 'antes', 'aneis.html'))
await writeFile(
  join(scenes, 'antes', 'eclipse.js'),
  swap(await readFile(join(root, 'demo', 'eclipse.js'), 'utf8'), './planeta.js', '../planeta.js'),
)
await writeFile(
  join(scenes, 'antes', 'planeta.js'),
  swap(
    await readFile(join(root, 'demo', 'planeta.js'), 'utf8'),
    'grain(ringRadius * 96) * 0.18) * shadow',
    'grain(ringRadius * 96) * 0.18) * shadow * (ringRadius > 1.98 ? 0.34 : 1)',
  ),
)
// The other films are drawn by docs/assets/films.js. `antes` is each of them before its note, and
// the new cut starts there too, so the change is seen happening.
const film = (id, up, body) =>
  `import { paint, ready } from '${up}assets/films.js'\nawait ready()\n${body.replaceAll('ID', id)}`
const before = `export default function render({ ctx, time }) {
  paint('ID', ctx, time, 0)
}
`
const after = `let start, last
function draw() {
  const u = Math.min(1, (performance.now() - start) / 1400)
  paint('ID', last.ctx, last.time, u * u * (3 - 2 * u))
  return u < 1
}
function change() {
  if (draw()) requestAnimationFrame(change)
}
export default function render({ ctx, time }) {
  last = { ctx, time }
  if (start) return void draw()
  start = performance.now()
  change()
}
`
for (const id of ['mar', 'juros', 'fio']) {
  await writeFile(join(scenes, id + '.js'), film(id, '../../', after))
  await writeFile(join(scenes, 'antes', id + '.js'), film(id, '../../../', before))
}
console.log('Editor da demonstração publicado em docs/editor.')
