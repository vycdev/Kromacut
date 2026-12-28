---
title: Definições e controlos
slug: settings-and-controls
order: 80
description: Ações do cabeçalho, temas, persistência, paletas, perfis e controlos da área de trabalho.
---

# Definições e controlos

Esta página reúne controlos que afetam toda a aplicação ou passam despercebidos.

## Controlos do cabeçalho

| Controlo | Função |
| ------------- | ------------------------------------------------------------------------------ |
| Logótipo Kromacut | Volta à aplicação com documentação aberta; caso contrário abre a página inicial. |
| Voltar à aplicação | Aparece com documentação aberta; volta à aplicação. |
| Guias | Abre estes guias. **Voltar à aplicação** regressa ao seu trabalho. |
| Definições | Abre o diálogo com idioma, tema, recursos e atualizações. |

Em ecrãs maiores, as definições mostram as secções à esquerda: **Geral**, **Avançadas**, **Acerca** e, na aplicação de computador, **Atualizações**. No telemóvel, tudo aparece numa só página.

O tema oferece **Sistema**, **Escuro** e **Claro**. **Sistema** segue a preferência do sistema operativo ou navegador e atualiza quando muda. A escolha fica guardada para outras sessões.

O seletor **Idioma** altera interface, documentação, diagramas e páginas públicas. Escolha **Idioma do sistema** para seguir um idioma suportado do navegador/sistema ou selecione inglês, francês, alemão, italiano, romeno, espanhol, japonês, chinês simplificado, hindi, português europeu, ucraniano ou bengali. A escolha é local e não altera imagens, perfis, definições de impressão nem geometria. Traduções e tipos de letra estão incluídos na aplicação de ambiente de trabalho; nenhum serviço de tradução em linha recebe o trabalho.

As páginas públicas também têm seletor. A documentação traduzida usa ligações partilháveis com prefixo, como `/ro/docs/overview`. Os nomes de páginas e âncoras mantêm-se entre idiomas. Extensões, dados numéricos, nomes introduzidos pelo utilizador e títulos originais de obras comunitárias não são traduzidos.

O diálogo contém ligações para documentação, Discord, Reddit, GitHub e Patreon e mostra a versão atual. **Privacidade e dados locais**, **Termos e condições** e **Prémios** também estão disponíveis aqui e abrem no navegador no idioma selecionado.

Na aplicação de ambiente de trabalho, as Definições têm também uma linha **Abrir no laminador** que mostra o laminador usado por **Abrir no laminador**: **Perguntar sempre**, **Predefinição do sistema** ou o nome e a localização do laminador guardado. **Alterar** abre o seletor de laminador e guarda o laminador que escolher sem abrir nenhum ficheiro. **Esquecer** aparece quando existe uma escolha guardada e faz com que o Kromacut volte a perguntar. Consulte [Guardar e cancelar](generating-exporting-output#saving-and-cancelling).

O editor Web e o de computador procuram avisos no GitHub ao abrir e a cada 15 minutos enquanto estão visíveis. A opção está ativa por predefinição. O GitHub recebe os dados de ligação habituais. Os identificadores dos avisos já apresentados ficam no dispositivo. Desative **Avisos na aplicação** nas definições para parar estes pedidos.

Cada anúncio aparece uma única vez neste perfil do navegador ou na aplicação para computador e desaparece quando expira. Feche-o com ×. Desativar os anúncios não altera a verificação de atualizações da aplicação.

Os avisos podem incluir texto formatado, ligações e imagens. Ao carregar uma imagem, o servidor que a aloja recebe os dados de ligação habituais. As ligações abrem num novo separador ou no navegador predefinido.

## Modos da área de trabalho

Use **Imagem 2D** e **Modelo 3D** para alternar entre a preparação da imagem e a geração do modelo. Nos telemóveis são abreviados para **2D** e **3D**. Nos telemóveis, arraste a pega por baixo da imagem para a tornar mais alta ou mais baixa. Toque duas vezes para voltar à altura inicial.

Pode arrastar o separador vertical entre controlos e vista. Alargue o painel esquerdo para definições detalhadas ou a vista para examinar imagem/modelo.

A documentação usa ligações partilháveis `/docs/...`. Abri-las leva diretamente ao guia correspondente.

Prima **Ctrl+K** (**Cmd+K** no macOS), ou a lupa no cabeçalho, para procurar pelo nome qualquer ferramenta, vista, cartão, definição ou guia. As setas escolhem um resultado e **Enter** abre-o. Uma definição é mostrada, nunca alterada. Uma ferramenta ou vista já ativa volta a desligar-se.

Em ecrãs pequenos, expanda **Conteúdo** para escolher guia ou **Nesta página** para uma secção. Ambos fecham após seleção para deixar espaço de leitura. Abra ilustrações em tamanho completo clicando ou focando a ligação e premindo Enter.

A maioria das secções laterais pode recolher-se pelo título. Recolher esconde controlos, não efeitos: ajustes, impressão e otimizador continuam ativos. Resumos e pontos de estado ajudam a detetar alterações. O estado aberto/fechado é recordado. Expandir não repõe definições.

**Anular / Refazer** partilha o histórico da imagem entre 2D e 3D. Não é histórico de filamentos, calibração, alturas nem otimizador. Use reposições de cada painel quando existirem e regenere após restaurar a imagem.

Em 2D, **Ctrl+Z** (**Cmd+Z** no macOS) anula e **Ctrl+Shift+Z** (**Cmd+Shift+Z**) refaz uma edição da imagem. No Windows e no Linux, **Ctrl+Y** também refaz. Os atalhos são ignorados em campos editáveis, caixas de diálogo, painéis emergentes, menus e listas abertas, durante o recorte ou o processamento e em 3D. Consulte [Atalhos do histórico 2D](image-adjustments#2d-history-shortcuts).

Em 2D também funcionam teclas simples: **B** para Pincel, **E** para Borracha, **G** para Preenchimento, **T** para Texto, **I** para recolher uma cor, **R** para medir, **C** para Recortar, **M** para marcar a zona importante, **[** e **]** para o tamanho da ferramenta, **+** e **-** para o zoom, **1** para 100% e **0** para ajustar a imagem. Prima **?**, ou o botão com o ponto de interrogação no cabeçalho, para a lista de todos os atalhos. Mantenha **Espaço** premido e arraste para mover a imagem com uma ferramenta ativa.

Em 3D, **Espaço** reproduz as camadas, **←** e **→** avançam uma camada, **F** ajusta o modelo à vista, e **1**, **2**, **3** e **4** mostram-no inclinado, de cima, de frente e de baixo.

## Aceleração WebAssembly experimental

O interruptor **Aceleração WebAssembly** nas Definições executa **Remover pontilhamento** e a redução de cores de **Aplicar** em **Reduzir cores** com versões WebAssembly mais rápidas dos mesmos passos. Também executa **Limpar contornos** e **Juntar cores pequenas** em imagens a partir de cerca de 512 × 512 píxeis. **Transferir 3MF** também escreve e comprime o modelo mais depressa, e o ficheiro contém o mesmo modelo. A redução de cores é a que mais ganha em fotografias grandes. Está ligado por predefinição. O resultado é idêntico píxel a píxel, por isso pode ligá-lo ou desligá-lo a qualquer momento. Se a versão WebAssembly não carregar ou não funcionar, a versão normal assume e o passo termina na mesma. As outras ferramentas ainda não são afetadas.

## Definições de impressão guardadas

O Kromacut recorda no navegador **Tamanho do píxel**, **Altura de camada**, **Primeira camada**, **Largura de linha** e **Malha suavizada**.

Use Repor em **Definições de impressão 3D** para voltar aos valores predefinidos, incluindo 0,42 mm de largura efetiva.

As definições são locais ao navegador/site ou aplicação atual. Não são cópia da imagem nem projeto completo; outros navegadores e a aplicação não têm de as partilhar. Exporte paletas e perfis importantes antes de limpar dados. Carregar um perfil restaura filamentos e evidências, não imagem nem malha pronta.

Os perfis de filamento, com os dados de calibração e de aparência, são guardados no armazenamento IndexedDB do navegador, muito maior do que os poucos megabytes do armazenamento normal do site. Os perfis guardados por versões anteriores passam para lá automaticamente, sem alterações, na primeira abertura desta versão. Se o IndexedDB não estiver disponível, como em algumas janelas privadas, os perfis ficam no armazenamento normal do site, onde conjuntos de calibração muito grandes podem não ser guardados. A cópia de recuperação da imagem de trabalho também fica no IndexedDB; consulte [Anular, transferir e limpar](loading-images#undo-download-and-clear). A [biblioteca de filamentos](auto-paint#filament-library) é guardada com eles.

**Os seus dados**, nas definições, mostra aproximadamente quanto o Kromacut guarda neste navegador ou na aplicação de computador. **Eliminar…** remove tudo: a imagem aberta com os passos de anular, a biblioteca de filamentos, os perfis de filamentos com a calibração, as paletas personalizadas, os perfis de impressão, as cópias de projetos do navegador, os filamentos atuais e todas as definições. Antes, pode guardar o projeto, a biblioteca, todos os perfis e as paletas em ficheiros e importá-los mais tarde. Feche os outros separadores do Kromacut antes de eliminar, porque um separador aberto pode voltar a guardar o seu trabalho. Os ficheiros guardados ou exportados mantêm-se, tal como a escolha do slicer e os ficheiros de diagnóstico da aplicação de computador.

O site guarda também no navegador uma cópia dos seus próprios ficheiros, para que o Kromacut abra mais depressa da próxima vez e funcione sem ligação. A cópia não contém dados seus e não é contada no tamanho aqui mostrado. **Eliminar…** também a remove, e ao abrir o Kromacut é criada uma nova. Depois de uma atualização, uma ligação lenta pode abrir mais uma vez a versão anterior enquanto a nova é transferida.

## Estado guardado de pintura automática

As definições preservadas entre sessões incluem:

- Filamentos.
- Modo de pintura.
- Altura máxima e altura de camada da cunha.
- Correspondência de cores melhorada e a sua opção de **Detalhe**.
- O limite ΔE único da separação de cores e a exigência de correspondência para todas.
- Limite total de repetições, partilhado entre aparições extra no empilhamento.
- Detalhe das transições.
- Largura de linha, editada em **Definições de impressão 3D**, para avisos, limpeza de pontos e pontilhamento, mais a preferência **Omitir pontos isolados de cor**. A limpeza não remove todos os avisos nem controla o pontilhamento de altura.
- Pintura plana e preferência de face para cima sem transparente.
- Modo multicabeças, número de cabeças, profundidade da pesquisa e agrupamento de cores.
- Pilhas por região e Máx. de filamentos por camada.
- Camada de base e filamento oculto. Se o filamento da base for eliminado, a escolha volta a Nenhuma, e se o filamento oculto for eliminado, volta a Auto.
- Algoritmo e semente do otimizador.
- Prioridade das regiões.
- Intensidade da zona importante. As marcas pertencem à imagem e ao seu projeto.

Os perfis são separados deste estado. Use-os para conjuntos nomeados que possa carregar, importar ou exportar.

## Ficheiros de paleta

Paletas personalizadas destinam-se à redução 2D e usam `.kpal`. Na aplicação para computador, a exportação da paleta abre **Guardar como**. Escolha uma localização com permissão de escrita ou cancele para continuar a trabalhar. No navegador é utilizada a transferência habitual.

A versão 2 acrescenta campos opcionais `disabledColors` (cores guardadas mas excluídas) e `colorNames` (nomes por cor). Ambos sobrevivem a exportação/importação. Ficheiros v1 carregam sem alterações, com todas as cores ativas e sem nome; um v2 aberto num Kromacut antigo trata todas como ativas.

Use paletas personalizadas para corresponder a filamentos conhecidos ou a uma coleção fixa.

## Ficheiros de perfis de filamentos

Os perfis são conjuntos nomeados que pode guardar, carregar, importar e exportar. Usam `.kfil` e guardam cores, nomes, HD, calibração, provas e avaliações, e planos limitados de matrizes e cores medidas quando disponíveis. Antigos `.kapp` continuam importáveis. Perfis antigos guardavam valores não calibrados na escala TD convencional; são convertidos automaticamente (×0,1) ao carregar/importar. Cada ficheiro contém cópias completas dos seus filamentos, por isso funciona sem a sua biblioteca de filamentos.

Abra o menu **⋯** ao lado do perfil e escolha **De um ficheiro…** para importar um ficheiro, ou **Perfis da comunidade…** para [transferir um perfil partilhado](community-profiles). Um ficheiro antigo com o mesmo ID sem aparência entra como cópia renomeada em vez de apagar evidências novas; uma falha de armazenamento mantém a lista e mostra erro. Use **Exportar como ficheiro .kfil** no mesmo menu para exportar o conjunto atual. A extensão predefinida é `.kfil`. Com edições por guardar, a exportação cria um perfil de «edições por guardar» sem evidências ligadas às identidades antigas.

### Formatos de importação suportados

| Formato | Extensão | Notas |
| ----------------------- | -------------- | ------------------------------------------------------------------------------ |
| Perfil Kromacut | `.kfil` | Nativo. Aceita um perfil ou uma matriz de perfis num ficheiro. |
| Perfil Kromacut antigo | `.kapp` | Antigo formato nativo, ainda totalmente suportado na importação. |
| JSON simples | `.json` | Aceite se tiver objeto de perfil ou matriz de objetos. |
| CSV/TSV de bobinas HueForge | `.csv`, `.tsv` | Ver abaixo. |

### Tratamento de duplicados

Ao importar, o Kromacut compara cada perfil com os existentes:

- **Mesmo ID:** normalmente substitui. Se apagaria evidências guardadas com um ficheiro sem evidência útil, importa cópia separada.
- **Mesmo conteúdo, ID diferente:** ignora só se dados de filamento e evidências forem iguais.
- **Mesmo nome, conteúdo diferente:** importa com sufixo numérico (por exemplo, `As minhas bobinas (2)`).

Após cada importação aparece um resumo de importados, substituídos, ignorados ou renomeados.

### Importar do HueForge

Bibliotecas de bobinas HueForge (`.csv` ou `.tsv`) são importáveis diretamente. Use **Export Spools** no HueForge para guardar CSV e depois abra o menu **⋯** ao lado do perfil, escolha **De um ficheiro…** e selecione o ficheiro. O delimitador (vírgula ou tabulação) é detetado no cabeçalho. Cada bobina torna-se `<Brand>-<Color Name>-<Hex>`, por exemplo `Inland Basic-Light Brown-#BF9C81`. UUID HueForge mantém-se como ID para evitar duplicados ao reimportar. As TD são entradas convencionais de retroiluminação/litofania e convertem-se em HD frontal.

## Avisos de atualização no ambiente de trabalho

A aplicação pode mostrar um aviso quando houver versão nova, permitindo abrir a página de transferência ou dispensar o lembrete.

Abra **Definições** para verificar manualmente. **Verificar ao iniciar** controla verificações ao abrir e está ativo por predefinição. As verificações manuais funcionam mesmo desligado.

No Linux, as AppImages com informações de atualização incorporadas podem ser atualizadas com ferramentas compatíveis, como o AppImageUpdate. Estas ferramentas utilizam o ficheiro `.AppImage.zsync` da versão para transferir as partes alteradas. As AppImages antigas sem essas informações exigem uma primeira transferência manual de uma versão compatível. O ficheiro `.zsync` não é um instalador e o aviso de atualização do Kromacut não instala atualizações automaticamente.

## Diagnósticos de pintura automática no ambiente de trabalho

A aplicação pode registar informação estruturada de novos cálculos. Abra **Definições** e ative **Registar diagnósticos de pintura automática** antes do cálculo. Não reinicia nem regista resultados já calculados.

Cada cálculo cria um `.jsonl` separado na pasta de diagnósticos. Use **Abrir pasta** junto à definição. Cada linha é um evento JSON completo, pelo que progresso, erros e cancelamentos permanecem legíveis mesmo sem conclusão.

Um registo completo inclui informação básica de execução, instantâneo de filamentos/calibração ativos, definições de geração e otimizador, amostras limitadas de progresso, estado de ajuste de aparência, decisões progressivas de níveis de repetição, camadas finais, todos os candidatos imprimíveis finais, comparações Delta E, confiança e medições que contribuíram para cores interpoladas ou ajustadas localmente. Regista cores de paleta processadas e pesos, não a imagem carregada. Dados de calibração/perfil podem ser sensíveis; examine antes de partilhar publicamente.

O registo destina-se a investigação e pode criar ficheiros grandes. Deixe desligado na impressão normal se não precisar dele.

## Abrir ficheiros a partir do ambiente de trabalho

As instalações de ambiente de trabalho associam os ficheiros `.kfil` e os antigos `.kapp` a perfis de filamentos, e os ficheiros `.kpal` a paletas. Faça duplo clique num ficheiro para o importar e selecionar no Kromacut. Se a aplicação já estiver aberta, é utilizada a janela existente. Aplicam-se as regras habituais de validação, migração, duplicados e preservação da calibração.

Os ficheiros abertos a partir do ambiente de trabalho ficam em espera enquanto o editor de paletas, a caixa de diálogo de calibração ou o formulário para mudar o nome ou guardar um novo perfil estiver aberto. Conclua ou cancele essa sessão para continuar as importações pendentes; os nomes introduzidos e o perfil em edição mantêm-se inalterados até lá.

As importações também ficam em espera enquanto edita o nome ou o campo HD de um filamento, ou enquanto o respetivo seletor de cor ou painel **Converter de TD** estiver aberto. Saia do campo ou feche o seletor ou painel para retomar as importações pendentes; as alterações aos filamentos por guardar continuam a exigir a sua decisão antes de serem substituídas por outro perfil.

Antes de substituir alterações aos filamentos por guardar, o Kromacut apresenta **Manter alterações** ou **Abrir perfil**. Mantenha as alterações para as guardar primeiro; abrir o perfil descarta-as. Os ficheiros abertos desta forma devem ter menos de 32 MiB. Os ficheiros JSON genéricos, imagens e modelos mantêm os procedimentos habituais de importação.

No Linux, as AppImages portáteis requerem integração no ambiente de trabalho para associar ficheiros. Se o Kromacut não for a aplicação predefinida, utilize **Abrir com** no gestor de ficheiros.

Seguinte: [Resolução de problemas](troubleshooting).
