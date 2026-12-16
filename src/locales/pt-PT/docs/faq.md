---
title: Perguntas frequentes
slug: faq
order: 100
description: Respostas breves às perguntas comuns sobre o Kromacut.
---

# Perguntas frequentes

## O que é a distância de ocultação?

A distância de ocultação, ou **HD**, é o parâmetro de opacidade frontal, em mm, usado pela pintura automática para estimar o aspeto das camadas empilhadas. Com espessura igual à HD, o modelo básico conserva 10% da influência da cor inferior. O ponto em que a diferença deixa de ser visível depende também do filamento, cor da base e condições de observação.

Uma HD menor significa filamento mais opaco que cobre com menos camadas. Uma HD maior significa filamento mais translúcido que precisa de mais espessura.

A HD substitui a distância de transmissão (TD) de versões anteriores. Pode introduzir uma TD convencional de retroiluminação/litofania clicando no chip de estado de um filamento e escolhendo **Converter de TD…**. O Kromacut multiplica por 0,1 para obter uma estimativa inicial de HD; a conversão não é uma nova medição física. Consulte [Fluxos de calibração](calibration-workflows).

## Devo usar Manual ou Pintura automática?

Use **Manual** para controlo artístico direto da ordem das cores e alturas de camada.

Use **Pintura automática** se tiver cores reais de filamentos e HD e quiser planeamento automático.

## Preciso de calibrar filamentos?

Pode começar com HD estimadas. Valores publicados de TD para o filamento exato também servem de ponto de partida: introduza-os com **Converter de TD…** no menu do chip de estado do filamento, não diretamente no campo HD.

A calibração costuma melhorar os resultados, sobretudo quando não há valores publicados ou o resultado continua errado. É especialmente útil quando:

- Um filamento é translúcido.
- Dois filamentos são visualmente semelhantes.
- Pretende resultados repetíveis entre projetos.

## Qual é a diferença entre cores de paleta e de filamento?

As cores de paleta são cores da imagem usadas em 2D e no modo Manual.

As cores de filamento representam materiais físicos usados pela pintura automática. Esta pode gerar cores virtuais de camada a partir do empilhamento, mas o plano exportado continua baseado em filamentos reais.

## Porque é necessário um botão para gerar a pré-visualização 3D?

A geração 3D pode ser dispendiosa. O Kromacut aguarda por **Gerar modelo 3D** para que alterar uma definição não inicie e cancele trabalho pesado repetidamente.

## Posso exportar sem usar 3D?

Use 2D para transferir a imagem de origem atual com edições aplicadas. Incorpore ajustes em direto com **Aplicar** antes de transferir. Use 3D para gerar e exportar STL ou 3MF.

## A pré-visualização de camadas altera a exportação?

Não. O intervalo de **Pré-visualização de camadas** só muda o que está visível. STL e 3MF incluem o modelo gerado completo.

## Que ficheiro devo imprimir?

Escolha **Transferir STL** para ampla compatibilidade com laminadores e trocas manuais.

Escolha **Transferir 3MF** se o laminador suportar 3MF com cores e pretender preservar objetos de camadas coloridos.

Na aplicação de ambiente de trabalho, **Abrir no laminador** exporta o mesmo 3MF e abre-o no seu laminador sem passar por **Guardar como**. Se guardar um laminador específico em vez de **Predefinição do sistema**, a opção do menu passa a mostrar o respetivo nome. Guarde o projeto no laminador se o quiser manter.

## Porque são aproximadas as alturas?

Os números de camada dependem do laminador, sobretudo da primeira camada. Use os valores das **Instruções de impressão** e confirme as trocas na pré-visualização do laminador.

## Posso partilhar as definições?

Sim. Exporte paletas 2D como `.kpal` e perfis de pintura automática como `.kfil`. Os antigos perfis `.kapp` continuam a poder ser importados. Para partilhar um design completo, use **Guardar projeto**: o ficheiro `.kproj` guarda a imagem, as definições, os filamentos de trabalho e os últimos 30 passos de anular e 30 de refazer.

## Um píxel menor substitui um bico menor?

Não. O tamanho do píxel define as dimensões físicas dos píxeis. Pode tornar um traço mais estreito do que a extrusão do bico. Defina **Largura de linha** em **Definições de impressão 3D**, use a vista de detalhes imprimíveis e examine o resultado laminado. Em 2D, a [Pré-visualização por tamanho do bico](dedithering-cleanup#nozzle-size-preview) compara duas larguras de linha e pode juntar as zonas demasiado estreitas a uma cor vizinha. Consulte [Modo 3D](3d-mode).

## A calibração continua válida com outra altura de camada?

Não o assuma. HD e evidências de aparência têm papéis diferentes. Provas e matrizes são verificadas face às definições e filamentos originais. Depois de mudar a altura, examine as evidências ativas e imprima uma pequena validação. Consulte [Fluxos de calibração](calibration-workflows).

## Porque há mais cores na pré-visualização do que bobinas?

Camadas finas deixam o filamento inferior influenciar a cor visível. Espessuras diferentes das mesmas bobinas ordenadas criam misturas previstas diferentes. A pintura automática escolhe entre esses prefixos acessíveis, enquanto as peças exportadas continuam a usar filamentos reais. Consulte [Pintura automática](auto-paint).
