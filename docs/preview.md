# Prévia para agentes

**Prender o agente demais reduz a qualidade criativa.** A direção artística vem do diretor e da identidade do canal. Escolha livremente técnicas e ferramentas. Consulte o acervo somente quando o diretor indicar uma referência. O editor usa a saída local do trabalho.

## Começar com um arquivo

Dentro da pasta do vídeo, salve a prévia em `preview/`. Se o vídeo for antigo, crie a pasta. O editor aberto observa as alterações e tenta manter o instante, a pausa e o intervalo. Uma prévia individual dispensa manifesto.

| Saída | Como o editor a apresenta |
| --- | --- |
| `index.html` | HTML e SVG em um navegador isolado. O editor sincroniza animações CSS e Web Animations comuns quando não há uma função de controle personalizada. |
| `scene.js` ou `scene.mjs` | Módulo ES com função de quadro. Há um canvas disponível para 2D ou WebGL. |
| `video.mp4`, `video.webm`, `video.mov` ou `video.m4v` | Clipe local. Use um codec compatível com o navegador. Para Blender e outras ferramentas externas basta atualizar a prévia do trecho afetado. |
| Imagem na raiz | Quadro estático, adequado para revisar uma proposta visual. |

Em caso de coexistência, a ordem de detecção segue a tabela. A narração `narration.wav`, `narration.mp3`, `narration.m4a` ou `narration.ogg` é opcional. Salve a gravação original ao lado de `script.txt`, na raiz do vídeo. A prévia reconhece a voz sem precisar copiá-la. Também aceita uma gravação que já esteja em `preview/`. Use uma única origem. A voz guia o tempo. Se não houver voz, o editor usa a duração detectada em um vídeo único sem lista explícita de cenas. Nos outros casos vale a duração cadastrada. Preserve a voz do diretor.

Para entregar uma mixagem pronta dentro de um MP4, salve apenas `video.mp4` com uma faixa de imagem e uma faixa AAC sincronizada de mesma duração. A voz separada, quando presente, tem prioridade. O campo `narration: null` desativa a narração e o áudio embutido. Para uma saída silenciosa, desative também as faixas separadas com `audio: null`. Em uma montagem com lista explícita de cenas, o áudio embutido nos clipes fica desligado.

## Solicitação de quadro

Um HTML de autoria livre pode expor `window.renderFrame` ou ouvir o evento `motion:frame` e ler `event.detail`. Quando existir `window.renderFrame`, o código do autor controla as animações e as mídias da página. Um módulo JS pode exportar uma função padrão ou `renderFrame`. Uma função assíncrona pode aguardar a preparação da cena.

```js
export default function render({ canvas, ctx, time, width, height }) {
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = '#ef6737'
  ctx.fillRect((width / 2) * (1 + Math.sin(time)) - 40, height / 2 - 40, 80, 80)
}
```

- `time` e `duration` em segundos locais da cena. `globalTime` em segundos a partir do início do vídeo.
- `frame` é o índice local, de zero em diante. `fps`, `width`, `height`, `playing` e `rate` completam o contexto.
- Nos módulos, `canvas` é o elemento de desenho e `ctx` abre o contexto 2D sob demanda. Para WebGL, use `canvas` sem acessar `ctx`.
- O editor pode pedir qualquer quadro em qualquer ordem. Para uma pausa reproduzível, vincule o estado ao tempo recebido, inclusive em bibliotecas com relógio próprio. Um laço autônomo de animação pode precisar de uma pequena adaptação ou de uma cópia renderizada para acompanhar a timeline.

## Seleção opcional

O diretor pode apontar, circular ou desenhar em qualquer prévia. Em HTML e SVG incorporado à página, o editor tenta identificar o elemento sob o ponteiro e o seletor. Um nome em `data-motion-label` ajuda a reconhecê-lo.

Se um desenho em Canvas ou WebGL já conhece os próprios objetos, o módulo pode exportar `hitTest`. No HTML, a mesma função pode ser atribuída a `window.motionHitTest`. Ela recebe o instante do quadro e as coordenadas em pixels da composição. A região de retorno usa a mesma escala, com origem no canto superior esquerdo.

```js
export function hitTest({ x, y, time }) {
  const sun = findSun(time)
  if (Math.hypot(x - sun.x, y - sun.y) > sun.radius) return null
  return {
    x: sun.x - sun.radius,
    y: sun.y - sun.radius,
    width: 2 * sun.radius,
    height: 2 * sun.radius,
    label: 'Sol',
    selector: 'findSun',
  }
}
```

Aqui, `findSun` representa uma função do próprio desenho. Sem essa integração, a marca pode indicar um ponto no quadro. Nenhum identificador ou função adicional é exigido para revisar o vídeo.

## Combinar cenas

Em `preview/manifest.json`, cada entrada começa em `start` segundos e termina quando entra a próxima ou quando termina o vídeo. A primeira começa em zero. Os cortes são alinhados ao quadro mais próximo. Exemplo de combinação de técnicas para uma produção com mais de 16 segundos.

```json
{
  "fps": 30,
  "scenes": [
    {"title": "Abertura", "start": 0, "src": "typography/index.html"},
    {"title": "Movimento", "start": 8, "src": "experiment.js"},
    {"title": "Ambiente", "start": 16, "src": "render/clip.mp4"}
  ]
}
```

O manifesto também aceita `narration` como caminho de áudio personalizado. Omita essa chave para detecção automática. Usar `null` desliga a narração. Uma cena pode trazer `poster` e `frames`, uma lista de miniaturas opcionais para a timeline. Sem capa, o editor tenta usar uma captura do primeiro quadro solicitado quando a superfície permite.

O exemplo [Saturno](../demo/manifest.json) fica fora dos canais. As miniaturas dele são arquivos independentes. Após mudar o exemplo, execute `node tests/posters.mjs` para atualizar as capas inclusas usando o Chrome.

## Música e efeitos

A narração continua sozinha em seu arquivo. Música e efeitos entram por cima, em faixas separadas que o diretor pode silenciar ou ouvir isoladas. Um arquivo `music.*` ou `soundtrack.*` na raiz de `preview/` já aparece como música. Para posicionar cada som, use `audio` no manifesto.

```json
{
  "audio": [
    {"kind": "music", "title": "Trilha", "src": "audio/music.mp3", "volume": 0.3, "fadeOut": 2},
    {"kind": "effect", "title": "Impacto", "src": "audio/impact.wav", "start": 3.2, "volume": 0.8}
  ]
}
```

`start`, `duration`, `fadeIn` e `fadeOut` são segundos. `volume` vai de 0 a 1. Só `src` é obrigatório, e sem `kind` o som é um efeito. A exportação mistura as faixas com os mesmos volumes da prévia.

## Tempo de cada palavra

Quando o diretor sincroniza as falas, `speech.json` aparece na pasta do vídeo, ao lado de `preview/`. Ele traz `phrases`, com `start`, `end`, `text` e a lista `words` com o início e o fim de cada palavra em segundos. A transcrição é automática e pode errar palavras. O roteiro continua sendo o texto certo.

## O que o diretor está vendo

Com o editor aberto e pausado, `review/current.json` registra o instante, a cena, o arquivo, o trecho marcado e o elemento selecionado. A imagem correspondente fica em `review/current.jpg`. Consulte os dois quando ele disser “isto” ou “aqui” no chat. Confira `updatedAt`, porque o arquivo permanece depois que o editor é fechado.

## Limites operacionais

A prévia roda localmente, sem CDN, em um iframe isolado. Inclua dependências relativas à cena dentro de `preview/` como arquivos prontos para o navegador. Projetos com compilação podem gerar uma saída local nessa pasta. Mantenha ferramentas, fontes de trabalho, credenciais, links simbólicos e arquivos privados fora dela. A pasta admite até 2.000 arquivos públicos. A atualização verifica alterações em disco aproximadamente a cada segundo. Salve dependências antes do manifesto.

Para 9:16, 16:9 e 1:1 a área de prévia mede 1080 × 1920, 1920 × 1080 e 1080 × 1080, respectivamente. A frequência em `fps` do manifesto prevalece. Sem ela, o estúdio tenta detectar a frequência de um clipe único e usa 30 fps nos demais casos. A precisão de busca de vídeos compactados depende do navegador e do arquivo. Confira as [condições de exportação](direction.md).
