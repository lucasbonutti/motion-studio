<p align="center"><a href="README.md">English</a> · <strong>Português (Brasil)</strong></p>

[![Motion Studio. Você dirige. A IA anima.](docs/assets/cover-pt.png)](https://lucasbonutti.github.io/motion-studio/?lang=pt-BR)

<p align="center"><a href="https://lucasbonutti.github.io/motion-studio/?lang=pt-BR"><strong>Experimentar a prévia interativa</strong></a> · <a href="#instalar-no-macos">Instalar no macOS</a> · <a href="#primeira-revisão">Revisar uma cena</a></p>

O **Motion Studio** é um estúdio local para dirigir motion graphics feitos com código. Você acompanha a produção no navegador. Um agente como Codex ou Claude Code cria a animação com as ferramentas que escolher no seu Mac.

> “Comece o movimento de câmera dois quadros antes da palavra *Saturno*. Mantenha os anéis exatamente como estão.”

Pause nessa palavra, circule os anéis e escreva a nota. O estúdio reúne o instante, a captura marcada e as informações da cena em um pedido. Cole o pedido no chat do agente e compare a nova versão no mesmo quadro.

![Anotação do diretor em um quadro da demonstração de Saturno no Motion Studio](docs/assets/editor.png)

## Instalar no macOS

Instale Git, Node.js 22.13 ou mais recente, npm, FFmpeg com FFprobe e Google Chrome. Para sincronizar cada palavra da narração, o comando opcional `whisper` usa o modelo `small` localmente. A primeira transcrição pode precisar baixar o modelo.

```sh
git clone https://github.com/lucasbonutti/motion-studio.git
cd motion-studio
npm ci
npm run build
npm start
```

Abra a **[demonstração de Saturno](http://127.0.0.1:4317/#/editor)** ou entre no [estúdio](http://127.0.0.1:4317/). Nas próximas vezes, dê dois cliques em `Open Motion Studio.command` no Finder. Mantenha a janela do terminal aberta durante o uso. Pressione Control+C para encerrar o servidor.

## Primeira revisão

1. **Defina a direção.** Crie um canal em **Canais**. Registre a identidade visual que um agente novo precisa conhecer. Adicione um vídeo, o roteiro e a narração. A gravação determina o tempo da animação.
2. **Aprove o storyboard.** Em **Storyboard**, copie o pedido para o chat do agente. Comente as imagens e aprove a direção de arte antes de começar a animação.
3. **Assista à prévia.** Em **Prévia**, navegue por cenas de HTML, SVG, Canvas e WebGL ou abra um trecho renderizado no Blender ou em outra ferramenta. Selecione um elemento quando a cena permitir. Em vídeos prontos, use setas, círculos e desenhos.
4. **Peça as correções.** O botão **Copiar correções** guarda a prévia atual e copia as notas pendentes. Você decide o que enviar e quando colar o pedido no chat. Salvar uma nota não aciona o agente.
5. **Compare e exporte.** Em **Versões**, veja as cenas lado a lado ou arraste a divisória sobre o quadro. Confira a narração, a música e os efeitos. Exporte o MP4 no Mac.

[![Duas versões da mesma cena no mesmo instante](docs/assets/compare.png)](https://lucasbonutti.github.io/motion-studio/?lang=pt-BR#tour)

## Liberdade de criação

**Prender o agente demais reduz a qualidade criativa.** Comece com um único `preview/video.mp4`. Para experimentar uma cena ao vivo, salve `preview/index.html` ou um módulo como `preview/scene.js`. Use `preview/manifest.json` para combinar cenas e faixas de áudio. A [demonstração de Saturno](demo/) mistura JavaScript e HTML na mesma timeline.

| Atalho | Ação |
| --- | --- |
| Espaço · ← / → | Reproduzir ou pausar · navegar quadro a quadro |
| Shift + ← / → | Avançar ou voltar dez quadros |
| I · O · L | Marcar entrada e saída · alternar a repetição |
| V · C · A · D · P | Selecionar · circular · seta · desenhar · marcar ponto |
| N · F · ? | Adicionar nota · focar na prévia · mostrar atalhos |

## Arquivos locais

O app escuta em `127.0.0.1`. O Git ignora `channels/`, `references/` e o cache em `.studio/`. Cada canal tem um único `SKILL.md` para sua identidade. Uma versão salva a prévia e sua narração. Faça também uma cópia dos arquivos-fonte.

Se estiver atualizando uma instalação anterior, pare o servidor e faça uma cópia de `Canais/` e `Refs/`. Confira o plano com `npm run migrate -- --dry-run` e execute `npm run migrate` antes de reiniciar.

A comunicação com a IA acontece no chat do agente que você escolheu. Você indica quais referências ou produções anteriores o agente deve consultar em cada rodada.

## Desenvolvimento e testes

Use `npm run dev` para recompilar ao salvar. Recarregue a página após mudar a interface e reinicie o processo após mudar o servidor. Execute `npm test` para testar o servidor ou `STUDIO_RENDER_CHROME=1 npm test` para incluir a renderização no Chrome.

Depois do build, execute `npm run test:editor`, `npm run test:direction`, `npm run test:storyboard` e `npm run test:production`. Essas suítes usam projetos temporários. O teste adicional `npm run test:ui` também precisa de um catálogo local de referências preenchido.

**Guias técnicos** · [Identidade e storyboard](docs/production.md) · [Integração da prévia](docs/preview.md) · [Direção e exportação](docs/direction.md)
