---
version: 1.0
updatedAt: 2026-12-23
title: "Restrições no banco ou validação na aplicação"
summary: "Conferir no código antes de salvar deixou passar até 35 e-mails duplicados, mesmo dentro de uma transação. Quais regras são seguras na aplicação e quais só o banco garante."
---
## Objective

Entender por que "conferir no código e depois salvar" não garante uma regra quando há duas requisições ao mesmo tempo, e quais regras o banco consegue garantir sozinho.

## Use Cases

- Há duas contas com o mesmo e-mail, embora o código confira antes de criar.
- O último lugar foi vendido duas vezes.
- Decidir se uma validação fica na aplicação, no banco, ou nos dois.

## Deep Dive

### A verificação que deixa passar

```java
if (!users.existsByEmail(email)) {      // 1. pergunta
    users.save(new User(email));        // 2. grava
}
```

Entre 1 e 2, outra requisição faz o mesmo e também recebe "não existe". Dezesseis conexões, 16 mil tentativas, sobre 2 mil e-mails possíveis, com 1 ms entre os dois passos:

| Nível de isolamento | Linhas | Duplicadas |
|---|---|---|
| Read Committed (o padrão) | 2.025 | **25** |
| Repeatable Read | 2.034 | **35** |
| Serializable | 2.000 | 0, com 1.302 transações repetidas |

Colocar dentro de uma transação não resolve. Repeatable Read também não: cada uma vê uma foto sem a linha da outra, e não há conflito, porque inserem linhas diferentes. `@Transactional` não é uma trava.

### A regra no banco

```sql
ALTER TABLE users ADD CONSTRAINT users_email_uq UNIQUE (email);
```

```sql
INSERT INTO users (email) VALUES ($1) ON CONFLICT (email) DO NOTHING;
```

O mesmo teste: **0 duplicadas**. A segunda transação espera pela primeira na entrada do índice, e então descobre que já existe. Não há intervalo para explorar.

Na aplicação, trate o erro em vez de perguntar antes:

```java
try {
    users.saveAndFlush(new User(email));
} catch (DataIntegrityViolationException e) {
    throw new EmailAlreadyUsed(email);
}
```

O `saveAndFlush` importa: sem ele, o Hibernate pode enviar o `INSERT` só no commit, fora do seu `try`. Confira o **nome** da restrição, porque a mesma exceção aparece para qualquer violação.

### Como isso é comum

Bailis e colegas estudaram isso em 2015 em aplicações de código aberto escritas com Ruby on Rails. As validações escritas na aplicação eram **37 vezes** mais comuns que transações. Os autores chamaram esse mecanismo de controle de concorrência **selvagem** (feral): ele vive do lado de fora, sem a proteção do banco.

O estudo não diz que tudo está errado: até 86,9% dos usos são seguros mesmo com concorrência. O problema está no resto.

### Quais regras são seguras na aplicação

A pergunta é: **a regra olha só para esta linha, ou para outras?**

| Regra | Olha para | Na aplicação |
|---|---|---|
| o e-mail tem um `@` | a própria linha | segura |
| o preço é positivo | a própria linha | segura |
| o e-mail é único | as outras linhas | **não é segura** |
| o cliente do pedido existe | outra tabela | **não é segura**: pode ser apagado no meio |
| no máximo 5 itens por carrinho | uma contagem de linhas | **não é segura** |
| duas reservas não se sobrepõem | as outras linhas | **não é segura** |

### A ferramenta para cada caso

| Regra | No PostgreSQL |
|---|---|
| único | `UNIQUE` |
| único só entre os ativos | `CREATE UNIQUE INDEX ... WHERE deleted_at IS NULL` |
| único sem diferenciar maiúsculas | `CREATE UNIQUE INDEX ... (lower(email))` |
| existe em outra tabela | `FOREIGN KEY` |
| valor dentro de um limite | `CHECK (stock >= 0)` |
| períodos que não se sobrepõem | `EXCLUDE` ou `WITHOUT OVERLAPS` |

Para estoque, `CHECK` com um `UPDATE` relativo resolve sem leitura prévia:

```sql
UPDATE products SET stock = stock - 1 WHERE id = $1;  -- falha se fosse ficar negativo
```

### Quando não há restrição para isso

"No máximo 5 itens por carrinho" não tem uma. As opções, da mais simples:

1. **Trave a linha do dono**: `SELECT ... FROM carts WHERE id = $1 FOR UPDATE`, depois conte e insira. Todos que mudam esse carrinho passam pelo mesmo lugar.
2. **Serializable**, com repetição da transação quando ela falha. Protege qualquer regra, até as que ninguém pensou, e custa repetições (8% no teste acima).

### Faça os dois

A validação na aplicação continua útil: dá uma mensagem clara, todos os erros de uma vez, antes de tocar no banco. A restrição é a garantia. Se discordarem, o banco está certo.

## Trade-offs

- **Regras no banco são mais difíceis de mudar.** Uma restrição nova em uma tabela grande pede cuidado (veja `postgresql-changing-large-tables-without-downtime`).
- **A mensagem de erro chega crua.** Você precisa traduzir o nome da restrição, e só a primeira violação é informada.
- **Uma chave estrangeira custa uma conferência por escrita**, e precisa de um índice do lado do filho para que as remoções sejam rápidas.
- **Elas não atravessam bancos.** Entre dois serviços não há chave estrangeira. Ali, a regra vira um processo com compensação (veja `saga-pattern`).
- **As duplicadas que já existem impedem a criação.** Ache e resolva antes: `GROUP BY email HAVING count(*) > 1`.

## Documentation Links

- [PostgreSQL 18: Constraints](https://www.postgresql.org/docs/18/ddl-constraints.html) - doc
- [PostgreSQL 18: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html) - doc
- [PostgreSQL 18: INSERT, ON CONFLICT](https://www.postgresql.org/docs/18/sql-insert.html) - doc
- [Bailis et al., "Feral Concurrency Control: An Empirical Investigation of Modern Application Integrity", SIGMOD 2015](https://doi.org/10.1145/2723372.2737784) - paper
