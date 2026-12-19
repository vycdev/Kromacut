---
title: Perfis e paletas da comunidade
slug: community-profiles
order: 66
description: Transfira perfis de filamento e paletas de fabricantes partilhados por outros utilizadores e saiba quando calibrar os seus.
---

# Perfis e paletas da comunidade

Os utilizadores do Kromacut partilham perfis de filamento medidos e cartas de cores de filamentos através do repositório GitHub do Kromacut. Pode transferi-los dentro da aplicação em vez de começar com uma lista vazia. Uma transferência torna-se um perfil ou uma paleta normal no seu dispositivo: pode editá-lo, mudar-lhe o nome, exportá-lo ou eliminá-lo, e continua a funcionar offline.

## Transferir um perfil

1. Na **Pintura automática**, abra o menu **Importar perfil** na barra de filamentos e escolha **Perfis da comunidade…**. Com a lista de filamentos vazia, **Explorar perfis da comunidade** abre a mesma lista.
2. Procure um perfil por marca, gama de produto, cor ou impressora.
3. Escolha **Transferir**. O Kromacut guarda-o nos seus perfis e seleciona-o.

Se transferir um perfil que já tem, é selecionada a cópia guardada em vez de ser adicionada outra. Se editou um perfil transferido, transferi-lo novamente adiciona uma cópia separada, para que as suas edições nunca sejam substituídas.

Cada entrada mostra o selo e a impressora; abra **Detalhes** para ver o resto:

| Detalhe | O que indica |
| --- | --- |
| **Medido** | Os dados vêm de impressões de calibração do Kromacut: cunhas de distância de ocultação, Matriz de empilhamentos ou Prova de paleta. |
| **Estimado** | As cores vêm da carta de uma marca e as distâncias de ocultação são estimadas a partir da cor. Calibre antes de imprimir. |
| Impressora, bico | A máquina e o diâmetro do bico usados nas impressões de calibração. |
| Camadas | A altura de camada e a altura da primeira camada das impressões de calibração. |
| Fundo | A cor atrás das impressões quando foram medidas. |
| Luz, câmara | Como as impressões foram iluminadas e fotografadas. Estes fatores alteram as cores medidas. |

Os empilhamentos medidos só se aplicam às alturas de camada com que foram impressos. Um perfil medido com camadas de 0,08 mm não prevê nada para uma impressão de 0,12 mm, por isso defina a mesma **Altura de camada** e **Altura da primeira camada** nas definições de impressão antes de confiar nele.

## Transferir uma paleta de fabricante

As paletas de fabricantes listam pelo nome as cores de uma gama de filamentos, a partir da carta de cores da marca ou de uma base de dados comunitária de filamentos. No cartão **Paleta**, abra o menu **Importar paleta** e escolha **Paletas da comunidade…**; depois, **Transfira** as gamas que possui. Uma paleta transferida aparece em **Paletas de fabricantes** na lista **Paleta** e pode ser marcada como qualquer outra paleta.

[Filamentos mais próximos](reducing-colors#closest-filaments) só pesquisa as paletas de fabricantes que transferiu, por isso transfira as marcas que consegue comprar. Desativar uma cor numa paleta transferida também a retira das sugestões.

Se faltar uma paleta de fabricante usada num projeto antigo ou numa seleção guardada, esta mantém-se marcada mesmo que guarde o projeto sem ligação à Internet. Antes de reduzir as cores, transfira cada paleta em falta ou desmarque-a na lista de paletas. A transferência repõe as cores sem alterar o resto da seleção.

## Quando calibrar os seus

Um perfil da comunidade é um bom ponto de partida, não uma garantia. Calibre as suas bobinas quando:

- A sua impressora, bico, altura de camada ou altura da primeira camada forem diferentes dos do perfil.
- A sua bobina for de outro lote ou a cor parecer diferente da amostra do perfil.
- O perfil for **Estimado**.
- Uma impressão tiver saído visivelmente mais clara, mais escura ou mais translúcida do que a pré-visualização.
- As cores tiverem de corresponder com rigor, por exemplo num logótipo ou num tom de pele.

[Fluxos de calibração](calibration-workflows) explica as impressões. Guarde os resultados como perfil e considere partilhá-los.

## Partilhar as suas medições

Qualquer pessoa pode adicionar um perfil ou uma paleta. Exporte o perfil com o ícone de transferência na barra de filamentos e siga o [guia para contribuidores](https://github.com/vycdev/Kromacut/blob/develop/community/README.md): explica que detalhes de medição registar e como abrir um pull request. Se não conseguir abrir um pull request, use o formulário de issue **Community filament profile** no GitHub e anexe lá o ficheiro.

Cada contribuição é verificada automaticamente antes da revisão: ficheiro legível, detalhes de medição completos, valores plausíveis e duplicados. Depois de uma contribuição ser integrada, aparece na aplicação sem ser preciso atualizar a aplicação.

## Ligação e privacidade

A lista e os ficheiros só são transferidos do GitHub quando abre uma caixa de diálogo da comunidade ou escolhe **Transferir**. O GitHub recebe as informações normais de ligação, como em qualquer site. Nada sobre as suas imagens, perfis ou projetos é enviado. Sem ligação, a caixa de diálogo indica que não foi possível carregar a lista, e os perfis e paletas que já transferiu continuam a funcionar.
