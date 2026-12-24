---
title: Modo 3D
slug: 3d-mode
order: 60
description: Dimensões físicas, empilhamentos manuais de cor, malhas e controlos de pré-visualização.
---

# Modo 3D

O modo 3D transforma cores em camadas físicas. Prepare a imagem em 2D, escolha dimensões e método de impressão e clique em **Gerar modelo 3D**. Alterar uma definição não regenera automaticamente o modelo mostrado.

Use **Pintura automática** para prever misturas dos filamentos reais e encontrar um empilhamento. Use **Manual** para escolher ordem e espessuras. Num início de raiz, o 3D abre em **Pintura automática**; depois, o Kromacut memoriza o último usado. Nenhum controla a impressora: exporte e verifique no laminador.

## Definições de impressão 3D

O cartão mostra **Tamanho do píxel** e **Largura de linha** e, a seguir, **Altura de camada** e **Primeira camada**, numa grelha de dois por dois com cada unidade dentro do respetivo campo. Numa barra lateral estreita, os campos ficam numa única coluna. Passe o rato ou toque no ⓘ junto de **Malha suavizada** para uma breve explicação do que faz.

| Controlo | Efeito no modelo | O que verificar |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Tamanho do píxel** | Milímetros por píxel nas duas direções horizontais. | A linha **Modelo** sob os campos estima largura, altura e profundidade antes da geração. |
| **Altura de camada** | Passo vertical normal de alturas e trocas. | Corresponda ao laminador. Camadas menores dão alturas mais finas, não extrusões mais estreitas. |
| **Primeira camada** | Primeiro passo acima da placa. | Corresponda separadamente. A primeira cor deve ter pelo menos a maior das alturas normal e inicial. |
| **Largura de linha** | Extrusão usada nas verificações de detalhe e pontilhamento de altura. | Corresponda à linha prevista no laminador, não ao bico nem ao píxel. Não muda o perfil da impressora. |
| **Malha suavizada** | Transforma fronteiras em degraus em contornos ligados suaves. | Muda geometria exportada, não só luz. Não acrescenta detalhe nem passa a ferro a superfície. |
| **Trocas de filamento** | Indica como a impressora troca de filamento. Com **À mão**, o 3MF faz uma pausa em cada troca. | Muda o 3MF, não o modelo, por isso não é preciso reconstruir. Consulte [Pausas para trocas à mão](generating-exporting-output#pauses-for-swaps-by-hand). |
| **Repor** | Repõe 0,1 mm/píxel, camadas de 0,12 mm, primeira de 0,2 mm, largura de 0,42 mm e suavização desligada. | Também repõe espessuras manuais mínimas, preservando a ordem. As trocas de filamento voltam a **Automático**. |

### O tamanho do píxel não é o do bico

Uma imagem de 1000 píxeis de largura a **0,1 mm/píxel** produz cerca de **100 mm**. A **0,2 mm/píxel**, mede cerca de **200 mm** com os mesmos píxeis. Margens exteriores transparentes não contam.

![A mesma grelha cresce fisicamente quando aumenta o píxel; redimensionar a imagem muda o número de píxeis.](10_physical_size.svg)

_Esquema. Tamanho XY, resolução e largura de extrusão são controlos separados._

Para manter 100 mm com 2000 píxeis, use **0,05 mm/píxel**. Mais píxeis descrevem contornos mais finos, mas continua a existir limite de extrusão. Defina **Largura de linha** em **Definições de impressão 3D** e use a [vista de detalhe imprimível](auto-paint#printable-detail).

Aumentar o píxel não reduz a contagem nem torna a malha intrinsecamente mais barata. Para aligeirar, redimensione ou recorte em [2D](loading-images), ou simplifique a paleta.

### Largura de linha efetiva

Copie a largura de extrusão prevista para **Largura de linha**. Aceita 0,1–2 mm. Repor **Definições de impressão 3D** recupera 0,42 mm e os restantes valores. Editar não muda o perfil da impressora.

A pintura automática usa-a para avisos, limpeza opcional de pontos e blocos de pontilhamento. Os controlos de inspeção/omissão ficam em [Pintura automática](auto-paint#printable-detail). Avisos não significam que o detalhe será removido ou não possa imprimir.

### Alturas de camada e fronteiras válidas

Com **primeira camada de 0,20 mm** e **normais de 0,08 mm**, os topos ficam a 0,20, 0,28, 0,36 e 0,44 mm, não 0,08, 0,16, 0,24 e 0,32 mm. O Kromacut reconcilia espessuras com esta grelha.

Se a **Primeira camada** for mais fina do que a **Altura de camada**, o Kromacut usa em vez disso uma camada normal como primeira camada, e uma nota sob os campos indica-o. Com uma primeira camada de 0,10 mm e camadas normais de 0,30 mm, os topos das camadas ficam em 0,30, 0,60 e 0,90 mm. O modelo, as instruções de impressão e as definições do laminador no 3MF usam todos esta primeira camada, por isso cada mudança de cor começa numa camada do laminador. Num STL, defina a primeira camada do laminador para o mesmo valor.

Mudar **Altura de camada** repõe espessuras manuais no novo passo e aplica o mínimo da primeira cor. Mudar **Primeira camada** repõe a primeira cor no novo mínimo. Defina antes de afinar e reveja o plano se mudar.

Os campos aceitam gamas amplas: 0,01–10 mm/píxel para tamanho, 0,01–10 mm para camada e 0–10 mm para primeira. São limites de entrada, não recomendações; a primeira cor respeita sempre o mínimo físico. Use valores suportados por bico, material e laminador. Uma altura mais fina muda receitas disponíveis, não torna a calibração antiga automaticamente compatível.

### Perfis de impressão

Um **perfil de impressão** guarda uma vez as definições do teu slicer e escreve-as em cada 3MF. Sem ele, o slicer abre o ficheiro com uma impressora **Kromacut** genérica e valores de fábrica em vez das tuas definições habituais.

1. No teu slicer, prepara um projeto qualquer com a impressora e o processo habituais e guarda-o como 3MF.
2. Em **Definições de impressão 3D**, clica em **Guardar** ao lado de **Sem perfil de impressão**.
3. Clica em **Ler de um projeto do slicer** e escolhe esse ficheiro. Dá um nome ao perfil e guarda-o.

O 3MF abre então com as tuas próprias predefinições de impressora e processo, e só mudam as definições preenchidas aqui. Todas as definições são opcionais: uma vazia mostra **Do slicer** e mantém o valor da tua predefinição. Os perfis novos começam com 1 perímetro e 100% de preenchimento, que tornam sólidas as camadas de cor. Os filamentos sem predefinição própria usam a do primeiro filamento desse projeto.

Funciona no Bambu Studio, no OrcaSlicer e no Snapmaker Orca, se as predefinições estiverem instaladas no slicer que abre o ficheiro. O Bambu Studio ignora um perfil que não indica predefinições. Os ficheiros STL, as impressões de calibração e o PrusaSlicer não usam perfis de impressão.

Escolher um perfil também define **Altura de camada**, **Primeira camada** e **Largura de linha**, quando o perfil os inclui. Podes continuar a editá-los; **Guardar** mantém a alteração no perfil. O menu **⋯** edita, duplica e elimina perfis, e partilha-os como ficheiros `.kprint`. Um projeto mantém o perfil com que foi guardado.

Um perfil também pode ter a tua **Mesa**, lida do mesmo ficheiro ou escrita à mão. A pré-visualização 3D desenha-a à volta da impressão e avisa quando a impressão não cabe, mesmo rodada 90°. As transferências não mudam.

## Modo Manual

**Alturas das faixas de cor** lista as **Cores da imagem** não transparentes. Cada linha tem pega, amostra, controlo de espessura e a espessura em camadas e mm. O valor é a espessura da sequência, não a altura absoluta do topo. Pode abranger várias camadas do laminador.

![Três sequências formam alturas acumuladas; aumentar uma inferior eleva todas as superfícies seguintes.](11_manual_layers.svg)

_Corte esquemático. Uma superfície posterior contém as sequências anteriores por baixo._

Por exemplo, preto **0,20 mm**, vermelho **0,16 mm** e branco **0,08 mm**, com camadas de 0,08 mm: regiões pretas terminam a 0,20 mm, vermelhas a 0,36 mm e brancas a 0,44 mm. Vermelho começa na camada 2 e branco na 4. Confirme instruções e interpretação do laminador antes de imprimir.

### Reordenar cores

Arraste linhas de cima para baixo pela ordem de impressão. A primeira começa na placa. As seguintes imprimem sobre anteriores só onde necessário, formando relevo. Mover uma cor muda suporte, altura de superfície e trocas. Ao passar para primeiro lugar, sobe ao mínimo inicial se preciso. O botão de ordenação coloca todas as cores do escuro ao claro, do claro ao escuro ou por uso, e mantém o número de camadas de cada uma.

Vista e exportação manuais usam cores da imagem, não o modelo HD. Vermelho fino sobre preto pode imprimir mais escuro que a amostra, mesmo que a vista seja vermelha. Escolha materiais e espessuras em conformidade.

### Ajustar e repor espessuras

Arraste e solte para confirmar. Ou clique na altura e escreva-a: ajusta-se a camadas inteiras. Sequências posteriores avançam por **Altura de camada**. A primeira parte do mínimo e acrescenta passos normais. Aumentar uma inferior eleva todas as superfícies e trocas seguintes, não apenas zonas onde a cor continua visível. **Camadas por cor**, no topo, dá a todas as cores o mesmo número de camadas.

Repor **Alturas das faixas de cor** ordena do escuro ao claro por luminância e atribui mínimos. Difere de repor **Definições de impressão 3D**, que também altera parâmetros físicos mas preserva a ordem.

Controlos manuais e instruções suportam **64 cores**. Reduza paletas maiores em 2D. Píxeis totalmente transparentes não criam material, não um suporte branco. Ilhas opacas desligadas permanecem peças separadas salvo se a imagem as ligar.

## Malha suavizada

Desligada, os contornos seguem a grelha quadrada. Ligada, fronteiras conectadas tornam-se geometria suavizada e soldada. A diferença é exportada, não um filtro visual.

Suaviza os contornos do modelo na pré-visualização e nas exportações. Média mantém a suavização original. Reconstrua para aplicar.

| Intensidade | Utilização |
| --- | --- |
| **Nenhuma** | Pixel art, contornos exatos da grelha ou geração mais rápida. |
| **Mínima** | Limpeza ligeira dos cantos irregulares. |
| **Média** | O resultado familiar da opção anteriormente ativada. |
| **Intensa** | Suavização mais forte dos contornos e degraus restantes, com o mesmo limite de deslocação de Média. |

A deslocação mantém-se abaixo de meio píxel. Reconstrua o modelo e verifique a pré-visualização no slicer. As definições antigas ligada/desligada passam a Média/Nenhuma.

![Contornos diagonais escalonados e suavizados comparados na mesma grelha.](12_smooth_boundaries.svg)

_Comparação esquemática, não simulação do laminador._

Use para curvas ou diagonais demasiado escalonadas. Deixe desligada para arte de píxeis intencional ou bordos de grelha exatos. Nenhuma escolha repara detalhes demasiado pequenos nem inventa resolução ausente.

Malha suavizada também funciona com [Pintura plana](flat-paint). Ambas as orientações mantêm uma placa plana e limites partilhados entre cores; escolha uma intensidade e gere novamente para a aplicar.

## Pintura automática

Aceita cores reais e **Distância de ocultação (HD)**, prevê misturas e mapeia cores para alturas imprimíveis. Consulte [Controlos de pintura automática](auto-paint) para filamentos, correspondência, detalhe e confiança.

O cartão agrupa as definições em **Filamentos**, **Tamanho**, **Correspondência de cores**, **Método de impressão** e **Otimizador**. **Camada de base** e **Material oculto** ficam juntos acima de **Otimizador**. Passe o cursor sobre o ⓘ junto a uma definição ou toque nele para ver uma breve explicação. Nela, **Saber mais** abre a secção correspondente do guia.

## Calibrar a distância de ocultação

**Calibrar**, sob os filamentos, abre **Distância de ocultação**, **Prova de paleta** e **Matriz de empilhamentos**. Siga [Fluxos de calibração](calibration-workflows) para impressão/registo ou [Teoria da calibração](calibration-theory) para o modelo ótico.

## Perfis de filamentos

Guardam conjuntos nomeados e evidências compatíveis. Edições por guardar não regressam automaticamente ao perfil selecionado. Consulte [Filamentos e perfis](auto-paint#filament-profiles) e [Ficheiros de perfil](settings-and-controls#filament-profile-files).

### Perfis da comunidade

**Importar perfil → Perfis da comunidade…** transfere perfis de filamento partilhados por outros utilizadores, como **Snapmaker U1 · SnapSpeed PLA** com empilhamentos medidos a 0,08 mm. Consulte [Perfis da comunidade](auto-paint#community-profiles).

## Altura máxima

O limite encurta transições em fronteiras válidas, mas não remove a fundação opaca, a menos que esteja definida uma **Camada de base**. Consulte [Altura máxima](auto-paint#max-height), incluindo a ressalva do suporte transparente.

## Detalhe imprimível

Defina **Largura de linha** nas **Definições de impressão 3D** e use **Pré-visualizar** para regiões finas. **Omitir pontos isolados de cor** substitui opcionalmente cores usadas só em pontos pequenos fechados, mantendo linhas e detalhes ligados. Avisos e contagens reais de omissão aparecem separados. Consulte [Detalhe imprimível](auto-paint#printable-detail).

## Correspondência de cores melhorada

Procure ordens de materiais com repetições e escolha em **Detalhe** como o sombreado é tratado: **Manter sombreado**, **Cores mais próximas**, **Pontilhamento** ou **Separação de cores**. Consulte [Correspondência de cores melhorada](auto-paint#enhanced-color-matching).

## Pintura plana

Crie placa multimaterial em vez de relevo, de face para baixo com suporte ou para cima sem ele. Leia [Pintura plana](flat-paint) antes de exportar, pois direção de observação e atribuições importam.

## Definições do otimizador

**Algoritmo**, **Prioridade das regiões**, **Zona importante**, **Detalhe das transições** e **Semente** ajustam correspondência, não velocidade de impressão. Consulte [Definições do otimizador](auto-paint#optimizer-settings).

## Zonas de transição e confiança

Depois de a Pintura automática concluir o cálculo, alterne o painel direito entre **Modelo 3D** e **Resultados**. Uma pequena etiqueta **Desatualizado** assinala um modelo que já não corresponde às definições e indica o que mudou; nunca bloqueia o modelo. Zonas descrevem sequências físicas; confiança descreve evidência e limitações, não exatidão medida. Consulte [Vista de resultados](auto-paint#results-view) e [Ler o resultado](auto-paint#transition-zones-and-confidence).

## Prova de paleta

Compare uma amostra impressa com cores escolhidas e registe candidatos correspondentes. Consulte [Fluxos de calibração](calibration-workflows#palette-proof-compare-artwork-colors).

## Matriz de empilhamentos

Fotografe uma placa de receitas guardada, verifique alinhamento e guarde cores medidas para empilhamentos compatíveis. Consulte [Fluxos de calibração](calibration-workflows#stack-matrix-photograph-known-recipes).

## Controlos de pré-visualização

Arraste com o botão principal para rodar, use roda para ampliar e botão secundário para deslocar. A câmara nunca altera dimensões físicas. A grelha sob o modelo tem quadrados de 10 mm em impressões até 400 mm. Ao lado do modelo há uma imagem pequena da sua imagem 2D; feche-a com o **✕** e volte a abri-la no mesmo canto. Deixe o rato parado sobre a impressão para ver a camada, a altura e o filamento nesse ponto.

**Inclinada**, **De cima**, **De frente** e **De baixo** passam diretamente para uma vista. **De baixo** mostra a imagem de uma impressão de pintura plana com a face para baixo. Arrastar para o lado roda a impressão sobre a base. **Ajustar o modelo à vista** ajusta a última vista escolhida. A largura e a profundidade estão escritas ao longo das margens da impressão. **Ecrã inteiro** oculta as definições; prima Escape para as recuperar. Clique na imagem pequena para ver a imagem 2D em grande sobre o modelo. Faça duplo clique num ponto do modelo para o centrar e aproximar; faça duplo clique ao lado do modelo para o ajustar de novo.

A câmara mantém-se junto ao modelo, mas no exterior, em ambas as projeções. O zoom ortográfico é limitado para que a câmara também permaneça no exterior ao mudar para Perspetiva.

| Controlo | Utilidade | Efeito na impressão |
| ------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| **Cor fiel** | Comparar amostras sem iluminação de cena nem mapeamento tonal cinematográfico. | Só vista. Depende do modelo e ecrã; não valida calibração. |
| **Sombreado** | Examinar relevo iluminado e forma. | Só vista; a luz muda a cor aparente. |
| **Transparente** | Ver camadas sobrepostas. | Só vista; não torna o filamento transparente. |
| **Aramado** | Examinar arestas coloridas por camada. | Só vista; não são trajetórias de extrusão. |
| **Altura** | Ver melhor um relevo baixo, no menu de vista. | Apenas pré-visualização. As exportações mantêm a altura real. |
| **Cores da pré-visualização** | Escolher entre **Cores misturadas** simuladas e **Cores dos filamentos** físicas. | Só vista. Exportações mantêm materiais reais. |
| **Alternar câmara** | Perspetiva com profundidade ou alinhamento ortográfico sem encurtamento. | Só vista. O ângulo de visão e a ampliação mantêm-se entre modos. |
| **Anular / Refazer** | Percorrer histórico partilhado da imagem. | Não anula campos 3D nem filamentos. Regenere após mudar imagem. |
| **Guardar uma imagem** | Transferir o modelo tal como o vê num PNG com fundo transparente, recortado ao seu tamanho. Pode manter o fundo, acrescentar a mesa e as medidas ou duplicar a resolução. | Nenhum. |
| **Transferir** | Exportar STL ou 3MF gerado. | Usa o último modelo, não definições laterais por aplicar. |

Modo de vista e a escolha **Cores misturadas** / **Cores dos filamentos** são recordados. **Cores da pré-visualização** só aparece para um modelo automático gerado.

## Pré-visualização de camadas

Arraste as pegas inferior e superior da barra para isolar alturas. As posições encaixam na grelha de camadas. Passe sobre segmentos para informação de início ou troca. **Reproduzir camadas** empilha a impressão camada a camada, e a barra indica a camada atual e o respetivo filamento. Os números sob a barra são as camadas onde o filamento muda. As setas junto à reprodução avançam ou recuam uma camada. O número ao lado é a velocidade de reprodução: 1×, 2× ou 4×. **Mostrar só uma camada**, no fim da barra, oculta todas as outras; a reprodução, as setas e as pegas percorrem-nas então.

Foca uma pega e usa as setas para avançar uma camada impressa de cada vez. Shift+seta ou Page Up/Down avança dez camadas; Home/End vai até um limite do intervalo. As pegas não podem cruzar-se.

![As pegas ocultam camadas para inspeção, mas a exportação mantém o modelo completo.](19_preview_only.svg)

_Esquema. Ocultar no ecrã nunca elimina da exportação._

A pintura plana tem faixa simples, pois vários materiais ocupam uma camada. Rode por baixo da disposição predefinida para ver a imagem.

Um cálculo falhado pode deixar a geração anterior visível. Não o considere prova de sucesso das novas definições. As instruções usam o instantâneo gerado quando existe. Resolva o erro, regenere, examine e exporte.

Seguinte: [Controlos de pintura automática](auto-paint), [Pintura plana](flat-paint) ou [Geração e exportação](generating-exporting-output).
