# Da identidade à primeira prévia

## Definir o canal

Cadastre o canal em **Canais**. Abra **Copiar pedido de identidade** e cole o pedido em uma conversa dedicada. O texto aponta para a [skill de criação de canal](../skills/create-channel/SKILL.md). Explore propostas com o agente. Quando aprovar uma direção, registre as escolhas duradouras em **Definir identidade** ou peça que o agente faça isso na skill local do canal.

Cada canal recebe um único `SKILL.md` diretamente em `channels/<channel>/`. O corpo começa vazio. Em canais anteriores, o estúdio prepara o arquivo quando você pedir a criação ou salvar a identidade. A skill fica no canal e não é instalada globalmente. **Ver identidade** mostra o conteúdo que o próximo agente vai ler. O estúdio preserva o cabeçalho YAML ao salvar.

Todas as sessões seguem o [CLAUDE.md da raiz](../CLAUDE.md). A identidade fica no único `SKILL.md` do canal. Os pedidos apontam para a pasta da produção e, quando definida, para a identidade em `../../SKILL.md` a partir dela.

## Aprovar uma amostra

1. Abra o vídeo. Na aba **Roteiro**, cole um texto ou escolha um TXT ou Markdown em UTF-8. O texto salvo fica em `script.txt`. Use **Adicionar narração** para fornecer a gravação que vai determinar a duração. Ela fica em `narration.*` ao lado do roteiro, com a extensão original.
2. Na aba **Storyboard**, use **Copiar pedido de storyboard**. Cole em uma conversa nova com as ferramentas de criação e inspeção disponíveis. O estúdio prepara a pasta `storyboard/`. O agente escolhe como produzir os quadros e salva as amostras numeradas em PNG, JPG, WebP ou AVIF. A pasta recebe até 200 imagens locais de até 32 MB cada.
3. As amostras aparecem em ordem numérica na aba **Storyboard**. Clique para ampliar, desenhe sobre o quadro e escreva o que mudar. **Copiar comentários** prepara o pedido com as capturas marcadas. Os comentários ficam em `review/notes.json`, com `storyboard/` no campo de origem. O estúdio confere as imagens a cada quatro segundos enquanto a página está visível. Também há um botão de atualização.
4. Use **Aprovar storyboard** para liberar **Copiar pedido de produção**. A aprovação vale para a amostra vista e fica em `storyboard-approval.json`. Mudar, renomear, inserir ou remover uma imagem invalida a aprovação. **Reabrir storyboard** volta à revisão sem apagar o trabalho. A etapa do cadastro continua sob controle do diretor.

## Produzir com liberdade

Cole o novo pedido em uma conversa limpa com acesso à pasta do vídeo e à skill do canal. A produção parte dos quadros aprovados. A técnica é livre. O agente pode executar, renderizar, inspecionar e refinar o trabalho quantas vezes precisar. O [guia de prévia](preview.md) trata apenas da entrega ao player, inclusive quando o autor usa Blender ou um renderizador próprio.

Os botões de cópia não iniciam conversas nem enviam dados. Nenhuma referência ou produção anterior é incorporada ao texto por conta própria. Para usar uma, indique o item escolhido ao agente.
