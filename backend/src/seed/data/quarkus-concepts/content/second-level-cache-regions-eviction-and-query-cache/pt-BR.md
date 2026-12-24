---
version: 1.1
updatedAt: 2026-12-24
title: "Cache de Segundo Nível: Regiões, Eviction e Query Cache"
summary: "Buscar 5 mil vezes caiu de 2,8 segundos para 108 ms, sem nenhuma ida ao banco. Mas guardar uma lista do jeito errado fez 20 consultas em vez de 1. Como usar o cache do Hibernate no Quarkus."
---
## Objective

Alguns dados quase nunca mudam: países, categorias, tipos de produto. Mesmo assim, a aplicação os busca no banco o tempo todo. Com uma anotação, o Hibernate os guarda na memória:

```java
@Entity
@Cacheable
public class Country {
    @Id Long id;
    String name;
}
```

Busquei 100 registros por id, 5 mil vezes:

| | Tempo | Consultas ao banco |
|---|---|---|
| Sem `@Cacheable` | 2.797 ms | 5.000 |
| Com `@Cacheable` | **108 ms** | **0** |

É o **cache de segundo nível**. O primeiro nível só dura uma transação, e este é compartilhado por todas.

## Use Cases

- Listas que mudam pouco: países, configurações, categorias.
- Diminuir a carga no banco.
- Entender por que a aplicação mostra um valor antigo.

## Deep Dive

Rodei tudo com Quarkus 4.0 e PostgreSQL 18. Você não precisa de outra dependência: o cache já vem junto.

### Ele só funciona por id

| Busca | 10 vezes | Consultas |
|---|---|---|
| `em.find(Country.class, 1L)` | Do cache | 0 |
| `from Country where name = ...` | Do banco | 10 |
| A mesma consulta, com o hint | Do cache | 1 |

```java
em.createQuery("from Country where name = :name", Country.class)
    .setParameter("name", name)
    .setHint("org.hibernate.cacheable", true)
    .getResultList();
```

### A armadilha das listas

O `@Cacheable` não guarda as listas da entidade. Para elas existe o `@Cache`. Mas veja o que aconteceu com um país com 20 cidades:

| O que está no cache | Consultas |
|---|---|
| Nada | 1 |
| Só a lista | **20** |
| A lista **e** a cidade | 0 |

O cache da lista guarda só os **ids**. Sem `City` no cache, o Hibernate busca cada uma separadamente. Ficou pior do que sem cache. Então, sempre os dois:

```java
@Entity
@Cacheable
public class Country {
    @Id Long id;

    @OneToMany(mappedBy = "country")
    @Cache(usage = CacheConcurrencyStrategy.READ_WRITE)     // org.hibernate.annotations
    List<City> cities;
}

@Entity
@Cacheable                                                  // não esqueça este
public class City {
    @Id Long id;
    @ManyToOne Country country;
}
```

### Quem muda os dados importa

| Quem mudou | O cache percebe? |
|---|---|
| A própria aplicação, mesmo com um `update` em JPQL | Sim |
| Outro programa, ou você, direto no banco | **Não**: continuou mostrando o valor antigo |
| Outra cópia da aplicação | **Não**: cada uma tem o seu próprio cache |

Para limpar à mão:

```java
em.getEntityManagerFactory().getCache().evict(Country.class);
```

### Tamanho e tempo

Por padrão, cada entidade guarda até 10 mil itens, e um item sai depois de 100 segundos sem uso:

```properties
quarkus.hibernate-orm.cache."shop.Country".memory.object-count=1000
quarkus.hibernate-orm.cache."shop.Country".expiration.max-idle=60s
```

Repare: é tempo **sem uso**. Um item lido o tempo todo nunca sai, mesmo que esteja velho.

## Trade-offs

- **Use para o que quase nunca muda**: preço e estoque são maus candidatos.
- **Com várias cópias da aplicação, aceite valores antigos**: ou use um cache compartilhado, como o Redis.
- **Meça antes**: uma consulta por id já é rápida. Vale a pena quando ela se repete milhares de vezes.
- **O cache de consultas é apagado com qualquer mudança na tabela**: em uma tabela escrita o tempo todo, ele só atrapalha.

## Documentation Links

- [Guia Hibernate ORM: Quarkus](https://quarkus.io/guides/hibernate-orm) (guia fonte cobrindo `@Cacheable`, nomenclatura de região de cache, propriedades de memória/expiração `quarkus.hibernate-orm.cache."region".*`, e cache de query via o hint `org.hibernate.cacheable`)
