---
version: 1.0
updatedAt: 2026-12-23
title: "Testes metamórficos"
summary: "Como testar um código cuja resposta certa você não conhece: comparar dois resultados em vez de conferir um. Cinco relações para uma busca, três defeitos plantados, e qual relação achou cada um."
---
## Objective

Testar um código cuja resposta certa você não conhece. Em vez de conferir **o** resultado, confira a relação entre **dois** resultados: se eu acrescento um filtro, a nova lista precisa ser uma parte da anterior. Isso é o **teste metamórfico**.

## Use Cases

- Busca, recomendação e ordenação, onde ninguém sabe a lista certa de cor.
- Cálculos e simulações sem um valor oficial para comparar.
- Modelos de aprendizado de máquina e chamadas a modelos de linguagem.

## Deep Dive

### O problema do oráculo

Um teste comum precisa de um **oráculo**: algo que diga qual é a resposta certa. Para `2 + 2` é fácil. Para "buscar shoe entre 40 produtos, de 5 a 12 euros, página 2", quem escreve o teste acaba executando o código e copiando o resultado. Esse teste só diz que o código continua fazendo o que fazia.

Uma **relação metamórfica** evita a pergunta. Mude a entrada de uma forma conhecida e diga o que precisa acontecer com a saída.

### Cinco relações para uma busca

| Mudança na entrada | O que precisa acontecer |
|---|---|
| acrescentar um filtro | o resultado é um subconjunto do anterior |
| dividir a faixa de preço em duas | as duas partes somam o total, sem repetição |
| escrever o texto em maiúsculas | nada muda |
| embaralhar os dados guardados | nada muda |
| pedir página por página | as páginas juntas são a lista completa |

Em código, com dados aleatórios e uma semente fixa:

```java
@Test
void twoRangesAddUpToTheWhole() {
    for (int seed = 0; seed < 500; seed++) {
        var random = new Random(seed);
        var data = data(random);
        int cut = random.nextInt(20);

        var below = ids(all(data, new Query("", null, cut)));      // preço < cut
        var above = ids(all(data, new Query("", cut, null)));      // preço >= cut
        int sum = below.size() + above.size();
        below.addAll(above);

        assertEquals(sum, below.size(), "repeated, seed " + seed);
        assertEquals(ids(all(data, new Query("", null, null))), below, "missing, seed " + seed);
    }
}
```

Nenhuma lista esperada foi escrita. A semente na mensagem permite repetir a falha.

### Elas acham defeitos?

Três defeitos comuns foram plantados na busca, um de cada vez. Cada relação rodou com 500 sementes:

| Relação | `<=` em vez de `<` no mínimo | maiúsculas não ignoradas | ordenação sem desempate |
|---|---|---|---|
| filtro dá um subconjunto | 0 | 0 | 0 |
| duas faixas somam o total | **441** | 0 | 0 |
| maiúsculas não mudam nada | 0 | **500** | 0 |
| a ordem dos dados não importa | 0 | 0 | **500** |
| páginas juntas são a lista | 0 | 0 | 0 |

Duas lições aqui:

- **Cada relação enxerga um tipo de defeito.** Uma só não basta, e a primeira ideia (o subconjunto) não achou nenhum dos três.
- O defeito da terceira coluna é o famoso "o mesmo produto aparece em duas páginas": dois produtos com o mesmo preço, e o banco decide a ordem. A relação das páginas não o pegou porque os dados não mudaram entre uma página e outra. Embaralhar pegou.

### Onde procurar relações

- **Acrescentar**: mais um filtro, mais um item no carrinho.
- **Dividir e juntar**: o total das duas metades é o total do inteiro.
- **Mudar o que não importa**: ordem, maiúsculas, espaços, fuso horário, unidade.
- **Ir e voltar**: `decode(encode(x))` é igual a `x`.
- **Fazer duas vezes**: aplicar o desconto de novo não muda nada.
- **Escalar**: o dobro da quantidade, o dobro do preço, se não há desconto progressivo.

Pergunte a alguém do negócio: "o que posso mudar sem que a resposta mude?". A resposta vira um teste.

### Com aprendizado de máquina

Não há resposta exata, mas há relações: trocar o nome de uma pessoa não deveria mudar a nota de crédito, e reescrever a pergunta com sinônimos não deveria mudar a classificação. Meça a **taxa** de violações e coloque um limite, porque o modelo vai violar algumas.

### Diferença para testes por propriedade

São próximos. Uma propriedade fala de uma execução ("a lista está ordenada"), e uma relação metamórfica compara duas ou mais. O gerador de dados aleatórios serve aos dois.

## Trade-offs

- **Não prova que a resposta está certa.** Uma busca que sempre devolve uma lista vazia satisfaz as cinco relações. Mantenha alguns exemplos com resposta conhecida.
- **Uma relação errada dá alarme falso.** "O dobro da quantidade dobra o preço" deixa de valer quando surge um desconto progressivo. Confirme com o negócio.
- **Pelo menos duas execuções por teste.** Em código lento, reduza o número de sementes.
- **Achar boas relações exige conhecer o domínio.** É a parte difícil, e também a mais útil.

## Documentation Links

- [Tsong Yueh Chen e outros, "Metamorphic Testing: A Review of Challenges and Opportunities", ACM Computing Surveys, 2018](https://doi.org/10.1145/3143561) - paper
