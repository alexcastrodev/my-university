---
version: 1.0
updatedAt: 2026-12-23
title: "PostgreSQL: particionamento de tabelas"
summary: "Apagar um mês em milissegundos com DETACH e DROP, o que impede a poda de partições, por que a chave primária precisa incluir a chave de partição, e quantas partições são demais."
---
## Objective

Dividir uma tabela grande em outras menores que o PostgreSQL trata como uma só. O maior ganho não é velocidade em toda consulta: é remover dados antigos em um instante, e manter a manutenção possível. O preço é que a chave de partição entra em toda chave primária e deveria entrar em toda consulta.

## Use Cases

- Uma tabela de eventos ou logs da qual é preciso apagar um mês todo mês.
- Uma tabela tão grande que o `VACUUM` e a criação de índices levam horas.
- Consultas que quase sempre filtram por período ou por cliente.

## Deep Dive

Medido no PostgreSQL 18, com 2,9 milhões de linhas em 24 meses.

### Crie por período

```sql
CREATE TABLE measurements (
    id bigint NOT NULL,
    at timestamptz NOT NULL,
    value int
) PARTITION BY RANGE (at);

CREATE TABLE measurements_2026_01 PARTITION OF measurements
    FOR VALUES FROM ('2026-01-01') TO ('2026-02-01');   -- o fim não está incluído

CREATE INDEX ON measurements (at);   -- cria o índice em todas as partições
```

A aplicação lê e grava em `measurements`. Existem também `LIST` (por país, por cliente) e `HASH` (só para dividir por igual).

### Removendo um mês

| Forma | Tempo | O que sobra |
|---|---|---|
| `DELETE` + `VACUUM` na tabela comum | 36 ms + 27 ms | espaço a reutilizar, e índices a limpar |
| `DETACH` + `DROP TABLE` da partição | 1,4 ms + 2,1 ms | nada |

Aqui um mês tem só 120 mil linhas. O `DELETE` cresce com a quantidade de linhas, e o `DROP` quase não muda. Em produção, prefira `DETACH PARTITION ... CONCURRENTLY`, que não bloqueia as consultas das outras partições.

### Poda: leia só a partição necessária

```sql
SELECT count(*) FROM measurements WHERE at >= '2025-06-01' AND at < '2025-07-01';
-- Seq Scan on measurements_2025_06: só uma das 24
```

Também funciona com parâmetros, em uma consulta preparada: o plano mostra `Subplans Removed: 22`. Mas duas coisas a impedem:

```sql
SELECT * FROM measurements WHERE id = 5;                              -- sem a chave: lê todas
SELECT * FROM measurements WHERE date_trunc('month', at) = '2025-06-01';  -- função na chave: lê todas
```

Compare a chave diretamente, com `>=` e `<`.

### A chave primária precisa incluir a chave de partição

```
ALTER TABLE measurements ADD PRIMARY KEY (id);
ERROR:  unique constraint on partitioned table must include all partitioning columns
```

Cada partição tem o seu próprio índice, então o PostgreSQL não consegue garantir a unicidade em todas elas só pelo `id`. A chave vira `(id, at)`, e isso aceita o mesmo `id` com duas datas diferentes. Se você precisa de um `id` único na tabela inteira, gere-o com uma sequência ou com `uuidv7()`.

### A partição que falta

```
ERROR:  no partition of relation "measurements" found for row
DETAIL:  Partition key of the failing row contains (at) = (2030-01-01 00:00:00+00).
```

É a falha mais comum: chega o primeiro dia do mês e ninguém criou a partição. Crie-as com meses de antecedência, com uma tarefa agendada ou com a extensão `pg_partman`, e monitore quantas futuras existem.

Uma partição `DEFAULT` recebe o que não cabe, mas cria outro problema. Quando você tenta criar a certa depois:

```
ERROR:  updated partition constraint for default partition "p_default" would be violated by some row
```

É preciso mover as linhas antes. Use `DEFAULT` como rede de segurança com um alerta, não como plano.

### Partições demais também custam

Tempo de planejamento de uma consulta simples:

| Partições | Com a chave | Sem a chave |
|---|---|---|
| 10 | 0,015 ms | 0,031 ms |
| 100 | 0,028 ms | 0,230 ms |
| 1.000 | 0,022 ms | 3,974 ms |

Com a chave, a quantidade quase não importa. Sem ela, só o planejamento leva 4 ms com 1.000 partições. Escolha o tamanho para ter dezenas ou poucas centenas, não uma por dia durante dez anos.

### Você precisa disso?

Agrawal et al. tratam o particionamento como uma decisão que precisa ser tomada junto com os índices, porque um muda o valor do outro. Na prática, um bom índice costuma resolver a consulta. Particione quando precisar **descartar dados por período** ou quando a manutenção da tabela não couber mais no tempo disponível.

## Trade-offs

- **Não substitui um índice.** Para buscar 14 linhas entre 2 milhões, um índice basta. O particionamento ajuda quando a consulta lê boa parte de uma partição.
- **É difícil mudar depois.** A chave é escolhida na criação. Trocá-la significa copiar os dados para outra tabela.
- **O autovacuum não analisa a tabela mãe.** Ele cuida de cada partição. Rode `ANALYZE measurements` de tempos em tempos, para o planejador ter estatísticas do conjunto.
- **Não é sharding.** Tudo continua no mesmo servidor (veja `postgresql-data-distribution-fdw-and-sharding`).

## Documentation Links

- [PostgreSQL Documentation: Table Partitioning](https://www.postgresql.org/docs/18/ddl-partitioning.html) - doc
- [PostgreSQL Documentation: ALTER TABLE](https://www.postgresql.org/docs/18/sql-altertable.html) - doc
- [pg_partman: partition management extension](https://github.com/pgpartman/pg_partman) - doc
- [Agrawal et al., "Integrating Vertical and Horizontal Partitioning into Automated Physical Database Design", SIGMOD 2004](https://doi.org/10.1145/1007568.1007609) - paper
