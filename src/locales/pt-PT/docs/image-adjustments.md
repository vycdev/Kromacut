---
title: Ajustes de imagem
slug: image-adjustments
order: 35
description: Todos os controlos de tom e cor, o efeito nas cores-alvo e quando incorporar a pré-visualização na imagem.
---

# Ajustes de imagem

Os ajustes mudam a imagem-alvo antes da redução de cores. Não calibram filamento, alteram HD nem garantem que uma cor mostrada seja fisicamente imprimível.

Mova um controlo para pré-visualizar; a vista atualiza quando termina a interação. Todos começam a zero. A seta ao lado de um controlo, ou um duplo clique no nome, repõe esse controlo; a reposição do painel repõe todos e desativa o estilo. Clique num valor para o escrever; Enter confirma e Escape cancela. **Auto** define a exposição e o contraste a partir da imagem, para que os tons se distribuam mais entre o preto e o branco; os outros controlos mantêm-se. Se a imagem já usar toda a gama, ambos ficam a zero.

## Estilos

As miniaturas em **Estilo** mostram seis aspetos na sua própria imagem. Clique num para o pré-visualizar e clique de novo para o desativar. **Intensidade** mistura o aspeto com a imagem, de 1% a 100%.

| Estilo | Resultado | Filamentos a experimentar |
| --- | --- | --- |
| Preto e branco | Tons de cinzento. | Preto, cinzento, branco |
| Alto contraste | Sobretudo preto e branco, com poucos cinzentos entre ambos. | Preto, branco |
| Sépia | De castanho-escuro a creme. | Preto, castanho, bege |
| Quente | De castanho-escuro a amarelo-pálido, passando por laranja. | Preto, castanho, laranja, bege |
| Frio | De azul-marinho a azul-pálido, passando por azul. | Azul, ciano, branco |
| Duas cores | De uma cor escura a uma cor clara à sua escolha. | As duas cores escolhidas |

Um estilo colore cada píxel apenas pelo seu brilho, por isso zonas que só diferem na cor podem fundir-se. É aplicado depois dos controlos: use **Exposição**, **Contraste** e os outros controlos de tom para decidir o que fica escuro ou claro. **Duas cores** acrescenta botões para escolher a cor **Escuro** e a cor **Claro** e para as trocar. O último par fica guardado neste dispositivo.

Um estilo só muda a imagem. As zonas transparentes continuam transparentes, e os seus filamentos, paletas e definições de impressão não mudam. Também não reduz cores: clique em **Aplicar** e depois reduza as cores como habitualmente.

## Controlos de tom e cor

![Exemplos ilustrativos negativos, neutros e positivos para os doze ajustes.](32_adjustment_controls.svg)

_São tendências esquemáticas, não previsões calibradas. Os efeitos dependem da origem e dos outros ajustes ativos._

### Tom

| Controlo | Intervalo | Valores negativos | Valores positivos | Consequência para preparar a impressão |
| ---------- | ------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Exposição | −3 a +3 pontos, passo 0,01 | Escurece valores RGB. | Clareia; +1 duplica canais até ao corte. | Desloca tons gerais. Este ajuste de imagem renderizada não recupera informação RAW cortada. |
| Contraste | −100% a +100% | Aproxima tons do cinzento médio. −100% fica cinzento médio antes de outros ajustes. | Afasta tons do cinzento, cortando em preto/branco. | Separa zonas principais, mas pode achatar sombras e luzes subtis. |
| Altas luzes | −100% a +100% | Escurece regiões claras. | Clareia regiões claras. | Muda tons claros que competem pela paleta; não recupera detalhe ausente. |
| Sombras | −100% a +100% | Escurece zonas de sombra. | Clareia zonas de sombra. | Pode revelar diferenças escuras existentes antes da redução. |
| Brancos | −100% a +100% | Escurece a gama mais clara. | Clareia a gama mais clara. | Separa ou combina alvos quase brancos. Não é equilíbrio de brancos. |
| Pretos | −100% a +100% | Escurece a gama mais escura. | Clareia a gama mais escura. | Muda alvos quase pretos; preto puro mantém-se porque os valores são multiplicados. |

Altas luzes/Sombras cobrem gamas maiores do que Brancos/Pretos. Há sobreposição: um píxel muito escuro pode reagir a Pretos e Sombras. As gamas são avaliadas depois de Exposição, Contraste, Temperatura/Tonalidade e HSL, pelo que os controlos interagem.

### Cor e detalhe local

| Controlo | Intervalo | Valores negativos | Valores positivos | Consequência para preparar a impressão |
| ----------- | -------------- | -------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Saturação | −100% a +100% | Reduz intensidade; −100% dessatura. | Aumenta intensidade. | Muda diferenças de cor da imagem, não a gama física do filamento. |
| Vivacidade | −100% a +100% | Reduz mais a saturação em cores relativamente pouco saturadas. | Aumenta mais a saturação nessas cores. | Menos uniforme que Saturação, mas sem reconhecer tons de pele. Cinzento puro mantém-se. |
| Matiz | −180° a +180° | Roda matizes num sentido. | Roda no outro. | Recolore toda a imagem; edite uma amostra para uma só cor exata. |
| Temperatura | −100 a +100 | Mais frio: menos vermelho, mais azul. | Mais quente: mais vermelho, menos azul. | Ajuste aproximado de dominante, **não em kelvin**. |
| Tonalidade | −100 a +100 | Acrescenta verde. | Acrescenta magenta, aumentando vermelho/azul e reduzindo verde. | Corrige ou introduz dominante; não é um perfil medido de câmara. |
| Claridade | −100 a +100 | Suaviza contraste local. | Realça contraste e contornos locais. | Pode criar cores de bordo/halos que exigem quantização. Não recupera detalhe nem alarga linhas finas. |

Exceto Exposição, que avança em passos de 0,01, os controlos usam passos inteiros. O alfa não muda. A quantização tem outro comportamento: torna totalmente opacos os píxeis parcialmente transparentes.

## Pré-visualizar e aplicar

![A pré-visualização deriva da origem. Aplicar incorpora o aspeto e repõe os controlos; quantização, PNG e 3D usam depois esses píxeis.](33_adjustment_bake.svg)

**Aplicar** incorpora o aspeto na imagem subjacente, repõe os controlos a zero, desativa o estilo e cria um passo no histórico. Não reduz cores, gera o modelo nem muda definições de impressão. Fica desativado até escolher um estilo ou mover um controlo.

A pré-visualização e Aplicar são executadas em segundo plano quando possível. Enquanto Aplicar decorre, os controlos de ajuste aguardam. Se uma pré-visualização falhar, **Repetir pré-visualização** volta a calcular as definições atuais. Se Aplicar falhar, a imagem atual e os valores dos controlos mantêm-se para que possa tentar novamente.

A distinção importa:

- **Quantização, Redimensionar imagem, Transferir imagem e geração 3D usam a imagem de trabalho subjacente**, não ajustes por aplicar.
- **Cores da imagem** descreve píxeis subjacentes, pelo que as amostras não seguem ajustes em direto.
- Os retoques editam a imagem subjacente; ajustes ativos reaplicam-se por cima.
- Remover pontilhamento lê a imagem ajustada. Incorpore primeiro para não deixar ajustes ativos sobre o resultado processado.
- **Aplicar limiares** e **Juntar zonas estreitas** também leem a imagem ajustada e depois incorporam os ajustes e repõem os controlos, tal como **Aplicar**.

A sequência fiável é **pré-visualizar ajustes → aplicar ajustes → quantizar → examinar/limpar → gerar 3D**. Recorte e redimensione antes, quando possível.

## Repor e anular são diferentes

Repor remove um ajuste em direto, não uma edição já incorporada. Após Aplicar, os controlos a zero são esperados porque o efeito já está na imagem. Use **Anular** para restaurar a imagem anterior.

Aplicações repetidas atuam na imagem já editada, acumulando corte e perda de detalhe tonal. Anule primeiro ao comparar alternativas.

## Atalhos do histórico 2D

Usa **Ctrl+Z** (**Cmd+Z** no macOS) para anular uma edição e **Ctrl+Shift+Z** (**Cmd+Shift+Z**) para a refazer. No Windows e no Linux, **Ctrl+Y** também refaz. Estes atalhos funcionam no modo 2D, fora dos campos de texto, campos numéricos, caixas de diálogo e menus ou listas abertos. Ficam desativados durante o recorte ou processamento e não alteram a imagem no separador 3D.

Espera que a quantização ou a remoção de dithering termine antes de importar ou editar outra imagem. Os resultados de edições anteriores são descartados se a imagem tiver mudado ou se tiver começado outro processamento.

Seguinte: [Redução de cores](reducing-colors).
