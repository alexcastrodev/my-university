---
version: 1.1
updatedAt: 2026-12-24
title: "Repositórios Jakarta Data"
summary: "Uma interface sem nenhum código, e o compilador recusa uma consulta com um campo errado. O Jakarta Data no Quarkus, e duas surpresas: mudanças que não são salvas, e um @Delete que apaga a tabela inteira."
---
## Objective

Você escreve só a interface, e o código é gerado ao compilar:

```java
@Repository                                   // jakarta.data.repository
public interface Library extends CrudRepository<Book, Long> {

    @Find
    Optional<Book> byTitle(String title);

    @Query("where pages > :min order by pages")
    List<Book> biggerThan(int min);

    @Query("delete from Book where pages < :min")
    long removeSmall(int min);
}
```

O melhor é o que acontece quando você erra:

| Erro | Quando aparece |
|---|---|
| `byTitle(String titel)` | Ao **compilar**: `no matching field named 'titel'` |
| `where pagess > :min` | Ao **compilar**: `Could not interpret path expression 'pagess'` |
| O mesmo no Panache | Só ao rodar |

Mas ele funciona de um jeito diferente do JPA que você conhece, e há duas surpresas para aprender antes de usar.

## Use Cases

- Repositórios com consultas fixas, conferidas pelo compilador.
- Quem vem do Spring Data e quer algo parecido.
- Evitar gravações automáticas que ninguém pediu.

## Deep Dive

Rodei tudo com Quarkus 4.0. Você precisa da dependência `jakarta.data-api`, e do `hibernate-processor` [declarado no build](static-metamodel-with-hibernate-processor).

Não esqueça o `@Repository`. Sem ele, a aplicação nem foi montada: `Unsatisfied dependency for type Library`.

### Surpresa 1: mudar o objeto não salva

No JPA normal, mudar um campo dentro de uma transação basta. Aqui não:

```java
@Transactional
void change() {
    Book book = library.byTitle("t5").orElseThrow();
    book.pages = 777;
    library.update(book);      // sem esta linha, nada é salvo
}
```

| | Páginas depois |
|---|---|
| Sem `update` | 50, o valor antigo |
| Com `update` | 777 |

Esses repositórios usam uma sessão **sem memória** (stateless). É mais simples de entender: só vai para o banco o que você pede.

### Surpresa 2: `@Delete` sem parâmetro

O que este método faz?

```java
@Delete
void removeExpired();
```

O nome diz "expirados", mas ninguém lê o nome. Sem parâmetro, não há filtro: ele **apagou todos os 61 livros** da minha tabela. Dê um parâmetro, ou escreva a consulta:

```java
@Delete
long byPages(int pages);       // só os que têm este número de páginas
```

### Quando não encontra

Se o método devolve `Book` e não há nenhum, ele lança `NoResultException`. Use `Optional<Book>` quando for normal não encontrar.

### Outra unidade de persistência

```java
@Repository(dataStore = "users")
public interface Clients extends CrudRepository<Client, Long> { }
```

Não rodei este. O nome é o da [unidade de persistência](multiple-persistence-units-in-quarkus).

## Trade-offs

- **Não é igual ao Spring Data**: aqui o nome do método não cria a consulta. O que vale são os parâmetros e as anotações.
- **Sem sessão, não há carregamento lazy como no JPA**: busque os dados relacionados na própria consulta, com `join fetch`.
- **Filtros que mudam não cabem**: para uma tela de busca, use a Criteria API.
- **Escolha um estilo por projeto**: misturar com o Panache faz algumas mudanças se salvarem sozinhas, e outras não.

## Documentation Links

- [Guia Hibernate ORM: repositórios Jakarta Data](https://quarkus.io/guides/hibernate-orm) (guia fonte cobrindo `CrudRepository`, `@Query`/`@Find`/`@Delete`, `@Repository(dataStore=...)`, e segurança no nível de método em repositórios)
