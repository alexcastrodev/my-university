---
version: 1.1
updatedAt: 2026-12-24
title: "Integração do Flyway com o Hibernate ORM"
summary: "Mudei um arquivo de migração que já tinha rodado, e a aplicação se recusou a subir. Como o Flyway leva as tabelas até a produção no Quarkus, e o que fazer em um banco que já existia."
---
## Objective

Em produção, o Hibernate [não deveria mudar as suas tabelas](schema-management-dev-mode-vs-production-mode). Quem faz isso é o **Flyway**: você escreve as mudanças em arquivos SQL numerados, e ele roda os que faltam, em ordem.

```properties
quarkus.flyway.migrate-at-start=true
quarkus.hibernate-orm.schema-management.strategy=validate
```

```sql
-- src/main/resources/db/migration/V1__create_product.sql
create table Product (id bigint primary key, name varchar(255));
```

Quando a aplicação sobe, o Flyway atualiza o banco, e depois o Hibernate confere se tudo combina com as classes. Se não, ela não sobe.

Esta lição mostra isso funcionando, e os dois erros que você certamente vai ver.

## Use Cases

- Levar uma coluna nova para a produção junto com o código.
- Ter todos os ambientes com o mesmo banco.
- Começar a usar o Flyway em um projeto antigo.

## Deep Dive

Rodei tudo com Quarkus 4.0 e PostgreSQL 18. Você precisa da extensão `quarkus-flyway`, e de `flyway-database-postgresql`.

### A primeira e a segunda vez

```text
1ª: Successfully applied 1 migration to schema "public", now at version v1
2ª: Schema "public" is up to date. No migration necessary.
```

Ele sabe porque mantém uma tabela, `flyway_schema_history`, com o que já rodou.

### Nunca mude um arquivo que já rodou

Mudei `varchar(255)` para `varchar(200)` no V1, e subi de novo:

```text
Migration checksum mismatch for migration version 1
```

O Flyway guarda uma espécie de impressão digital de cada arquivo. A mudança nunca chegaria ao banco, porque o V1 já rodou lá. Para mudar algo, crie um arquivo **novo**:

```sql
-- V2__rename_name_to_title.sql
alter table Product rename column name to title;
```

Os dados são mantidos, porque é um rename de verdade: o produto que eu tinha salvado continuou lá.

### Em um banco que já existia

As tabelas estão lá, mas o Flyway nunca rodou:

```text
Found non-empty schema(s) "public" but no schema history table.
```

Ligue isto, só na primeira vez:

```properties
quarkus.flyway.baseline-on-migrate=true
```

Cuidado: ele considera que o banco está na versão 1, e **pula o seu V1**. No meu teste, ele disse "No migration necessary". Então o V1 precisa ser um retrato do que já existia, e o que é novo começa no V2.

### Escrevendo o primeiro arquivo

Você não precisa escrever tudo à mão. No modo de desenvolvimento, a Dev UI (em `/q/dev`) tem um botão que cria a primeira migração a partir das suas classes. Leia o arquivo antes de salvá-lo. Não testei esse botão.

## Trade-offs

- **Migrar ao subir é simples**: com várias cópias subindo juntas, o Flyway usa um lock, e uma espera a outra. Para migrações lentas, prefira rodar como um passo separado do deploy.
- **Duas versões da aplicação ao mesmo tempo**: durante o deploy, a antiga ainda usa a coluna antiga. Em vez de renomear, crie a nova, copie, e apague a antiga no próximo deploy.
- **Não há volta**: para desfazer, escreva outra migração. Tenha um backup.
- **Uma tabela grande pode parar**: algumas mudanças travam a tabela inteira. Teste com uma quantidade parecida com a de produção.

## Documentation Links

- [Guia Hibernate ORM: integração com Flyway](https://quarkus.io/guides/hibernate-orm) (guia fonte cobrindo o fluxo de geração de migração da Dev UI e a interação com o gerenciamento de schema em multitenancy)
- [Guia Flyway do Quarkus](https://quarkus.io/guides/flyway) (documentação dedicada às propriedades de configuração `quarkus.flyway.*`)
