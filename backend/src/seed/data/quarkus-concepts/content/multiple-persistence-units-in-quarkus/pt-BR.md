---
version: 1.1
updatedAt: 2026-12-24
title: "Múltiplas Unidades de Persistência no Quarkus"
summary: "Uma aplicação, dois bancos. Funciona, até um método gravar nos dois. Como configurar dois bancos no Quarkus, e o que acontece com a transação."
---
## Objective

Às vezes uma aplicação precisa de dois bancos: o estoque está em um, e os usuários em outro. No Quarkus, cada um é uma **unidade de persistência**, com as suas próprias entidades:

```properties
quarkus.datasource.db-kind=postgresql
quarkus.hibernate-orm.packages=shop.stock

quarkus.datasource.users.db-kind=postgresql
quarkus.hibernate-orm.users.datasource=users
quarkus.hibernate-orm.users.packages=shop.users
```

Ler dos dois funciona sem problema. A surpresa vem quando o mesmo método **grava** nos dois:

```text
SQLException: Failed to enlist. Check if a connection from another datasource
is already enlisted to the same transaction
```

Esta lição mostra como configurar, e o que fazer com esse erro.

## Use Cases

- Ler de um sistema antigo durante uma migração.
- Separar dados que pertencem a áreas diferentes.
- Decidir se dois bancos são mesmo necessários.

## Deep Dive

Rodei tudo com Quarkus 4.0 e PostgreSQL 18.

### Usando cada um

```java
@Inject
EntityManager stock;

@Inject
@PersistenceUnit("users")          // io.quarkus.hibernate.orm.PersistenceUnit
EntityManager users;
```

Sem nome, é o padrão. Com `@PersistenceUnit`, é o outro. Cuidado com o import: existe outra anotação com o mesmo nome no Jakarta.

As entidades são divididas por pacote. Se você pergunta à unidade errada:

```text
UnknownEntityException: Could not resolve root entity 'Product'
```

A entidade existe, mas na outra. Confira a linha `packages`.

### Gravando nos dois

```java
@Transactional
void register(Product product, Client client) {
    stock.persist(product);
    users.persist(client);         // outro banco
}
```

Uma transação comum pertence a um banco só. O Quarkus percebeu o segundo e **recusou**, e nada foi salvo em nenhum dos dois. É a escolha certa: do contrário, um poderia ser salvo sem o outro.

Se você precisa mesmo dos dois juntos, ligue o XA, que é uma transação em duas etapas:

```properties
quarkus.datasource.jdbc.transactions=xa
quarkus.datasource.users.jdbc.transactions=xa
```

Na minha primeira tentativa ainda falhou, agora no commit. O PostgreSQL vem com esse recurso desligado:

```text
max_prepared_transactions = 20      # o padrão é 0
```

Depois disso, os dois foram salvos juntos.

### O `import.sql` roda nos dois

Nos testes, o Quarkus rodou o meu `import.sql` nos **dois** bancos, e reclamou que a tabela `product` não existia no de usuários. Diga quem não o quer:

```properties
quarkus.hibernate-orm.users.sql-load-script=no-file
```

## Trade-offs

- **Evite o XA se puder**: ele é mais lento, e se a aplicação morrer no meio, alguém precisa resolver as transações pendentes. Uma alternativa é salvar em um e avisar o outro: veja o [padrão outbox](/system-design/system-design-concepts/outbox-pattern).
- **Não há join entre bancos**: você busca em um, e depois no outro.
- **Tudo dobra**: conexões, migrações, backup, monitoramento.
- **Dois schemas do mesmo banco podem bastar**: eles separam os dados, e uma transação comum funciona.

## Documentation Links

- [Guia Hibernate ORM: Quarkus](https://quarkus.io/guides/hibernate-orm) (guia fonte cobrindo unidades de persistência nomeadas, propriedades `quarkus.hibernate-orm."name".*`, `@PersistenceUnit`, e `@PersistenceUnitExtension`)
