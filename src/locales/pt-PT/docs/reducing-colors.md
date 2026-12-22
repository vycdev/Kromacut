---
title: Redução de cores
slug: reducing-colors
order: 40
description: Compreenda a redução em duas etapas, as paletas fixas e a diferença entre recolorir e tornar transparente.
---

# Redução de cores

A quantização substitui muitas cores por um conjunto menor, simplificando regiões usadas em Manual e Pintura automática 3D. Uma paleta 2D contém cores-alvo da imagem, não um perfil de filamentos nem previsões medidas da impressão.

Recorte e redimensione primeiro; use o método de redimensionamento **Suave** antes de quantizar, ou **Nítido** para manter as cores exatas depois. Se alterou os [ajustes de imagem](image-adjustments), clique em Aplicar nesse painel antes de quantizar.

## O processo em duas etapas

![A primeira etapa reduz para uma paleta intermédia dimensionada para o algoritmo; Número de cores ou uma paleta fixa controla a segunda etapa.](34_quantization_pipeline.svg)

O **Algoritmo** agrupa primeiro a origem numa paleta intermédia cujo tamanho o Kromacut escolhe: K-means, Wu e Octree partem do quádruplo de **Número de cores** mas de pelo menos 64, Corte mediano do quádruplo mas de pelo menos 128 (todos até 256), Posterizar de pelo menos 128 e uma paleta fixa de 64 (128 com Posterizar). Depois, Auto funde esse resultado até Número de cores, ou uma paleta fixa mapeia-o para as suas cores. Auto funde primeiro as cores que custa menos juntar, tendo em conta quão parecidas são duas cores e quantos píxeis cobrem: tons intermédios raros, como o anti-aliasing ao longo de uma aresta, juntam-se primeiro a uma cor vizinha, enquanto áreas grandes e cores claramente diferentes ficam separadas. Um grupo fundido mantém a cor da sua parte maior, por isso Auto não acrescenta novas cores médias.

| Campo ou ação | Significado |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paleta: Auto | Encontra cores dependentes da imagem e limita o número. |
| Paleta: integrada, fornecedor ou personalizada | Mapeia a imagem intermédia para as cores ativadas de todas as paletas marcadas. Nem todas têm de aparecer. |
| Manter detalhes | Apenas paletas fixas; desativado por predefinição. Mantém separadas as cores vizinhas quando a paleta o permite, com uma pequena perda de fidelidade de cor. |
| Número de cores | Em Auto, o limite final é de 2 a 256 cores (16 por predefinição). Com paletas fixas, o campo fica oculto e o seletor de paletas mostra o número de cores ativas. |
| Algoritmo | Método da primeira redução. Predefinição: K-means. |
| Aplicar | Processa a imagem subjacente e cria um passo de Anular. Mudar uma definição só não recolore. |
| Seta de reposição | Repõe Auto, 16 cores e K-means e desativa Manter detalhes. Não restaura uma imagem anterior. |

O resultado pode ter menos cores do que pedido. Aumentar o alvo após reduzir não recupera cores perdidas: **Anule** primeiro para comparar alternativas na mesma origem.

A quantização preserva píxeis totalmente transparentes, mas torna **todos os parcialmente transparentes totalmente opacos**. Um contorno de alfa suave não é um contorno parcialmente impresso.

## Escolher um algoritmo

Estes métodos agrupam cores. Nenhum acrescenta pontilhamento espacial nem garante que um detalhe pequeno sobreviva à largura do bico.

| Algoritmo | O que muda | Comparação útil |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Nenhum (apenas pós-processamento) | Omite o quantizador inicial. A redução final ou mapeamento fixo continua. | Mapear diretamente uma imagem limpa para uma paleta conhecida. Não é uma opção universal de imagem inalterada. |
| Posterizar | Divide canais RGB em passos discretos e depois reduz o resultado ao alvo. | Gráficos deliberadamente escalonados; os níveis disponíveis mudam por saltos. |
| Corte mediano | Divide a distribuição em grupos representados por cores médias. | Comparar quando outro método perde um grupo tonal importante. |
| K-means | Encontra grupos ponderados por número de píxeis, a partir de um início fixo. | Ponto de partida para fotografias e imagens mistas. A mesma origem com as mesmas definições dá sempre o mesmo resultado. |
| Wu | Usa estatísticas da distribuição para divisões com menor variação interna. | Comparar em gradientes e fotografias. |
| Octree | Agrupa por subdivisões RGB e combina grupos para cumprir o orçamento. | Comparar em imagens com muitas regiões distintas. |

Não há algoritmo universalmente melhor. Examine o motivo, letras pequenas e detalhes importantes ao tamanho físico pretendido.

O botão **Comparar algoritmos**, ao lado da lista, mostra lado a lado a sua imagem reduzida por cada um. Escolha um e prima **Aplicar** para o usar. As pré-visualizações usam uma cópia mais pequena da imagem, por isso as cores podem diferir ligeiramente do resultado final.

## Paletas fixas e de fornecedores

Uma paleta fixa só oferece as cores escolhidas. Após a eventual primeira redução, cada píxel não transparente vai para a cor disponível mais próxima no espaço Lab. É correspondência de cores da imagem, não simulação ótica de filamento.

Pode marcar várias paletas na lista **Paleta**, por exemplo as paletas de fornecedores das bobinas que tem e uma paleta personalizada com cores extra. Aplicar mapeia então para as cores ativadas de todas as paletas marcadas em conjunto; uma cor presente em mais de uma conta uma só vez. O campo mostra quantas paletas estão marcadas e quantas cores reúnem. Marcar **Automático** desmarca as restantes, e desmarcar a última paleta regressa a Automático. Manter detalhes e a nota de cores em falta descrita abaixo abrangem todas as paletas marcadas.

Com **Manter detalhes** ativado, o Kromacut escolhe as cores da paleta para todas as cores de origem em conjunto, em vez de uma de cada vez. Pondera a proximidade de cada cor face às arestas entre cores que se tocam: quando duas cores vizinhas se fundiriam numa só cor da paleta, pode mover uma delas para outra cor próxima para que a aresta continue visível, e penaliza a troca do lado mais claro. Pregas e contornos que a correspondência à cor mais próxima achata podem assim sobreviver, com uma diferença média de cor ligeiramente maior. Em fotografias carregadas pode acrescentar salpicos de uma cor próxima da paleta e, junto a um tom que falta na paleta, pode sombrear uma aresta ao contrário; compare por isso o resultado com Anular. A mesma imagem com as mesmas definições dá sempre o mesmo resultado. O interruptor dura a sessão, é guardado nos ficheiros de projeto e é desativado pela seta de reposição. Com o algoritmo Nenhum (apenas pós-processamento) numa fotografia, só as 1024 cores mais frequentes são escolhidas assim; as restantes ficam com a cor da paleta mais próxima.

Depois de Aplicar com uma paleta fixa, surge uma nota quando pelo menos um quarto da imagem está a mais de ΔE 20 de todas as cores ativadas da paleta, por exemplo: «32% da imagem não tem nenhuma cor próxima nesta paleta, sobretudo tons escuros. Considere adicionar um filamento escuro.» Nenhuma correspondência recupera tons que faltam na paleta; acrescentar ou ativar uma cor mais próxima pode fazê-lo. A nota é apenas informativa: não altera nada e desaparece após Anular, qualquer outra edição da imagem ou uma alteração das paletas marcadas ou das suas cores. A percentagem conta apenas os píxeis visíveis, tal como ficam após o passo Algoritmo.

As **Paletas de fornecedores** são referências não oficiais de nomes e cores hexadecimais. Não vêm integradas: abra o menu **Importar paleta** no cartão **Paleta**, escolha **Paletas da comunidade…** e transfira as gamas que usa. Consulte [Perfis e paletas da comunidade](community-profiles#downloading-a-supplier-palette). Os valores hexadecimais vêm das fontes indicadas aqui e podem diferir das cores nas páginas dos fabricantes. As paletas não garantem disponibilidade atual nem exatidão de impressão. Por exemplo, as cores Bambu usam a [tabela hexadecimal de filamentos da Bambu Lab](https://store.bblcdn.com/s7/default/1084369ef84345bbaa5d704a492954e0/Bambu_PLA_Basic_Hex_Code.pdf). O Kromacut não tem afiliação nem aprovação dos fabricantes.

Consulte as páginas de produto dos fabricantes. [Polymaker Panchroma Basic PLA](https://shop.polymaker.com/products/panchroma-pla) · [Prusament PLA](https://prusament.com/materials/pla/) · [Prusament PETG](https://prusament.com/materials/prusament-petg/) · [SUNLU PLA Classic](https://www.sunlu.com/products/pla-classic-filament) · [ELEGOO PLA (RFID)](https://www.elegoo.com/products/pla-filament-1-75mm-colored-1kg)

Os valores de cor das paletas Polymaker, Prusament e SUNLU vêm da [Open Filament Database](https://github.com/OpenFilamentCollective/open-filament-database/tree/1c19d5088fbc19a434c426aae2006f7a3a4348d9). Os valores de ELEGOO PLA (RFID) vêm de [Ganja Panda's community transcription of ELEGOO RFID color codes](https://github.com/Ganja-Panda/Elegoo-Centauri-Carbon-Series/blob/0290cfda6817c00e55c5f93b6de7d53dea42883f/README.md#-hueforge--elegoo-pla-filament-data). Ambas as fontes têm licença MIT.

Paletas integradas são só de leitura; clone uma para personalizar. Uma paleta de fabricante transferida é sua e pode editá-la. Use separadamente a [calibração de filamentos](calibration-theory) para o comportamento real de bobinas e camadas.

## Paletas personalizadas

| Controlo | O que fazer |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Criar paleta | Dê nome e adicione pelo menos uma cor válida ativada. Fica como a única paleta marcada. **Da imagem** adiciona as cores de uma imagem com até 256 cores, primeiro as mais usadas. **Colar** adiciona os códigos hexadecimais ou a ligação do coolors.co que copiou. |
| Editar paleta | Altera a paleta, não os píxeis atuais. Aplique quantização depois. |
| Adicionar | Acrescenta seletor, hexadecimal e nome opcional. Use `#RGB` ou `#RRGGBB`; linhas inválidas são omitidas ao guardar. |
| Nome opcional | Identifica a cor, por exemplo com a bobina. Não altera a correspondência. |
| Ícone de olho | Desativa sem apagar. Tem de restar uma cor válida ativada. |
| Pega de arrastamento | Move a cor para cima ou para baixo na paleta. Com o teclado, prima Espaço, use as setas e prima Espaço de novo. |
| Remover linha | Apaga a linha; não pode remover a última. |
| Clonar | Copia uma paleta diferente de Auto para uma personalizada editável, preservando nomes e estados desativados. |
| Importar | **De um ficheiro…** lê `.kpal` e informa entradas importadas, substituídas, duplicadas ou renomeadas. Marca apenas a primeira importada quando aplicável. **Paletas da comunidade…** transfere uma paleta de fabricante. |
| Exportar | Guarda a paleta personalizada em `.kpal`, com nomes e cores desativadas. Clone as integradas antes de exportar uma cópia editável. |
| Eliminar paleta | Remove a paleta guardada e desmarca-a; sem outra marcada, Paleta regressa a Auto. Não apaga píxeis. |
| Guardar / Cancelar | Confirma ou descarta o rascunho do editor. |

Editar, Clonar, Exportar e Eliminar atuam sobre uma só paleta, por isso estão disponíveis enquanto houver exatamente uma paleta marcada. Editar, Exportar e Eliminar estão no menu **⋯**. **As minhas bobinas (5/8)** significa cinco cores ativadas em oito entradas. Só as ativadas participam. As paletas e quais estão marcadas guardam-se localmente; exporte cópias antes de limpar dados. São distintas dos [perfis de filamentos](settings-and-controls#filament-profile-files).

## Cores da imagem

Este painel descreve a imagem subjacente, não ajustes por incorporar. O indicador exclui transparência total. As dicas mostram hexadecimal, alfa e contagem de píxeis. Alfa diferente pode criar entradas separadas com o mesmo RGB. Imagens muito coloridas mostram uma lista limitada, não todas as cores fotográficas.

As cores aparecem pelas **Mais usadas** primeiro. A barra sob cada amostra compara o seu número de píxeis com a cor mais usada numa escala de raiz quadrada, para que as cores pouco usadas continuem visíveis. Ao passar o cursor ou focar uma amostra surgem por baixo das cores o hexadecimal, um nome simples como Azeitona e a percentagem da imagem; a descrição da amostra acrescenta o número de píxeis. Os píxeis transparentes não contam para a percentagem. **Matiz** agrupa antes as cores por matiz. O botão de lista mostra uma lista compacta com o hexadecimal, o nome, a barra e a percentagem de cada cor; aí, o comprimento da barra é proporcional à percentagem. Acima de 256 cores, os nomes são omitidos. Ambas as escolhas ficam memorizadas.

Passar o ponteiro sobre uma amostra, focá-la ou abri-la escurece todas as outras cores na imagem, para ver onde essa cor é usada. **Escolher na imagem** transforma o ponteiro num conta-gotas: clique num píxel para abrir a sua cor. Prima Escape para deixar de escolher.

Clique numa amostra para abrir **Fundir em…** para essa cor, com a sua percentagem da imagem; passe o cursor sobre a percentagem para ver o número de píxeis. O botão ao lado do hexadecimal copia-o. Sugere numa só lista para onde os píxeis podem ir, com a cor mais próxima por ΔE (CIEDE2000, mais qualquer diferença de alfa) primeiro. A marca de dois círculos, **Vizinhas na imagem**, assinala as cores que partilham uma aresta com ela (num tom de desfocagem, as regiões entre as quais se encontra). Também pode clicar na imagem para escolher qualquer cor como destino. Enquanto houver um destino escolhido, a imagem pré-visualiza a fusão, com um pequeno grande plano antes/depois; nada muda até clicar em **Fundir em #…**, que é um único passo de Anular. Escape ou o botão de fechar descarta-a.

Para fundir várias cores de uma vez, escolha **Fundir várias cores** e selecione-as, ou mantenha Ctrl (⌘ no Mac) premido e clique em cada uma. Shift+clique seleciona tudo entre duas amostras. Depois escolha qual fica: **Fundir em #…** move todas as outras para lá num único passo de Anular.

**Recolorir…** abre **Editar cor** para qualquer cor nova. Use RGBA ou hexadecimal e aplique. Seis dígitos alteram RGB mantendo o alfa do seletor; oito incluem alfa explícito. Use transparência ou sufixo alfa explícito quando a opacidade importar.

![Substituição opaca recolore cada correspondência exata, alfa zero remove píxeis e uma fusão move os píxeis de uma cor para outra sem abrir buracos.](35_swatch_operations.svg)

| Ação | O que muda |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Aplicar cor opaca | Substitui todas as correspondências exatas RGB/alfa, incluindo regiões desligadas. |
| Aplicar alfa totalmente transparente | Remove correspondências da imagem visível e silhueta imprimível. Píxeis iguais no motivo também desaparecem. |
| Aplicar à amostra transparente | Substitui todos os píxeis transparentes, podendo criar fundo ou preencher buracos. |
| Fundir noutra cor | Move apenas os píxeis dessa cor para a cor e o alfa exatos do destino. Nada é requantizado, com qualquer número de cores: as outras cores, incluindo as parcialmente transparentes, ficam exatamente como estavam. Fundir na amostra transparente remove os píxeis. |
| Fechar / Escape | Descarta a edição não confirmada. |

Recolorir e fundir alteram todas as correspondências exatas em toda a imagem. Use [Preencher ou Borracha](loading-images#touch-up-pixels) para alteração local.

As instruções manuais ficam desativadas acima de 64 cores não transparentes. Menos cores podem simplificar mesmo abaixo disso, mas menos alvos não significam automaticamente menos trocas na pintura automática.

### Filamentos mais próximos

Clique numa amostra opaca e escolha **Filamentos mais próximos…** para listar os dez filamentos de referência mais próximos dessa cor segundo o ΔE (CIEDE2000), do mais próximo para o menos. As cores semitransparentes e transparentes não o oferecem. Os menus **Marca** e **Material** restringem a lista. As cores de referência são as cores ativas das paletas de fabricantes que transferiu, por isso transfira primeiro as marcas que consegue comprar.

Clique numa sugestão para a escolher para essa cor e clique novamente para a remover. Pode escolher filamentos para várias cores; **Filamentos escolhidos** lista-os e a imagem pré-visualiza-os todos em direto. **Aplicar** substitui cada píxel totalmente opaco de cada cor escolhida pela cor do seu filamento em resolução total, num único passo de anulação; os píxeis semitransparentes com o mesmo RGB ficam como estão. Enquanto uma ferramenta de retoque ou de bordas estiver aberta, a pré-visualização fica oculta e **Aplicar** espera até fechar a ferramenta. **Limpar** descarta as escolhas, tal como qualquer outra alteração à imagem. **Guardar como paleta** guarda as cores dos filamentos escolhidos, com os nomes da marca e da cor, como paleta personalizada; filamentos com a mesma cor hexadecimal são guardados uma só vez. As paletas marcadas e o número de cores ficam como estão, por isso marque a nova paleta na lista **Paleta** quando a quiser usar.

As cores de referência são amostras sRGB aproximadas das cartas de cores das marcas, não previsões de impressão calibradas. O ecrã, a espessura das camadas e as cores por baixo alteram o aspeto de um filamento impresso. Use as sugestões para pré-selecionar bobinas e depois verifique uma amostra impressa. Para cores previstas a partir dos seus próprios filamentos medidos, use a [Pintura automática](auto-paint).

## Limiares de brilho em direto

No cartão **Ferramentas**, abaixo de **Cores da imagem**, abra **Limiares de cor** para associar o brilho da imagem a 2–64 cores. Se a imagem já tiver 8 cores ou menos, o editor começa com essas cores, da mais escura para a mais clara. As imagens ainda não reduzidas começam com preto, cinzento e branco.

Arraste os triângulos de duas cores, mova o triângulo selecionado com as teclas de seta ou introduza limites de 1 a 255. Um píxel exatamente num limite fica na banda mais clara. Defina cada cor com a respetiva amostra ou campo hexadecimal, ou escolha uma paleta em **Paletas guardadas / de marca** para usar as cores da mais escura para a mais clara. Aumentar o **Número de cores** mantém as suas cores e mistura novas entre elas. Diminuí-lo mantém a cor mais clara e remove as cores imediatamente abaixo dela. Alterar o número, ou escolher uma paleta com outro número de cores, volta a distribuir os limites uniformemente. Um número escrito aplica-se quando prime Enter ou sai do campo; as setas do campo aplicam-no de imediato. **Distribuir limiares uniformemente** repõe os limites, e sempre que o editor abre eles começam uniformemente espaçados. A curva acima dos triângulos mostra que parte da imagem tem cada brilho. Clique numa depressão para levar até lá o triângulo mais próximo.

A pré-visualização reduzida atualiza-se enquanto move um triângulo. **Mostrar original** compara com a imagem ajustada antes de atribuir as bandas. **Aplicar limiares** confirma o resultado na resolução original, preserva os píxeis transparentes e parcialmente transparentes e cria um passo para desfazer. Incorpora os ajustes em direto e repõe os respetivos controlos, tal como **Aplicar** no painel de ajustes. **Cancelar** ou Esc descarta o rascunho e interrompe uma aplicação em curso.

Seguinte: [Remoção de pontilhamento e limpeza](dedithering-cleanup).
