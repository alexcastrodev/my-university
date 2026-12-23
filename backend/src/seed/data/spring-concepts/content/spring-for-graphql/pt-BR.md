---
version: 1.0
updatedAt: 2026-12-23
title: "Spring for GraphQL"
summary: "O cliente escolhe os campos, e o servidor paga a conta. Com medições no Spring Boot 4.2.1: @BatchMapping troca 50 chamadas por 1, uma consulta aninhada em cinco voltas devolve 3,4 MB a partir de 50 livros, um bean limita a profundidade, e os erros chegam com status 200."
---
## Objective

Em REST, o servidor decide o que cada endpoint devolve. Em GraphQL, há um endpoint e um schema, e **o cliente escolhe os campos**. Uma tela que precisa do livro, do autor e da última avaliação faz uma requisição, e recebe só isso.

A liberdade tem um preço para o servidor: o número de chamadas e o tamanho da resposta passam a ser decididos por quem escreve a consulta. Hartig e Pérez mostraram, em 2018, que uma consulta pode ser avaliada com eficiência, mas que o tamanho da resposta pode ser proibitivo, e que dá para calculá-lo antes de rodar.

Este concept usa o Spring for GraphQL e mede os dois problemas que aparecem primeiro: o N+1 e a consulta aninhada. As saídas vêm do Spring Boot 4.2.1.

## Use Cases

- **Vários clientes com necessidades diferentes**: web, celular e parceiros sobre os mesmos dados.
- **Telas que juntam dados de muitas fontes** em uma requisição.
- **Uma API que evolui sem versões**, acrescentando campos e marcando os antigos como `@deprecated`.

## Deep Dive

### Schema primeiro

```graphql
# src/main/resources/graphql/schema.graphqls
type Query {
  books: [Book!]!
}
type Book {
  id: ID!
  title: String!
  author: Author!
}
type Author {
  id: ID!
  name: String!
  books: [Book!]!
}
```

```java
@Controller
class BookController {

    @QueryMapping
    List<Book> books() {
        return repository.findAll();
    }

    @SchemaMapping
    Author author(Book book) {
        return authors.findById(book.authorId());
    }
}
```

`@QueryMapping` responde a um campo de `Query`. `@SchemaMapping` responde a um campo de outro tipo, e só roda se o cliente pedir.

Quando a aplicação inicia, o Spring compara o schema com o código. Um campo sem ninguém para respondê-lo aparece no log:

```
GraphQL schema inspection:
    Unmapped fields: {Book=[missing], Query=[secret]}
```

É uma linha de log no nível INFO, e a aplicação sobe assim mesmo. Coloque um teste que falhe quando essa lista não estiver vazia.

### N+1, o erro natural

`{ books { title author { name } } }`, com 50 livros e 10 autores:

| Método para `author` | Chamadas |
|---|---|
| `@SchemaMapping`, um livro por vez | **50** |
| `@BatchMapping`, todos os livros juntos | **1** |

```java
@BatchMapping
Map<Book, Author> author(List<Book> books) {
    var ids = books.stream().map(Book::authorId).collect(toSet());
    var byId = authors.findAllById(ids).stream().collect(toMap(Author::id, identity()));
    return books.stream().collect(toMap(identity(), b -> byId.get(b.authorId())));
}
```

A resposta é a mesma. Use `@BatchMapping` em todo campo que vai a um banco ou a outro serviço.

### A consulta que cresce sozinha

O schema tem um ciclo: livro, autor, livros do autor. Nada impede o cliente de dar várias voltas nele:

```graphql
{ books { author { books { author { books { title } } } } } }
```

| Voltas | Resposta | Chamadas a `Author.books` |
|---|---|---|
| 1 | 5 KB | 50 |
| 2 | 27 KB | 300 |
| 3 | 134 KB | 1.550 |
| 4 | 673 KB | 7.800 |
| 5 | **3,4 MB** | **39.050** |

Cada volta multiplica por cinco, com 50 livros no banco, e o texto da consulta tem menos de 100 caracteres. Um bean limita:

```java
@Bean
MaxQueryDepthInstrumentation maxDepth() {
    return new MaxQueryDepthInstrumentation(6);
}
```

```json
{"errors":[{"message":"maximum query depth exceeded 7 > 6", ...}]}
```

A consulta é recusada antes de rodar. Combine com os limites que a profundidade não cobre: `MaxQueryComplexityInstrumentation`, paginação em toda lista e um timeout. Se a API só atende às suas aplicações, aceite apenas consultas registradas antes.

### Os erros vêm com status 200

Uma exceção no código dá:

```
HTTP 200
{"errors":[{"message":"INTERNAL_ERROR for f7e1d90f-...", "path":["boom"],
  "extensions":{"classification":"INTERNAL_ERROR"}}], "data":{"boom":null}}
```

- A mensagem da exceção **não vaza**. O identificador leva ao log. Para os erros que o cliente precisa entender, use `@GraphQlExceptionHandler`.
- O status é `200`, porque parte da resposta pode estar boa. **Um monitoramento que só olha 5xx não vê nada.** Meça os erros pelas métricas do GraphQL.

### Segurança

- Há uma URL só, então uma regra por caminho não protege um campo. Coloque `@PreAuthorize` nos métodos que respondem a eles, ou no serviço.
- O autor de um livro é alcançado por muitos caminhos. Autorizar só em `Query.author` deixa os outros abertos.
- A introspecção vem **ligada** por padrão. Em uma API privada, desligue com `spring.graphql.schema.introspection.enabled=false`. Isso esconde o schema, e não o protege: os limites acima continuam necessários.

## Trade-offs

- **O cache HTTP deixa de funcionar por padrão.** Tudo é `POST` para a mesma URL. O cache passa para o cliente ou para os objetos no servidor.
- **REST continua mais simples** para uma API pública, arquivos, ou um CRUD com um cliente. Não adote GraphQL por causa de um endpoint que devolve campos demais.
- **O schema é um contrato.** Remover um campo quebra clientes que você não conhece. Marque como `@deprecated` e meça o uso antes de remover.
- **O desempenho fica nas mãos de quem pergunta.** Uma consulta nova da equipe do aplicativo pode ser a mais lenta do sistema, sem nenhum deploy no servidor. Registre o nome das operações.

## Documentation Links

- [Semantics and Complexity of GraphQL (Hartig e Pérez, WWW 2018)](https://doi.org/10.1145/3178876.3186014) - paper
- [An Empirical Study of GraphQL Schemas (Wittern, Cha, Davis, Baudart e Mandel, ICSOC 2019)](https://doi.org/10.1007/978-3-030-33702-5_1) - paper
- [Spring for GraphQL Reference: Annotated Controllers](https://docs.spring.io/spring-graphql/reference/controllers.html) - doc
- [Spring Boot Reference: Spring for GraphQL](https://docs.spring.io/spring-boot/reference/web/spring-graphql.html) - doc
- [GraphQL: Security](https://graphql.org/learn/security/) - doc
