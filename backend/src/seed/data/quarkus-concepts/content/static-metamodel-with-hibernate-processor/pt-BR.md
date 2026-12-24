---
version: 1.1
updatedAt: 2026-12-24
title: "Metamodelo Estático com o Processador de Anotação do Hibernate"
summary: "Um erro de digitação no nome de um campo só aparece quando alguém abre a tela. Com a classe Book_, o mesmo erro nem compila. Como ligar isso no Quarkus."
---
## Objective

Uma tela de busca tem filtros opcionais, e a consulta é montada aos pedaços. Nesse tipo de código, o nome do campo costuma ser um texto:

```java
book.get("titel")      // deveria ser "title"
```

Compila. O erro só aparece quando alguém usa aquele filtro. O Hibernate pode gerar uma classe, `Book_`, com os nomes dos campos:

```java
book.get(Book_.titel)  // não compila
```

| Erro | Com texto | Com `Book_` |
|---|---|---|
| Nome errado | `Could not resolve attribute 'titel'`, ao rodar | **Não compila** |
| Comparar um número com um texto | O compilador não verifica | **Não compila** |

Esta lição mostra como ligar, e quando vale a pena.

## Use Cases

- Telas de busca com filtros que podem vir ou não.
- Renomear um campo e o compilador mostrar o que quebrou.
- Projetos que já usam a Criteria API.

## Deep Dive

Rodei tudo com Quarkus 4.0.

### Ligando

O Hibernate já vem com o Quarkus, mas o gerador precisa ser declarado. No Maven:

```xml
<plugin>
    <artifactId>maven-compiler-plugin</artifactId>
    <configuration>
        <annotationProcessorPathsUseDepMgmt>true</annotationProcessorPathsUseDepMgmt>
        <annotationProcessorPaths>
            <path>
                <groupId>org.hibernate.orm</groupId>
                <artifactId>hibernate-processor</artifactId>
            </path>
        </annotationProcessorPaths>
    </configuration>
</plugin>
```

A linha `UseDepMgmt` usa a mesma versão do Hibernate que o Quarkus usa. No Gradle:

```gradle
annotationProcessor enforcedPlatform("io.quarkus.platform:quarkus-bom:4.0.2")
annotationProcessor 'org.hibernate.orm:hibernate-processor'
```

Testei a versão do Maven. Ao compilar, aparece uma classe `Book_` para cada entidade `Book`.

### Usando

```java
List<Book> search(String title, Integer minPages) {
    var cb = em.getCriteriaBuilder();
    var query = cb.createQuery(Book.class);
    var book = query.from(Book.class);

    var filters = new ArrayList<Predicate>();
    if (title != null)    filters.add(cb.equal(book.get(Book_.title), title));
    if (minPages != null) filters.add(cb.greaterThan(book.get(Book_.pages), minPages));

    query.where(filters.toArray(new Predicate[0]));
    return em.createQuery(query).getResultList();
}
```

Repare: o `from` recebe `Book.class`, a entidade. O `Book_` só entra no `get`. Se você escrever `from(Book_.class)`, não compila.

### O que mais este gerador faz

A mesma dependência também cria os [repositórios do Jakarta Data](jakarta-data-repositories), e lá ela confere até o texto das consultas. Se as suas consultas são fixas, prefira esse caminho: é bem mais curto que a Criteria API.

### Qual usar

| Consulta | Use |
|---|---|
| Fixa | JPQL, Panache ou Jakarta Data |
| Com filtros que mudam | Criteria API com `Book_` |

## Trade-offs

- **A Criteria API é longa**: o que ocupa dez linhas aqui ocupa uma em JPQL. Use só quando a consulta muda de verdade.
- **Não edite nem faça commit de `Book_`**: ela é criada de novo a cada compilação, dentro de `target`.
- **A IDE pode reclamar no começo**: compile uma vez, para as classes existirem.

## Documentation Links

- [Guia Hibernate ORM: Metamodelo estático](https://quarkus.io/guides/hibernate-orm) (guia fonte cobrindo a configuração do `hibernate-processor` e o uso do `CriteriaBuilder` com classes de metamodelo geradas)
