---
version: 1.1
updatedAt: 2026-12-23
title: Pooling de Statement no JDBC e o Problema N+1 do JPA
summary: "Por que prepared statements só compensam quando são pooled por conexão, e quando o fetch eager do JPA vira um JOIN ou 101 consultas: o clássico problema de query N+1, medido no Hibernate 7.4."
---
## Objective

Entender duas das formas mais comuns de acesso a banco de dados custar mais do que deveria silenciosamente a partir de Java: prepared statements que nunca são pooled, e relacionamentos JPA que buscam entidades relacionadas uma query de cada vez em vez de juntas.

## Use Cases

- Explicar por que a primeira chamada a um determinado statement SQL numa conexão nova é mais lenta que a centésima, e por que isso é esperado, não um bug.
- Diagnosticar por que buscar uma entidade no JPA dispara silenciosamente dezenas ou centenas de queries extras.
- Decidir se um relacionamento JPA deve ser lazy, eager, ou buscado explicitamente com um `JOIN` numa query.

## Deep Dive

### Prepared statements só compensam quando são pooled

A vantagem de um `PreparedStatement` sobre um `Statement` simples é que o banco de dados pode reutilizar o que já sabe sobre o plano de execução de um statement — mas essa reutilização só acontece se o *mesmo* objeto de prepared statement for reutilizado, não recriado a cada chamada. O pooling de statement acontece **por conexão**: se duas threads pegam duas conexões diferentes do pool, cada conexão acaba com seu próprio pool separado de prepared statements, mesmo para o SQL idêntico. Isso tem duas consequências diretas: o tamanho do pool de conexões afeta a frequência com que uma query cai num statement "frio", ainda não pooled, numa dada conexão, e cada statement pooled consome espaço de heap na sua conexão — um pool de conexões maior significa mais memória presa em metadados de statement em cache, o que é um custo real contra o tempo de GC, não só um número para maximizar cegamente.

### A escolha lazy/eager do JPA, e por que eager não garante um `JOIN`

O JPA lê dados de três formas: `entityManager.find()`, uma query JPQL, ou navegando por um relacionamento a partir de uma entidade já carregada. Fields de relacionamento podem ser marcados `@Basic(fetch = FetchType.LAZY)` (não carregar até o getter ser efetivamente chamado — vale a pena para colunas `@Lob` grandes) ou `FetchType.EAGER` (carregar imediatamente junto com a entidade dona, o que já é o padrão para `@OneToOne`/`@ManyToOne`).

A parte que surpreende as pessoas: `EAGER` diz **quando** carregar, e não **como**. Se vai haver um `JOIN` depende de como você pede a entidade:

```java
@OneToMany(mappedBy = "stock", fetch = FetchType.EAGER)
private Collection<StockOptionPriceImpl> optionsPrices;
```

| Como as 100 ações foram lidas (Hibernate 7.4) | Consultas |
|---|---|
| `find(Stock.class, id)`, uma a uma | 100, cada uma **com** um `JOIN` |
| JPQL `from Stock` | **101**: 1 para as ações, mais 1 para cada |
| JPQL `from Stock s left join fetch s.prices` | **1** |

Com o `find()`, o Hibernate sabe tudo de que precisa antes de escrever o SQL, e usa um `JOIN`. Com JPQL, ele roda a consulta que **você** escreveu, que não fala dos preços, e só então descobre que os deve: mais uma consulta por ação. Este é o clássico **problema de query N+1**. (É comum ler que `EAGER` nunca gera um `JOIN`. Com o Hibernate de hoje, isso só vale para JPQL.)

E o `EAGER` não pode ser desligado: toda consulta que devolve entidades `Stock` paga pelos preços, mesmo quando a tela só mostra o símbolo. Então deixe os relacionamentos como `LAZY`, e peça o que precisa em cada consulta, com `join fetch` ou um entity graph. Veja `jpa-fetching-n-plus-one-entity-graphs-and-open-in-view`.

## Trade-offs

- **`FetchType.LAZY` é uma dica, não uma garantia** — o provider JPA tem liberdade para carregar os dados eagerly mesmo assim; não assuma que uma annotation lazy é levada a sério sem checar o que o provider realmente faz.
- **Um pool de conexões pequeno demais paga o custo do "statement frio" constantemente; um grande demais desperdiça heap com metadados de statement em cache em conexões que quase não são usadas** — este é um problema genuíno de tuning dos dois lados, não um "maior é sempre mais seguro".
- **O problema N+1 é invisível no código.** O código que percorre `stock.getOptionsPrices()` parece o mesmo quer custe uma consulta ou cem. Para pegar, olhe o SQL gerado ou as estatísticas do Hibernate, e não só o código:

  ```java
  for (Stock s : stocks) {           // 1 query para carregar `stocks`
      s.getOptionsPrices().size();    // LAZY: +1 query POR ação, aqui
  }
  ```

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 11 "Database Performance Best Practices", pp. 329-361 — book
- [Jakarta Persistence Specification](https://jakarta.ee/specifications/persistence/) — doc
- [PreparedStatement — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.sql/java/sql/PreparedStatement.html) — doc
