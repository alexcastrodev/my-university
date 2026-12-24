---
version: 1.1
updatedAt: 2026-12-24
title: "Por que Float Falha para Dinheiro: NUMERIC, Centavos-como-Inteiros, e BigDecimal"
summary: Por que o float perde centavos, qual tipo usar para dinheiro e como arredondar e dividir também fazem centavos sumirem.
---
## Objective

`0.1 + 0.2` dá `0.30000000000000004` em `float`. Em dinheiro, isso vira um centavo que ninguém sabe explicar. Esta lição mostra o tamanho do erro, qual tipo usar e os outros dois lugares em que centavos somem: arredondar e dividir.

## Use Cases

- Escolher o tipo de uma coluna de preço.
- Descobrir por que o total da fatura difere em um centavo.
- Dividir um valor em parcelas.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### O erro, medido

Somei 0,10 um milhão de vezes. O valor certo é 100.000:

| Tipo | Resultado |
|---|---|
| `real` | **100958.34** |
| `double precision` (`float8`) | 100000.00000133288 |
| `numeric(12,2)` | 100000.00 |
| `bigint`, em centavos | 10000000 |

O `real` errou por 958. O `float8` errou por pouco, mas a comparação `0.1 + 0.2 = 0.3` já é **falsa**: uma verificação de "foi tudo pago?" falha.

O motivo: o `float` guarda frações em base 2, e 0,1 não tem um fim exato nessa base, assim como 1/3 não tem na nossa.

```viz
type: moves
mark 0 | "0.1" é armazenado como 0.1000000000000000055511151231257827021181583404541015625, o valor binary64 mais próximo, não o decimal exato.
mark 1 | "0.2" é armazenado como 0.200000000000000011102230246251565404236316680908203125, também não exato.
mark 2 | Somar as duas aproximações armazenadas dá 0.3000000000000000444089209850062616169452667236328125, que imprime como 0.30000000000000004, não 0.3.
---
0.1
0.2
sum
```

### E a velocidade?

Na soma de 1 milhão de linhas: `float8` 31 ms, `numeric` 43 ms, `bigint` 32 ms. A diferença não justifica o risco.

### O que usar

```sql
create table invoices (
  amount   numeric(12, 2) not null,
  currency char(3)        not null
);
```

- **`numeric(12, 2)`:** a escolha padrão. É exato e fácil de ler.
- **`bigint` em centavos:** usado por APIs de pagamento. É exato e rápido. Cuidado com as moedas: o iene não tem centavos, e o dinar do Kuwait tem três casas.
- **`money`:** evite. O formato depende da configuração do servidor, e ele não guarda a moeda.

Para medidas, como temperatura ou distância, o `float8` é o tipo certo.

### Arredondar: por item ou no total?

Três itens de 0,10, com 23% de imposto:

| Quando arredondar | Imposto |
|---|---|
| em cada item | **0,06** |
| só no total | **0,07** |

As duas contas estão certas e dão números diferentes. A lei ou o contrato diz qual usar. Escreva a regra em um lugar só e salve o valor calculado, para não recalcular de outro jeito depois.

O `round` também muda conforme o tipo: `round(2.5)` é **3** em `numeric` e **2** em `float8`.

### Dividir

100 dividido por 3 dá 33,33, e 3 × 33,33 = **99,99**. Um centavo sumiu. Calcule a última parcela por subtração:

```sql
select round(100 / 3.0, 2)             as first_two,   -- 33.33
       100 - 2 * round(100 / 3.0, 2)   as last_one;    -- 33.34
```

E cuidado com inteiros: `7 / 2` é 3, e `7 / 2.0` é 3,5.

### Na aplicação

O tipo precisa ser exato no caminho inteiro. Em Java, use `BigDecimal` criado a partir de um texto: `new BigDecimal("0.10")`. Em C#, `decimal`. Em JavaScript, o `number` é um `float`: o driver `pg` devolve `numeric` como texto, e converter com `Number()` traz o problema de volta.

## Trade-offs

- **Um `numeric` sem precisão aceita qualquer quantidade de casas.** Defina-a, para não salvar 10,999 por engano.
- **Para câmbio e preços unitários, use mais casas,** como `numeric(18, 6)`, e arredonde só no fim.
- **Trocar uma coluna `float` por `numeric` não recupera** o que já se perdeu. Compare os totais com os documentos originais.

## Documentation Links

- [PostgreSQL Documentation: Numeric Types (numeric, decimal, real, double precision)](https://www.postgresql.org/docs/current/datatype-numeric.html) - doc
- [Java SE 25 API: BigDecimal](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/math/BigDecimal.html) - doc
- [David Goldberg, "What Every Computer Scientist Should Know About Floating-Point Arithmetic" (hosted by Oracle)](https://docs.oracle.com/cd/E19957-01/806-3568/ncg_goldberg.html) - doc
- [MDN: Number.prototype.toFixed()](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number/toFixed) - doc
