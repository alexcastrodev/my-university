---
version: 1.1
updatedAt: 2026-12-24
title: "Distribuição de Dados: Foreign Data Wrappers e Sharding Caseiro"
summary: Como consultar outro servidor com postgres_fdw sem trazer a tabela inteira, e o que fazer antes de pensar em sharding.
---
## Objective

O `postgres_fdw` faz uma tabela de outro servidor parecer local. É muito prático, e um detalhe pequeno da consulta a deixa 23 vezes mais lenta. Esta lição mostra como perceber isso e quando vale a pena dividir os dados entre servidores (sharding), o que é bem mais tarde do que parece.

## Use Cases

- Consultar outro PostgreSQL sem exportar arquivos.
- Migrar dados entre servidores com um `insert ... select`.
- Decidir se é hora de dividir o banco.

## Deep Dive

Rodei tudo com PostgreSQL 17, com dois servidores e uma tabela remota com 5 milhões de linhas.

### Conectar

```sql
create extension postgres_fdw;

create server legacy foreign data wrapper postgres_fdw
  options (host '10.0.0.20', dbname 'erp');

create user mapping for app server legacy
  options (user 'reader', password '...');

create schema legacy;
import foreign schema public limit to (orders)
  from server legacy into legacy;
```

A partir daí, `select * from legacy.orders` funciona, também em um `join` com tabelas locais. Use um usuário remoto só com permissão de leitura: a senha fica salva no banco.

### O que viaja pela rede?

Essa é a única pergunta que importa. O `explain (verbose)` responde:

| Condição | Comando enviado ao outro servidor | Tempo |
|---|---|---|
| `where v = 5` | `SELECT count(*) ... WHERE v = 5` | **142 ms** |
| `where v = (random() * 0 + 5)::int` | `SELECT v FROM t` | **3.338 ms** |

Na primeira, o outro servidor contou e enviou uma linha. Na segunda, ele enviou os **5 milhões**, e a conta foi feita aqui. A função `random()` pode dar um resultado diferente em cada servidor, então o PostgreSQL não a envia. O mesmo acontece com funções que você criou.

Um `join` de 100 linhas locais com a tabela remota também trouxe ela inteira: 3,2 segundos. A solução é enviar os ids como um valor:

```sql
select * from legacy.orders
where id = any (array(select order_id from local_list));
```

Confira de novo a linha `Remote SQL` depois de cada mudança.

### Dois servidores não fazem uma transação

Um comando que escreve aqui e lá pode ser confirmado em um e falhar no outro. Para dados importantes, escreva em um lugar só e envie ao outro por uma fila ou por replicação.

### Antes de dividir o banco

Sharding é colocar uma parte dos clientes em cada servidor. Antes disso, nesta ordem:

1. Corrija consultas e índices. Quase sempre está aqui.
2. Um servidor maior. Custa menos que meses de trabalho.
3. Réplicas para leitura.
4. Partições, no mesmo servidor, para tabelas que crescem por data.
5. Leve os logs e eventos para outro banco.

### Se for necessário

Escolha uma chave que esteja em **quase todas** as consultas, normalmente o cliente (`tenant_id`). Assim cada pedido vai a um servidor só. O que fica difícil:

- `join` e totais entre clientes de servidores diferentes;
- uma regra `unique` que valha para todos;
- mover um cliente grande para outro servidor.

Não escreva isso à mão. A extensão Citus faz a divisão dentro do PostgreSQL. Para os ids, use UUIDv7: cada servidor cria os seus, sem conflito.

## Trade-offs

- **Para consultas frequentes, copie a tabela** com replicação lógica ou uma materialized view. É mais rápido e funciona quando o outro servidor cai.
- **Rode `analyze` nas tabelas estrangeiras,** ou ligue o `use_remote_estimate`. Sem estatísticas, o plano é um chute.
- **Voltar do sharding é tão difícil quanto ir.** Decida com números de crescimento, não com medo.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 14, "Data Distribution", p. 602-646](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) - doc
- [PostgreSQL Documentation: postgres_fdw](https://www.postgresql.org/docs/current/postgres-fdw.html) - doc
- [PostgreSQL Documentation: CREATE FOREIGN TABLE](https://www.postgresql.org/docs/current/sql-createforeigntable.html) - doc
- [PostgreSQL Documentation: IMPORT FOREIGN SCHEMA](https://www.postgresql.org/docs/current/sql-importforeignschema.html) - doc
- [Citus Documentation: What is Citus?](https://docs.citusdata.com/en/stable/get_started/what_is_citus.html) - doc
