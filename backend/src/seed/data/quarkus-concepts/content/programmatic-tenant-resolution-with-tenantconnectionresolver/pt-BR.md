---
version: 1.1
updatedAt: 2026-12-24
title: "Resolução Programática de Tenant com TenantConnectionResolver"
summary: "Um cliente novo, com o próprio banco, sem reiniciar a aplicação. Como criar a conexão com tudo rodando, e a conta de conexões que se deve fazer antes."
---
## Objective

Quando [cada empresa tem o seu próprio banco](multitenancy-strategies-schema-database-and-discriminator), o normal é escrever cada endereço na configuração. Mas, se chega uma empresa por semana, é um deploy novo por semana.

Com o `TenantConnectionResolver`, você dá a conexão **na hora** em que a empresa aparece:

```java
@PersistenceUnitExtension
@ApplicationScoped
public class TenantConnections implements TenantConnectionResolver {

    @Inject CompanyRepository companies;

    @Override
    public ConnectionProvider resolve(String tenant) {
        Company company = companies.find(tenant)
            .orElseThrow(() -> new IllegalArgumentException("unknown tenant " + tenant));
        return new PoolProvider(createPool(company));
    }
}
```

Usei duas empresas, três vezes cada uma:

| | Total |
|---|---|
| Usos | 6 |
| Chamadas ao `resolve` para elas | **2** |
| Pools de conexão criados | 2 |

O Quarkus chama uma vez para cada empresa e **guarda** a resposta. Você não precisa fazer esse cache.

## Use Cases

- Empresas novas sem um deploy.
- Cada empresa em um servidor diferente.
- Senhas que estão em um cofre, e não no arquivo de configuração.

## Deep Dive

Rodei tudo com Quarkus 4.0 e PostgreSQL 18, com `quarkus.hibernate-orm.multitenant=DATABASE`.

### As duas perguntas

| Classe | Pergunta | Quando |
|---|---|---|
| `TenantResolver` | Qual é a empresa desta requisição? | Toda requisição |
| `TenantConnectionResolver` | Como me conecto ao banco dela? | Na primeira vez de cada uma |

Você precisa das duas.

### Criando o pool

```java
AgroalDataSource createPool(Company company) {
    var config = new AgroalDataSourceConfigurationSupplier()
        .connectionPoolConfiguration(pool -> pool
            .maxSize(5)
            .connectionFactoryConfiguration(factory -> factory
                .jdbcUrl(company.url())
                .principal(new NamePrincipal(company.user()))
                .credential(new SimplePassword(company.password()))));
    try {
        return AgroalDataSource.from(config);
    } catch (SQLException e) {
        throw new IllegalStateException("could not create the pool", e);
    }
}
```

O Agroal já vem com o Quarkus. O que falta é uma classe pequena que entrega as conexões:

```java
class PoolProvider implements ConnectionProvider {
    private final AgroalDataSource pool;
    PoolProvider(AgroalDataSource pool) { this.pool = pool; }

    public Connection getConnection() throws SQLException { return pool.getConnection(); }
    public void closeConnection(Connection c) throws SQLException { c.close(); }
    public boolean supportsAggressiveRelease() { return true; }
    public boolean isUnwrappableAs(Class<?> type) { return false; }
    public <T> T unwrap(Class<T> type) { throw new UnsupportedOperationException(); }
}
```

O `closeConnection` não fecha de verdade: ele devolve a conexão ao pool.

### Uma empresa desconhecida

Recuse. Se você cria uma conexão com qualquer coisa que chega, alguém pode inventar nomes e encher a sua memória de pools. Com a minha verificação, a resposta foi `unknown tenant zoe`.

### Faça a conta das conexões

```text
empresas × tamanho do pool × cópias da aplicação
  100    ×        5        ×         3            = 1.500 conexões
```

Se os bancos estão no mesmo servidor PostgreSQL, o limite padrão é 100. Use pools pequenos, ou um agrupador de conexões como o PgBouncer.

## Trade-offs

- **A resposta fica guardada até a aplicação acabar**: se a senha de uma empresa muda, o pool antigo continua. Planeje um reinício, ou faça a sua própria classe trocar o pool por dentro.
- **O erro aparece tarde**: um endereço errado só é descoberto quando aquela empresa entra. Teste a conexão ao cadastrá-la.
- **As migrações são por sua conta**: o Flyway ao subir não conhece as empresas novas. Rode-o ao cadastrar cada uma.
- **Se são poucas e fixas, não use isto**: declará-las na configuração é mais simples, e o Quarkus confere tudo ao subir.

## Documentation Links

- [Usando Hibernate ORM e Jakarta Persistence: Resolvendo Conexões de Tenant Programaticamente](https://quarkus.io/guides/hibernate-orm) (guia do Quarkus cobrindo `TenantConnectionResolver` e seu método `resolve(String tenantId)`)
