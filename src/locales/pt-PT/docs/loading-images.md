---
title: Carregar imagens
slug: loading-images
order: 30
description: Importe, recorte, redimensione e retoque os píxeis antes de se tornarem regiões impressas.
---

# Carregar imagens

Em **2D**, prepara a imagem que o modelo 3D vai usar. As alterações de cor afetam as cores-alvo; as edições de píxeis afetam formas e detalhes da impressão.

## Escolher uma origem

Sem nenhuma imagem carregada, a vista 2D mostra uma zona para largar: arraste uma imagem para lá ou clique em **Escolher imagem**. Com uma imagem carregada, clique em **Escolher ficheiro** na barra da pré-visualização ou arraste outra imagem para a vista 2D. Só é carregado o primeiro ficheiro largado. Use um formato que o navegador ou a vista web de ambiente de trabalho consiga descodificar; PNG é útil para transparência. Revele primeiro ficheiros RAW da câmara e exporte um formato normal. Se um ficheiro não puder ser lido como imagem, por exemplo por estar danificado ou só parcialmente transferido, o Kromacut mostra um erro e mantém a imagem atual. O Kromacut usa limites de importação conservadores de 268 milhões de píxeis (16384×16384) e 65535 píxeis por lado. No iPhone e iPad, incluindo no modo de navegação de computador, o limite é de 16 milhões de píxeis (4096×4096) para manter a compatibilidade com versões antigas do Safari. O navegador pode impor um limite de largura ou altura inferior. Se uma imagem for recusada, a imagem atual é mantida; reduza o ficheiro num editor de imagem para o tamanho sugerido no erro e tente novamente.

Também pode colar uma imagem com **Ctrl+V** (**⌘V** no Mac) enquanto não estiver a usar um campo de texto ou uma caixa de diálogo. Pode largar ficheiros em qualquer ponto da janela, em 2D e 3D: uma imagem abre em 2D, um projeto `.kproj` pergunta antes de substituir o seu trabalho e um perfil de filamentos `.kfil` é adicionado à Pintura automática. Os ficheiros são recusados durante uma edição, geração ou exportação.

O Kromacut começa sem imagem e as ferramentas de imagem aparecem depois de carregar uma. **Experimentar um exemplo** carrega o logótipo do Kromacut para fazer experiências. O exemplo em si nunca é guardado, pelo que recarregar com o exemplo sem edições volta a mostrar a zona para largar; assim que o editar, a imagem editada é guardada como qualquer outra. Após uma falha ou um recarregamento, o Kromacut volta a abrir a sua imagem anterior se a cópia guardada ainda puder ser lida e, caso contrário, mostra a zona para largar. Carregar outra imagem, ou o exemplo, inicia um novo projeto: substitui a imagem de trabalho e começa um novo histórico de anulação. Se a imagem ou o seu histórico de anulação mudou desde a última vez que guardou ou abriu um projeto, o Kromacut pergunta primeiro se quer **Guardar projeto…**, **Não guardar** ou **Cancelar**. Carregar uma imagem não a publica nem transfere uma origem a partir de uma ligação web colada.

## Examinar sem alterar a imagem

| Controlo | Efeito |
| ------------------- | ----------------------------------------------------------------------------------------- |
| Roda do rato | Amplia em torno do ponteiro. Só altera a vista, não a resolução nem o tamanho de impressão. Os botões no canto também alteram o zoom, e **Ajustar a imagem à vista** volta a mostrar a imagem inteira. Em ecrãs táteis, aproxime ou afaste dois dedos. |
| Arrastar com botão esquerdo | Desloca quando não há ferramenta de retoque ativa. |
| Arrastar com botão central ou com **Espaço** premido | Desloca mesmo com uma ferramenta ativa. |
| Fundo | Define o que aparece atrás da imagem: xadrez, branco, preto ou liso. Não faz parte da imagem nem da impressão. As imagens com partes transparentes recebem o xadrez por si. |
| Histograma | Mostra como se distribuem o vermelho, o verde e o azul da imagem, do escuro à esquerda ao claro à direita, com uma linha branca para o brilho. Acompanha os ajustes e ignora os píxeis transparentes. |
| Indicador de tamanho | Mostra as dimensões em píxeis e o tamanho de impressão da área visível com o **Tamanho do píxel** atual. Ao apontar para a imagem com o rato, também se veem a cor e a posição desse píxel. |
| Original | Clique para mostrar um divisor que pode arrastar: à esquerda a imagem que abriu, à direita as suas edições. Clique de novo ou prima Escape para o fechar. Mantenha premido para ver a imagem que abriu em vez das suas edições. Aparece após a primeira edição e não altera nada. |
| Percentagem de zoom | Abre um menu com 50% a 400%, **Ajustar** e **Grelha de píxeis**, que traça linhas entre os píxeis a partir de 800% de zoom. |
| Vista geral | Com o zoom aumentado, mostra a imagem inteira com uma moldura à volta da parte visível. Arraste a moldura ou prima as teclas de seta para deslocar a vista. |
| Ecrã inteiro | Oculta as definições para a tela ocupar toda a janela. Prima de novo o botão ou Escape para as repor. |
| Mais ferramentas | Em ecrãs estreitos, reúne as ferramentas que não cabem na barra. |

A vista mantém os bordos nítidos dos píxeis em vez de os suavizar. Amplie para encontrar píxeis isolados e detalhes estreitos.

## Recortar, redimensionar ou mudar o tamanho de impressão?

![Recortar remove parte da imagem, redimensionar reduz a resolução e Tamanho do píxel altera a escala física de cada píxel.](30_crop_resize_scale.svg)

_As dimensões esquemáticas ilustram a relação, não um tamanho recomendado._

### Recortar

Clique em **Recortar**, escolha uma forma (**Livre**, **1:1**, **4:3**, **16:9** ou **3:4**) e arraste a seleção ou as pegas dos cantos e bordos. O tamanho junto à seleção é o que vai obter. Escreva aí uma largura ou altura para um tamanho exato em píxeis e use as teclas de seta para mover a seleção um píxel, ou dez com **Shift**. Depois escolha **Aplicar recorte**. **Cancelar** ou **Escape** deixa a imagem intacta. O recorte conserva o retângulo selecionado à resolução dos píxeis da imagem. **Aparar** aparece quando a imagem tem margens transparentes. Ajusta a seleção aos píxeis visíveis.

Recorte margens indesejadas antes de reduzir cores para não competirem com o motivo pela paleta. O recorte é retangular; use transparência para fundos irregulares.

**Rodar ou inverter**, junto a **Recortar**, roda a imagem um quarto de volta para a esquerda ou para a direita, ou espelha-a. Nenhum píxel é misturado e cada rotação é um passo de anular. O menu fica aberto, por isso clique duas vezes para meia volta.

### Redimensionar imagem

A **Escala** vai de **1% a 100%** e começa em **100%**, que não altera nada. Os botões ao lado passam diretamente para **25%**, **50%** ou **75%**. Também pode escrever uma **Largura** ou **Altura** em píxeis; o outro lado acompanha. As linhas acima de **Aplicar** mostram o tamanho antes e depois, e o tamanho da impressão com o **Tamanho do píxel** atual. Clique em **Aplicar** para reduzir. A seta volta a 100%; não restaura a imagem.

**Bico** escolhe o tamanho em que um píxel é tão largo como uma linha impressa, a **Largura de linha** nas [definições de impressão 3D](3d-mode#effective-line-width). O bico não consegue imprimir píxeis mais finos, por isso perde-se pouco detalhe visível e o modelo fica mais leve. A impressão encolhe com os píxeis: depois de **Aplicar**, defina **Tamanho do píxel** em 3D para o valor indicado para manter o tamanho.

Escolha como os píxeis são combinados. **Suave**, a predefinição, mistura píxeis vizinhos. Adequa-se a fotografias, mas pode introduzir cores misturadas nos contornos e transparência parcial, por isso redimensione antes de quantizar ou reduza novamente as cores depois. **Nítido** dá a cada novo píxel a cor exata mais frequente na área que cobre, pelo que nunca acrescenta uma cor. Use-o em imagens com as cores já reduzidas; as fotografias ficam mais serrilhadas. O Kromacut memoriza a escolha neste dispositivo, e ambos funcionam da mesma forma em qualquer navegador. Aplicações repetidas reduzem a imagem já reduzida: duas a 50% deixam 25% da largura e altura originais. Use Anular para recuperar detalhe em vez de tentar ampliar aqui.

### Tamanho físico em 3D

**Tamanho do píxel** é milímetros por píxel, não resolução. Uma imagem opaca de 1000 píxeis de largura a 0,1 mm/píxel mede 100 mm. Reduzir para 500 píxeis com a mesma definição dá 50 mm. Alterar para 0,2 mm/píxel repõe 100 mm, mas não o detalhe perdido. As margens exteriores totalmente transparentes não contam para a área do modelo.

Reduzir dimensões em píxeis diminui processamento e geometria. Alterar apenas o tamanho do píxel não remove píxeis. Consulte [Modo 3D](3d-mode) para a escala física.

## Retocar píxeis

**Pincel**, **Borracha**, **Preencher**, **Texto** e **Escolher cor da imagem** usam píxeis de bordos nítidos sem antialiasing. Uma cor personalizada ainda pode acrescentar uma cor à paleta; bordos nítidos evitam misturas involuntárias nos contornos.

![O pincel acrescenta píxeis de cor exata, a borracha remove por transparência, o preenchimento muda uma zona ligada e o texto torna-se píxeis nítidos.](31_pixel_tools.svg)

| Ferramenta ou campo | Funcionamento | Efeito na impressão |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Pincel | Arraste para pintar píxeis opacos. Diâmetro de 1 a 64 píxeis, predefinição 4. Escreva o tamanho ou prima **[** e **]** para o alterar. Mantenha **Shift** premido e clique para traçar uma linha reta a partir do fim do último traço, também com a Borracha. | Repara contornos, liga zonas ou engrossa detalhes. O cursor mostra a área. |
| Borracha | Usa o mesmo tamanho, mas escreve píxeis totalmente transparentes. | Remove material, podendo criar buracos ou separar peças. |
| Preencher | Substitui a região clicada com RGB e alfa exatos. **Cores semelhantes** inclui também as próximas: 0 só a cor exata, 50 o intervalo mais largo. Ligações por bordos, não diagonais. | Recolore uma região ligada, não todas as ocorrências. Aumente **Cores semelhantes** em fotos e sombreados. |
| Escolher cor da imagem | Recolhe um píxel de origem não transparente e muda para Pincel. | Reutiliza a cor subjacente, não o efeito de um ajuste por aplicar. |
| Medir | Arraste sobre a imagem para ler uma distância em milímetros com o **Tamanho do píxel** atual, e em píxeis. Mantenha Shift para uma linha reta ou diagonal. | Nenhum; apenas mede. |
| Cor da ferramenta | Escolha nas Cores da imagem, use o conta-gotas ou introduza seis dígitos hexadecimais. Fechar confirma. As cores mais usadas da imagem estão ao lado, para escolha rápida. | Define a cor opaca de Pincel, Preencher ou Texto. |
| Tamanho do texto | Fonte de 6 a 128 píxeis, predefinição 24. | Texto maior deixa detalhes maiores à mesma escala física; não é um valor em milímetros. |
| Tipo de letra | Sans, Serif, Mono ou Oxanium, com ou sem negrito. Sans é o tipo de letra padrão do dispositivo. | Os traços a negrito imprimem-se melhor. O texto colocado são píxeis, por isso, ao anular e em projetos guardados, fica igual em qualquer dispositivo. |

Cada seletor de cor mostra também, em **Recentes**, as últimas oito cores que usou.

### Colocar texto

Selecione Texto, clique na imagem e escreva. Enter acrescenta uma linha. Arraste a pega acima da caixa para mover ou a da direita para ajustar a mudança de linha. Tamanho e cor atualizam o rascunho.

Clique na confirmação ou prima **Ctrl+Enter** (**Command+Enter** no macOS) para aplicar. Clicar noutro ponto, mudar de ferramenta ou abrir **Modelo 3D** também confirma. X ou **Escape** descarta o rascunho; outro Escape sai da ferramenta. O texto aplicado torna-se píxeis, não um objeto editável.

Cada traço alterado, preenchimento ou colocação de texto é um passo do histórico. Um traço de um píxel a 0,1 mm/píxel tem apenas 0,1 mm de largura, por grande que pareça ampliado. Examine letras estreitas no laminador.

## Marcar a zona importante

Escolha o botão do marcador, depois das ferramentas de recorte e borda, ou prima **M**, e arraste sobre o que deve corresponder melhor, como um rosto ou um texto. A [pintura automática](auto-paint#important-area) esforça-se então mais nas cores dessa zona. **Apagar** remove marcas e **Limpar** remove-as todas. O tamanho vai de 1 a 256 píxeis da imagem, 32 por predefinição.

As marcas ficam sobre a imagem e nunca alteram os seus píxeis. Só se veem enquanto a ferramenta está aberta. Cada marca é um passo que pode ser anulado. As marcas acompanham recortes, bordas, redimensionamentos, rotações e inversões e são guardadas no projeto.

## Adicionar uma borda

**Borda**, ao lado de **Recortar** na barra de ferramentas da pré-visualização, desenha uma borda de uma só cor ao longo da orla da forma: onde quer que um píxel com cor toque num píxel totalmente transparente. Segue contornos irregulares e os contornos de buracos. Tudo o que fica fora da imagem conta como transparente, por isso uma imagem sem transparência recebe uma moldura.

Enquanto Borda está aberta, a imagem pré-visualiza o resultado e ainda nada muda. **Aplicar** aplica a borda como um único passo de anular e fecha a ferramenta; **Cancelar** ou **Escape** fecha-a sem alterações. Borda, Recortar e as ferramentas de retoque usam-se uma de cada vez.

| Definição | Como funciona | Efeito na impressão |
| --- | --- | --- |
| Largura | De 1 a 64 píxeis da imagem; 4 por predefinição. | A 0,1 mm/píxel, a borda predefinida tem 0,4 mm, cerca de uma linha de extrusão. Verifique bordas mais finas no slicer. |
| Cor | Começa pela mais escura das cores mais usadas da imagem. Escolha uma amostra, recolha uma cor da imagem com o conta-gotas ou use **Outra cor**. | Uma cor da imagem não acrescenta cores à paleta. Uma cor que ainda não está na imagem mostra uma nota, porque acrescenta uma. |
| Posição | **Exterior** cresce para a área transparente, **Interior** cobre os píxeis da orla da própria forma e **Centrada** divide a largura; se a largura for ímpar, o píxel a mais fica por fora. | Exterior aumenta a forma. Interior mantém o tamanho, mas cobre detalhes da orla. |
| Cantos | **Redondos** arredonda todos os cantos da borda, por dentro e por fora, como uma moldura arredondada: a orla interior curva-se com um raio igual à largura e a exterior contorna-a. Com **Interior**, o contorno da própria forma mantém os cantos. As partes demasiado finas para essa curva, como linhas finas, pontes curtas, buracos pequenos e pontas agudas, mantêm a forma. **Quadrados** mantém cantos vivos. | Redondos cobre com a cor da borda os píxeis da imagem nos cantos e nas pequenas saliências, mesmo com **Exterior**. |
| Borda também nos buracos | Ativo por predefinição. Desative-o para deixar intactos os contornos dos buracos. | Um buraco é uma área transparente que não chega à orla da imagem. |

Quando uma borda Exterior ou Centrada chega à orla da imagem, a tela cresce desse lado, só o necessário para a borda. O painel mostra o novo tamanho antes de aplicar. A largura, a posição, os cantos e a definição de buracos ficam guardados neste dispositivo. A cor não é guardada entre sessões; começa pela mais escura das cores mais usadas da imagem.

Borda trabalha sobre a imagem subjacente, não sobre ajustes por aplicar, e trata píxeis parcialmente transparentes como parte da forma. Aplique primeiro os ajustes se devem afetar os píxeis sob a borda.
## Arredondar as arestas

**Arredondar arestas**, na barra de ferramentas da pré-visualização depois de **Borda**, arredonda os cantos e os degraus ao longo da aresta da forma: sempre que um píxel colorido toca num píxel totalmente transparente. Tudo o que fica fora da imagem conta como transparente, por isso uma imagem sem transparência fica com os quatro cantos arredondados, e uma forma que toca a margem da imagem é arredondada onde a encontra. A tela nunca cresce.

Enquanto Arredondar arestas está aberto, a imagem pré-visualiza o resultado e nada muda ainda. **Aplicar** aplica-o como um único passo de Anular e fecha a ferramenta; **Cancelar** ou **Escape** fecha-a sem alterações. Arredondar arestas, Borda, Recortar e as ferramentas de retoque usam-se uma de cada vez.

| Definição | Como funciona | Efeito na impressão |
| --- | --- | --- |
| Raio dos cantos | De 1 a 64 píxeis da imagem, predefinição 4. | A 0,1 mm/píxel, um raio de 4 píxeis mede 0,4 mm. |
| Preencher cantos interiores | Ativo por predefinição: os cantos interiores são preenchidos enquanto os exteriores são aparados. Um píxel preenchido copia a cor mais próxima da forma. | Desative-o para apenas remover píxeis. |
| Arredondar também os buracos | Ativo por predefinição. Desative-o para deixar intactos os contornos dos buracos; um buraco mesmo junto a um canto aparado ainda pode abrir-se. | Um buraco é uma área transparente que não chega à margem da imagem. |
| Proteger partes finas | Ativo por predefinição. Linhas, pontos e intervalos mais finos do que o dobro do raio mantêm a largura, e as extremidades arredondam-se à sua medida. Os ângulos retos e mais abertos arredondam-se por completo; as pontas agudas contam como partes finas e mantêm o bico. Um buraco perto de um canto mantém a sua parede, por isso esse canto arredonda-se menos. | Desativado, o raio apaga as partes finas e fecha os intervalos estreitos. |

Os píxeis removidos ficam totalmente transparentes e os preenchidos copiam um píxel próximo da forma, por isso não surgem cores misturadas. O raio e os interruptores são memorizados neste dispositivo. Arredondar arestas trabalha sobre a imagem subjacente, não sobre ajustes por aplicar, e conta os píxeis parcialmente transparentes como parte da forma.

## Remover um fundo

Não há seleção automática do motivo nem remoção por IA. Para um fundo uniforme, clique na amostra em Cores da imagem, escolha **Recolorir…**, torne-a transparente e aplique. Isto remove todas as correspondências exatas, incluindo píxeis do motivo. Use Borracha para remoção local e xadrez para verificar o contorno.

**Fundir em…** move os píxeis para outra cor em vez de os tornar transparentes, a menos que os funda em píxeis transparentes já existentes na imagem. Consulte [Cores da imagem](reducing-colors#image-colors).

## Anular, transferir e limpar

**Anular** e **Refazer** percorrem alterações confirmadas: recorte, redimensionamento, incorporação de ajustes, quantização, limpeza, edições de amostras e retoques. Não são histórico de todas as definições ou movimentos de controlos. Uma nova edição elimina o caminho de refazer, e uma nova imagem começa um novo histórico. O Kromacut também guarda neste dispositivo uma cópia de recuperação da imagem de trabalho e de até aos seus últimos 30 passos de Anular e 30 de Refazer, que voltam após uma falha ou um recarregamento. Imagens muito grandes guardam menos passos, e as janelas privadas só guardam a imagem atual. A cópia não é uma cópia de segurança e perde-se quando os dados da aplicação ou do navegador são apagados; transfira a imagem se a quiser manter. O botão **Histórico** da barra de ferramentas 2D lista cada passo pelo nome; escolha um para recuar ou avançar até ele.

**Transferir imagem** guarda a imagem de trabalho subjacente como PNG à resolução dos píxeis. Exclui zoom, xadrez, pegas de recorte e rascunhos de texto. Confirme o texto e **Aplique os ajustes** primeiro para os incluir. No ambiente de trabalho abre uma janela de gravação; no navegador segue as definições de transferência. **Copiar imagem**, no mesmo menu, coloca a mesma imagem na área de transferência para a colar noutra aplicação.

**Remover imagem** limpa a área, não as definições, e volta a mostrar a zona para largar. Um aviso oferece depois **Anular**, que traz a imagem de volta com os seus passos de anulação. Quando fecha o aviso ou carrega outra imagem, a removida perde-se. Transfira uma cópia antes se a quiser preservar. Remover a imagem também apaga a cópia de recuperação, pelo que ela não volta a aparecer quando abrir o Kromacut novamente.

## Guardar e abrir projetos

O nome do projeto está no topo da janela ou, em telemóveis, acima dos controlos. Clique nele para guardar, abrir ou mudar o nome do projeto. Um ponto azul assinala alterações à imagem que ainda não estão num ficheiro de projeto. **Guardar projeto** inclui a imagem, os ajustes, a quantização, as paletas marcadas, as definições de impressão e os filamentos de trabalho num ficheiro `.kproj`. Confirme **Abrir projeto** para substituir a sessão. Uma paleta personalizada em falta é copiada. As predefinições de impressão são preservadas. Os resultados que mantém para [comparar](auto-paint#compare-results) também são incluídos; as versões anteriores do Kromacut abrem o projeto sem eles.

**Novo projeto**, no mesmo menu, recomeça sem imagem nem passos de anulação; os filamentos e as definições de impressão mantêm-se. O ponto azul também assinala ajustes, filamentos, definições de impressão e resultados mantidos alterados. O Kromacut pergunta pelas alterações por guardar antes de iniciar um novo projeto.

Escolhe uma **Pasta de projetos** nas **Definições** para que **Guardar projeto** coloque lá cada projeto, um ficheiro cada. Um projeto novo usa o seu nome como nome do ficheiro, com um número se já estiver ocupado. Mudar o nome de um projeto muda o nome do ficheiro na gravação seguinte. Se outro programa tiver alterado o ficheiro, o Kromacut pergunta se queres substituí-lo ou guardar uma cópia. **Guardar como…** continua a guardar em qualquer local. Funciona na aplicação de ambiente de trabalho e no Chrome, no Edge e noutros navegadores Chromium, que podem voltar a pedir acesso à pasta. O Firefox e o Safari transferem o ficheiro. Mudar ou esquecer a pasta nunca move nem elimina projetos.

**Projetos**, no mesmo menu ou no ecrã inicial, mostra todos os projetos da pasta de projetos com pré-visualização, nome e última alteração. Clica num projeto para o abrir; o Kromacut pergunta primeiro pelas alterações não guardadas. Podes procurar, ordenar por data ou nome e usar o menu **⋯** de um cartão para mudar o nome, duplicar ou eliminar um projeto. A aplicação de ambiente de trabalho também mostra os ficheiros na sua pasta e move os projetos eliminados para o lixo. Num navegador são eliminados definitivamente. Sem uma pasta de projetos, a página mostra cópias dos últimos projetos guardados. O navegador pode apagá-las, por exemplo o Safari após sete dias sem visitas, por isso conserva os ficheiros transferidos.

Os projetos também guardam o histórico de anulação 2D: até aos últimos 30 passos de Anular e 30 de Refazer. A maioria das edições é guardada como a edição e as suas definições, e não como uma cópia da imagem, pelo que pouco acrescenta ao ficheiro. O passo mais antigo mantido é guardado como imagem, e os retoques só guardam os píxeis que alteraram. Após abrir, **Anular** e **Refazer** reconstroem cada passo repetindo a sua edição. O primeiro Anular após abrir repete todos os passos anteriores, o que pode demorar em imagens grandes; os seguintes são imediatos.

Cada passo guardado tem uma soma de verificação. Se um passo reconstruído não corresponder, por exemplo porque outra versão do Kromacut alterou uma edição, o passo é mantido e um aviso indica a versão que guardou o projeto; abra-o nessa versão para ver os passos exatos. Os passos que esta versão não consegue ler, ou que não podem ser reconstruídos, são omitidos, com um aviso. Os projetos sem histórico de anulação abrem com um novo histórico, e as versões anteriores do Kromacut abrem os projetos mais recentes sem o seu. Reconstrua o modelo 3D após abrir. As edições de fatias por cor e os modelos gerados não são guardados. Limite de 16 megapíxeis e 128 MiB. Os passos de anulação com mais de 16 megapíxeis, como uma fotografia grande antes de ser redimensionada, não são guardados, e se os passos não couberem, os mais distantes são omitidos. Enquanto um projeto está aberto, as definições de impressão e os filamentos de trabalho dele não substituem as predefinições guardadas. Quando carrega outra imagem ou remove a imagem, as definições em uso voltam a ser guardadas como predefinições.

Seguinte: [Ajustes de imagem](image-adjustments).
