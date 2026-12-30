---
title: Controlos de pintura automática
slug: auto-paint
order: 62
description: Filamentos, detalhes imprimíveis, correspondência de cores, limites de altura e confiança.
---

# Controlos de pintura automática

A pintura automática prevê camadas finas sobrepostas e escolhe alturas imprimíveis para a imagem preparada. Várias cores visíveis podem resultar de diferentes espessuras de um só filamento. Vinte cores de imagem não exigem necessariamente vinte bobinas.

A pintura automática é o primeiro separador do 3D e é por ela que os novos utilizadores começam. O Kromacut memoriza se usou por último **Pintura automática** ou **Manual**. Defina [tamanho físico, alturas e largura efetiva](3d-mode#3d-print-settings), adicione filamentos realmente disponíveis, aguarde o cálculo e clique em **Gerar modelo 3D**. As entradas recalculam automaticamente; a geometria só atualiza ao gerar.

Sem filamentos, escolha **Explorar perfis da comunidade** para transferir um [perfil da comunidade](#community-profiles) ou adicione as suas bobinas.

## Paletas grandes e cancelamento

O tempo de pesquisa depende das cores de destino distintas, não apenas das dimensões. A partir de 1024 cores, a correspondência melhorada apresenta orientações e aguarda **Iniciar pintura automática**. Para fotografias, experimente primeiro **2D → Reduzir cores → Aplicar** com 16–32 cores. Desativar o **Limite total de repetições** ou escolher **Rápido** e **Compacto** também reduz o trabalho; estas escolhas podem alterar o resultado. O atalho configura as três opções e aguarda o início. As cores não são reduzidas automaticamente. O limiar é um aviso baseado em pesquisas Equilibrado com repetições medidas, não um limite de tempo; paletas mais pequenas também podem ser lentas com pesquisas mais profundas ou mais filamentos. Com **Manter sombreado** em **Detalhe**, a predefinição das novas configurações, as cores semelhantes são agrupadas para a pesquisa, que por isso começa sozinha.

Durante a pesquisa de filamentos, **Cancelar pintura automática** termina o processo em segundo plano. A pesquisa fica parada até **Iniciar pintura automática** ou uma alteração das definições. Alterar as definições ou mudar para 2D também cancela o trabalho ativo. O progresso é aproximado, não uma estimativa de tempo. O cancelamento não cria um modelo novo; a pré-visualização anterior pode continuar visível. Após o cálculo, escolha **Gerar modelo 3D**.

## Entradas de filamento

| Controlo | O que introduzir ou fazer | Efeito |
| ---------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| **Adicionar filamento** | Abra a [biblioteca de filamentos](#filament-library) e assinale um filamento, ou crie um novo. | Adiciona material disponível, não uma posição física na impressora. |
| **Amostra / Hex** | Escolha cor opaca ou hexadecimal. | Altera misturas e cor exportada. Introduza a cor real da bobina, não a desejada no resultado. |
| **Nome** | Dê um nome útil. | Identifica a bobina. Vazio regressa a nome automático pela cor. |
| **HD** | Distância frontal de ocultação, 0,01–2 mm. | HD menor oculta mais depressa. Maior precisa de espessura e transmite mais à mesma espessura. |
| **Chip de estado** | Examine **Estimativa** (ícone de varinha mágica nos telemóveis com ecrã estreito) ou a confiança calibrada; passe o rato para canais RGB. Clique para abrir o menu HD da linha. | Descreve evidência HD da linha, não exatidão global. |
| **Usar um dos meus…** | No menu do chip de estado, compare o plano com um filamento que tem. | Só substitui o filamento quando aceita. Consulte [Usar um dos seus filamentos](#use-one-of-your-own-filaments). |
| **Calibrar este filamento…** | No menu do chip de estado, abra **Calibrar** com este filamento já selecionado. | Registe evidências físicas só desta bobina. |
| **Estimar HD a partir da cor** | No menu do chip de estado, estime HD pela cor da amostra. | Suposição inicial, não medição. |
| **Converter de TD…** | No menu do chip de estado, introduza TD convencional de litofania/retroiluminação e **Converta**. | Aproximadamente TD × 0,1, arredondado a 0,01 mm e limitado à gama HD. Não reconverta uma HD. |
| **Remover filamento** | No menu do chip de estado, remova a linha. | O filamento deixa de estar disponível. Perfis só mudam quando guardados. |
| **Calibrar** | Abre HD, Prova de paleta ou Matriz. | Registe evidências físicas com [Fluxos de calibração](calibration-workflows). |

Confirmar HD, converter TD ou usar **Estimar HD a partir da cor** apaga a calibração HD dessa linha. Mudar a cor calibrada desativa a calibração e usa uma estimativa pela cor. Regressar à cor medida pode reativar a calibração preservada, se não tiver sido apagada ou substituída. Mudar o nome não é medir. O nome, a marca e a cor editam-se na [biblioteca de filamentos](#filament-library); clique no nome do filamento.

O comportamento medido dos canais afeta cor e espessura de transição. Se mudar material ou processo, não assuma que a vista antiga continua validada.

## Biblioteca de filamentos

A biblioteca mostra cada filamento uma só vez, para todos os seus perfis. Abra-a com **Adicionar filamento**, a partir do nome de um filamento ou com **Biblioteca de filamentos…** no menu **⋯**. Os filamentos de perfis guardados, importados e transferidos são adicionados automaticamente. Os de um projeto aberto ficam de fora até clicar no respetivo nome ou os guardar num perfil. O mesmo nome, marca e cor contam como o mesmo filamento.

- **Assinale** um filamento para o usar no perfil atual.
- **O nome, a marca e a cor** pertencem ao filamento. Uma alteração aplica-se a todos os perfis guardados que o usam. Uma nova cor desativa as medições feitas para a cor anterior.
- A **HD inicial** é copiada quando adiciona o filamento a um perfil. Depois, a HD e a calibração pertencem ao perfil: calibrar num perfil nunca altera outro.
- **Importar…** adiciona filamentos de um perfil ou de uma lista de bobinas do HueForge sem criar um perfil. **Exportar** guarda toda a biblioteca como ficheiro `.kfil`.
- **Eliminar** fica disponível quando nenhum perfil usa o filamento.

### Definições do slicer

Um filamento pode ter definições opcionais do slicer, escritas no 3MF para esse filamento. Com **Predefinição**, nada é escrito.

- **Perfil do slicer** indica um perfil de filamento que o seu slicer já tem. O 3MF abre com esse perfil e todas as suas definições, por isso é o mais próximo da sua configuração habitual. Escreva o nome exatamente como aparece no slicer.
- **Definir aqui** escreve apenas os valores que introduzir. Uma temperatura vazia da primeira camada segue as restantes camadas, e **Mesa** aplica-se a todos os tipos de placa.

Se o slicer não tiver o perfil indicado, usa os seus valores genéricos. Numa impressora multi-cabeça, cada cabeça recebe as definições do filamento com que começa. Com **Trocas de filamento** em **À mão**, toda a impressão usa as definições do primeiro filamento. O Bambu Studio só lê definições de filamento em conjunto com um [perfil de impressão](3d-mode#print-profiles) que indique a sua impressora, ou com trocas **À mão**. As impressões de calibração não incluem estas definições. Verifique sempre as temperaturas no slicer antes de imprimir. Os filamentos que partilham cor e posição precisam das mesmas definições; caso contrário, nenhuma é escrita.

## Usar um dos seus filamentos

Para imprimir com um filamento que tem em vez de um da lista, abra o menu do respetivo chip de estado e escolha **Usar um dos meus…**. Depois de abrir um projeto, uma nota acima da lista conta os filamentos que não estão na sua biblioteca. **Usar o meu…** começa aí pelo primeiro.

- Os filamentos mais parecidos da sua biblioteca aparecem primeiro, por cor e distância de ocultação. **Parecido** significa uma cor semelhante e, no máximo, o dobro ou metade da HD. Uma nota avisa quando nenhum é parecido. **Em uso** marca um filamento que já está na lista; se o escolher, fica um filamento a menos.
- A pintura automática planeia novas camadas para o filamento escolhido. **Agora** e **Com …** mostram a imagem que cada plano imprime, prevista da mesma forma que o modelo 3D, com a diferença média de cor face à imagem (ΔE, menor é melhor), a altura e as trocas.
- Um filamento sem calibração é assinalado como menos certo. [Calibre-o](calibration-workflows) antes de confiar na imagem.
- Nada muda até premir **Usar …**. O filamento ocupa então o lugar do anterior, também como camada de base ou enchimento. Um perfil guardado fica como está até o guardar. **Anular** repõe o filamento anterior e o respetivo plano, até voltar a alterar a lista.

Isto só funciona na pintura automática, porque o modo Manual imprime as cores da imagem e não tem lista de filamentos. Numa imagem com muitas cores, prima **Iniciar pintura automática** para começar a planear.

## Perfis de filamentos

Carregar um perfil substitui o conjunto de trabalho. **Alterações por guardar** significa que difere do selecionado. **Guardar** fica ao lado do menu de perfis; o botão **⋯** contém as restantes ações.

| Ação | Resultado |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **Guardar**                            | Substitui o perfil selecionado pelo conjunto atual. Desativado sem alterações. Sem perfil selecionado, pede um nome e guarda um novo. |
| **Guardar como novo perfil** | Introduza nome não vazio para guardar o conjunto atual como perfil separado. |
| **Mudar o nome do perfil**      | Muda o nome, não filamentos. Indisponível sem seleção. |
| **Importar perfil → De um ficheiro…** | Lê `.kfil`, antigo `.kapp`, JSON ou CSV/TSV HueForge suportado. |
| **Importar perfil → Perfis da comunidade…** | Transfere um perfil partilhado por outros utilizadores. Consulte [Perfis da comunidade](#community-profiles). |
| **Exportar como ficheiro .kfil**          | Exporta o conjunto. Ambiente de trabalho abre Guardar como; navegador segue transferência. Cancelar não muda calibração. |
| **Eliminar perfil**             | Remove o guardado. Exporte cópia antes se necessário. |

Se apenas remover filamentos do perfil selecionado, a pintura automática mantém as medições de matriz compatíveis para as receitas cuja base e camadas usam os filamentos restantes. Outras alterações por guardar desativam as evidências de aparência do perfil. As provas de paleta exigem o perfil inalterado. Exportar cria outro perfil sem evidências incompatíveis antigas. A calibração HD por filamento é separada das matrizes e provas do perfil. Consulte [Compatibilidade e importação](settings-and-controls#filament-profile-files).

### Perfis da comunidade

**Importar perfil → Perfis da comunidade…** lista perfis de filamento partilhados através do repositório GitHub do Kromacut. **Transferir** guarda um como perfil seu e seleciona-o; a partir daí funciona offline e pode ser editado como qualquer outro perfil. Cada entrada mostra a impressora, o bico, as alturas de camada, o fundo e a iluminação com que foi medida.

Os antigos modelos integrados também estão lá. **Snapmaker U1 · SnapSpeed PLA** inclui quatro matrizes medidas numa U1 com PLA branco, preto, amarelo e vermelho, camadas de 0,08 mm e primeira camada de 0,2 mm; defina as mesmas alturas de camada para as usar. **Bambu Lab PLA Basic (estimated)** usa cores anunciadas e HD estimadas: retire as cores que não possui e calibre as suas bobinas.

Consulte [Perfis e paletas da comunidade](community-profiles) para saber o que significam os detalhes e quando calibrar os seus.

## Correspondência normal

Com **Correspondência de cores melhorada desligada**, os filamentos ordenam-se do escuro ao claro por luminância e calculam-se transições, não pela ordem de adição. O mapeamento de alturas usa também luminância: normaliza brilho entre píxeis não transparentes mais escuro e mais claro, coloca esse intervalo entre fundação e topo e ajusta a camadas imprimíveis. Com uma **Camada de base**, os píxeis mais escuros vão para a superfície prevista mais escura e não para a base descoberta, que pode ser mais clara. Matizes diferentes com igual brilho podem receber a mesma altura independentemente da cor. Repetições e otimizador ficam inativos.

Use esta base simples para relevo guiado por brilho. A correspondência melhorada considera cor na sequência e atribuição de alturas, sendo adequada quando importam diferenças de matiz.

## Altura máxima

Limpe **Altura máxima** ou prima **Auto** para a altura calculada alinhada às camadas. Aceita 0,5–20 mm. É um teto, não um alvo; o resultado pode ser menor.

Um limite entre fronteiras válidas arredonda para baixo. Se as transições normais forem altas demais, são comprimidas e aparece a altura automática para comparação.

![Empilhamentos automáticos e limitados preservam a fundação opaca enquanto encurtam transições superiores.](15_transition_height.svg)

_Esquema. As faixas representam sequências de materiais, não misturas previstas._

Sem uma **Camada de base**, a fundação tem de atingir cerca de 95% de opacidade em cada canal RGB modelado. Um limite insuficiente rejeita em vez de tratar suporte translúcido como opaco. Aumente o limite ou use um filamento adequado à fundação com HD menor. Com uma base, a primeira cor pode ficar fina e deixar a base transparecer, e a Altura máxima inclui a base.

A compressão pode eliminar cores intermédias úteis. Não é uma escala uniforme da mesma imagem. Em **Pintura plana**, o suporte é geometria adicional e a primeira camada difere do relevo. Verifique dimensões completas em **Modelo** e no laminador; Altura máxima não inclui a espessura do suporte.

## Detalhe imprimível

Defina [**Largura de linha** em **Definições de impressão 3D**](3d-mode#effective-line-width) para a extrusão prevista, não diâmetro do bico nem tamanho do píxel. Avisos e limpeza opcional usam essa definição; os controlos continuam aqui.

Imagine uma **faixa roxa de dois píxeis** sobre azul. A **0,10 mm/píxel**, mede **0,20 mm**. Se a extrusão prevista for **0,40 mm**, é mais estreita. O Kromacut pode assinalar **em risco**, mas mantém a faixa mesmo com limpeza. Uma região fina visível pode fazer parte de uma camada inferior muito mais larga, e trajetórias do laminador podem preservar detalhe assinalado por esta análise só da imagem.

![A faixa de dois píxeis é mais estreita que a extrusão. Âmbar é aviso, não filamento. A limpeza mantém a faixa e só substitui um pequeno ponto rosa fechado por azul.](13_printable_detail.svg)

_Estimativa de largura, não trajetória exata. As barras comparam larguras; os quadrados mostram a imagem de exemplo._

**Omitir pontos isolados de cor** oferece:

- **Desligado:** mantém todos os píxeis de origem, incluindo regiões assinaladas.
- **Ligado:** substitui apenas cores usadas exclusivamente em pontos pequenos, compactos e fechados pela cor mais larga circundante antes de corresponder e gerar. A extensão total do ponto deve ser menor que a largura efetiva, com uma só cor circundante inequívoca numa região maior. Se a cor também existir numa linha ou zona grande em qualquer parte, mantém-se em toda a imagem.

Linhas finas, ligações diagonais, ramos presos a zonas largas, detalhes da margem e pontos junto a transparência ou várias cores mantêm-se. Nunca se cria um buraco nem se edita a imagem 2D original. A limpeza é cautelosa e pode deixar pontos indesejados; use [limpeza 2D](dedithering-cleanup) para alterações amplas.

Use **Pré-visualizar** para examinar:

- **Em risco:** âmbar marca regiões finas junto a cores largas; rosa marca finas sem vizinho largo. Outros píxeis escurecem. São avisos, não previsão de impossibilidade.
- **Resultado:** píxeis recebidos após limpeza opcional. Não é vista do laminador nem garantia.
- **Demasiado finos / elegíveis / omitidos:** parte da imagem que continua em todo o lado mais estreita do que a largura de linha, píxeis que cumprem regras e número realmente substituído. **Píxeis assinalados mantidos** conta avisos que não mudam a imagem.

Quando se omitem cores elegíveis, a imagem limpa é usada para contar alvos e planear. Retirar uma cor inteira pode mudar correspondências noutros locais; examine a regeneração. Avisos não nulos com **0 píxeis omitidos** significam que todo o detalhe foi mantido.

Após mudar a opção, aguarde e volte a **Gerar modelo 3D**. A análise mede regiões ligadas de cores de origem, não camadas físicas, paredes, enchimento nem extrusão variável. Verifique sempre trajetórias. Se aí perder detalhe, aumente XY, engrosse em 2D ou escolha extrusão mais fina suportada.

## Correspondência de cores melhorada

Procura sequências para a paleta 2D atual. Pode omitir filamentos sem cobertura útil. Oito bobinas não exigem oito sequências. Nas novas configurações vem ativada. As definições e os projetos guardados antes mantêm a sua escolha.

O otimizador não volta a reduzir secretamente a paleta. Mais cores exigem mais trabalho. Prepare em [Redução de cores](reducing-colors) e avalie a aparência possível em 3D.

Desligar a melhoria desliga também **Detalhe**. Novos cálculos cancelam anteriores; progresso é aproximado. Um cálculo falhado não recorre a empilhamento manual sem relação. O modelo antigo pode permanecer até gerar um novo válido.

### Limite total de repetições

Escolha **Desligado** ou até **2, 4, 6, 8 ou 12 aparições extra** no empilhamento inteiro. Não é por filamento nem número exato de trocas. Preto → amarelo → preto usa uma aparição extra de preto. Voltar ao material sobre novo substrato cria outro percurso de mistura.

![Orçamento partilhado de repetições e atribuições distintas comparados com fusão de cores abandonadas.](14_repeats_separation.svg)

_Sequências e atribuições conceptuais, não previsões de materiais._

Mais repetições permitem pesquisa mais ampla e possíveis trocas adicionais na impressão. O orçamento é um teto. Sequências desnecessárias podem ser omitidas.

### Detalhe

**Detalhe** decide o que acontece quando várias cores da imagem ficariam iguais na impressão.

| Opção | O que faz |
| --- | --- |
| **Manter sombreado** | A predefinição das novas configurações. Distingue as cores da imagem que se tocam, para que rostos e céus mantenham a forma. Algumas cores correspondem um pouco menos. |
| **Cores mais próximas** | Dá a cada cor da imagem a cor imprimível mais próxima. Tons semelhantes podem ser impressos como uma única área lisa. |
| **Pontilhamento** | Como **Cores mais próximas**, mais pequenos blocos a alturas vizinhas. Consulte [Pontilhamento de altura](#height-dithering). |
| **Separação de cores** | Dá a cada cor da imagem uma cor imprimível própria, dentro de um limite de erro. Adequada a logótipos e letras. |

Os filamentos e o número de camadas continuam a limitar quantos tons se podem imprimir. Com dois filamentos, **Manter sombreado** imprime normalmente primeiro o mais escuro. Quando uma cor exata importa mais do que o sombreado, compare com **Cores mais próximas**.

### Preservar separação de cores

A correspondência normal pode mapear cores diferentes para o mesmo resultado. Escolha **Separação de cores** em **Detalhe** quando as distinções importam, como letras no fundo ou tons de rosto adjacentes.

**Limite de correspondência única (ΔE)** é a diferença máxima estrita para uma cor ter um resultado distinto. Intervalo 1–100; predefinição 6. Menor exige proximidade mais difícil. Maior permite erro, não filamentos fisicamente melhores.

**Exigir correspondência única para todas as cores** está ativo por predefinição. Atribuições incompletas falham. Desligue para **paleta parcial**: cores sem correspondência perdem resultados distintos e fundem-se nos restantes. A imagem fica preenchida mas perde distinções. Se nenhuma cor for elegível, mesmo o modo parcial falha porque nada resta para fundir.

Após um cálculo, uma linha sob estas definições mostra quantas cores foram mantidas e o pior ΔE preservado. **Detalhes** abre a análise completa na vista **Resultados**.

O otimizador maximiza primeiro cores preservadas e cobertura. Depois prefere menos aparições repetidas, sequências e camadas físicas, antes de menor erro dentro do limite. Explora repetições progressivamente e pode parar quando preserva todas. Uma verificação final remove sequências individuais que não melhoram prioridades.

Perante falha estrita, considere menos cores, mais altura/repetições, outro filamento, limite ΔE maior ou fusão parcial. Escolha o compromisso pretendido em vez de subir limites só para ocultar o erro.

**Detalhe** aceita uma só opção de cada vez, por isso a separação de cores não se combina com **Manter sombreado** nem com **Pontilhamento**.

## Pontilhamento de altura

Pode distribuir erro de arredondamento por blocos pequenos de alturas vizinhas quando a entrada contém alturas entre fronteiras de camada. Estas diferenças podem sugerir tons intermédios à distância. Exige correspondência melhorada e atua no mapa exportado, não na origem 2D. Para o usar, escolha **Pontilhamento** em **Detalhe**.

![Com alturas fracionárias, compara-se ajuste direto com distribuição do erro por alturas imprimíveis próximas.](16_height_dithering.svg)

_Mecanismo esquemático, não antes/depois garantido. Topos diferentes não significam cores de bobina extra._

Com o dithering ativado, a pintura automática procura uma altura intermédia entre a camada selecionada e uma camada imprimível adjacente quando a mistura melhora a correspondência prevista. As correspondências exatas e as dos alvos calibrados mantêm a altura selecionada; as regiões sem uma mistura vizinha útil permanecem inalteradas. Regenere o modelo depois de alterar a opção e compare a pré-visualização com o resultado no laminador. Desativar o dithering repõe a correspondência discreta habitual.

O tamanho do ponto segue **Largura de linha** nas **Definições de impressão 3D** em relação ao **Tamanho do píxel**, arredondado a blocos inteiros. É aproximado, não garantia exata de largura mínima. Regiões de bordo evitam o mesmo tratamento para reduzir artefactos. Verifique ilhas pequenas e deslocações extra.

Com erro fracionário, a redistribuição pode ajudar tons amplos mas tornar gráficos pequenos ruidosos e geometria pesada. Não acrescenta gama ausente nem valida calibração sem apoio. Muitas pequenas regiões tornam a combinação com Pintura plana especialmente dispendiosa porque partilham cada camada completa.

## Definições do otimizador

![Prioridades uniforme, central e periférica, com detalhe crescente representado por mais alturas possíveis.](18_optimizer_choices.svg)

_Pesos e escolhas esquemáticos, não cores medidas nem contagens exatas. Zonas escuras recebem menos prioridade, não são removidas._

| Controlo | Escolhas e efeito |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Algoritmo** | **Rápido:** pesquisa menor e rápida. **Equilibrado:** predefinição geral. **Minucioso:** refinamento mais fundo com vários inícios. **Profundo:** pesquisa ampla e cara. **Ordem base exata:** enumera ordens aplicáveis sem repetição. |
| **Prioridade das regiões** | **Uniforme:** mesmo peso por píxel. **Centro:** favorece cores centrais. **Margens:** favorece cores exteriores. Altera prioridades, não recorte nem extrusão. |
| **Zona importante** | **Marcar em 2D** abre a ferramenta que marca o que deve corresponder melhor. O controlo deslizante define quanto contam as marcas, 50% por predefinição. Consulte [Zona importante](#important-area). |
| **Detalhe das transições** | **Compacto (80%)**, **Detalhado (90%, predefinição)** e **Máximo (95%)** definem opacidades finais. Mais permite transições altas e cores intermédias, sujeitas a convergência antecipada e limite. |
| **Semente (opcional)** | **Automática** deriva uma semente estável das entradas. Introduza inteiro para outra pesquisa determinística; limpe para automática. Não é um controlo de qualidade. |

O detalhe afeta transições superiores, não a fundação opaca. Não aumenta resolução nem estreita extrusão. Cores adicionais podem não ajudar esta imagem.

Com a mesma semente, níveis heurísticos superiores conservam o melhor inferior, exceto com **Manter sombreado**. Continua a ser otimização de previsões. A ordem exata verifica 109 600 ordens não vazias com oito filamentos e 986 409 com nove. Repetições usam refinamento separado, não prova exaustiva de todos os empilhamentos repetidos.

## Zona importante

Marque um rosto ou um texto [em 2D](loading-images#mark-the-important-area) e a pintura automática favorece as cores dessa zona. Os píxeis marcados partilham a percentagem do controlo deslizante e toda a imagem partilha o resto, por isso uma marca pequena conta tanto como uma grande. Com mais filamentos, as marcas conseguem mais; com apenas dois, raramente mudam alguma coisa.

Com **Correspondência de cores melhorada** ativada, a pintura automática planeia uma vez sem as marcas e outra com elas. Só usa o segundo plano se a zona marcada ficar mais próxima. **Resultados** mostra os dois valores para a zona marcada e para o resto da imagem, para ver o que o resto perde. As marcas contam por cor: uma parede da mesma cor que um rosto muda com ele. Com **Manter sombreado**, as marcas também reforçam o sombreado dessa zona, por isso um rosto marcado fica menos plano.

- Os modelos normais e **Pintura plana** precisam de **Correspondência de cores melhorada**. Sem ela, o brilho define as camadas e as marcas não mudam nada.
- **Pilhas por região** e **Modo multicabeças** usam as marcas com ou sem ela. Aí comparam-se os modelos terminados, por isso **Resultados** mostra a zona marcada depois de criar o modelo.

## Vista de resultados

Depois de a Pintura automática concluir o cálculo, o painel direito mostra um seletor **Modelo 3D** / **Resultados**. **Resultados** abre na primeira vez que surgem resultados, e cada **Gerar modelo 3D** volta a **Modelo 3D**. Recalcular mantém a vista que escolheu. Nos telemóveis, os **Resultados** ocupam todo o ecrã e só abrem quando os escolhe. Começam com a sua imagem e a impressão prevista; arraste o divisor para as comparar.

| Secção | O que mostra |
| ------ | ------------ |
| **Resumo** | Quão bem as cores correspondem e se estão calibradas, além de ΔE médio, certeza e altura da pilha. |
| **Zona importante** | Surge quando as marcas podem alterar o modelo: ΔE médio na zona marcada e no resto da imagem, sem e com as marcas. |
| **Próximo passo** | O que fazer a seguir: imprimir uma Prova de paleta para as maiores cores simuladas, concluir uma prova de validação ou experimentar outro filamento. **Sugerir o próximo filamento** também está aqui. |
| **Cores** | Cada cor da imagem ao lado da cor de impressão prevista, o seu ΔE, a origem da previsão e a sua parte da imagem. A pior cor fica assinalada. Ordene a lista por **Maior área** ou **Pior correspondência**. |
| **Típico** / **Percentil 95** / **Pior** | **Típico** é a mediana do ΔE por área da imagem. No máximo, 5% da área da imagem com previsão está pior do que o **Percentil 95**. **Pior** é a pior cor individual. |
| **Zonas de transição** e **Detalhes** | Recolhidos por predefinição, mas a barra colorida da pilha de filamentos está sempre visível. Detalhes contém a análise da separação de cores, os fatores da Confiança do resultado, o modelo de aparência e as estatísticas do otimizador descritas abaixo. |

Clique numa cor da lista **Cores** para ver onde está na imagem.

O ΔE compara uma cor-alvo com a previsão do Kromacut para ela. Um ΔE pequeno só significa que a previsão está próxima; uma previsão simulada pode ainda diferir da impressão real. Com **Correspondência de cores melhorada** desativada, um modelo padrão define as alturas pela luminância e não por estas correspondências, por isso o relatório indica que as cores listadas são apenas as correspondências imprimíveis mais próximas. Com **Modo multicabeças** ou **Pilhas por região**, a impressão pode usar pilhas diferentes da sequência partilhada, por isso o relatório assinala as cores listadas e o ΔE como estimativas.

Quando uma definição muda depois de o modelo ser gerado e este deixa de corresponder, o separador **Modelo 3D** mostra um ponto e a vista 3D mostra uma pequena etiqueta **Desatualizado**. O modelo antigo continua visível e ainda o pode rodar, ampliar e exportar. Clique em **Gerar de novo** na etiqueta, ou em **Gerar modelo 3D**, quando quiser que o modelo corresponda aos resultados.

**Copiar**, ao lado do título **Cores**, coloca a lista na área de transferência como tabela, pronta a colar numa folha de cálculo.

## Comparar resultados

Clique em **Manter este** num modelo gerado para o pôr de lado. Altere as definições que quiser, gere o modelo de novo e abra **Comparar** para ver os dois lado a lado: a imagem que cada um imprime, o ΔE médio, a altura, as trocas de filamento e os filamentos, e uma lista das definições diferentes. O verde marca o melhor valor. A imagem e o ΔE usam as cores que o modelo imprime de facto, por isso podem diferir das correspondências mais próximas em **Resultados**.

**Usar este** repõe todas as definições do resultado mantido, incluindo os filamentos e a semente, e gera-o de novo. **Anular**, ao lado do modelo, volta às definições que tinha antes. Não altera a [zona importante](#important-area) da imagem. Se entretanto esta, a calibração ou a versão do Kromacut mudou, o plano pode ser diferente e uma nota indica-o.

Pode manter até quatro modelos de Pintura automática; as imagens pequenas acima dos cartões escolhem qual comparar. Depois de editar a imagem 2D, os resultados mantidos continuam disponíveis, mas ficam marcados como criados a partir de outra versão. São incluídos nos [ficheiros de projeto](loading-images#save-and-open-projects). Carregar outra imagem apaga-os, tal como recarregar a página sem ter guardado um projeto.

## Zonas de transição e confiança

Estas leituras estão na vista de resultados: as zonas em **Zonas de transição** e o resto em **Detalhes**.

| Leitura | Interpretação |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Zonas de transição** | Sequências físicas com início, fim e espessura. Indicadores comprimidos significam menos espessura que a ideal. |
| **Altura total / camadas físicas** | Dimensões calculadas, não contagem de cores ou bobinas. |
| **Estado de separação** | Cores preservadas/fundidas, capacidade, pior ΔE preservado e repetições. Alvos fundidos não são correspondências bem-sucedidas acima do limite. |
| **Modelo de aparência** | Indica se há simulação, ajuste, comparação local ou matriz. Contagem de medições não significa que todos os resultados foram medidos. |
| **Confiança de previsão: média / mínima** | Força de apoio das cores mapeadas. Média ponderada pode ocultar zona fraca revelada pelo mínimo. Contagens distinguem medição, interpolação, ajuste e simulação. |
| **Confiança do resultado** | Combina calibração HD, cobertura e compressão. Não é percentagem medida de exatidão nem igual à confiança de previsão. |
| **Calibração / Cobertura / Compressão** | Qualidade HD, cobertura das cores e impacto do limite. Valores altos não certificam impressão. |
| **Pontuação de qualidade** | Comparação do otimizador, não medição. Em separação não estrita incompleta passa a **Paleta parcial**. |
| **Iterações / Acerto de cache** | Trabalho e reutilização. Mais iterações não provam melhor cor. |
| **Ótimo exato / Melhor encontrado** | Comparação exaustiva sem repetição versus refinamento heurístico/repetido. Nenhum prova exatidão física. |
| **Nenhuma sequência removível** | Eliminar uma só sequência não preserva prioridades. Outra reorganização múltipla pode ser melhor. |

A evidência enfraquece longe de medições, quando vizinhas discordam ou previsões de validação falham. A correspondência normal pode incluir custo limitado de incerteza. Separação usa ΔE bruto para elegibilidade; incerteza não torna válida uma cor fora do limite.

Depois de mudar processo ou altura, examine o resumo. Alta calibração geral não significa que cada nova receita tenha apoio. Consulte [Fluxos de calibração](calibration-workflows).

## Sugerir o próximo filamento

**Sugerir o próximo filamento** está na secção **Próximo passo** da vista de resultados. Procura uma cor hipotética que melhore cobertura, não um produto anunciado nem bobina carregada.

| Campo ou ação | Significado |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Amostra hexadecimal** | Cor opaca sugerida. |
| **ΔE estimado +…%** | Redução estimada de erro médio considerando misturas se adicionada. Mais é melhor; não é confiança. |
| **HD** | Estimativa emprestada do filamento existente mais próximo em cor percetual. Não medida para um produto. |
| **Abrange** | Percentagem de píxeis com erro estimado melhorado. |
| **Isolamento** | Distinção dos atuais entre 0 e 1. Maior indica lacuna mais separada. |
| **Adicionar aos filamentos** | Adiciona linha `Kromacut-Suggestion-…` e recalcula. |

Encontre uma bobina real se útil e introduza cor/calibração reais. Não imprima assumindo que a linha hipotética existe. Sugestões reiniciam quando mudam cores ou filamentos. Sem candidato significa que o conjunto já cobre bem segundo este teste aproximado.

## Pilhas por região

Ative **Pilhas por região** para dar a cada cor da imagem a sua própria pilha de filamentos. Normalmente, cada cor imprime as primeiras camadas de uma única sequência de filamentos partilhada, pelo que uma cor que precise de uma pilha invulgar obriga todas as cores acima dela a imprimir também essas camadas. Com esta opção, cada cor começa na base partilhada e continua com a sua própria pilha curta, feita de quaisquer filamentos carregados. Uma cor só muda quando se prevê que a sua própria pilha fique igual ou melhor. Muitas vezes é apenas o topo visível da sua pilha antiga, porque algumas camadas abaixo as camadas mais profundas já não alteram a cor.

- Vários filamentos partilham a mesma camada impressa, por isso é necessária uma impressora multimaterial (AMS, CFS ou trocador de ferramentas). Exporte em 3MF e atribua cada objeto de filamento no fatiador.
- **Máx. de filamentos por camada** (2–16, predefinição 4) limita quantos filamentos uma camada pode conter. Na pintura plana, todas as cores terminam na mesma camada de face, pelo que o limite nunca desce abaixo do que a pintura plana normal já precisa.
- As impressões em relevo precisam de mais trocas de ferramenta do que a sequência partilhada. As placas de pintura plana ficam normalmente mais finas, com aproximadamente o mesmo número de trocas de ferramenta.
- O pontilhado de altura não se aplica, e as pilhas por região não podem ser combinadas com o modo multicabeças. Com a preservação da separação de cores ativa, as cores que ela mantém separadas continuam separadas nas suas próprias pilhas, dentro do seu limite. São planeadas até 128 cores da imagem, menos em imagens muito grandes; acima disso, o modelo usa a sequência partilhada, por isso reduza primeiro as paletas grandes em 2D. **Manter sombreado** atua apenas na sequência partilhada; a pilha própria de uma região procura a sua cor mais próxima.

## Camada de base

**Camada de base** adiciona uma primeira camada de um filamento do teu perfil sob todo o modelo, por exemplo um verso preto ou branco uniforme. A base tem a espessura de uma primeira camada, com a altura de **Primeira camada** com que o modelo é criado; na Pintura plana virada para baixo, é arredondada para cima para camadas normais inteiras. A pintura automática planeia as suas próprias cores por cima: a primeira cor já não tem de ser uma fundação opaca, por isso a base pode transparecer através das camadas finas, e as cores previstas têm isso em conta. **Nenhuma** não adiciona base, como antes. Se eliminares o filamento da base do perfil, a escolha volta a Nenhuma.

- Escolher o filamento com que a pintura automática começaria de qualquer forma não muda nada, porque esse filamento já é a fundação.
- A base funciona com todos os métodos de impressão da pintura automática. Com a sequência de trocas partilhada, a impressão começa no filamento da base. Na Pintura plana virada para cima é a camada de baixo, e na Pintura plana virada para baixo é o verso da placa, impresso por último. As pilhas por região e o modo multicabeças mantêm-na como primeira camada de cada cor.
- O filamento oculto nunca substitui a base. Só imprime camadas ocultas acima dela.
- **Altura máxima** inclui a base.

Mudar a base volta a executar a pintura automática, por isso os resultados são atualizados e o modelo fica marcado como desatualizado. As instruções de impressão acrescentam uma caixa **Camada de base** que indica o filamento da base.

## Filamento para material oculto

No interior de uma impressão, as camadas de cima podem esconder totalmente o material. **Material oculto** imprime esse material com outro filamento do seu perfil, por exemplo um barato ou abundante. O Kromacut só considera o material oculto se esse filamento não mudar nenhuma cor prevista mais de ΔE 1, por isso uma base escura fina sobre um filamento oculto claro fica como está. **Auto** mantém a base e o fundo como antes, tal como escolher o filamento da base.

- Na Pintura plana e com pilhas por região, o filamento oculto imprime as camadas inferiores ocultas de cada cor e o fundo sob as colunas mais curtas. É mais um objeto de filamento, chamado Filler, a menos que o mesmo filamento imprima também camadas visíveis.
- Com a sequência de trocas partilhada só podem mudar as camadas ocultas sob todas as cores, por isso normalmente nada fica oculto. Quando fica, a impressão começa com o filamento oculto, a seguir à camada de base, se estiver definida, e troca depois para a base.
- No modo multicabeças, o filamento oculto vai para uma cabeça livre. Sem cabeça livre, vai para uma cabeça cujo filamento essas camadas já não precisam, e o plano das cabeças acrescenta um ponto de troca depois dessas camadas. Se não sobrar nenhuma cabeça livre, essas camadas mantêm o seu próprio filamento, e a linha sob a opção indica-o.
- A linha sob a opção mostra que parte do modelo o filamento oculto imprime e quantas trocas ou trocas de ferramenta acrescenta ou poupa. Também avisa quando uma camada tem mais filamentos do que **Máx. de filamentos por camada**.

Mudar o filamento oculto marca o modelo como desatualizado sem voltar a executar a pintura automática, por isso volte a gerá-lo para o aplicar. A pré-visualização 3D mostra essas partes na cor dele, e o intervalo de camadas mostra-as dentro do modelo. As instruções de impressão acrescentam uma caixa **Filamento oculto** que indica o que carregar, exceto com a sequência de trocas partilhada, em que o plano de trocas inclui o filamento oculto.

## Impressão multicabeças

Ativa o modo multicabeças na pintura automática e escolhe 2–8 cabeças e uma profundidade de pesquisa. Ao criar o modelo, a ordem dos filamentos é analisada em segundo plano e cada região da imagem recebe o seu próprio filamento em cada camada. A pré-visualização mostra a mistura simulada; **Cores dos filamentos** mostra o filamento real. O modo multicabeças e a pintura plana excluem-se mutuamente.

Ativar **Modo multicabeças** desativa **Pintura plana** e **Pilhas por região**, e ativar qualquer uma destas opções desativa **Modo multicabeças**. Uma nota breve junto ao interruptor indica que modo foi desativado.

Após criar o modelo com sucesso, segue o plano das cabeças nas instruções de impressão: carrega os filamentos indicados antes de imprimir, deixa sem uso as cabeças marcadas como VAZIA e recarrega apenas as assinaladas em cada ponto de controlo. Exporta como 3MF para preservar as atribuições físicas das cabeças, as cores dos filamentos e os marcadores de pausa M600 nas mesmas camadas de mudança. Usa uma impressora multicabeças compatível e verifica o mapeamento das cabeças, as alturas das camadas e as pausas no programa de corte.

Se a análise falhar ou não encontrar uma disposição utilizável que melhore o resultado, é criado o modelo normal de uma só cabeça e são apresentadas a cor inicial, as instruções de mudança de cor e uma notificação. Alterar a imagem cancela a análise pendente; cria novamente o modelo para a nova imagem.

As impressões de calibração usam o mesmo número de cabeças enquanto o modo multicabeças estiver ativo; consulta [Fluxos de calibração](calibration-workflows). Para sequências, janelas, profundidade da pesquisa e o processo completo, consulta [Impressão multicabeças](multi-head-printing).

Seguinte: [Pintura plana](flat-paint), [Fluxos de calibração](calibration-workflows) ou [Geração e exportação](generating-exporting-output).
