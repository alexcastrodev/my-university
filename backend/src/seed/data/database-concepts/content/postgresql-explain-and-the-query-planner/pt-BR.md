---
version: 1.1
updatedAt: 2026-12-23
title: "PostgreSQL: EXPLAIN e o planejador de consultas"
summary: "Como ler um plano de execução, por que o PostgreSQL ignora um índice, e como uma estimativa errada de linhas levou uma consulta de 16 ms a 25 segundos."
---
## Objective

Ler a saída do `EXPLAIN` e descobrir por que uma consulta está lenta. O PostgreSQL escolhe um plano estimando quantas linhas cada passo devolve. Quando a estimativa está errada, o plano costuma estar errado também, e a correção raramente é "criar um índice".

## Use Cases

- Uma consulta era rápida ontem e hoje leva 25 segundos, com o mesmo modelo de dados.
- Você criou um índice e o PostgreSQL o ignora.
- Você precisa mostrar, com números, que uma mudança melhorou uma consulta.

## Deep Dive

Os números abaixo são do PostgreSQL 18, com uma tabela `orders` de 2 milhões de linhas (240 MB).

### Leia o plano de dentro para fora

```sql
EXPLAIN (ANALYZE) SELECT * FROM orders WHERE customer_id = 4242;
```

```
Gather  (cost=1000.00..42187.76 rows=11 width=91) (actual time=7.909..38.411 rows=14.00 loops=1)
  Buffers: shared hit=27528 read=3242
  ->  Parallel Seq Scan on orders  (cost=0.00..41186.66 rows=5 ...) (actual ... rows=4.67 loops=3)
        Filter: (customer_id = 4242)
        Rows Removed by Filter: 666662
Execution Time: 38.477 ms
```

- A linha mais recuada roda primeiro e alimenta a linha acima dela.
- `cost` é a estimativa, em uma unidade que só serve para comparar planos. `actual time` está em milissegundos.
- `rows` aparece duas vezes: a estimativa (11) e o que veio de verdade (14). **Compare esses dois primeiro.**
- Os valores de `actual` são a média por repetição. Com `loops=3`, multiplique por 3.
- `Buffers` conta páginas de 8 kB. Aqui ele leu 30.770 páginas para devolver 14 linhas.

Depois de `CREATE INDEX ON orders (customer_id)`, a mesma consulta lê 17 páginas e leva 0,145 ms. Desde o PostgreSQL 18, o `ANALYZE` mostra `Buffers` sem você pedir. Em versões anteriores, escreva `EXPLAIN (ANALYZE, BUFFERS)`.

O `EXPLAIN ANALYZE` **executa** a consulta. Para um `UPDATE` ou um `DELETE`, coloque-o entre `BEGIN` e `ROLLBACK`.

### Um índice ignorado muitas vezes é a decisão certa

Existe um índice em `status`. Na tabela, 97% dos pedidos estão como `done`:

| Consulta | Plano | Tempo |
|---|---|---|
| `status = 'done'` (1,94 milhão de linhas) | Seq Scan | 133 ms |
| `status = 'pending'` (18 mil linhas) | Index Scan | 14 ms |

Para buscar quase a tabela inteira, passar antes pelo índice dá mais trabalho. O planejador conhece a frequência de cada valor porque o `ANALYZE` guarda estatísticas de cada coluna.

### Uma função na coluna esconde o índice

```sql
-- 49 ms: lê os 2 milhões de linhas
WHERE date(created_at AT TIME ZONE 'UTC') = '2025-06-01'

-- 0,7 ms: usa o índice em created_at
WHERE created_at >= '2025-06-01 00:00Z' AND created_at < '2025-06-02 00:00Z'
```

O índice guarda `created_at`, não o resultado de `date(...)`. Deixe a coluna sozinha de um lado da comparação. A estimativa também melhora: 5.750 linhas para 5.760 reais.

### A estimativa errada que custa 25 segundos

A tabela `ev` recebeu 300 mil linhas novas e o `ANALYZE` ainda não tinha rodado. Para o planejador, o valor `'b'` praticamente não existia:

```
Nested Loop  (rows=1) (actual rows=5999.00 loops=1)
  Rows Removed by Join Filter: 899994001
  ->  Seq Scan on ev  (rows=1) (actual rows=300000.00 loops=1)
  ->  Seq Scan on nt  (rows=3000) (actual rows=3000.00 loops=300000)
Execution Time: 24756.002 ms
```

Esperando 1 linha, ele escolheu ler `nt` uma vez para cada linha de `ev`. Eram 300 mil, então comparou 900 milhões de pares. Depois de `ANALYZE ev`:

```
Hash Join  (rows=5030) (actual rows=5999.00 loops=1)
Execution Time: 16.109 ms
```

Mesma consulta, mesmos índices, 1.500 vezes mais rápida. Leis et al. mediram vários sistemas e concluíram que todos os estimadores "routinely produce large errors" (produzem erros grandes com frequência), e que os erros na estimativa de linhas pesam muito mais no desempenho do que os erros no modelo de custo.

O autovacuum roda o `ANALYZE` sozinho, mas só algum tempo depois da mudança. **Depois de uma carga grande, rode o `ANALYZE` você mesmo**, antes da primeira consulta.

### Colunas que dependem uma da outra

O planejador multiplica as probabilidades, como se as colunas fossem independentes. Mas todo cliente de Nova York está nos EUA:

```sql
SELECT * FROM customers WHERE country = 'US' AND city = 'New York';
-- estimado: 1.929    real: 20.000

CREATE STATISTICS customers_geo (dependencies, mcv) ON country, city FROM customers;
ANALYZE customers;
-- estimado: 20.027   real: 20.000
```

Há uma armadilha no padrão. `CREATE STATISTICS` sem a lista de tipos cria todos, e a lista dos pares mais comuns (`mcv`) guarda só 100. Se o seu par não está nela, a dependência também não é consultada. Com 1.000 cidades do mesmo tamanho, buscando uma cidade junto com o seu estado (500 linhas reais):

| Estatística | Estimativa |
|---|---|
| nenhuma | 10 |
| padrão, todos os tipos | **10** |
| só `dependencies` | 499 |
| padrão, com `ALTER STATISTICS ... SET STATISTICS 1000` | 503 |

Depois de criar a estatística, rode o `EXPLAIN` de novo e confira se a estimativa mudou mesmo.

### Um roteiro para uma consulta lenta

1. Rode `EXPLAIN (ANALYZE, BUFFERS)` com os valores reais do caso lento.
2. Procure a linha mais interna em que `rows` estimado e real diferem 10 vezes ou mais.
3. Se houver: `ANALYZE`, estatísticas estendidas, ou reescreva a condição.
4. Se não houver, procure a linha com mais `Buffers` e um `Rows Removed by Filter` alto. Ali um índice ajuda.
5. Meça de novo e guarde os dois planos.

## Trade-offs

- **O `EXPLAIN ANALYZE` tem custo próprio.** Ele mede cada linha do plano, e isso pode atrasar consultas com muitas repetições curtas. `EXPLAIN (ANALYZE, TIMING OFF)` mantém a contagem de linhas e reduz o custo.
- **Um banco pequeno mente.** Com 100 linhas na máquina de desenvolvimento, a varredura sequencial sempre ganha. Teste com volume e distribuição próximos da produção.
- **Não force o plano.** `SET enable_seqscan = off` é útil para comparar, em uma sessão. Em produção, ele esconde a estimativa errada e cria outro problema em uma consulta diferente.
- **O plano pode mudar sozinho.** Os dados crescem e o planejador muda a escolha em algum momento. Acompanhe as consultas com `pg_stat_statements` em vez de confiar em um plano que você viu uma vez.

## Documentation Links

- [PostgreSQL Documentation: Using EXPLAIN](https://www.postgresql.org/docs/18/using-explain.html) - doc
- [PostgreSQL Documentation: Statistics Used by the Planner](https://www.postgresql.org/docs/18/planner-stats.html) - doc
- [PostgreSQL 18 Release Notes](https://www.postgresql.org/docs/18/release-18.html) - doc
- [Leis et al., "How Good Are Query Optimizers, Really?", VLDB 2015](https://www.vldb.org/pvldb/vol9/p204-leis.pdf) - paper
