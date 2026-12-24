---
version: 1.1
updatedAt: 2026-12-24
title: "Interceptors e StatementInspector: Conectando-se ao Ciclo de Vida do Hibernate"
summary: "Um teste que falha quando uma tela faz consultas demais. Como ver cada SQL que o Hibernate manda no Quarkus, e preencher campos como changedBy sem repetir código."
---
## Objective

O Hibernate escreve o SQL para você, e isso esconde problemas. Com um `StatementInspector`, você vê cada comando antes de ele ir para o banco:

```java
@PersistenceUnitExtension
@ApplicationScoped
public class SqlCounter implements StatementInspector {
    static final AtomicInteger count = new AtomicInteger();

    @Override
    public String inspect(String sql) {
        count.incrementAndGet();
        return "/* shop */ " + sql;
    }
}
```

Listei 20 pedidos e o nome do cliente de cada um:

| | Comandos |
|---|---|
| `from Orders` | 3 |
| `from Orders o join fetch o.client` | **1** |

Agora esse número pode virar um teste. E há uma segunda ferramenta, o `Interceptor`, que vê os **objetos** antes de serem salvos.

## Use Cases

- Impedir que o número de consultas de uma tela cresça sem ninguém perceber.
- Descobrir qual aplicação mandou uma consulta lenta.
- Preencher `changedBy` em todas as tabelas.

## Deep Dive

Rodei tudo com Quarkus 4.0 e PostgreSQL 18. Nos dois, basta criar a classe com `@PersistenceUnitExtension`: não há nada para configurar.

### Um teste para o número de consultas

```java
@QuarkusTest
class OrderListTest {
    @Test
    void makesOnlyOneQuery() {
        SqlCounter.count.set(0);
        orders.listWithClients();
        assertEquals(1, SqlCounter.count.get());
    }
}
```

Por que 3, e não 21, no primeiro exemplo? O Quarkus já busca em grupos de 16: uma consulta para os pedidos, e duas para os 20 clientes.

### Um comentário no SQL

O texto que você devolve é o que vai para o banco. Olhei no PostgreSQL, e o comentário estava lá:

```sql
/* shop */ select ...
```

Quando uma consulta lenta aparece no monitoramento, você já sabe quem a mandou. Não coloque no comentário nada digitado pelo usuário.

### `Interceptor`: preenchendo campos

```java
@PersistenceUnitExtension
@ApplicationScoped
public class ChangedBy implements Interceptor {

    @Override
    public boolean onPersist(Object entity, Object id, Object[] state, String[] names, Type[] types) {
        return fill(state, names);
    }

    @Override
    public boolean onFlushDirty(Object entity, Object id, Object[] state, Object[] previous,
                                String[] names, Type[] types) {
        return fill(state, names);
    }

    private boolean fill(Object[] state, String[] names) {
        int i = Arrays.asList(names).indexOf("changedBy");
        if (i < 0) return false;
        state[i] = currentUser();
        return true;                    // "mudei alguma coisa"
    }
}
```

Funcionou ao criar e ao alterar. Mas, como no [Envers](hibernate-envers-auditing-and-versioning), um `update` em JPQL **não** passa por ele:

| Mudança | `changedBy` |
|---|---|
| Criado | `ana` |
| Alterado no objeto | `ana` |
| `update` em JPQL | Não preenchido |

### Antes de usar um `Interceptor`

Para casos simples, o JPA já tem algo mais fácil de ler:

```java
@PrePersist @PreUpdate
void fill() { changedBy = currentUser(); }
```

E para datas, o `@CreationTimestamp` e o `@UpdateTimestamp` do Hibernate resolvem.

## Trade-offs

- **Eles rodam em cada comando**: não faça nada lento neles, como chamar outro serviço.
- **Uma instância só para todos**: com `@ApplicationScoped`, várias threads o usam ao mesmo tempo. Não guarde variáveis comuns. Com `@Dependent`, cada sessão tem a sua.
- **Não reescreva o SQL**: trocar pedaços do texto funciona hoje, e quebra quando o Hibernate mudar o jeito de escrever.
- **É invisível**: quem lê o serviço não sabe que um campo é preenchido em outro lugar. Use só para o que vale mesmo para tudo.

## Documentation Links

- [Usando Hibernate ORM e Jakarta Persistence: Interceptors e Statement Inspectors](https://quarkus.io/guides/hibernate-orm) (guia do Quarkus cobrindo os pontos de extensão `Interceptor` e `StatementInspector` e o padrão de registro `@PersistenceUnitExtension`)
