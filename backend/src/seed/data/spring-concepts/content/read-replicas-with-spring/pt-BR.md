---
version: 1.0
updatedAt: 2026-12-23
title: "Réplicas de leitura com Spring"
summary: "Leituras na réplica e escritas no primário, escolhidas pelo readOnly que você já escreve. Para onde vai cada chamada, o problema de não ver a própria escrita, e a gravação aceita em silêncio no banco errado."
---
## Objective

Enviar as leituras para uma réplica do banco e as escritas para o primário, com o Spring escolhendo pelo `@Transactional(readOnly = true)` que você já escreve. E saber o que quebra: quem grava e lê logo em seguida pode não ver a própria mudança.

## Use Cases

- O primário está no limite de CPU e a maior parte da carga é leitura.
- Relatórios pesados que atrapalham a aplicação.
- Aproveitar a réplica de standby, que já existe para alta disponibilidade.

## Deep Dive

### A configuração

Desde o Spring Framework 6.1.2, não é preciso uma classe própria de roteamento:

```java
@Bean
@Primary
DataSource dataSource(@Qualifier("writer") DataSource writer, @Qualifier("reader") DataSource reader) {
    var proxy = new LazyConnectionDataSourceProxy(writer);
    proxy.setReadOnlyDataSource(reader);
    return proxy;
}
```

O `LazyConnectionDataSourceProxy` só pega uma conexão do pool no primeiro SQL. Nessa hora ele já sabe se a transação é só de leitura, e escolhe.

Sem o adiamento não funciona. Uma transação pega a conexão quando **começa**, antes que um `AbstractRoutingDataSource` próprio consiga ver o `readOnly`. É o erro clássico de quem escreve o roteamento à mão.

### Quem vai para onde

Testado com dois bancos, cada um respondendo o próprio nome:

| Chamada | Vai para |
|---|---|
| `@Transactional` | primário |
| `@Transactional(readOnly = true)` | **réplica** |
| sem transação | primário |
| `@Transactional` que chama um método `readOnly` | primário |

As duas últimas linhas são o que queremos. Sem transação não há informação, então vence o lado seguro. E dentro de uma transação de escrita, a leitura interna participa dela e vê o que acabou de ser gravado.

Com JPA (`JpaTransactionManager`) o resultado foi o mesmo.

### Ler o que você acabou de gravar

```java
orders.create(order);              // primário
return orders.findSummary(id);     // readOnly: réplica, que pode ainda não ter recebido
```

No teste, o primário tinha 1 e a réplica respondeu 0. Em produção o atraso costuma ser de milissegundos, e cresce justamente quando a carga é alta. O usuário cria um pedido, a lista abre sem ele, e ele cria outro.

Saídas, da mais simples à mais completa:

1. **Devolva o que você já tem**, em vez de ler de novo.
2. **Leia do primário nos fluxos críticos**: use `@Transactional` sem `readOnly`.
3. **Fique no primário por alguns segundos** depois de uma escrita daquele usuário, com uma marca na sessão.
4. **Espere a posição**: o PostgreSQL informa a posição da escrita (`pg_current_wal_lsn()`), e a réplica diz até onde chegou (`pg_last_wal_replay_lsn()`).

Nunca decida algo com base em uma réplica: conferir o saldo nela e debitar do primário vende o que não existe mais.

### A réplica precisa ser uma réplica

No teste, usei um banco comum no lugar da réplica, e uma gravação em um método `readOnly` **foi aceita, sem erro**, no lugar errado. O proxy assume que o DataSource de leitura já está configurado como tal. Uma réplica PostgreSQL de verdade recusa (`cannot execute UPDATE in a read-only transaction`). Mesmo assim, configure o pool:

```properties
app.reader.hikari.read-only=true
```

e use um usuário de banco só com `SELECT`.

### Acompanhando o atraso

```sql
SELECT now() - pg_last_xact_replay_timestamp() AS delay;    -- na réplica
```

Em um banco sem escritas, esse número cresce mesmo com tudo em ordem. Compare com a posição do primário antes de acordar alguém.

### Quando a réplica cai

O padrão é as leituras falharem junto. Decida antes: o health check da aplicação não deveria depender da réplica, e uma flag para mandar tudo ao primário evita um deploy no meio do incidente. Mas confirme que o primário aguenta a carga inteira.

## Trade-offs

- **Antes de uma réplica, olhe as consultas.** Um índice que falta ou um N+1 custa muito menos para corrigir do que operar dois bancos.
- **Não ajuda a escrita.** Todas as mudanças são repetidas em cada réplica.
- **Consultas longas na réplica são canceladas**, ou atrasam a replicação, conforme `max_standby_streaming_delay`. Para relatórios pesados, use uma réplica dedicada.
- **Dois pools, mais conexões.** Dimensione os dois.
- **Um cache pode bastar** quando os mesmos dados são lidos muitas vezes (veja `spring-cache-abstraction-and-redis`).

## Documentation Links

- [Spring Framework: LazyConnectionDataSourceProxy](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/jdbc/datasource/LazyConnectionDataSourceProxy.html) - doc
- [PostgreSQL Documentation: Hot Standby](https://www.postgresql.org/docs/18/hot-standby.html) - doc
