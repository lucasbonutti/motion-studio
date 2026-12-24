# Da primeira prévia à entrega

## Indicar uma mudança

Abra o vídeo. Com a imagem pausada, clique no que quer mudar, escreva e aperte **Enter**. As ferramentas ficam ao lado da imagem.

- **Selecionar elemento (V)** destaca o objeto quando a cena oferece essa informação. O editor registra o rótulo, o seletor disponível e a área do quadro. Um MP4 pronto contém pixels e não revela as camadas do código original. Em **Camadas** está a lista dos elementos do quadro atual.
- **Circular (C)**, **Desenhar seta (A)**, **Desenho livre (D)** e **Marcar ponto (P)** funcionam também em imagens e vídeos já renderizados.
- **N** comenta o quadro inteiro. Para comentar um trecho, marque a entrada com **I** e a saída com **O**, ou segure Shift e arraste pela timeline, e escolha **Usar I/O** na nota.
- Clique na marca da timeline para retornar ao ponto. A miniatura abre a captura com a marcação.

Também é possível só selecionar e pedir a mudança direto no chat. O agente lê em `review/current.json` o que está na sua tela.

## Navegar pelo tempo

A timeline mostra notas, falas, cenas, narração, música e efeitos. **⌘** com a rolagem aproxima no cursor e **0** mostra tudo. Dois cliques numa cena repetem só ela. Em cada faixa de som, **S** deixa só aquela faixa e o alto-falante a silencia. Isso vale para a prévia e não muda a exportação.

Em **Falas**, **Sincronizar falas** transcreve a gravação neste Mac com o Whisper instalado. Clique em uma palavra para ir até ela.

## Passar as correções ao agente

**Copiar correções** guarda a prévia quando há cenas e copia as notas pendentes em ordem de tempo. Cole em uma conversa nova com acesso à pasta do vídeo. O pedido inclui a identidade do canal quando já estiver definida. Você escolhe se quer indicar alguma referência.

As notas ficam em `review/notes.json`. Cada uma preserva a versão da prévia, a cena, o arquivo de origem, o quadro e os pontos do desenho. As coordenadas variam de 0 a 1 a partir do canto superior esquerdo. Havendo uma captura e uma marcação, o estúdio também prepara uma cópia com sufixo `-marked.jpg` para o agente abrir diretamente. Se não for possível capturar ou combinar a imagem, as coordenadas e o texto continuam disponíveis. Nada é enviado a uma IA pelo app.

## Conferir a rodada

Em **Versões**, escolha **Comparar** na versão anterior. As duas prévias seguem a mesma timeline, lado a lado ou com **Cortina**, que sobrepõe as duas e revela uma ou outra conforme você arrasta. O áudio acompanha a versão atual. Também é possível guardar uma versão com um nome próprio a qualquer momento da revisão.

O botão **Marcar como corrigida** move uma pendência para **Para conferir**. Você decide quando aprovar ou reabrir. A atualização da prévia nunca aprova uma correção. Em **Aprovadas**, use **Reabrir** para voltar a incluir o pedido na próxima rodada.

Cada versão contém os arquivos públicos de `preview/`, com uma cópia da voz daquela rodada, inclusive quando ela está na raiz do vídeo. Mantenha cópias dos arquivos-fonte de trabalho à parte. Uma versão da prévia não inclui projetos do Blender, arquivos Swift, Metal ou outros fontes mantidos fora dela. Os arquivos em `versions/` devem ficar intactos para que a comparação seja confiável.

## Exportar

Use **Exportar** e confira a duração, o formato, os quadros por segundo e o áudio. O estúdio trabalha em uma cópia estável. Você pode fechar o painel enquanto a exportação continua com o servidor local ligado. O resultado fica em `exports/<id>.mp4`. A verificação decodifica o vídeo e confere dimensões, quadros, frequência, duração da imagem e número de faixas de áudio. A decisão artística continua sua.

- Um MP4 único H.264 em YUV 4:2:0 com proporção, tempo e frequência corretos, resolução pelo menos igual à da composição e apenas uma faixa de vídeo pode ser copiado byte a byte. Isso também preserva um original 4K compatível. Se precisar trocar as faixas de áudio, o estúdio tenta preservar a imagem sem recodificá-la.
- Um MP4 único sem lista explícita de cenas também pode manter o som original e ser copiado integralmente. Ele deve ter uma faixa de vídeo e uma faixa AAC que comece no zero e tenha a mesma duração da imagem, com tolerância de um quadro. Confira se o painel mostra **Áudio original do MP4**. Silenciar o monitor não remove a faixa da exportação.
- Uma narração separada tem prioridade sobre o som do MP4. Em uma montagem com lista de cenas, o áudio vem exclusivamente da faixa separada. A duração da voz determina a duração da composição.
- Música e efeitos do manifesto são misturados à voz ou ao som do MP4 com os volumes da prévia.
- As demais composições são renderizadas em H.264 na resolução da prévia. Um clipe curto mantém o quadro final até o próximo corte. Um clipe longo termina no corte. As imagens são ajustadas sem distorção.
- O cache de trechos em `versions/.cache/` reaproveita vídeos e imagens estáticas compatíveis quando o conteúdo e os parâmetros coincidem. Páginas e módulos executáveis são recalculados, pois podem depender de outros arquivos. Um renderizador externo continua responsável por atualizar seus próprios trechos.

As anotações, os guias e as capturas ficam fora do MP4. A demonstração de Saturno guarda notas no navegador. Use um vídeo de canal para guardar versões e exportar.
