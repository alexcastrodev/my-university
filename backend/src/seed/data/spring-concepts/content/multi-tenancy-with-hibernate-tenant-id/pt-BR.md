---
version: 1.0
updatedAt: 2026-12-23
title: "Vários clientes no mesmo sistema: multi-tenancy com @TenantId"
summary: "O Hibernate filtra sozinho os dados de cada empresa. Em nove situações testadas, protegeu em sete e vazou em duas: SQL nativo e cache."
---
## Objective

Um sistema vendido para várias empresas costuma rodar uma vez só, para todas. Isso se chama **multi-tenancy**, e cada empresa é um *tenant*. O pior bug possível tem uma descrição clara: a empresa A vê uma fatura da empresa B.

Se a separação depende de cada desenvolvedor lembrar do `WHERE tenant = ?`, um dia alguém esquece. O Hibernate pode colocar esse filtro sozinho, com a anotação `@TenantId`.

Este conceito monta isso no Spring Boot 4.2 com PostgreSQL 18, e testa onde ele protege. Protegeu em sete situações, e vazou em duas.

## Use Cases

- **Um produto vendido para várias empresas**, com o mesmo código para todas.
- **Filiais ou lojas** que não podem ver os dados umas das outras.
- **Acrescentar o segundo cliente** em um sistema que nasceu para um só.

## Deep Dive

### Três formas de separar

| | Isolamento | Custo por cliente | Mudar uma tabela |
|---|---|---|---|
| um **banco** para cada um | o mais forte | alto | em cada banco |
| um **schema** para cada um | médio | médio | em cada schema |
| uma **coluna** em cada tabela | depende do código | quase zero | uma vez |

Com centenas de clientes pequenos, a coluna costuma ser a única viável. Com cinco grandes, que exigem backup separado, um banco para cada faz sentido. O Hibernate suporta as três. Este conceito trata da coluna.

### A configuração

```java
@Entity
public class Invoice {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @TenantId
    private String tenant;

    private int amount;
}
```

E quem é o cliente do momento:

```java
@Component
public class TenantResolver implements CurrentTenantIdentifierResolver<String>, HibernatePropertiesCustomizer {

    static final ThreadLocal<String> CURRENT = new ThreadLocal<>();

    public static String current() {
        String tenant = CURRENT.get();
        return tenant == null ? "none" : tenant;
    }

    @Override
    public String resolveCurrentTenantIdentifier() { return current(); }

    @Override
    public boolean validateExistingCurrentSessions() { return true; }

    @Override
    public void customize(Map<String, Object> properties) {
        properties.put(MultiTenancySettings.MULTI_TENANT_IDENTIFIER_RESOLVER, this);
    }
}
```

Um filtro preenche `CURRENT` no começo da requisição e limpa em um `finally`. O valor deve vir do **login** (uma claim do token), e nunca de um cabeçalho ou parâmetro que o navegador manda: senão, trocar de empresa é trocar um texto.

Dali em diante, `findByCustomer("ana")` gera:

```sql
select ... from invoice i1_0 where i1_0.tenant = ? and i1_0.customer = ?
```

### O que ele protege

Com duas faturas da `acme` e uma da `beta`:

| Logado como `acme` | Resultado |
|---|---|
| `findAll()` | só as duas dela |
| `findById` com o id da `beta` | vazio |
| `sum` em JPQL | 30, só o dela |
| `update` em JPQL, sem `where` | mudou 2 linhas; a da `beta` ficou intacta |
| `deleteById` com o id da `beta` | nenhum erro, e nada apagado |
| salvar com `tenant = "beta"` | `assigned tenant id differs from current tenant id` |
| ninguém logado | lista vazia |

O último é uma escolha feita no resolver: sem cliente, ele responde `"none"`, que não existe. Falhar mostrando nada é muito melhor que falhar mostrando tudo.

### Vazamento 1: SQL nativo

```java
@Query(value = "select sum(amount) from invoice", nativeQuery = true)
```

Para a `acme`, respondeu **1.030**: 30 dela e 1.000 da `beta`. O Hibernate não altera o SQL que você escreve. O mesmo vale para `JdbcTemplate`, jOOQ, relatórios e scripts.

### Vazamento 2: o cache

```java
@Cacheable("total")
public Long total() { return invoices.total(); }
```

A `acme` pediu primeiro, e deu 32. A `beta` pediu em seguida e recebeu **32**, o total da `acme`. O método não tem parâmetro, então a chave é a mesma para todo mundo. O cliente precisa fazer parte dela:

```java
@Cacheable("total")                                                          // vaza
@Cacheable(cacheNames = "total", key = "T(app.TenantResolver).current()")    // uma entrada por cliente
```

Com isso, 32 e 1.000. Melhor ainda é configurar um `KeyGenerator` que sempre inclui o cliente, para não depender da memória de novo. O mesmo vale para chaves no Redis, nomes de arquivos e de tópicos.

### Duas que surpreendem

**Uma tarefa em segundo plano perde o cliente.** Em um método `@Async`, `findAll()` devolveu 0 faturas, porque o `ThreadLocal` não passa para a outra thread. Passe o cliente como parâmetro, ou copie com um `TaskDecorator`. Para uma tarefa que atende todos, faça um laço: um cliente, uma transação.

**Trocar de cliente no meio de uma transação não faz nada.** A sessão do Hibernate nasce com um, e fica com ele. Quando troquei de `acme` para `beta` dentro de um método `@Transactional`, a segunda consulta trouxe de novo as faturas da `acme`. A ordem é: definir o cliente, e depois abrir a transação. Cuidado com o `open-in-view`, que abre a sessão no começo da requisição.

### A segunda barreira

Como o SQL nativo passa direto, coloque uma barreira que não depende do Java: a **row-level security** do PostgreSQL. O próprio banco recusa linhas de outro cliente, mesmo com uma consulta errada. Veja `postgresql-row-level-security`.

E escreva um teste que varre tudo: crie dados para dois clientes, entre como o primeiro, chame cada endpoint, e confira que o nome do segundo não aparece em nenhuma resposta.

### O índice também muda

Todas as consultas agora filtram por cliente, então a coluna vai **primeiro** no índice. As últimas 20 linhas de um cliente, em uma tabela com 2 milhões de linhas e 1.000 clientes:

| Índice | Tempo | Linhas lidas e descartadas |
|---|---|---|
| `(created)` | 11,9 ms | 19.104 |
| `(tenant, created)` | **0,06 ms** | 0 |

E campos únicos passam a ser únicos **por cliente**: `UNIQUE (tenant, email)`.

## Trade-offs

- **Um cliente pode atrapalhar todos os outros.** Um relatório pesado usa a CPU de todo mundo. Coloque um limite por cliente nas requisições e no tempo de consulta.
- **Restaurar o backup de um só dá trabalho** com a coluna: os dados estão misturados. Se o contrato exigir, considere um banco separado.
- **Apagar um cliente** é apagar linhas de todas as tabelas. Mantenha uma lista delas, com um teste que falha quando uma tabela nova não está nela.
- **O seu próprio suporte precisa ver todos.** Faça um acesso separado, com registro de quem viu o quê, e não um `if` no resolver.
- **Comece com a coluna se puder haver um segundo cliente.** Acrescentar depois, em um banco já cheio, mexe em tudo.

## Documentation Links

- [Hibernate ORM User Guide: Multitenancy](https://docs.hibernate.org/orm/7.1/userguide/html_single/) - doc
- [Hibernate: @TenantId](https://docs.jboss.org/hibernate/orm/7.1/javadocs/org/hibernate/annotations/TenantId.html) - doc
- [PostgreSQL 18: Row Security Policies](https://www.postgresql.org/docs/18/ddl-rowsecurity.html) - doc
- [AWS: SaaS Tenant Isolation Strategies](https://docs.aws.amazon.com/whitepapers/latest/saas-tenant-isolation-strategies/saas-tenant-isolation-strategies.html) - doc
- [Azure Architecture Center: storage and data in multitenant solutions](https://learn.microsoft.com/en-us/azure/architecture/guide/multitenant/approaches/storage-data) - doc
