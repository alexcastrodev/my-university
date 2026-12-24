---
version: 1.1
updatedAt: 2026-12-24
title: "Desenvolvimento de Aplicações Cassandra com o Driver Java DataStax (Apache)"
summary: Cassandra em Java: comandos preparados, escritas em paralelo com limite e padrões que surpreendem.
---
## Objective

O driver Java do Cassandra é rápido em paralelo: 5.000 escritas caíram de 1.350 para 81 ms. Mas, sem um limite, de 200.000 escritas mandadas de uma vez, **63.475 falharam**. Esta lição mostra o código do dia a dia, e três padrões que surpreendem.

## Use Cases

- Conectar uma aplicação Java ao Cassandra.
- Carregar muitos dados rápido, sem perder nenhum.
- Evitar os erros de nulo e de páginas.

## Deep Dive

Rodei tudo com Cassandra 5.0 e o driver 4.19 (`org.apache.cassandra:java-driver-core`).

### Uma sessão, para a aplicação inteira

```java
CqlSession session = CqlSession.builder()
    .addContactPoint(new InetSocketAddress("cassandra", 9042))
    .withLocalDatacenter("dc1")
    .withKeyspace("app")
    .build();
```

Abrir levou 2 segundos: crie uma quando a aplicação inicia, e feche no fim. O *data center local* é obrigatório: sem ele, `IllegalStateException`.

### Prepare os comandos

```java
PreparedStatement insert = session.prepare("INSERT INTO orders (id, customer) VALUES (?, ?)");

session.execute(insert.bind(1, "ana"));
```

Prepare **uma vez**, e guarde o objeto. O servidor não precisa entender o texto de novo, e o driver sabe qual nó tem o dado, e vai direto a ele. Também protege de injeção.

### Em paralelo, com um limite

| 5.000 escritas | Tempo |
|---|---|
| Uma por vez, com texto | 1.551 ms |
| Uma por vez, preparada | 1.350 ms |
| Em `BATCH`es de 50, partições diferentes | 214 ms |
| `executeAsync`, 128 por vez | **81 ms** |

O paralelo ganha do lote, e não pesa em um só nó. Mas o limite é obrigatório:

```java
Semaphore limit = new Semaphore(128);
AtomicInteger failures = new AtomicInteger();

for (int id = 0; id < 200_000; id++) {
    limit.acquire();
    session.executeAsync(insert.bind(id, "ana")).whenComplete((result, error) -> {
        if (error != null) failures.incrementAndGet();
        limit.release();
    });
}
limit.acquire(128);
```

Sem o `Semaphore`, mandei 200.000 de uma vez: 63.475 falharam com `AllNodesFailedException`. E, se ninguém olha o resultado do `executeAsync`, as falhas são **silenciosas**.

### Três padrões que surpreendem

| Padrão | Consequência |
|---|---|
| Consistência `LOCAL_ONE` | pode não ler o que você acabou de gravar. Use `LOCAL_QUORUM` |
| Timeout de 2 segundos | buscas longas falham |
| Páginas de 5.000 linhas | o laço busca as próximas sozinho; contar o que chegou não dá o total |

Sobre a última: em uma busca de 12.000 linhas, `getAvailableWithoutFetching()` disse 5.000. Percorrer com `for` trouxe as 12.000.

```properties
# application.conf
datastax-java-driver {
  basic.request.consistency = LOCAL_QUORUM
  basic.request.timeout = 5 seconds
}
```

### Nulo

| Fiz | Resultado |
|---|---|
| `getInt` em uma coluna vazia | **0**, e não um erro. Pergunte com `isNull` |
| `bind(1, null)` | **apagou** o valor, e criou uma marca |
| `bind()` sem preencher a coluna | manteve o valor antigo |

### Repetir, ou não

O driver só repete sozinho o que sabe ser seguro. Marque os comandos que podem ser feitos duas vezes, como um `INSERT` com todos os valores:

```java
SimpleStatement.newInstance("INSERT INTO orders (id, customer) VALUES (?, ?)", 1, "ana")
    .setIdempotent(true);
```

Nunca marque um contador (`v = v + 1`).

## Trade-offs

- **O Spring Data Cassandra** deixa o começo simples, e esconde qual busca é feita. Ligue o log dos comandos.
- **O nome antigo,** `com.datastax.oss`, parou de receber versões novas: use `org.apache.cassandra`.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 8, "Application Development with Drivers"](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/), doc
- [Java Driver for Apache Cassandra, official documentation (Apache Software Foundation)](https://apache.github.io/cassandra-java-driver/), doc
- [Java Driver for Apache Cassandra, GitHub repository (org.apache.cassandra, 4.19.x)](https://github.com/apache/cassandra-java-driver), doc
- [Java Driver for Apache Cassandra, CqlSession API reference](https://apache.github.io/cassandra-java-driver/4.19.0/api/com/datastax/oss/driver/api/core/CqlSession.html), doc
- [Java Driver for Apache Cassandra, Object Mapper manual](https://apache.github.io/cassandra-java-driver/4.19.0/mapper/), doc
- [Java Driver for Apache Cassandra, Asynchronous programming manual](https://apache.github.io/cassandra-java-driver/4.19.0/core/async/), doc
- [Java Driver for Apache Cassandra, Configuration reference](https://apache.github.io/cassandra-java-driver/4.19.0/core/configuration/), doc
