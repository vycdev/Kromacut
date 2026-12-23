---
title: Início rápido
slug: quick-start
order: 20
description: Uma primeira utilização prática, da imagem à exportação.
---

# Início rápido

Este guia percorre um projeto habitual, do carregamento da imagem à exportação.

## Carregar ou importar uma imagem

Sem nenhuma imagem carregada, a vista 2D mostra uma zona para largar. Arraste uma imagem para lá ou clique em **Escolher imagem**. Para explorar primeiro, clique em **Experimentar um exemplo** para carregar o logótipo do Kromacut. Mais tarde, o botão **Escolher ficheiro** na barra da pré-visualização inicia um novo projeto com outra imagem. Se a imagem atual ou o seu histórico de anulação tiver alterações por guardar, o Kromacut pergunta primeiro se pretende **Guardar projeto…**, **Não guardar** ou **Cancelar**.

Depois, use a roda do rato para ampliar e arraste a pré-visualização para a deslocar. Se houver transparência, aparece um padrão de xadrez por trás. O botão do fundo muda-o para branco, preto ou liso.

## Ajustar a imagem

Em **2D**, use **Ajustes** antes de reduzir cores. Exposição, contraste, altas luzes, sombras, brancos, pretos, saturação, vivacidade, matiz, temperatura, tonalidade e claridade podem alterar as cores encontradas pelas ferramentas de paleta. Um **Estilo** no topo, como **Sépia**, recolore toda a imagem com um clique.

Clique em **Aplicar** no painel Ajustes para incorporar os ajustes atuais na imagem antes de reduzir cores, gerar geometria 3D ou transferir. Os ajustes em direto são apenas uma pré-visualização, não uma atualização da imagem de origem. Consulte [Ajustes de imagem](image-adjustments) para exemplos antes/depois e comportamento de reposição.

## Redimensionar se necessário

Se a imagem for muito maior do que o detalhe a imprimir, use **Redimensionar imagem** para a reduzir por percentagem antes de reduzir cores. Isto diminui as dimensões reais em píxeis, podendo acelerar a geração 3D e facilitar o dimensionamento físico. Use o método predefinido **Suave** para fotografias antes de reduzir cores; **Nítido** nunca acrescenta uma cor, pelo que é adequado a uma imagem cujas cores já estão reduzidas.

## Reduzir cores

Em **Reduzir cores**:

1. Deixe **Paleta** em **Auto**, salvo se já tiver uma paleta específica em mente.
2. Comece com **Número de cores** em **16**. Diminua para menos regiões de origem ou aumente se faltar detalhe. Na pintura automática, este número não corresponde a bobinas nem a trocas.
3. Deixe **Algoritmo** na opção predefinida **K-means**. É o ponto de partida recomendado para a maioria das imagens.
4. Clique em **Aplicar**.

Examine o resultado em **Cores da imagem**. Passe o ponteiro sobre uma amostra para ver onde a sua cor é usada, ou clique numa para a fundir numa cor vizinha ou semelhante, como um tom de desfocagem solto no contorno. **Recolorir…** muda-a para qualquer cor; use Borracha ou alfa zero (totalmente transparente) para retirar píxeis da silhueta.

## Remover pontilhamento ou limpar

Se a redução deixar pontos isolados, use **Remover pontilhamento** como passagem de limpeza. É particularmente útil porque píxeis soltos na imagem 2D podem tornar-se pequenos elementos geométricos individuais em 3D.

Comece com **Intensidade** e **Passagens** predefinidas e clique em **Aplicar**. Aumente as passagens apenas se uma deixar demasiados píxeis isolados.

Para verificar se as linhas finas e as zonas pequenas são suficientemente largas para imprimir, abra a **Pré-visualização por tamanho do bico**. Aí, **Juntar zonas estreitas** atribui uma cor vizinha às zonas demasiado estreitas para a largura de linha. Consulte [Pré-visualização por tamanho do bico](dedithering-cleanup#nozzle-size-preview).

## Ativar o modo 3D

Clique em **Modelo 3D**. Defina primeiro os parâmetros básicos:

- **Tamanho do píxel** controla a largura e profundidade físicas de cada píxel.
- **Altura de camada** deve corresponder à que pretende usar no laminador.
- **Primeira camada** deve corresponder à definição do laminador.
- **Malha suavizada** pode suavizar fronteiras ligadas de cor para uma geometria mais lisa.

## Escolher Pintura automática ou Manual

Num início de raiz, o 3D abre em **Pintura automática**. O Kromacut memoriza se usou por último **Pintura automática** ou **Manual**. As versões anteriores guardavam **Manual** assim que abriam, por isso, se já usou o Kromacut, o 3D pode abrir em **Manual** até escolher **Pintura automática** uma vez.

Use **Pintura automática** para o Kromacut planear o empilhamento físico. Parte dos filamentos reais em vez das amostras reduzidas e usa a cor e a **Distância de ocultação (HD)** de cada um — a profundidade a que oculta o que está por baixo — para estimar o aspeto das camadas empilhadas.

Use **Manual** para controlar diretamente as cores reduzidas. Este modo usa as amostras de **Cores da imagem**: arraste-as para a ordem de impressão desejada e use cada controlo deslizante para decidir a espessura contribuída. É uma boa opção se já souber a ordem ou trabalhar com uma paleta pequena e simples.

Numa primeira utilização:

1. Adicione os filamentos que realmente pretende usar. Se a lista estiver vazia, pode antes transferir a partir dela um perfil da comunidade e depois retirar as cores que não possui. **Adicione filamentos para gerar**, no topo da barra lateral, abre a mesma lista. Consulte [Perfis da comunidade](auto-paint#community-profiles).
2. Defina a cor de cada um com a maior exatidão possível.
3. Defina a **HD**. Clique no chip de estado do filamento: **Estimar HD a partir da cor** serve para experimentar e **Converter de TD…** converte uma TD convencional (≈10 vezes a HD); distâncias calibradas costumam dar melhores resultados.
4. Deixe inicialmente **Altura máxima** em **Auto**.
5. Deixe **Correspondência de cores melhorada** ativada com **Detalhe** em **Manter sombreado**. Experimente **Cores mais próximas** se as cores exatas importarem mais do que o sombreado, ou **Separação de cores** para logótipos e letras.

Após o cálculo, verifique zonas de transição e detalhes de confiança antes de exportar. Baixa confiança costuma indicar falta de uma cor útil, necessidade de calibrar HD ou uma altura máxima demasiado restritiva.

## Gerar e exportar

Clique em **Gerar modelo 3D**. Quando aparecer, use **Pré-visualização de camadas** para examinar a construção de baixo para cima.

Depois de gerar o modelo, **Transferir 3MF** ocupa o lugar de **Gerar modelo 3D** até alterar uma definição. Para um STL, abra o menu de transferência na barra de pré-visualização e escolha **Transferir STL**. Copie depois as **Instruções de impressão** para ter a cor inicial, camadas de troca e definições recomendadas do laminador.

Na aplicação de ambiente de trabalho, **Abrir no laminador**, no mesmo menu, exporta o 3MF e abre-o diretamente no seu laminador. Se guardar um laminador específico em vez de **Predefinição do sistema**, a opção do menu mostra o respetivo nome, por exemplo **Abrir no Bambu Studio**. Consulte [Guardar e cancelar](generating-exporting-output#saving-and-cancelling).

Seguinte: [Modo 3D](3d-mode), [Pintura automática](auto-paint) ou [Geração e exportação](generating-exporting-output#before-you-export).
