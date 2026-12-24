---
title: Resolução de problemas
slug: troubleshooting
order: 90
description: Problemas comuns e o que experimentar primeiro.
---

# Resolução de problemas

Comece aqui quando um resultado parecer errado ou um controlo estiver desativado.

## A pintura automática é lenta numa fotografia pequena

Uma fotografia pequena sem quantização pode conter milhares de cores distintas, avaliadas para muitas pilhas candidatas. Reduza as cores em **2D → Reduzir cores → Aplicar** (comece por 16–32), desative as repetições ou escolha **Rápido / Compacto**. A partir de 1024 cores de destino, a correspondência melhorada apresenta orientações e aguarda **Iniciar pintura automática**. Use **Cancelar pintura automática** para parar a pesquisa; reinicie ou altere as definições. A percentagem não estima o tempo restante. **Manter sombreado** agrupa as cores semelhantes e começa sem esperar. Consulte [Pintura automática](auto-paint).

## Uma Imagem Não Abre

**Não foi possível abrir a imagem** significa que o ficheiro não pôde ser lido por completo, normalmente porque está danificado ou só foi transferido em parte. A imagem atual é mantida. O Kromacut recusa um PNG danificado em todos os navegadores e na aplicação de ambiente de trabalho, mesmo que outro visualizador mostre parte dele ou uma imagem em branco. Transfira ou exporte o ficheiro novamente e depois importe a nova cópia. Consulte [Carregar imagens](loading-images). As fotos HEIC do iPhone, os ficheiros TIFF, PSD e formatos semelhantes só abrem se o navegador os conseguir descodificar; caso contrário, o erro indica o formato, por isso guarde o ficheiro como PNG ou JPEG. Os projetos, perfis de filamentos e paletas abrem-se com os seus próprios botões **Abrir projeto** e **Importar**.

## Uma Imagem É Demasiado Grande Para Abrir

Reduza o ficheiro num editor de imagem antes de o voltar a importar. O erro mostra as dimensões e um tamanho conservador para o seu dispositivo. A imagem atual e o histórico de anulação são mantidos. Uma imagem longa e estreita pode caber se o navegador suportar as suas dimensões; o número total de píxeis também conta. Consulte [Carregar imagens](loading-images).

## Uma ligação mostra «Página não encontrada»

O endereço pode ter uma gralha ou apontar para uma página removida. Use **Abrir Kromacut**, **Ir para a página inicial** ou **Explorar documentação** para encontrar a ferramenta, início ou guia atual. Um endereço desconhecido de documentação não é substituído automaticamente por outro guia.

## Gerar modelo 3D não atualiza a vista

As definições só são aplicadas ao clicar em **Gerar modelo 3D**. Altere-as e gere novamente.

## As instruções de troca estão desativadas

Em Manual, imagens com mais de 64 cores desativam as instruções. Volte a **2D**, use **Reduzir cores** e reduza a 64 ou menos. A pintura plana não tem sequência manual de propósito, porque cada camada pode conter vários filamentos.

## O modelo é demasiado alto

Experimente por esta ordem:

1. Na pintura automática, reduza **Altura máxima** e observe a compressão das transições.
2. Em Manual, verifique o número de cores. Muitas cores criam muitas fatias empilhadas e aumentam naturalmente a altura.
3. Reduza cores em **2D** se não precisar de cada uma como camada separada.
4. Em Manual, reduza uma ou mais espessuras de cor.
5. Confirme que **Altura de camada** e **Primeira camada** correspondem ao laminador.

## O modelo é demasiado grande em X ou Y

Reduza **Tamanho do píxel**. Recorte primeiro margens ou fundo sem uso.

## A imagem tem pontos ou ilhas pequenas

Use **Remover pontilhamento** após reduzir cores. Se continuarem demasiados píxeis isolados, experimente menos cores ou outro algoritmo.

## A pintura automática parece imprecisa

Causas comuns:

- HD estimadas em vez de calibradas.
- O conjunto de filamentos cobre mal as cores.
- **Altura máxima** comprime demasiado as transições.
- O otimizador precisa de **Correspondência de cores melhorada**.
- O motivo importante está no centro ou margens, mas **Prioridade das regiões** está em **Uniforme**.
- O motivo importante ocupa pouco espaço na imagem. [Marque-o](loading-images#mark-the-important-area) para as suas cores contarem mais.

Calibre os filamentos e abra **Resultados** para obter pistas: a lista **Cores** mostra que cores falham e **Próximo passo** indica o que imprimir ou adicionar.

Verifique separadamente **Modelo de aparência**. Uma pontuação global alta não garante exatidão física. **Apenas estimativas** ou zero receitas de matriz ativas significa ausência de medidas aplicáveis. Guardar um perfil calibrado não torna evidências compatíveis com todas as alturas ou conjuntos alterados. Consulte [Fluxos de calibração](calibration-workflows).

## Uma opção desligou outra

**Pintura plana** e **Modo multicabeças** desativam-se mutuamente, tal como **Modo multicabeças** e **Pilhas por região**. Desativar **Correspondência de cores melhorada** também oculta **Detalhe**; se a reativar antes de recarregar, a sua escolha volta. **Malha suavizada** e **Pintura plana** podem ser usadas em conjunto; gere novamente depois de alterar qualquer definição. Consulte [Pintura plana](flat-paint) e [Pintura automática](auto-paint).

## A separação de cores não encontra resultado

O **Limite de correspondência única** é um limite estrito de erro previsto. Com **Exigir correspondência única para todas as cores**, basta uma sem correspondência para rejeitar. Considere menos cores 2D, outro filamento útil, mais altura ou repetições, ou relaxar o limite. Desative o modo estrito só se aceitar perder distinções e fundir regiões. Uma vista antiga pode permanecer após rejeição; não é geração bem-sucedida das definições rejeitadas.

## Os ajustes desaparecem em 3D ou na transferência

Clique em **Aplicar** nos Ajustes para incorporar o aspeto na origem antes de quantizar, gerar ou transferir. A pré-visualização e a origem são distintas. Consulte [Ajustes de imagem](image-adjustments).

## Fundir uma cor não removeu os píxeis

**Fundir em…** move os píxeis de uma cor para outra cor. Não é uma borracha, a menos que o destino seja a amostra transparente. Para um recorte, funda na amostra transparente, defina o alfa da cor como zero com **Recolorir…** ou use Borracha. Quantizar pode tornar opacos píxeis parcialmente transparentes; examine novamente a silhueta.

## Recolher um registo de diagnóstico de pintura automática

Para investigar um resultado na aplicação de ambiente de trabalho, ative **Registar diagnósticos de pintura automática** em **Definições**, faça um novo cálculo e use **Abrir pasta** para encontrar o `.jsonl`. Ative antes do cálculo. Gerar uma malha de um resultado já calculado não regista esse cálculo anterior. Consulte [Diagnósticos de pintura automática no ambiente de trabalho](settings-and-controls#desktop-auto-paint-diagnostics) antes de partilhar.

## A geração 3D é lenta

Imagens grandes, muitas cores, muitas camadas e malha suavizada aumentam o tempo. Experimente:

- Recortar a imagem.
- Reduzir cores.
- Desligar **Malha suavizada**.
- Reduzir resolução com **Redimensionar imagem**. Baixar só o tamanho do píxel torna a mesma malha menor, não mais simples.
- Simplificar opções de pintura automática.

## O ficheiro exportado abre com cores inesperadas

Em 3MF, reveja atribuições de materiais ou filamentos no laminador. O Kromacut preserva cores quando possível, mas os laminadores podem associá-las a extrusores de modo diferente.

STL não transporta atribuições de cor. Use **Instruções de impressão** para trocas.

A vista **Cores misturadas** mostra misturas estimadas; laminadores mostram normalmente cores físicas. Mude para **Cores dos filamentos** para conferir atribuições e verifique as bobinas reais. Nenhuma vista prova a cor final impressa.

## O laminador não abre

**Abrir no laminador** só está disponível na aplicação de ambiente de trabalho. No navegador, use **Transferir 3MF** e abra o ficheiro no laminador.

Se o Kromacut indicar que não conseguiu abrir o 3MF, use **Transferir 3MF** para guardar o ficheiro e abra-o a partir do laminador. Se o ficheiro abrir num visualizador 3D ou noutra aplicação, foi provavelmente aberto com **Predefinição do sistema**. Use **Alterar** nas **Definições** para selecionar o próprio laminador; depois de guardar uma escolha, também a pode alterar com **Escolher laminador** no menu de transferência. Se um laminador guardado tiver sido movido ou desinstalado, o Kromacut pede-lhe que escolha novamente. Consulte [Guardar e cancelar](generating-exporting-output#saving-and-cancelling).

## O modo multicabeças criou um modelo de uma só cabeça

Um aviso a indicar que foi criado um modelo normal de uma só cabeça significa que a análise multicabeças não terminou ou não encontrou uma disposição que melhore o suficiente o empilhamento normal. As **Instruções de impressão** mostram então a cor inicial e o plano de trocas normais em vez de um plano das cabeças, e o ficheiro exportado não tem atribuições de cabeças nem pausas, por isso configure as trocas de cor no laminador como em qualquer impressão de uma só cabeça. Experimente outros filamentos, outro número de cabeças ou outra profundidade da pesquisa e clique novamente em **Gerar modelo 3D**. Se a análise não tiver terminado, experimente primeiro menos cabeças. Consulte [Impressão multicabeças](multi-head-printing#fallback-and-rebuilding).

## O recorte ou as edições foram longe de mais

Use **Anular**. Refazer está disponível se anular demasiado. Anular não recua para lá do carregamento de uma nova imagem ou do exemplo, porque isso inicia um novo projeto; para recuperar trabalho anterior, abra o projeto `.kproj` que guardou.

## A aplicação falhou ou foi recarregada

Se o Kromacut mostrar **Algo correu mal**, clique em **Recarregar**. Se uma criação ou exportação indicar **Memória insuficiente**, feche outros separadores, ou redimensione a imagem ou reduza as suas cores, e tente novamente. Abra novamente o Kromacut no mesmo navegador ou na mesma aplicação de ambiente de trabalho. A última imagem de trabalho volta com até 30 passos de Anular e 30 de Refazer, o nome do projeto e os ajustes; um projeto aberto mantém também as suas definições. Seleções de recorte, rascunhos de texto, resultados mantidos para comparar e modelos 3D construídos não voltam, por isso construa o modelo novamente. Nada é restaurado depois de **Remover imagem**, numa janela privada que descarta os dados do site ou depois de apagar os dados da aplicação ou do navegador. Consulte [Anular, transferir e limpar](loading-images#undo-download-and-clear).

Seguinte: [Perguntas frequentes](faq).
