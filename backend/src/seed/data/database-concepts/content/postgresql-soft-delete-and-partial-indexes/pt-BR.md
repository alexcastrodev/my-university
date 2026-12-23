---
version: 1.0
updatedAt: 2026-12-23
title: "Soft delete e índices parciais no PostgreSQL"
summary: "A cliente apagou a conta e não consegue se cadastrar de novo. O que a coluna deleted_at quebra, o índice parcial que lê 20 blocos em vez de 400, e quando mover a linha em vez de marcar."
---
## Objective

"Não apague, só marque como apagado." Basta uma coluna, `deleted_at`, e parece resolver tudo: dá para desfazer, e nada se perde.

Aí uma cliente que apagou a conta tenta se cadastrar de novo, e o e-mail "já existe". Um relatório conta pessoas que saíram. E a tabela, em que 95% das linhas estão mortas, fica mais lenta a cada mês.

Este conceito mostra o que quebra com **soft delete** no PostgreSQL, como um índice parcial conserta as duas piores partes, e quando levar a linha para outro lugar em vez de marcar.

## Use Cases

- **Desfazer**: a lixeira, por 30 dias.
- **Registros que outros referenciam**: um produto que não se vende mais, mas aparece em pedidos antigos.
- **Investigação**: saber o que foi apagado, e quando.

## Deep Dive

### O que quebra 1: o valor único

`ana@x.com` foi marcada como apagada, e se cadastra de novo. Com um `UNIQUE` comum:

```text
ERROR: duplicate key value violates unique constraint "customer_email_key"
```

Para o banco, a linha antiga continua lá. A regra que você quer é "único **entre os vivos**", e isso é um índice parcial:

```sql
CREATE UNIQUE INDEX customer_email_live ON customer (email) WHERE deleted_at IS NULL;
```

O cadastro novo entrou, e um segundo vivo com o mesmo e-mail foi recusado. Duas consequências que testei:

- **Desfazer pode falhar.** Restaurar a Ana antiga, com a nova já cadastrada, viola o índice. O botão de restaurar precisa de uma mensagem para isso.
- **`ON CONFLICT (email)` para de funcionar**, com "there is no unique or exclusion constraint matching". Repita a condição:

```sql
INSERT INTO customer VALUES (4, 'ana@x.com', NULL)
ON CONFLICT (email) WHERE deleted_at IS NULL DO NOTHING;
```

### O que quebra 2: a velocidade

2 milhões de documentos, 95% marcados como apagados. Um dono tem 400, dos quais 20 estão vivos. Com um índice comum em `owner`, o PostgreSQL acha os 400, abre cada um, e joga fora 380:

| Índice | Tamanho | Blocos da tabela lidos | Linhas descartadas |
|---|---|---|---|
| em `owner` | 13 MB | 400 | 380 |
| em `owner`, só os vivos | **0,8 MB** | **20** | 0 |

```sql
CREATE INDEX doc_live ON doc (owner) WHERE deleted_at IS NULL;
```

Menor, e nem olha para os mortos. A consulta precisa ter `deleted_at IS NULL` para o índice ser usado.

A tabela, porém, continua lá: 488 MB, quando os vivos ocupariam 24 MB. Backup, `VACUUM` e qualquer leitura completa pagam por isso.

### O que quebra 3: quem esquece o filtro

Toda consulta tem que lembrar do `WHERE deleted_at IS NULL`. Uma delas vai esquecer. Ponha em um lugar só:

```sql
CREATE VIEW live_customer WITH (security_invoker = true) AS
SELECT * FROM customer WHERE deleted_at IS NULL;
```

E deixe a aplicação ler da view. O `security_invoker` faz as permissões serem as de quem consulta, e não as de quem criou a view. No Hibernate, o `@SoftDelete` faz o mesmo. No Entity Framework, um filtro global.

### O que quebra 4: a chave estrangeira

Criei um pedido para um cliente marcado como apagado, e o banco aceitou: a linha existe. O `ON DELETE CASCADE` também não dispara, porque não houve `DELETE`. Tudo o que a chave estrangeira fazia por você vira código.

### A alternativa: mover

Se ninguém precisa ler os apagados todo dia, tire-os da tabela:

```sql
WITH gone AS (
    DELETE FROM doc WHERE id = 42 RETURNING *
)
INSERT INTO doc_archive SELECT *, now() FROM gone;
```

É um comando só, então ou faz as duas coisas ou nenhuma. A tabela principal volta a ter só os vivos, o `UNIQUE` comum funciona, e nenhuma consulta precisa de filtro. Para desfazer, faça o caminho contrário. O custo: uma segunda tabela para manter em dia a cada migração, e as chaves estrangeiras que apontam para a linha precisam ser tratadas antes.

### Qual escolher

| Situação | Forma |
|---|---|
| poucas exclusões, desfazer é comum | `deleted_at` + índices parciais |
| a maioria das linhas acaba apagada | mover para um arquivo |
| "não se vende mais", "conta encerrada" | não é exclusão: é um **estado**, com nome |
| querer saber quem mudou o quê | tabela de histórico |
| a pessoa pediu para apagar os dados dela | **apagar de verdade** |

A terceira linha é a mais esquecida. Um produto fora de linha não foi apagado. `status = 'DISCONTINUED'` diz mais, e levanta as perguntas certas.

## Trade-offs

- **Dados pessoais.** Marcar não é apagar. Se a lei ou o cliente pede a remoção, o dado tem que sumir, ou ser anonimizado, e o arquivo também conta.
- **Defina um prazo.** Uma lixeira sem limpeza só cresce. Um job que apaga de verdade depois de 30 dias resolve.
- **Não ponha em todas as tabelas.** Um item do carrinho pode simplesmente ser apagado. Decida caso a caso.
- **Backup não é desfazer.** Restaurar um banco inteiro por causa de uma linha leva horas. Se desfazer é uma função do sistema, precisa ser planejado.
- **`deleted_at` é melhor que `is_deleted`.** Ocupa o mesmo lugar na consulta, e ainda diz quando.

## Documentation Links

- [PostgreSQL 18: Partial Indexes](https://www.postgresql.org/docs/18/indexes-partial.html) - doc
- [PostgreSQL 18: CREATE VIEW, security_invoker](https://www.postgresql.org/docs/18/sql-createview.html) - doc
