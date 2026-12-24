---
version: 1.1
updatedAt: 2026-12-24
title: "Seleção de Dialeto do Hibernate e Direcionamento de Versão de Banco de Dados"
summary: "O Quarkus se recusa a subir se o banco for mais antigo do que você disse. Isso é bom. O que o db-version faz, e por que vale a pena declarar a versão do seu banco."
---
## Objective

Cada banco fala SQL do seu jeito. O **dialeto** é a parte do Hibernate que conhece essas diferenças. No Quarkus você não o escolhe, só diz qual é o banco:

```properties
quarkus.datasource.db-kind=postgresql
quarkus.datasource.db-version=18
```

A segunda linha é opcional, e útil: sem ela, o Hibernate escreve SQL para a versão **mais antiga** que ele suporta, por segurança.

Esta lição mostra o que acontece quando a versão está errada, e como resolver.

## Use Cases

- Configurar o banco de um projeto novo.
- Entender o erro de versão ao subir.
- Usar um banco que o Quarkus não conhece.

## Deep Dive

Rodei com Quarkus 4.0 e PostgreSQL 18.7.

### Se o banco é mais antigo do que você disse

Declarei a versão 99. A aplicação não subiu:

```text
Persistence unit '<default>' was configured to run with a database version
of at least '99.0.0', but the actual version is '18.7.0'.
```

É melhor falhar aqui do que no meio de um pedido, com um SQL que o banco não entende. O número é um **mínimo**: declarar 17 e usar 18 funciona.

Então use a menor versão entre todos os seus ambientes. Se a produção ainda está no 16, declare 16.

### É decidido no build

O `db-version` fica fixo quando você compila. Mudar em uma variável de ambiente na produção não tem efeito: o Quarkus avisa `Build time property cannot be changed at runtime`, e é preciso compilar de novo.

### Desligando a verificação

```properties
quarkus.hibernate-orm.database.version-check.enabled=false
```

Com ela desligada, a aplicação com a versão 99 subiu. É útil para bancos que imitam o PostgreSQL e respondem com outro número de versão. Nos outros casos, deixe ligada.

### Um banco que o Quarkus não conhece

```properties
quarkus.datasource.db-kind=other
quarkus.datasource.jdbc.driver=com.example.Driver
quarkus.hibernate-orm.dialect=com.example.MyDialect
```

Para um dialeto que vem com o Hibernate, basta o nome curto, como `Cockroach`. Não testei esta configuração: olhe a documentação do seu banco.

## Trade-offs

- **Declare a versão**: é uma linha, e ela avisa quando um ambiente está atrasado.
- **Ao atualizar o banco, atualize o número depois**: primeiro todos os ambientes, e então o `db-version`.
- **Não escreva o dialeto se não precisar**: com o `db-kind` ele já é escolhido, e uma linha antiga copiada da internet pode escolher o errado.

## Documentation Links

- [Guia Hibernate ORM: Quarkus](https://quarkus.io/guides/hibernate-orm) (guia fonte cobrindo autodetecção de dialeto, `db-version`, `quarkus.hibernate-orm.dialect` explícito, e `database.version-check.enabled`)
