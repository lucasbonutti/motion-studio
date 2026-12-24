// Stands in for the local server, so the real editor can run on a static page. Everything lives
// in this tab. Reloading starts over. On a Mac, server/ does this with the files of the video.
;(() => {
  const now = () => new Date().toISOString()
  const files = new URL('cenas/', document.currentScript.src).href
  const stills = new URL('quadros/', document.currentScript.src).href
  const uuid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
  const channelId = uuid(1)
  const workspace = (id) => 'Canais/alem-do-obvio/videos/' + id
  const skill = 'Canais/alem-do-obvio/identidade/SKILL.md'

  // Four videos of the same channel. The mark is the ellipse the director drew at 00:03:12.
  const projects = [
    {
      id: 'mar',
      title: 'Onde a luz acaba',
      note: 'Faça a água-viva brilhar mais.',
      english: 'Make the jellyfish glow more.',
      mark: [
        [0.2, 0.242],
        [0.848, 0.487],
      ],
      script:
        'A duzentos metros, a luz do dia começa a ir embora. A mil, não chega mais nada do Sol.\n\nDaqui para baixo, quem quiser luz precisa fazer a própria.',
    },
    {
      id: 'juros',
      title: 'Juros compostos',
      note: 'Destaque só a última barra.',
      english: 'Highlight only the last bar.',
      mark: [
        [0.815, 0.307],
        [0.978, 0.745],
      ],
      script:
        'Guarde cem reais por mês, a um por cento ao mês. Em trinta anos, saíram do seu bolso trinta e seis mil.\n\nNa conta, há quase trezentos e cinquenta mil.',
    },
    {
      id: 'fio',
      title: 'O fio de Ariadne',
      note: 'Engrosse o fio.',
      english: 'Make the thread thicker.',
      mark: [
        [0.361, 0.724],
        [0.639, 0.849],
      ],
      script:
        'Entrar no labirinto era fácil. O difícil era voltar.\n\nAriadne não deu a Teseu uma arma. Deu um novelo de linha.',
    },
    {
      id: 'saturno',
      title: 'Saturno',
      note: 'Clareie um pouco a borda desse anel.',
      english: 'Bring out the light on this ring.',
      mark: [
        [0.55, 0.68],
        [0.85, 0.78],
      ],
      script:
        'Saturno parece calmo visto daqui.\n\nDe perto, os anéis são bilhões de pedaços de gelo, do tamanho de um grão ao de uma casa. Entre os dois maiores existe um vão de quase cinco mil quilômetros, a Divisão de Cassini.\n\nE, quando o planeta fica entre nós e o Sol, a sombra dele corta tudo isso ao meio.',
    },
  ]
  const thumbs = (list, cut) =>
    list.map((name) => (cut === 'antes' ? '../../' : '../') + 'quadros/' + name)
  const single = (p, cut) => {
    const frames = thumbs(
      [0, 1, 2, 3, 4, 5].map((i) => `${p.id}-t${i}.jpg`),
      cut,
    )
    return [{ title: p.title, start: 0, src: p.id + '.js', frames, poster: frames[2] }]
  }
  const three = (cut) =>
    [
      ['O gigante dos anéis', 'abertura.js'],
      ['Anatomia dos anéis', 'aneis.html'],
      ['Na sombra de Saturno', 'eclipse.js'],
    ].map(([title, src], n) => {
      const frames = [0, 1, 2, 3, 4, 5].map(
        (i) => (cut === 'antes' ? '../' : '') + `stills/${n}-${i}.jpg`,
      )
      return { title, start: n * 8, src, frames, poster: frames[0] }
    })
  const manifest = (p, cut) => {
    const scenes = p.id === 'saturno' ? three(cut) : single(p, cut)
    return {
      fps: 30,
      narration: null,
      audioRevision: null,
      tracks: [],
      scenes,
      files: scenes.map(({ src }) => ({ path: src, size: 4096 })),
      revision: cut,
      assetBase: files + (cut === 'antes' ? 'antes/' : ''),
    }
  }
  projects.forEach((p, i) => {
    const first = manifest(p, 'antes').scenes[0]
    const count = p.id === 'saturno' ? 6 : 4
    p.cut = 'antes'
    p.versions = []
    p.video = {
      id: uuid(10 + i),
      path: 'alem-do-obvio/videos/' + p.id,
      title: p.title,
      description: '',
      format: '9:16',
      duration: p.id === 'saturno' ? 24 : 8,
      status: 'Rascunho',
      archived: false,
      createdAt: now(),
      updatedAt: now(),
    }
    p.notes = [
      {
        id: 'demo',
        frame: 102,
        endFrame: null,
        fps: 30,
        scene: first.title,
        src: first.src,
        revision: 'antes',
        text: p.note,
        status: 'pending',
        updatedAt: now(),
        mark: { kind: 'circle', points: p.mark, label: 'Área circulada' },
        image: `${stills}${p.id}-nota.jpg`,
      },
    ]
    p.board = {
      folder: workspace(p.id) + '/storyboard',
      workspace: workspace(p.id),
      previewGuide: 'docs/previa.md',
      skillPath: skill,
      hasIdentity: true,
      script: p.script,
      scriptVersion: '1',
      images: Array.from({ length: count }, (_, n) => ({
        name: `0${n + 1}.jpg`,
        src: `${stills}${p.id}-${n + 1}.jpg`,
      })),
      revision: '1',
      changed: false,
      approvedAt: null,
    }
  })
  const channel = {
    id: channelId,
    path: 'alem-do-obvio',
    name: 'Além do Óbvio',
    description: '',
    language: 'Português',
    color: '#719fff',
    archived: false,
    createdAt: now(),
    updatedAt: now(),
    videos: projects.map((p) => p.video),
  }
  const address = (p) => '#/editor/' + channelId + '/' + p.video.id
  if (!location.hash) history.replaceState(null, '', address(projects[0]))
  const identity = {
    starterPath: 'skills/novo-canal/SKILL.md',
    skillPath: skill,
    identity: 'Espaço escuro, luz quente e um único assunto por quadro.',
    version: '1',
  }
  const collection = (p) => ({ notes: p.notes, path: p.board.workspace + '/revisao/notas.json' })
  const local = 'Isto funciona no estúdio instalado no seu Mac.'
  const tell = (demo, film) => parent !== window && parent.postMessage({ demo, film }, location.origin)

  function snapshot(p, name) {
    const version = {
      id: crypto.randomUUID(),
      name,
      seconds: p.video.duration,
      fps: 30,
      createdAt: now(),
      format: '9:16',
      revision: p.cut,
    }
    p.versions = [version, ...p.versions]
    return version
  }
  // The only simulated part: the note that ships with each video has its change ready.
  function answer(p) {
    const note = p.notes.find((n) => n.id === 'demo')
    if (p.cut !== 'antes' || note?.status !== 'pending') return
    p.cut = 'agora'
    p.notes = p.notes.map((n) => (n === note ? { ...n, status: 'revised', updatedAt: now() } : n))
    tell('revised', p.id)
    refresh()
  }
  // The app looks for changes on a timer and whenever its window gets the focus.
  const refresh = () => dispatchEvent(new Event('focus'))
  // Every route names a video by its id. The handler gets that project first.
  const routes = [
    ['GET', /^status$/, () => ({ app: 'motion-studio-demo', channelsPath: 'Canais' })],
    ['GET', /^channels$/, () => [channel]],
    ['GET', /^library$/, () => ({ references: [], techniques: [] })],
    [
      'PATCH',
      /^channels\/.+\/videos\/.+$/,
      (p, body) => {
        for (const key of ['status', 'title'])
          if (typeof body[key] === 'string') p.video[key] = body[key]
        return p.video
      },
    ],
    [
      'GET',
      /\/versions\/([^/]+)\/manifest$/,
      (p, _, id) => manifest(p, p.versions.find((v) => v.id === id).revision),
    ],
    ['GET', /^preview\/.+\/manifest$/, (p) => manifest(p, p.cut)],
    ['GET', /^versions\/[^/]+\/[^/]+$/, (p) => ({ versions: p.versions, job: null })],
    [
      'POST',
      /^versions\/[^/]+\/[^/]+$/,
      (p, body) => {
        const version = snapshot(p, body.name || 'Versão ' + (p.versions.length + 1))
        if (body.name === 'Antes das correções') setTimeout(answer, 2600, p)
        return version
      },
    ],
    ['GET', /^review\//, collection],
    ['POST', /^review\/.+\/marked$/, () => ({ name: 'nota-marcada.jpg' })],
    [
      'POST',
      /^review\//,
      (p, body) => {
        const note = { ...body, id: crypto.randomUUID(), status: 'pending', updatedAt: now() }
        p.notes = [...p.notes, note]
        tell('noted')
        return collection(p)
      },
    ],
    [
      'PATCH',
      /^review\/[^/]+\/[^/]+\/([^/]+)$/,
      (p, body, id) => {
        p.notes = p.notes.map((n) => (n.id === id ? { ...n, ...body, updatedAt: now() } : n))
        return collection(p)
      },
    ],
    ['GET', /^production\/[^/]+$/, () => identity],
    ['GET', /^production\//, (p) => p.board],
    [
      'POST',
      /^production\/[^/]+\/[^/]+$/,
      (p, body) => {
        if (body.action === 'approve') p.board = { ...p.board, approvedAt: now() }
        if (body.action === 'reopen') p.board = { ...p.board, approvedAt: null }
        if (body.action === 'script')
          p.board = {
            ...p.board,
            script: body.text,
            scriptVersion: String(Number(p.board.scriptVersion) + 1),
          }
        return p.board
      },
    ],
    ['GET', /^speech\//, () => ({ phrases: [], audioRevision: null, job: null })],
    ['POST', /^pointer\//, () => ({})],
  ]
  const network = window.fetch.bind(window)
  window.fetch = async (input, options = {}) => {
    const path = typeof input === 'string' && /^\/api\/([^?]+)/.exec(input)?.[1]
    if (!path) return network(input, options)
    const method = options.method ?? 'GET'
    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
    for (const [verb, pattern, handle] of routes) {
      const match = verb === method && pattern.exec(path)
      if (!match) continue
      const body = typeof options.body === 'string' ? JSON.parse(options.body) : {}
      const project = projects.find((p) => path.includes(p.video.id))
      return json(handle(project, body, match[1]))
    }
    return json({ error: local }, 400)
  }
  // Notes and layout of a real studio on this address must not leak into the demo, nor the reverse.
  try {
    localStorage.removeItem('studio.sent')
    localStorage.removeItem('studio.editor.layout')
  } catch {
    /* private window */
  }

  // Inside the site, bringing a note into view must not scroll the page around the editor.
  if (parent !== window) {
    const focus = HTMLElement.prototype.focus
    HTMLElement.prototype.focus = function (options) {
      focus.call(this, { ...options, preventScroll: true })
    }
    Element.prototype.scrollIntoView = function () {
      let box = this.parentElement
      while (box && box.scrollHeight <= box.clientHeight) box = box.parentElement
      if (!box) return
      const a = this.getBoundingClientRect()
      const b = box.getBoundingClientRect()
      if (a.top < b.top) box.scrollTop += a.top - b.top
      else if (a.bottom > b.bottom) box.scrollTop += a.bottom - b.bottom
    }
  }

  // The three steps on the page drive the same controls a person would use.
  const find = (test) => {
    const all = [...document.querySelectorAll('button, [role=tab]')]
    return all.find((el) => test(el.getAttribute('aria-label') || el.textContent.trim()))
  }
  async function until(get, tries = 60) {
    for (let i = 0; i < tries; i++) {
      const value = get()
      if (value) return value
      await new Promise((resolve) => setTimeout(resolve, 80))
    }
  }
  const press = async (name) => (await until(() => find((label) => label === name)))?.click()
  // The player drops a jump that arrives before the scene is on, so ask until it answers.
  async function toNote() {
    await press('Notas')
    await until(() => document.querySelector('.preview-scale iframe.active'))
    for (let i = 0; i < 12; i++) {
      const card = await until(() => document.querySelector('.note-card .note-read'))
      card?.click()
      await new Promise((done) => setTimeout(done, 350))
      if (clock() === '00:03:12') return
    }
  }
  const clock = () => document.querySelector('.transport-time button')?.textContent ?? ''
  const running = () => find((label) => label === 'Pausar')
  const playing = (on) =>
    !!running() !== on && find((label) => label === 'Reproduzir' || label === 'Pausar')?.click()
  // Whoever touches the editor takes over, and the film stops running by itself.
  let turn = 0
  for (const name of ['pointerdown', 'keydown'])
    addEventListener(name, (e) => e.isTrusted && turn++, true)
  async function watch(p) {
    const mine = ++turn
    void press('Notas')
    await until(() => document.querySelector('.preview-scale iframe.active'))
    if (mine !== turn) return
    if (p.cut === 'antes') {
      playing(true)
      while (mine === turn && clock() < '00:03:12') await new Promise(requestAnimationFrame)
      if (mine !== turn) return
      playing(false)
      await toNote()
    }
    tell('note', p.id)
  }
  // The agent answers, the new scene takes the place of the old one, and the film goes on.
  async function apply(p) {
    const mine = ++turn
    playing(false)
    await toNote()
    const stage = document.querySelector('.preview-scale iframe.active')
    if (p.cut === 'antes') {
      snapshot(p, 'Antes das correções')
      answer(p)
      await until(() => {
        const now = document.querySelector('.preview-scale iframe.active')
        return now && now !== stage
      })
    }
    await new Promise((done) => setTimeout(done, 1500))
    tell('changed')
    await new Promise((done) => setTimeout(done, 900))
    if (mine === turn) playing(true)
  }
  async function show(step, id, english) {
    const p = projects.find((p) => p.id === id) ?? projects[0]
    for (const p of projects)
      p.notes = p.notes.map((n) => (n.id === 'demo' ? { ...n, text: english ? p.english : p.note } : n))
    refresh()
    if (!step) return
    if (step !== 'apply') turn++
    if (location.hash !== address(p)) {
      location.hash = address(p)
      await until(() => document.querySelector('.review-name')?.textContent.includes(p.video.title))
      // A new video opens on its preview, and a tab pressed before that would be lost.
      await new Promise((done) => setTimeout(done, 400))
    }
    if (step === 'apply') return apply(p)
    if (step === 'storyboard') return press('Storyboard')
    await press('Prévia')
    if (step === 'play') return watch(p)
    if (step === 'compare') {
      if (p.cut === 'antes') {
        snapshot(p, 'Antes das correções')
        answer(p)
      }
      await toNote()
      await press('Versões')
      const button = await until(() => find((label) => label === 'Comparar' || label === 'Encerrar'))
      if (button?.textContent.trim() === 'Comparar') button.click()
      return
    }
    find((label) => label === 'Encerrar comparação')?.click()
    await toNote()
  }
  addEventListener('message', (e) => {
    if (e.source === parent && e.origin === location.origin && e.data && 'show' in e.data)
      void show(e.data.show, e.data.film, e.data.english)
  })
  const boot = setInterval(() => {
    if (!document.querySelector('.preview-scale iframe.active')) return
    clearInterval(boot)
    tell('ready')
  }, 120)
})()
