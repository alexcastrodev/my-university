---
version: 1.1
updatedAt: 2026-12-24
title: "Estratégias de Multitenancy: Schema, Banco de Dados e Discriminador"
summary: "Uma linha de SQL nativo mostrou a um cliente os pedidos de outro. Três jeitos de separar os dados de várias empresas na mesma aplicação, e o que cada um protege."
---
## Objective

O seu sistema atende várias empresas, e uma nunca pode ver os dados da outra. Cada empresa é um **tenant**. O Quarkus tem três jeitos de separar:

| Estratégia | Cada empresa tem | Isolamento |
|---|---|---|
| `DISCRIMINATOR` | Uma coluna na mesma tabela | Fraco |
| `SCHEMA` | As suas tabelas, no mesmo banco | Médio |
| `DATABASE` | O seu próprio banco | Forte |

O primeiro é o mais simples, e tem um buraco. O Bob pediu os pedidos dele de dois jeitos:

| Consulta do Bob | Resultado |
|---|---|
| JPQL | `[pen]`: só os dele |
| SQL nativo | **`[book, pen]`**: os da Ana também |

Esta lição mostra como usar cada um, e onde ter cuidado.

## Use Cases

- Um sistema vendido para várias empresas.
- Escolher como separar os dados, antes de começar.
- Revisar um sistema existente, procurando vazamentos.

## Deep Dive

Rodei tudo com Quarkus 4.0 e PostgreSQL 18.

### Quem é a empresa agora?

Nos três, você responde a essa pergunta em uma classe:

```java
@PersistenceUnitExtension
@RequestScoped
public class CurrentTenant implements TenantResolver {
    @Inject SecurityIdentity user;

    public String getDefaultTenantId() { return "nobody"; }
    public String resolveTenantId()    { return user.getAttribute("company"); }
}
```

Pegue a empresa do **login**, e nunca de um parâmetro que o usuário pode mudar. Se o método devolve `null`, o Hibernate recusa a operação, o que é bom.

### `DISCRIMINATOR`: uma coluna

```properties
quarkus.hibernate-orm.multitenant=DISCRIMINATOR
```

```java
@Entity
public class Orders {
    @Id @GeneratedValue Long id;
    @TenantId String tenant;       // o Hibernate preenche e filtra por ele
    String item;
}
```

O que testei, como Bob:

| Tentativa | Resultado |
|---|---|
| Listar em JPQL | Só os dele |
| `em.find` com o id de um pedido da Ana | `null` |
| `update` em JPQL, sem `where` | Mudou só os dele |
| Salvar com a empresa da Ana | Recusado |
| SQL nativo, lendo | **Viu tudo** |
| SQL nativo, `update` | **Mudou os dos dois** |

O Hibernate só coloca o filtro no que ele mesmo escreve. Se você usar esta estratégia com PostgreSQL, ligue também o **Row Level Security**: aí é o banco que filtra, mesmo com SQL nativo. Veja [Row Level Security no PostgreSQL](/databases/database-concepts/postgresql-row-level-security).

### `SCHEMA`: tabelas separadas

```properties
quarkus.hibernate-orm.multitenant=SCHEMA
quarkus.hibernate-orm.schema-management.strategy=none
quarkus.flyway.schemas=ana,bob
quarkus.flyway.migrate-at-start=true
```

O SQL nativo também respeitou a separação: `select item from orders` como Bob deu só os dele. Ele só viu os da Ana quando escrevi `ana.orders`.

Com uma empresa que não existe, a resposta foi `relation "orders" does not exist`.

### `DATABASE`: bancos separados

Cada empresa tem o seu próprio banco. Se são poucas e fixas, declare cada um na configuração. Se chega uma empresa nova toda semana, veja [como conectar com tudo rodando](programmatic-tenant-resolution-with-tenantconnectionresolver).

### Qual escolher

- **Muitas empresas pequenas**: `DISCRIMINATOR` com Row Level Security.
- **Dezenas de empresas**: `SCHEMA`.
- **Poucas e grandes, ou com um contrato que exige separação**: `DATABASE`.

## Trade-offs

- **Quanto mais separado, mais trabalho**: com 200 schemas, cada migração roda 200 vezes.
- **Backup de uma empresa só**: fácil com `DATABASE`, e difícil com `DISCRIMINATOR`.
- **Uma empresa pode deixar as outras lentas**: só o `DATABASE`, em outro servidor, impede.
- **Tenha um teste para isso**: crie duas empresas, e confira que uma não vê a outra em **cada** consulta. É o erro mais caro deste tipo de sistema.

## Documentation Links

- [Usando Hibernate ORM e Jakarta Persistence: seção de Multitenancy](https://quarkus.io/guides/hibernate-orm) (guia do Quarkus cobrindo `quarkus.hibernate-orm.multitenant`, as abordagens SCHEMA/DATABASE/DISCRIMINATOR, e `TenantResolver`)
