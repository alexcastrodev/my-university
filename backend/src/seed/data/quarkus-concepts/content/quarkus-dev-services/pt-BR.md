---
version: 1.1
updatedAt: 2026-12-24
title: "Quarkus Dev Services: Containers com Configuração Zero para Dev e Teste"
summary: "Rodei os testes sem instalar um banco, sem URL e sem senha, e havia um PostgreSQL 18 ali. Como o Dev Services sobe o que a sua aplicação precisa, e a linha que o desliga sem você perceber."
---
## Objective

No Quarkus, esta é toda a configuração necessária para ter um banco em desenvolvimento:

```properties
quarkus.datasource.db-kind=postgresql
```

Não há endereço nem senha. Quando você sobe a aplicação ou os testes, o Quarkus percebe que faltam, sobe um **contêiner** com PostgreSQL, e se conecta a ele. Isso é o **Dev Services**.

```java
@QuarkusTest
class ProductTest {
    @Inject ProductService products;

    @Test
    void hasTheFirstProduct() {
        assertEquals(1, products.count());
    }
}
```

Este teste rodou com um PostgreSQL 18.7 de verdade. A execução toda, com dois bancos, levou 7 segundos, com a imagem já baixada.

## Use Cases

- Uma pessoa nova no time, que roda o projeto no primeiro dia.
- Testes com um banco de verdade, em vez de uma imitação em memória.
- Experimentar o Kafka ou o Redis sem instalar nada.

## Deep Dive

Rodei com Quarkus 4.0. Você precisa do Docker ou do Podman rodando na máquina.

### A regra

| Há um endereço na configuração? | O que acontece |
|---|---|
| Não | O Quarkus sobe um contêiner |
| Sim | O Quarkus usa o seu, e não sobe nada |

Vale só para desenvolvimento e testes. Em produção, sem o endereço, a aplicação não sobe:

```text
Datasource '<default>' was deactivated automatically because its URL is not set.
To activate the datasource, set configuration property 'quarkus.datasource.jdbc.url'.
```

### A linha que o desliga

Aqui está o erro mais comum:

```properties
# errado: vale para todos, então não há mais Dev Services
quarkus.datasource.jdbc.url=jdbc:postgresql://db.company.com/shop

# certo: só em produção
%prod.quarkus.datasource.jdbc.url=jdbc:postgresql://db.company.com/shop
```

Com a primeira, os seus testes passam a usar o banco de **produção**.

### Escolhendo a versão

Use a mesma da produção:

```properties
quarkus.datasource.devservices.image-name=postgres:18
```

### Extensões e dados iniciais

Se o banco precisa de algo antes das tabelas, como uma extensão:

```properties
quarkus.datasource.devservices.init-script-path=db/init.sql
```

Para dados de teste, use o [`import.sql`](schema-management-dev-mode-vs-production-mode).

### Desligando

```properties
# só o banco
quarkus.datasource.devservices.enabled=false
# tudo
quarkus.devservices.enabled=false
```

## Trade-offs

- **A primeira vez é lenta**: é preciso baixar a imagem. No CI, guarde as imagens em cache.
- **Os dados somem**: quando você para, o contêiner é removido. Isso é bom para testes. Para guardar, use um banco seu em desenvolvimento.
- **Precisa do Docker no CI também**: confira se o seu ambiente permite.
- **Parecido, mas não igual à produção**: ele começa vazio e pequeno. Um índice que falta não aparece com 10 linhas.

## Documentation Links

- [Guia Dev Services: Quarkus](https://quarkus.io/guides/dev-services) (doc)
