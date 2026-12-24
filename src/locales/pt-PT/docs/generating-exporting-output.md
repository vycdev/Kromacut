---
title: Geração e exportação
slug: generating-exporting-output
order: 70
description: Gere o modelo, verifique-o, exporte ficheiros e copie as instruções de impressão.
---

# Geração e exportação

A exportação começa depois de preparar a imagem 2D e os controlos 3D.

![Prepare imagem e definições, gere um instantâneo, examine e exporte todo o empilhamento. Alterar uma definição exige nova geração; limitar a vista não limita a exportação.](40_build_export_snapshot.svg)

## Antes de exportar

Verifique estes pontos:

1. Em 2D, reduza a imagem a um número prático de cores.
2. Em **Definições de impressão 3D**, escolha dimensões com **Tamanho do píxel**. Faça corresponder **Altura de camada** e **Primeira camada** ao laminador, e **Largura de linha** à extrusão prevista para as verificações de detalhe e pontilhamento de altura.
3. Escolha **Manual** ou **Pintura automática**.
4. Clique em **Gerar modelo 3D**.
5. Examine o modelo e a **Pré-visualização de camadas**.

Se aparecer um **Aviso de desempenho**, a geração pode ser lenta por tamanho de imagem, píxeis, camadas ou carga semelhante. Pode **Criar na mesma** ou cancelar e simplificar.

## Gerar modelo 3D

Clique em **Gerar modelo 3D** sempre que quiser que a vista e a geometria exportada reflitam as definições atuais.

Durante a geração aparecem etapas como leitura de camadas de cor, mapeamento de cores ou construção de camadas. A exportação volta a ser útil quando desaparece a sobreposição e o modelo atualizado está pronto. **Cancelar**, no cartão de progresso, para a geração e recupera o modelo anterior, salvo se era demasiado grande para ficar em memória. O separador do navegador também mostra a percentagem e indica **Pronto** se estava noutra janela quando a geração terminou.

Calcular um novo empilhamento não é gerar uma nova malha. A exportação usa o último modelo gerado, e as instruções continuam ligadas a ele. Depois de editar imagem, mudar perfil, guardar calibração ou alterar impressão, aguarde o cálculo e regenere antes de exportar. A vista anterior pode permanecer enquanto novas definições são calculadas ou rejeitadas; a presença não prova que resultaram.

## Escolher STL ou 3MF

Abra o menu de transferência 3D e escolha:

| Formato | Quando usar |
| ------ | ------------------------------------------------------------------------------------------ |
| STL | Pretende um modelo de geometria única amplamente suportado e fará trocas manuais. |
| 3MF | Pretende cores para laminadores que preservem vários objetos coloridos. |

O 3MF preserva as cores físicas dos filamentos na pintura automática quando possível. Verifique sempre as atribuições no laminador antes de imprimir.

Uma vista automática pode mostrar dezenas de misturas de poucas bobinas. O 3MF atribui esses filamentos reais às camadas, não um material por mistura. A vista normal do laminador pode diferir de **Cores misturadas** sem atribuições erradas. Compare com **Cores dos filamentos** ao verificar materiais.

STL não contém cores nem atribuições automáticas de bobinas. Use o plano copiado com os controlos de troca do laminador. Um 3MF é ainda um modelo, não G-code pronto: escolha impressora, bico, perfis, temperaturas e velocidades, e depois lamine. Um modelo muito detalhado, como uma fotografia grande com muitas cores, pode ser demasiado detalhado para STL; transfira antes o 3MF.

Para **Pintura plana** só se oferece 3MF: um objeto por filamento e, na disposição predefinida de face para baixo, um suporte transparente. A opção de face para cima omite-o. Um STL sem cores e de geometria única seria inútil para qualquer placa. Ambas as orientações suportam todas as intensidades de **Malha suavizada**. Gere novamente o modelo depois de alterar a intensidade para a aplicar à pré-visualização e à geometria exportada.

Os modelos **multicabeças** criados com êxito também só oferecem 3MF, porque o STL não consegue preservar as atribuições às cabeças. Se for criado em alternativa um modelo normal de uma só cabeça, o STL continua disponível.

Os modelos em relevo com **Pilhas por região** também só oferecem 3MF, porque cada cor tem a sua própria pilha e o modelo contém um objeto por filamento. Se uma criação em relevo tiver recorrido à sequência de filamentos partilhada, o STL continua disponível.

Ao exportar uma imagem como 3MF, o Kromacut tenta guardar a imagem 2D editada com as cores reduzidas como PNG sem perdas, em tamanho real, em `Metadata/kromacut-source.png`. Se não for possível ler ou incorporar a imagem, pode exportar o modelo sem o PNG. Um 3MF é um arquivo ZIP: abra-o com um programa de arquivos, ou copie-o e mude o nome da cópia para terminar em `.zip`, para retirar a imagem. Uma cópia reduzida da imagem serve de pré-visualização do ficheiro, pelo que os exploradores de ficheiros que mostram miniaturas 3MF e laminadores como o Bambu Studio e os baseados no Orca podem mostrar a imagem em vez de um modelo vazio. Um laminador que volte a guardar o projeto pode substituir essa pré-visualização pela sua própria renderização e deixar o PNG de fora, por isso guarde o 3MF exportado pelo Kromacut se quiser a imagem.

## Instruções de impressão

O painel **Instruções de impressão** fornece:

- Perímetros, enchimento, altura de camada e primeira camada recomendados.
- **Começar com a cor**.
- **Plano de trocas de cor** com camadas e alturas aproximadas. Depois da geração, assinale cada troca enquanto imprime; as marcas desaparecem quando o plano muda. Clique numa troca para ver o modelo até essa camada.
- Um botão **Copiar** para o plano completo em texto simples.
- Uma caixa **Camada de base** que indica o filamento da base, quando a pintura automática usa uma [camada de base](auto-paint#base-layer).
- Uma caixa **Filamento oculto** que indica o filamento oculto, quando a pintura automática usa um [filamento oculto](auto-paint#filler-for-hidden-material). Na pintura plana e com pilhas por região, o objeto 3MF dele chama-se Filler, ou partilha um objeto com um filamento visível do mesmo tipo. Com a sequência de trocas partilhada não há caixa: o plano de trocas inclui o filamento oculto.
- Uma **Estimativa de filamento** após a criação: gramas e metros por filamento com preenchimento de 100%, para PLA de 1,75 mm. A purga, as trocas de filamento e os suportes não estão incluídos.

Use o plano junto da vista do laminador. Os números dependem de **Altura de camada** e **Primeira camada**; mantenha-os consistentes. Depois de transferir um 3MF, uma nota curta lista os primeiros passos e **Ver instruções** abre este painel.

![Primeira camada de 0,10 mm seguida por camadas de 0,04 mm. A troca antes da camada 4 está na fronteira de 0,18 mm, mas a nova camada termina a 0,22 mm.](41_swap_layers.svg)

**Trocar na camada N** significa que o novo filamento imprime N. Com primeira camada de 0,10 mm e normais de 0,04 mm, as camadas 1, 2 e 3 terminam a 0,10, 0,14 e 0,18 mm. Para começar na 4, troque depois da 3 e antes de extrudir a 4. A nova camada termina a 0,22 mm.

A altura aproximada exige cuidado: Manual mostra o Z do topo da nova camada; Pintura automática mostra a fronteira de troca. Use o número da camada e examine a transição real laminada, não apenas um Z aparentemente igual. Os laminadores podem identificar diferentemente camada selecionada e ponto de inserção.

Na pintura plana não há plano manual. O painel resume o fluxo multimaterial: atribua cada objeto ao filamento e use transparente e vire a impressão predefinida de face para baixo, ou imprima sem suporte de face para cima. Nenhuma deve ser espelhada no laminador.

Um relevo com **Pilhas por região** também não tem plano de trocas: exporte em 3MF, atribua cada objeto ao respetivo filamento (requer AMS ou trocador de ferramentas) e imprima-o com a face para cima, sem espelhar. As pilhas por região na pintura plana seguem as instruções de pintura plana acima.

Com o **Modo multicabeças**, uma geração bem-sucedida mostra um **Plano das cabeças** em vez da cor inicial e do plano de trocas: antes de imprimir, carregue os filamentos indicados nas respetivas cabeças numeradas, deixe sem utilização as cabeças marcadas como **VAZIA** e recarregue apenas as cabeças assinaladas em cada ponto de controlo de camada. Se a geração tiver recorrido a um modelo de uma só cabeça, aparecem a cor inicial e o plano de trocas normais. Consulte [Impressão multicabeças](multi-head-printing#head-schedule-and-export).

## Pausas para trocas à mão

Se a sua impressora tem um só bico e não tem AMS nem trocador de ferramentas, defina **Trocas de filamento** como **À mão** em **Definições de impressão 3D**. O 3MF faz então uma pausa em cada troca indicada nas **Instruções de impressão**, sem ter de acrescentar pausas no laminador. Aplica-se a modelos manuais e à pintura automática normal. A pintura plana, as pilhas por região e os modelos multicabeças mantêm **Automático**. Os ficheiros STL não têm pausas.

1. Transfira o 3MF e abra-o como projeto. Se o PrusaSlicer perguntar, mantenha **Open as project**.
2. Escolha a sua impressora e o seu filamento. O Bambu Studio e os laminadores baseados no Orca usam o comando de pausa dessa impressora. O PrusaSlicer usa o comando de mudança de cor, normalmente `M600`.
3. Defina a altura da primeira camada indicada nas **Instruções de impressão**. A altura de camada normal fica guardada com o modelo.
4. Lamine e verifique as paragens no controlo de camadas da pré-visualização.

Carregue o filamento inicial antes de imprimir e, em cada paragem, o filamento indicado. O ficheiro tem um só filamento, por isso o laminador pode mostrar todo o modelo numa cor. Se não aparecerem paragens, o perfil da impressora não tem comando de pausa: acrescente o que a sua impressora suporta, por exemplo `M600` ou `M25`.

## Configuração recomendada do laminador

O Kromacut recomenda:

- Perímetros: `1`
- Enchimento: `100%`
- Altura de camada: o valor das **Instruções de impressão**
- Primeira camada: o valor das **Instruções de impressão**

Um [perfil de impressão](3d-mode#print-profiles) escreve no 3MF os teus próprios valores e as predefinições do teu slicer.

Examine sempre a pré-visualização do laminador. As alturas são aproximadas e as trocas podem aparecer de forma diferente consoante a primeira camada.

Mantenha **escala Z a 100%** e altura constante igual à do modelo. Alterar Z ou ativar alturas variáveis desloca transições físicas e invalida o plano. Se precisar de outra altura, defina-a no Kromacut e regenere. Alterar XY também muda detalhes relativamente ao bico; defina o tamanho pretendido no Kromacut para a verificação usar esse tamanho.

Verifique ilhas pequenas, texto, recortes transparentes separados, fundações e purga/preparação no laminador. Suavizar contornos não torna todos os traços imprimíveis. A aplicação não calibra fluxo, retração, temperatura nem mecânica da impressora.

## Guardar e cancelar

No ambiente de trabalho, a exportação abre **Guardar como**. No navegador segue as definições de transferência, pelo que pedir localização depende dele. Cancelar não envia nada à impressora. Escrever geometria e comprimir pode demorar; espere que termine antes de fechar.

Na aplicação de ambiente de trabalho, **Abrir no laminador** no menu de transferência 3D gera o mesmo 3MF que **Transferir 3MF** e abre-o no seu laminador, sem mostrar **Guardar como**. Da primeira vez, o Kromacut pergunta que aplicação usar. Apresenta o Bambu Studio, o Orca Slicer, o Snapmaker Orca, o PrusaSlicer e o UltiMaker Cura quando estão instalados nos locais habituais, bem como **Predefinição do sistema**, a aplicação predefinida do sistema para ficheiros `.3mf`. Use **Procurar** para escolher um laminador instalado noutro local ou que não esteja na lista. Ative **Usar sempre este laminador** para deixar de ser questionado: o item do menu passa a mostrar o nome do laminador, e **Escolher laminador** no mesmo menu altera-o ou esquece-o. As **Definições** também mostram o laminador guardado, mesmo antes de gerar um modelo: **Alterar** guarda outro sem abrir nada e **Esquecer** faz com que o Kromacut volte a perguntar. Se o laminador guardado tiver sido movido ou desinstalado, o Kromacut volta a perguntar. Com **Predefinição do sistema**, defina primeiro o seu laminador como aplicação predefinida para ficheiros `.3mf`; caso contrário, o ficheiro pode abrir num visualizador 3D. Se não for possível iniciar o laminador, o Kromacut mostra um erro; use **Transferir 3MF** e abra manualmente o ficheiro guardado. O Kromacut guarda esta cópia na sua pasta de cache e pode removê-la ao fim de um dia, por isso guarde o projeto no laminador para o manter. No navegador, use **Transferir 3MF** e abra o ficheiro transferido no laminador.

## Sugestões de exportação

- Gere novamente após alterar definições 3D.
- Não confie apenas no intervalo visível; a exportação inclui todo o modelo.
- Se a malha for pesada, recorte ou reduza resolução em 2D e retire regiões desnecessárias. Aumentar **Tamanho do píxel** amplia os mesmos píxeis; não reduz o número nem simplifica a malha.
- Se as instruções estiverem desativadas por demasiadas cores, volte a [Redução de cores](reducing-colors#image-colors).

Seguinte: [Definições e controlos](settings-and-controls).
