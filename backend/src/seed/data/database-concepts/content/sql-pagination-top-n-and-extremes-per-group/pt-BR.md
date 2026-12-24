---
version: 1.2
updatedAt: 2026-12-24
title: Paginação, Top-N com Empates e Extremos por Grupo
summary: "Com 2 milhões de pedidos, uma das últimas páginas levou 79 ms com OFFSET e 0,2 ms lembrando da última linha. E achar o último pedido de cada cliente com max() devolveu 3 linhas a mais."
---
## Objective

Mostrar 20 pedidos por página parece simples: `limit 20 offset ...`. Medi com 2 milhões de pedidos, no PostgreSQL 18, com o índice certo:

| Página que começa na linha | `offset` | Lembrando da última linha |
|---|---|---|
| 1 | 0,1 ms | |
| 20.000 | 1,0 ms | |
| 1.000.000 | 48 ms | |
| 1.900.000 | **79 ms** | **0,2 ms** |

Quanto mais longe a página, mais lenta. Esta lição mostra o outro jeito, e três perguntas parecidas: como tratar empates, como pegar o último pedido de **cada** cliente, e como tirar uma amostra.

## Use Cases

- Listas com páginas, rolagem infinita, e APIs que exportam tudo.
- "Os 3 produtos mais vendidos de cada categoria."
- O último estado de cada pedido, sensor ou usuário.

## Deep Dive

### Por que o `offset` fica lento

```sql
select * from orders
order by created desc, id desc
limit 20 offset 1900000;
```

Não há como pular para a linha 1.900.000. O banco lê todas as anteriores, e joga fora.

E há um erro além da lentidão. Se alguém cria um pedido enquanto você lê a página 1, tudo desce uma linha. Com os itens 6, 5, 4, 3, 2, 1 e páginas de 3:

| | Página 1 | Chega o item 7 | Página 2 |
|---|---|---|---|
| `offset 3` | 6, 5, 4 | | **4**, 3, 2 (o 4 repetido) |
| lembrando do 4 | 6, 5, 4 | | 3, 2, 1 |

### Lembre onde você parou

Em vez de "pule 1.900.000", diga "continue depois **deste**":

```sql
select * from orders
where (created, id) < (:last_created, :last_id)   -- a última linha da página anterior
order by created desc, id desc
limit 20;
```

Com o índice, o banco vai direto ao lugar:

```sql
create index on orders (created desc, id desc);
```

Três detalhes:

- **O `id` no fim é necessário**: na minha tabela, 2 milhões de pedidos têm só 500 mil horários diferentes. Sem o `id`, você pularia linhas com o mesmo horário.
- **Compare os dois juntos**, com parênteses. A versão com `or` (`created < x or (created = x and id < y)`) dá o mesmo resultado, mas levou **55 ms**: o banco não usou o índice para pular.
- **Ele não vai para a "página 500"**: só para a próxima, e para a anterior com a ordem invertida. Para rolagem infinita e APIs, é o que você precisa.

### Os 2 primeiros, com empate

Ana tem 90 pontos, Bruno e Carla 85. `limit 2` devolve Ana e Bruno. Carla tem os mesmos pontos e ficou de fora, por acaso.

```sql
select name from score
order by points desc
fetch first 2 rows with ties;
```

Devolve os três. Se o prêmio é para "as 2 melhores notas", este é o certo.

### O último de cada grupo

A primeira ideia costuma ser esta:

```sql
select o.*
from orders o
join (select customer, max(created) as latest
      from orders group by customer) g
  on g.customer = o.customer and g.latest = o.created;
```

Ela devolveu **100.003** linhas para 100.000 clientes: três deles tinham dois pedidos no mesmo horário. A consulta está errada, e só mostra isso com certos dados.

Três que dão o resultado certo:

| Como | Tempo |
|---|---|
| `max` e join (errada) | 335 ms |
| `row_number() ... = 1` | 115 ms |
| `distinct on` | 99 ms |
| `lateral`, com a lista de clientes | **70 ms** |

A mais curta, só no PostgreSQL:

```sql
select distinct on (customer) *
from orders
order by customer, created desc, id desc;
```

A que funciona em quase todo banco, e também dá os 3 últimos, trocando `= 1` por `<= 3`:

```sql
select * from (
    select *, row_number() over (partition by customer
                                 order by created desc, id desc) as n
    from orders
) x
where n = 1;
```

### Quando existe uma lista dos grupos

O `lateral` faz uma pequena busca para cada cliente. Com um índice em `(customer, created desc, id desc)`, cada uma lê só o que precisa:

```sql
select o.*
from customers c
cross join lateral (
    select * from orders
    where customer = c.id
    order by created desc, id desc
    limit 3
) o;
```

Quanto mais pedidos por cliente, maior a vantagem: as outras precisam ler todos.

### Uma linha a cada 100

```sql
select * from (
    select *, row_number() over (order by id) as n from orders
) x
where n % 100 = 0;
```

Lê a tabela inteira. Se a amostra pode ser aleatória, o [`tablesample`](sql-limiting-and-random-sampling) é muito mais leve.

## Trade-offs

- **O `offset` serve para poucas páginas**: em uma tela de administração, ninguém vai à página 5.000. Limite o máximo.
- **O total de páginas é caro**: `count(*)` lê tudo. Mostre "próxima página", ou um número aproximado.
- **O marcador vai para o cliente**: ponha a última linha em um texto opaco, e valide quando ele voltar. Não confie nele para decidir o que a pessoa pode ver.
- **Ordenar por algo que muda**, como o preço, ainda pode repetir ou pular linhas entre as páginas.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 11, "Advanced Searching", receitas 11.1, 11.2, 11.5, 11.6, p. 335-345: doc
- [PostgreSQL Documentation: LIMIT and OFFSET](https://www.postgresql.org/docs/current/queries-limit.html): doc
- [MySQL Reference Manual: SELECT Statement (LIMIT offset, count)](https://dev.mysql.com/doc/refman/8.4/en/select.html): doc
- [SQL Server Documentation: ORDER BY Clause (OFFSET ... FETCH NEXT)](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-order-by-clause-transact-sql): doc
