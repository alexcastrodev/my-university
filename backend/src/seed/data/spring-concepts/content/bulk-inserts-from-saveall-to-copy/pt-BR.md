---
version: 1.0
updatedAt: 2026-12-23
title: "Inserir muitas linhas: do saveAll ao COPY"
summary: "De 1.300 para 1,2 milhão de linhas por segundo, na mesma tabela. Seis formas medidas, e por que ligar o batch do Hibernate não muda nada quando o id é IDENTITY."
---
## Objective

Importar uma planilha com 500.000 produtos usando `repository.save()` leva minutos ou horas. O mesmo banco recebe as mesmas linhas em menos de meio segundo.

A diferença está quase toda no número de viagens ao banco. Este conceito mede seis formas de inserir com Spring Boot 4.2 e PostgreSQL 18, da mais lenta à mais rápida, e mostra por que ligar o batch no Hibernate às vezes não muda nada.

## Use Cases

- **Importar um arquivo** de um cliente ou fornecedor.
- **Sincronizar** com outro sistema uma vez por dia.
- **Gravar eventos** que chegam aos milhares.
- **Preparar dados** para um teste de carga.

## Deep Dive

### Seis formas, a mesma tabela

| Forma | Linhas por segundo |
|---|---|
| `save()` em um laço, uma transação cada | 1.300 |
| `saveAll()`, id por `IDENTITY` | 13.400 |
| `saveAll()`, id por `SEQUENCE`, batch ligado | 129.000 |
| `JdbcTemplate.batchUpdate` | 231.000 |
| `INSERT ... SELECT unnest(...)` | 807.000 |
| `COPY` | **1.240.000** |

O banco estava na mesma máquina, onde uma viagem custa quase nada. **Em uma rede de verdade, as primeiras pioram muito**: com 1 ms por viagem, 20.000 inserts separados são 20 segundos só de espera. As últimas fazem um punhado de viagens, e mal percebem.

### Primeiro: uma transação só

No laço de `save()`, cada linha é uma transação, e cada `COMMIT` espera o disco. Colocar tudo em uma, que é o que o `saveAll()` faz, já deu 10 vezes mais. Custa um `@Transactional`.

### O batch que não liga

A configuração que todo mundo recomenda:

```properties
spring.jpa.properties.hibernate.jdbc.batch_size=50
spring.jpa.properties.hibernate.order_inserts=true
spring.datasource.url=jdbc:postgresql://db/shop?reWriteBatchedInserts=true
```

Liguei e medi antes e depois:

| | Antes | Depois |
|---|---|---|
| id por `IDENTITY` | 13.400 | 17.700 |
| id por `SEQUENCE` | 19.600 | **128.700** |

Com `IDENTITY`, quem inventa o id é o banco, na hora do insert. O Hibernate precisa conhecê-lo para guardar a entidade, então manda as linhas uma a uma e **ignora o batch, sem avisar**. Com uma sequence, ele pede 50 números de uma vez e manda tudo junto:

```java
@Id
@GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "item_seq")
@SequenceGenerator(name = "item_seq", sequenceName = "item_seq", allocationSize = 50)
private Long id;
```

O `allocationSize` deve ser igual ao `INCREMENT BY` da sequence no banco. E o `reWriteBatchedInserts` faz o driver juntar as linhas em um único `INSERT` com muitos `VALUES`.

### Sem entidades

Uma importação não precisa de controle de mudanças nem de cascata. O `JdbcTemplate` vai direto ao ponto:

```java
jdbc.batchUpdate("insert into item(name, price) values (?, ?)", items, 1000, (ps, item) -> {
    ps.setString(1, item.name());
    ps.setInt(2, item.price());
});
```

### Arrays: rápido, e aceitando repetidos

Um comando com dois parâmetros, não importa quantas linhas:

```sql
INSERT INTO item (name, price)
SELECT * FROM unnest(?::text[], ?::int[])
ON CONFLICT (name) DO UPDATE SET price = excluded.price;
```

É o meu favorito para o dia a dia: quase tão rápido quanto o `COPY`, e aceita `ON CONFLICT`, então rodar a importação duas vezes não duplica nada. Só tire antes os nomes repetidos do lote: dois iguais no mesmo comando dão `ON CONFLICT DO UPDATE command cannot affect row a second time`.

### COPY

```java
try (var connection = dataSource.getConnection(); var reader = Files.newBufferedReader(file)) {
    connection.unwrap(PGConnection.class).getCopyAPI()
            .copyIn("COPY item (name, price) FROM STDIN WITH (FORMAT csv, HEADER)", reader);
}
```

500.000 linhas em 0,4 s. O arquivo vai direto do disco para o banco, sem virar objeto. O preço: por padrão é tudo ou nada, e uma linha errada na posição 400.000 cancela tudo. Desde o PostgreSQL 17, `ON_ERROR ignore` pula as linhas em que um valor não cabe no tipo, e diz quantas foram. Uma chave repetida continua cancelando tudo, porque não há `ON CONFLICT`.

A solução comum é uma **tabela de passagem** (staging): `COPY` para uma tabela simples, com tudo como texto e sem restrições, e depois um `INSERT ... SELECT` que valida, converte e separa as linhas ruins, para mostrar ao usuário.

### Não esgote a memória

`saveAll()` com 500.000 entidades mantém todas na memória até o fim. Leia o arquivo aos pedaços, e grave a cada alguns milhares. Com JPA, chame `flush()` e `clear()` em cada pedaço.

E aceite que pode parar no meio. Registre até onde chegou, ou faça com que seja seguro repetir. Se isso crescer demais, é para isso que serve o Spring Batch: veja `spring-batch-database-item-writers`.

### O que atrasa do outro lado

- **Cada índice** é atualizado a cada linha. Em uma carga inicial, crie os índices depois.
- **Triggers e chaves estrangeiras** também rodam por linha.
- **`ANALYZE` no fim.** Sem ele, o banco ainda acha que a tabela está vazia, e escolhe planos ruins.

## Trade-offs

- **Até algumas centenas de linhas, `saveAll()` basta.** O resto é para quando o tempo incomodar.
- **Contornar o JPA contorna as regras da entidade**: validação, `@PrePersist`, auditoria. Repita no SQL o que importa.
- **Uma transação gigante segura travas e atrasa a limpeza** do banco. Para milhões de linhas em uma tabela em uso, prefira várias de cerca de 10.000.
- **Trocar `IDENTITY` por `SEQUENCE` exige uma migração.** No PostgreSQL, a coluna `IDENTITY` já tem uma sequence por trás, então dá para usá-la e só mudar o incremento.
- **Meus números são de uma tabela estreita, sem índices.** Com a sua, serão menores. A ordem entre eles deve ser a mesma.

## Documentation Links

- [PostgreSQL 18: Populating a Database](https://www.postgresql.org/docs/18/populate.html) - doc
- [Hibernate ORM User Guide: Batching](https://docs.hibernate.org/orm/7.1/userguide/html_single/) - doc
- [PostgreSQL JDBC driver: connection parameters](https://jdbc.postgresql.org/documentation/use/) - doc
