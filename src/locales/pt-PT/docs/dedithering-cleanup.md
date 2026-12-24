---
title: Remoção de pontilhamento e limpeza
slug: dedithering-cleanup
order: 50
description: Remoção de pontilhamento, limpeza de cores e a pré-visualização por tamanho do bico com junção de zonas estreitas, e os seus efeitos em pontos isolados, contornos, transparência e detalhe imprimível.
---

# Remoção de pontilhamento e limpeza

**Remover pontilhamento** substitui píxeis com pouco apoio local por cores vizinhas. É uma passagem independente de limpeza, não um algoritmo de quantização nem uma simulação do que o bico imprime.

Use em padrões pontilhados com cores repetidas ou numa imagem reduzida com pontos isolados. Pode funcionar antes da quantização se a origem já tiver esses padrões, ou depois nas regiões reduzidas. Não é um filtro de ruído fotográfico: píxeis vizinhos de uma fotografia costumam ter cores exatas ligeiramente diferentes.

## Como se escolhe um píxel

![Os oito píxeis vizinhos votam pela cor exata. A intensidade define quantos iguais são necessários para manter o centro; cada passagem usa o resultado anterior.](36_dedither_neighbors.svg)

Cada píxel verifica oito vizinhos imediatos, incluindo diagonais. Se houver suficientes com **RGB e alfa exatamente iguais**, mantém-se. Caso contrário, adota a cor diferente mais frequente. Os empates seguem um padrão fixo baseado na posição de cada píxel, pelo que a mesma imagem com as mesmas definições produz sempre o mesmo resultado.

Só se usam cores vizinhas existentes, incluindo píxeis transparentes. Não são combinadas numa média para criar outra tonalidade.

## Intensidade

**Intensidade** é o número de vizinhos iguais necessário para manter o píxel original. Intervalo **1 a 9**; predefinição **4**.

| Exemplo | Resultado |
| ------------------------------------ | ------------------------------------------------------------ |
| Nenhum vizinho igual | Muda se existir outra cor vizinha, mesmo com intensidade 1. |
| Três vizinhos iguais | Mantém-se com intensidade 3; pode ser substituído com intensidade 4. |
| Centro e oito vizinhos iguais | Mantém-se mesmo com intensidade 9 porque não existe vizinho diferente. |

Valores baixos tendem a preservar detalhe; valores altos tornam mais píxeis elegíveis para substituição. Com apenas oito vizinhos, a intensidade 9 não atinge o limiar de conservação. É uma definição agressiva de contornos, não um raio maior. Píxeis nas margens têm também menos vizinhos.

## Passagens

**Passagens** repete a limpeza **1 a 10** vezes, com **1** por predefinição. Cada passagem lê todo o resultado anterior. Passagens extra podem remover pontos persistentes, mas também mover contornos, quebrar ligações estreitas ou apagar texto pequeno.

As setas individuais repõem intensidade 4 ou passagens 1. A reposição do painel repõe ambos. Nenhuma restaura a imagem anterior; use Anular para isso.

## Aplicar e examinar

Remover pontilhamento lê a imagem ajustada e depois incorpora os ajustes em direto e repõe os respetivos controlos, tal como **Aplicar** nos Ajustes.

1. Comece com uma passagem. A intensidade predefinida é 4; experimente menos quando o detalhe fino importa. As duas miniaturas por baixo dos controlos mostram um pedaço ampliado da sua imagem, antes e depois, e acompanham os controlos.
2. Clique em **Aplicar** e examine contornos, letras e bordos transparentes com grande ampliação.
3. Anule antes de comparar outra definição na mesma imagem inicial. Anular não recupera os controlos deslizantes, por isso, se os usar, clique primeiro em **Aplicar** nos Ajustes.

Cliques repetidos em Aplicar continuam a limpar a imagem já limpa. Não são comparações independentes com a original.

## Limpar cores

O cartão **Cores da imagem** tem uma linha **Limpar cores** por baixo das amostras. As duas ações trabalham sobre a imagem reduzida atual, por isso use-as depois de **Reduzir cores** → **Aplicar**. Precisam de 256 cores ou menos, e cada uma é um único passo de **Anular**. Ao contrário da remoção de pontilhamento, são executadas depois da quantização.

- **Limpar contornos** atribui os tons de desfocagem e suavização à zona ou linha a que pertencem, para que um contorno passe a ser um tom contínuo em vez de uma rampa de cores intermédias. Só usa cores que já existem na imagem, e a mesma imagem dá sempre o mesmo resultado. A nota por baixo dos botões mostra quantas cores restam, divididas em cores de zona e cores de linha.
- **Juntar cores pequenas…** abre uma ajuda que junta cada cor que ocupa menos do que a percentagem escolhida da imagem (por predefinição **0,5%**) à cor restante mais próxima. Antes de juntar, mostra quantas cores vão restar, e o botão de juntar quantas se juntam. O ⓘ ao lado de «Manter linhas finas» indica porque é que uma cor pequena fica: não há nada parecido, é uma linha fina, ou absorveu cores mais pequenas e passou o limite. Escape fecha a ajuda. A percentagem conta só os píxeis opacos; as zonas transparentes não contam.

Com **Manter linhas finas** ativo (predefinição), as cores que formam linhas finas ficam mesmo quando são pequenas, por isso os contornos e as madeixas mantêm-se. Também fica uma cor pequena sem nada parecido na imagem, como um olho pequeno ou um reflexo. Desative Manter linhas finas para juntar também os tons das linhas.

Depois, verifique os contornos com bastante zoom. Limpar contornos coloca cada píxel misturado de um dos lados da sua borda, por isso os contornos grossos podem ficar um pouco mais carregados e pormenores minúsculos entre duas cores podem mudar. Use Anular para comparar.

## Pré-visualização por tamanho do bico

Em 2D, abra **Pré-visualização por tamanho do bico** no cartão **Ferramentas**. Mostra duas pré-visualizações da imagem ao seu tamanho de impressão, lado a lado, começando com uma largura de linha de **0,42 mm** e de **0,21 mm**. O tamanho inicial é a largura visível da imagem vezes o **Tamanho do píxel** das [Definições de impressão 3D](3d-mode). A pré-visualização nunca altera a imagem, o histórico de anular nem as definições de impressão; só **Juntar zonas estreitas** (abaixo) edita a imagem. Se o [perfil de impressão](3d-mode#print-profiles) escolhido definir uma largura de linha, a primeira pré-visualização começa com ela.

É uma **estimativa geométrica**, não um percurso fatiado. Só considera as zonas de cor da imagem, o tamanho de impressão e a largura de linha. A extrusão, as paredes, o enchimento e a mistura de cores não são modelados, por isso confirme o resultado no seu fatiador.

- **Impressão estimada** mantém as partes de cada zona de cor que são pelo menos tão largas como a linha e depois deixa-as crescer até preencherem a imagem. As zonas mais estreitas do que a linha ficam com a cor de uma vizinha mais larga e os cantos vivos arredondam. Uma cor nunca salta um espaço transparente, e as zonas estreitas sem uma vizinha mais larga (rosa em **Demasiado estreito**) aparecem esbatidas. Se nada for largo o suficiente, a pré-visualização indica-o em vez de adivinhar.
- **Original** mostra a imagem tal como está agora, para comparar.
- **Demasiado estreito** escurece tudo o que é largo o suficiente e assinala o resto. As zonas **âmbar** estão junto a uma cor mais larga que provavelmente as absorverá. As zonas **rosa** não têm vizinha mais larga e podem imprimir finas, interrompidas ou nem imprimir. As percentagens contam píxeis visíveis, não a probabilidade de a impressão falhar.
- **Juntado** mostra a imagem tal como **Juntar zonas estreitas** a deixaria, com a **Regra de junção** escolhida.

Ambas as pré-visualizações partilham a mesma **Largura** e **Altura** de impressão, a mesma vista e a mesma regra de junção; a largura e a altura mantêm a proporção da imagem. Cada pré-visualização tem a sua própria **Largura de linha**. **Usar o tamanho de impressão 3D** repõe o tamanho inicial.

O tamanho é medido na parte visível da imagem. As margens transparentes ficam de fora, mas os píxeis de contorno ligeiramente semitransparentes contam. As imagens grandes são pré-visualizadas com cerca de um milhão de píxeis quadrados para que a pré-visualização se mantenha fluida; as linhas mais finas do que um píxel da pré-visualização ficam com um píxel de largura, por isso continuam a aparecer como demasiado estreitas. Quando um píxel da pré-visualização tem pelo menos meia linha, uma nota avisa que os detalhes mais finos podem faltar.

### Juntar zonas estreitas

**Juntar zonas estreitas** edita a imagem para que as zonas demasiado estreitas para a linha fiquem com uma cor vizinha. Uma zona é uma área contínua de uma única cor exata. É demasiado estreita quando nenhum ponto no seu interior tem espaço para a linha inteira, o mesmo teste de **Demasiado estreito**. Clique na pré-visualização cuja largura de linha quer usar, confirme a vista **Juntado** e depois clique em **Juntar zonas estreitas (… mm)** no fundo da caixa de diálogo.

Escolha uma **Regra de junção**:

- **Cor mais próxima**: cada píxel estreito fica com a cor mais larga mais próxima em que toca, medida através da zona estreita. Uma linha fina entre duas cores divide-se entre elas, de forma muito parecida com **Impressão estimada**.
- **Cor mais semelhante**: cada zona estreita fica, por inteiro, com a cor mais larga em contacto que mais se parece com ela. Em caso de empate, ganha a cor que partilha a borda mais longa.

Só as zonas âmbar mudam. As zonas rosa não tocam em nenhuma cor mais larga e ficam como estão. As cores nunca atravessam um espaço transparente, e a própria transparência nunca muda. A junção é feita uma vez: uma zona estreita que só toca noutras zonas estreitas mantém-se, mesmo que a vizinha tenha sido juntada, por isso repeti-la pode juntar um pouco mais. A mesma imagem e as mesmas definições dão sempre o mesmo resultado.

A junção trabalha sobre todos os píxeis da imagem, com os ajustes em direto incorporados, tal como **Aplicar** no painel de ajustes. É um único passo de **Anular** e espera até a quantização, a remoção de pontilhamento ou outra edição da imagem terminar. As imagens grandes são pré-visualizadas a um tamanho reduzido, por isso o resultado pode diferir ligeiramente da vista **Juntado**. As imagens com mais de 16,8 megapíxeis (4096 × 4096), margens transparentes incluídas, não podem ser juntadas: reduza-as primeiro com **Redimensionar imagem**, usando o método **Nítido** se as cores já estiverem reduzidas.

## Efeito na impressão

Remover píxeis isolados de outra cor pode eliminar ilhas minúsculas, mas também detalhe desejado. O alfa participa na votação, pelo que a limpeza pode aumentar ou diminuir a silhueta e abrir ou fechar buracos.

Trabalha em **píxeis da imagem**, não milímetros. Um detalhe de três píxeis a 0,1 mm/píxel ocupa 0,3 mm antes de decisões posteriores de malha ou laminador. Não existe entrada de diâmetro de bico. Use a [Pré-visualização por tamanho do bico](#nozzle-size-preview), os [controlos 3D de detalhe imprimível](3d-mode#printable-detail) e a pré-visualização do seu laminador para verificar detalhes físicos.

## Remoção de pontilhamento e pontilhamento de altura

| Ferramenta | Onde | O que muda |
| ---------------- | ---------------- | -------------------------------------------------------------------------------- |
| Remover pontilhamento | 2D | Regiões de cor exata e possivelmente o contorno transparente da imagem. |
| Pontilhamento de altura | Pintura automática em 3D | Padrão de alturas de superfície gerado para aproximar cores-alvo. |

Usar uma não ativa a outra. Não aplique a limpeza se pretender preservar arte de píxeis ou pontilhismo intencional.

Seguinte: [Modo 3D](3d-mode).
