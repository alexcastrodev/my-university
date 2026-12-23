---
version: 1.0
updatedAt: 2026-12-23
title: "Migrações de banco com Flyway e Liquibase"
summary: "Como versionar o esquema do banco e mudá-lo com a aplicação no ar: quanto custa cada alteração em uma tabela de 3 milhões de linhas, por que um ALTER de 2 ms pode parar as leituras, a migração com índice concorrente que nunca terminou, e expandir e contrair em um rolling deploy."
---
## Objective

O código de uma aplicação é versionado, e o esquema do banco também precisa ser. Flyway e Liquibase guardam as mudanças como arquivos no repositório, aplicam na inicialização as que faltam, e registram no banco o que já foi aplicado. Essa parte é fácil. A difícil é mudar uma tabela com a aplicação em uso, e com a versão antiga ainda rodando ao lado da nova.

O Google publicou como faz isso no F1, o banco do seu sistema de anúncios. Muitas mudanças comuns de esquema podem corromper dados quando os servidores trocam de versão em momentos diferentes, e a saída é dividir cada mudança em passos, de modo que nenhum servidor fique mais de **uma versão de esquema** atrás. Um rolling deploy com três instâncias tem o mesmo problema, e a mesma solução.

Tudo aqui foi medido com Spring Boot 4.2.1, Flyway 12.11, Liquibase 5.0 e PostgreSQL 18, em uma tabela com 3 milhões de linhas.

## Use Cases

- **Criar o mesmo esquema em todo lugar**: na máquina de quem desenvolve, nos testes, em produção.
- **Fazer deploy sem parar**, com duas versões do código no mesmo banco.
- **Mudar uma tabela grande** sem congelar quem a usa.
- **Saber o que já foi aplicado** em cada ambiente, e quando.

## Deep Dive

### Flyway em três passos

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-flyway</artifactId>
</dependency>
<dependency>
    <groupId>org.flywaydb</groupId>
    <artifactId>flyway-database-postgresql</artifactId>
</dependency>
```

```sql
-- src/main/resources/db/migration/V1__create_customer.sql
create table customer (id bigint generated always as identity primary key, name text not null);
```

Na inicialização, antes do JPA, os arquivos que faltam são aplicados em ordem e registrados em `flyway_schema_history`. Diga ao Hibernate para só conferir, nunca alterar:

```properties
spring.jpa.hibernate.ddl-auto=validate
```

Duas instâncias iniciadas juntas não entraram em conflito. Uma aplicou as duas migrações, a outra esperou, encontrou o esquema na versão 2, e seguiu.

### Uma migração aplicada não muda

Depois de a V1 ter sido aplicada, o arquivo dela foi editado:

```
Migration checksum mismatch for migration version 1
-> Applied to database : -562794740
-> Resolved locally    : 20037293
```

A aplicação não inicia, e faz bem: dali em diante, um banco novo e o de produção seriam diferentes. Para corrigir algo, escreva uma migração nova.

### Duas branches, uma ordem

A V5 foi aplicada. Depois chegou a V4, de uma branch que demorou mais para ser mesclada:

```
Detected resolved migration not applied to database: 4.
```

Com `spring.flyway.out-of-order=true` ela é aplicada, marcada como `[out of order]`. É mais simples evitar a colisão, usando data e hora como versão: `V20261223_1430__add_email.sql`.

### Uma falha no meio

Uma migração com duas instruções falhou na segunda. No PostgreSQL o DDL é transacional, então a primeira foi desfeita (`Changes successfully rolled back`), e o histórico ficou na versão 2. No MySQL, cada instrução DDL faz commit sozinha, e o resultado seria meia migração. Nele, use uma instrução por arquivo.

### Quanto custa cada mudança

| Mudança, 3 milhões de linhas | Tempo |
|---|---|
| adicionar coluna que aceita nulo | 2 ms |
| adicionar `not null default 'x'` | 2 ms |
| adicionar `not null default gen_random_uuid()` | **3.654 ms** |
| mudar o tipo de `numeric` para `text` | **1.893 ms** |
| `set not null` | 249 ms |
| chave estrangeira | 324 ms |
| chave estrangeira `not valid`, depois `validate` | 2 ms + 179 ms |
| atualizar todas as linhas em um comando | **42.489 ms** |

Um default constante é guardado uma vez, no catálogo. Um que é calculado por linha reescreve a tabela. Enquanto isso acontece, ninguém lê nem grava.

### Um índice sem parar as gravações

| Comando | Criação | Um `insert` feito nesse meio-tempo |
|---|---|---|
| `create index` | 1.260 ms | esperou **1.098 ms** |
| `create index concurrently` | 1.891 ms | 2 ms |

`concurrently` demora mais e não bloqueia. Ele não pode rodar em uma transação, e o Flyway percebe isso sozinho. Mesmo assim, com a configuração padrão, a migração **nunca terminou**. O PostgreSQL mostrou o motivo:

```
 pid | state               | blocked_by | query
 430 | idle in transaction | {}         | SELECT COUNT(*) FROM pg_namespace ...
 431 | active              | {430}      | create index concurrently ix_email ...
```

A conexão 430 é do próprio Flyway, segurando o lock dele em uma transação aberta. A criação do índice espera as transações antigas terminarem, e aquela só termina depois do índice. A correção é usar um lock de sessão:

```properties
spring.flyway.postgresql.transactional-lock=false
```

Com isso, a mesma migração levou milissegundos. Se uma criação concorrente falha no meio, ela deixa um índice inválido, que precisa ser removido antes de tentar de novo.

### A fila de locks

A mudança mais rápida da lista ainda pode parar a aplicação. Um relatório lia a tabela em uma transação de 4 segundos. Um `alter table add column` chegou e teve de esperar por ele. Em seguida chegou um `select` simples pela chave primária:

| | Tempo |
|---|---|
| o `alter table` | 3.300 ms |
| o `select` atrás dele | **2.782 ms** |

O `select` não conflita com o relatório. Ele conflita com o `alter`, que está na frente na fila. Com uma transação longa em andamento, uma mudança de 2 ms vira uma parada. Ponha um limite na migração:

```sql
set local lock_timeout = '500ms';
alter table orders add column e text;
```

Agora o `alter` desistiu em 504 ms, com `canceling statement due to lock timeout`, e as leituras seguiram. O deploy falha, e você tenta de novo. É muito melhor do que parar todo mundo.

### Expandir e contrair

Renomear `name` para `full_name` com um comando quebra as instâncias antigas que ainda estão rodando. Em passos, cada um em um deploy:

1. **Expandir:** crie `full_name`, aceitando nulo. O código antigo nem percebe.
2. O código novo grava as duas colunas e lê a antiga.
3. **Preencha** as linhas antigas, em lotes de alguns milhares, fora da migração da inicialização.
4. O código lê a nova, e ainda grava as duas.
5. O código deixa de usar `name`.
6. **Contrair:** remova `name`.

Em cada passo, duas versões seguidas do código funcionam com o esquema. É a regra do F1. É cansativo, então guarde para as mudanças que precisam: remover e renomear. Adicionar pede só um passo.

### E o Liquibase?

Ele resolve o mesmo problema, com as mudanças agrupadas em um changelog, em SQL, XML, YAML ou JSON:

```sql
--liquibase formatted sql
--changeset ana:2
alter table customer add column email text;
--rollback alter table customer drop column email;
```

Uma diferença prática apareceu quando o processo foi morto no meio de uma migração:

| | O que aconteceu na inicialização seguinte |
|---|---|
| Flyway | aplicou a migração pendente e iniciou |
| Liquibase | ainda estava em `Waiting for changelog lock....` depois de 25 s |

O lock do Flyway pertence à conexão, e some com ela. O do Liquibase é uma linha em `databasechangeloglock`, que ficou com `locked = true`. Depois de ter certeza de que ninguém está migrando, libere com o comando `liquibase release-locks`. Isso acontece quando um orquestrador mata uma instância que demora a iniciar.

## Trade-offs

- **Na inicialização ou em um passo separado.** Na inicialização é simples e ninguém esquece. Uma migração longa atrasa a aplicação até o orquestrador matá-la. Com várias instâncias ou tabelas grandes, rode como um job antes do deploy.
- **A aplicação precisa de menos permissão do que a migração.** Em um passo separado, só o job tem um usuário que pode executar DDL.
- **Desfazer o esquema não é desfazer os dados.** Remover uma coluna não traz de volta o que havia nela. Em produção, planeje seguir em frente com outra migração, e teste a restauração do backup.
- **Flyway ou Liquibase.** O Flyway é SQL puro e tem pouco para aprender. O Liquibase oferece rollback declarado, pré-condições e suporte a vários bancos com o mesmo arquivo. Escolha um e não misture.
- **`ddl-auto=update` não substitui.** Ele nunca remove nem renomeia, e não deixa histórico:
  ```properties
  spring.jpa.hibernate.ddl-auto=update   # só para um protótipo descartável
  ```
- **Teste com volume.** Todos os casos lentos acima são instantâneos em uma tabela vazia.

## Documentation Links

- [Online, Asynchronous Schema Change in F1 (Rae et al., VLDB 2013)](https://doi.org/10.14778/2536222.2536230) - paper
- [Evolutionary Database Design (Pramod Sadalage e Martin Fowler)](https://martinfowler.com/articles/evodb.html) - doc
- [Spring Boot How-to: Database Initialization](https://docs.spring.io/spring-boot/how-to/data-initialization.html) - doc
- [Flyway: PostgreSQL Transactional Lock Setting](https://documentation.red-gate.com/fd/flyway-postgresql-transactional-lock-setting-277579114.html) - doc
- [Liquibase Documentation](https://docs.liquibase.com/) - doc
- [PostgreSQL 18: Explicit Locking](https://www.postgresql.org/docs/18/explicit-locking.html) - doc
