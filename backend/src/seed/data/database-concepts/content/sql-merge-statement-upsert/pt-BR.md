---
version: 1.1
updatedAt: 2026-12-24
title: "Mesclando Registros: A Instrução MERGE e a Alternativa de Upsert do MySQL"
summary: Inserir ou atualizar em um comando só: ON CONFLICT e MERGE, e qual deles deu erro de chave duplicada com 8 conexões.
---
## Objective

"Se existe, atualize; se não, insira." Fazer isso com um `select` seguido de um `insert` falha quando dois pedidos chegam juntos. O PostgreSQL tem dois comandos para isso, o `ON CONFLICT` e o `MERGE`, e só um deles é seguro com pedidos simultâneos. Testei os dois.

## Use Cases

- Somar ao estoque ou a um carrinho.
- Receber a mesma mensagem duas vezes sem duplicar.
- Sincronizar uma tabela com um arquivo que chegou.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### `ON CONFLICT`

```sql
insert into stock (sku, quantity)
values ('pen', 5)
on conflict (sku) do update
  set quantity = stock.quantity + excluded.quantity
returning *;
```

O `excluded` é a linha que você tentou inserir. O `stock` é a que já existe. A coluna precisa ter uma `primary key` ou `unique`.

Se não há nada para atualizar, use `do nothing`. Atenção: nesse caso, o `returning` não devolve **nenhuma linha** quando ela já existia.

### `MERGE`

```sql
merge into stock s
using incoming i on s.sku = i.sku
when matched and i.quantity = 0 then delete
when matched then update set quantity = i.quantity
when not matched and i.quantity > 0 then
  insert (sku, quantity) values (i.sku, i.quantity)
returning merge_action(), s.sku, s.quantity;
```

Ele serve para sincronizar: insere, atualiza e apaga em um comando só. O `merge_action()`, a partir da versão 17, diz o que foi feito com cada linha.

### Com 8 conexões ao mesmo tempo

Elas inseriram, atualizaram e apagaram as mesmas 30 chaves, por 5 segundos:

| Forma | Erros de chave duplicada |
|---|---|
| `on conflict do update` | **nenhum**, em 69.575 transações |
| `merge` | **sim**: 7 das 8 conexões pararam |
| `if not exists (select ...) then insert` | **sim**: 7 das 8 conexões pararam |

O `MERGE` olha primeiro e insere depois. Entre os dois momentos, outra conexão pode inserir a mesma chave. O `ON CONFLICT` foi feito para esse caso.

### Qual usar

| Situação | Comando |
|---|---|
| vários pedidos podem usar a mesma chave | `on conflict` |
| um processo carrega um arquivo, sozinho | `merge` |
| também precisa apagar | `merge` |

### Três detalhes do `ON CONFLICT`

- **A mesma chave duas vezes no comando** dá um erro: `cannot affect row a second time`. Agrupe antes de inserir.
- **Ele consome números do `id`** mesmo quando só atualiza. No meu teste, existiam os ids 1 e 3, e não o 2. Isso é normal.
- **Para não gravar sem necessidade,** acrescente `where stock.quantity <> excluded.quantity`. Se nada mudou, a linha não é tocada, e o `returning` vem vazio.

### Em outros bancos

O MySQL usa `insert ... on duplicate key update`. O SQL Server e o Oracle têm o `merge`; no SQL Server, use `with (holdlock)` quando há pedidos simultâneos.

## Trade-offs

- **O `do nothing` esconde erros.** Se uma chave repetida é um problema, deixe o erro acontecer.
- **Para arquivos grandes,** carregue tudo em uma tabela temporária com `copy` e depois faça um comando só.
- **`set q = q + 1` não pode ser repetido.** Se a mesma mensagem chegar duas vezes, ele soma duas vezes. Salve o id da mensagem em uma coluna `unique`.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 4, "Inserting, Updating, and Deleting", receita 4.11 "Merging Records", p. 80-82: doc
- [PostgreSQL Documentation: MERGE](https://www.postgresql.org/docs/current/sql-merge.html): doc
- [PostgreSQL 15 Release Notes: Add SQL MERGE command](https://www.postgresql.org/docs/15/release-15.html): doc
- [MySQL Reference Manual: INSERT ... ON DUPLICATE KEY UPDATE Statement](https://dev.mysql.com/doc/refman/8.4/en/insert-on-duplicate.html): doc
- [Microsoft Learn: MERGE (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/statements/merge-transact-sql): doc
