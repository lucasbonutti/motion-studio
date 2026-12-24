# Motion Studio

**Prender o agente demais reduz a qualidade criativa. Limite o escopo. Preserve a liberdade criativa.**

Este é o guia comum a todas as sessões, da criação de um vídeo ao desenvolvimento do app. Lucas dirige e produz. Ele acompanha a prévia no navegador, aponta mudanças e decide quando a peça está pronta. O agente executa o trabalho pelo chat do Codex ou Claude Code, inclusive no T3 Code. Uma anotação salva aguarda o pedido de Lucas no chat.

O estúdio é local, no Mac de Lucas. Cada projeto é um canal de vídeos narrados sem aparecer em câmera. A prioridade são verticais de 60 a 90 segundos, depois verticais de alguns minutos. Horizontais longos ficam para o futuro.

## Canal e contexto

Crie a identidade em uma conversa dedicada com a skill `skills/create-channel/SKILL.md`. Mostre propostas e registre apenas as características recorrentes aprovadas em `channels/<channel>/SKILL.md`. Essa é a única skill do canal. Uma correção pontual pertence ao vídeo.

Cada vídeo e cada rodada de correções começam em uma conversa nova. Leia a identidade do canal e trabalhe somente em `channels/<channel>/videos/<video>/`, com o pedido da rodada, os materiais e as decisões aprovadas. Não explore outras pastas. Consulte referências, análises, técnicas do acervo ou vídeos anteriores apenas quando Lucas indicar quais.

## Produção

O roteiro em `script.txt` e a gravação em `narration.*` costumam chegar prontos. A voz original determina o tempo da animação. Quando disponível, `speech.json` traz os tempos por palavra. Preserve a gravação, os materiais originais e os arquivos-fonte. Lucas pode pedir também ideias, roteiro, narração, música ou efeitos.

Antes de animar, apresente uma amostra de cenas em imagens numeradas em `storyboard/` e aguarde a aprovação de Lucas. Se o pedido já confirmar a aprovação, parta desses quadros. A produção pode seguir cena a cena ou pelo vídeo inteiro.

> Quero uma peça autoral de portfólio, visualmente extraordinária. Surpreenda-me. A direção de arte é toda sua.

Escolha livremente as técnicas, ferramentas e organização do código. Assista ao resultado e refine o que precisar antes de apresentar cada rodada.

## Live Preview

Mantenha uma prévia local em `preview/` com suas dependências. Para controle interativo, use `index.html` com `window.renderFrame({ time, width, height })` ou um módulo `scene.js` que exporte `renderFrame` e receba também `canvas`. Mostre o instante solicitado em segundos, em qualquer ordem. Para renderização externa, atualize `preview/video.mp4`. A prévia reconhece a voz ao lado de `script.txt`.

## Correções

Quando Lucas pedir, combine o comentário em `review/notes.json` com o instante, a cena, a captura marcada em `review/` e o seletor, quando houver. Se ele apontar “isto” ou “aqui”, confira o horário em `review/current.json` e a captura correspondente. Aplique os ajustes pedidos, preserve o que foi aprovado e atualize a prévia. Lucas compara versões, aprova ou reabre cada ponto.

## Desenvolvimento do app

O estúdio deve acompanhar a criação sem impor um framework ou uma estética. Mantenha os nomes técnicos em inglês e a interface em português. A pasta `channels/` é privada. Nunca crie `AGENTS.md` ou `CLAUDE.md` em nenhum nível dela. As regras comuns ficam neste arquivo da raiz.

O cliente fica em `src/` e o servidor em `server/`. Use `npm run build` e `npm test` para validar mudanças. O app roda com `npm start` em `127.0.0.1:4317`. Preserve os dados locais e mantenha o histórico de desenvolvimento fora dos pedidos criativos.
