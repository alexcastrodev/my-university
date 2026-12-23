---
version: 1.0
updatedAt: 2026-12-23
title: "PostgreSQL: jsonb na prática"
summary: "Como consultar e indexar jsonb, por que o planejador erra as estimativas, e como mudar um só campo 100 vezes levou uma tabela de 296 kB a 22 MB."
---
## Objective

Usar `jsonb` para a parte dos dados que varia de verdade, e colunas comuns para o resto. Saber consultar e indexar, e conhecer os dois custos escondidos: o planejador sabe pouco sobre o que está lá dentro, e mudar um campo regrava o documento inteiro.

## Use Cases

- Guardar os atributos de produtos de categorias muito diferentes.
- Manter o corpo original de um webhook, para processar de novo depois.
- Decidir se um campo novo vira coluna ou entra no JSON.

## Deep Dive

Medido no PostgreSQL 18, com 2 milhões de pedidos e uma coluna `payload` como `{"channel": "web", "items": 3, "coupon": "C50"}`.

### Leitura

```sql
payload -> 'items'        -- devolve jsonb: 3
payload ->> 'items'       -- devolve texto: '3'
payload @> '{"channel": "web"}'   -- contém?
payload ? 'coupon'        -- tem esta chave?
```

O tipo importa no `@>`. O número 3 e o texto "3" são diferentes:

```sql
SELECT count(*) FROM orders WHERE payload @> '{"items": 3}';     -- 285.714
SELECT count(*) FROM orders WHERE payload @> '{"items": "3"}';   -- 0, sem nenhum erro
```

### Duas formas de indexar

```sql
-- 1. uma chave conhecida: B-tree em uma expressão
CREATE INDEX ON orders ((payload ->> 'coupon'));
SELECT * FROM orders WHERE payload ->> 'coupon' = 'C50';

-- 2. qualquer chave: GIN
CREATE INDEX ON orders USING gin (payload jsonb_path_ops);
SELECT * FROM orders WHERE payload @> '{"coupon": "C50"}';
```

| Forma | Tempo para 2.000 linhas | Tamanho do índice |
|---|---|---|
| sem índice, `->>` | 57 ms | 0 |
| B-tree na expressão | 1,9 ms | 13 MB |
| GIN `jsonb_path_ops` | 7,4 ms | 6,8 MB |
| GIN padrão | não medido | 13 MB |

`jsonb_path_ops` tem metade do tamanho, mas atende `@>` e não `?`. **A consulta precisa usar a mesma forma do índice**: o GIN não ajuda `->>`, e o B-tree não ajuda `@>`.

### O planejador não enxerga lá dentro

Para uma coluna comum, o PostgreSQL guarda a frequência dos valores. Para `payload ->> 'coupon'`, ele usa um palpite fixo:

| Situação | Linhas estimadas | Reais |
|---|---|---|
| sem índice na expressão | 9.999 | 2.000 |
| com índice na expressão | 2.000 | 2.000 |

O índice em uma expressão também cria estatísticas para ela. Em uma consulta com várias tabelas, um erro como esse muda o plano (veja `postgresql-explain-and-the-query-planner`).

### Mudar um campo regrava tudo

```sql
UPDATE doc SET body = jsonb_set(body, '{k1}', '42') WHERE id = 1;
```

O documento tinha 219 kB. Depois de 100 atualizações de **um** campo, a tabela foi de 296 kB para **22 MB**. O PostgreSQL grava uma nova versão do valor inteiro a cada vez. Um contador, um status ou uma data que muda com frequência deve ser uma coluna.

### Ponha um limite na liberdade

```sql
ALTER TABLE orders ADD CONSTRAINT items_is_number
    CHECK (jsonb_typeof(payload -> 'items') = 'number');
```

Isso recusa `{"items": "3"}`, mas **aceita `{}`**: sem a chave, o resultado é `NULL`, e o `CHECK` só recusa `false`. Para exigir a chave, acrescente `payload ? 'items' AND ...`.

### Do JSON para uma coluna

Quando um campo começa a aparecer em muitas consultas, traga-o para fora com uma coluna gerada:

| Forma | Tempo para adicionar em 2 milhões de linhas | Aceita índice |
|---|---|---|
| `GENERATED ALWAYS AS (payload ->> 'channel') VIRTUAL` | 1 ms | não no PostgreSQL 18 |
| `... STORED` | 6.351 ms, regravando a tabela | sim |

`VIRTUAL` é novidade do PostgreSQL 18, e é o padrão nele. `STORED` tranca a tabela enquanto a regrava.

### Qual escolher

- O campo está em toda linha, participa de um filtro, de um `JOIN` ou de uma soma: **coluna**.
- O campo varia por tipo, vem de fora, ou só é exibido: **`jsonb`**.
- A lista cresce sem limite, como os itens de um pedido: **outra tabela**.

Durner et al. observam que a falta de um esquema fixo deixa lentas as consultas analíticas sobre JSON, e ganham velocidade justamente extraindo as chaves mais frequentes. É a mesma ideia da coluna gerada, feita pelo banco.

## Trade-offs

- **O `jsonb` não guarda o texto original.** Ele perde espaços, a ordem das chaves e as repetidas. Para conferir a assinatura de um webhook, guarde os bytes originais em `text` ou `bytea`.
- **Não existe chave estrangeira dentro do JSON.** Um `customer_id` ali pode apontar para ninguém.
- **Os nomes das chaves se repetem em cada linha.** Em 2 milhões de linhas, isso ocupa um espaço que uma coluna não ocuparia.
- **Documentos grandes vão para uma área separada (TOAST).** Ler qualquer campo traz o documento inteiro de volta. Evite `SELECT *` quando só precisar das outras colunas.

## Documentation Links

- [PostgreSQL Documentation: JSON Types](https://www.postgresql.org/docs/18/datatype-json.html) - doc
- [PostgreSQL Documentation: JSON Functions and Operators](https://www.postgresql.org/docs/18/functions-json.html) - doc
- [PostgreSQL Documentation: Generated Columns](https://www.postgresql.org/docs/18/ddl-generated-columns.html) - doc
- [Durner et al., "JSON Tiles: Fast Analytics on Semi-Structured Data", SIGMOD 2021](https://doi.org/10.1145/3448016.3452809) - paper
