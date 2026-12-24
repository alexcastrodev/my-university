---
version: 1.1
updatedAt: 2026-12-24
title: "Panache: Padrões Active Record e Repository"
summary: "Salvar, buscar e contar em uma linha, sem escrever um repositório. Os dois estilos do Panache no Quarkus, e onde ter cuidado: um nome errado só aparece ao rodar."
---
## Objective

O Panache tira o código repetido do Hibernate. A própria entidade já sabe salvar e buscar:

```java
@Entity
public class Book extends PanacheEntity {      // já tem o id
    public String title;
    public int pages;

    public static List<Book> big() {
        return list("pages > ?1", Sort.by("title"), 500);
    }
}
```

```java
book.persist();
Book.count();
Book.list("title", "Clean Code");
Book.findById(7L);
```

Se você prefere a entidade separada do banco, há um segundo estilo, com um repositório. Eles fazem o mesmo, e esta lição mostra como escolher.

## Use Cases

- Serviços simples, com poucas regras.
- Tirar código repetido de repositório.
- Listas com páginas.

## Deep Dive

Rodei tudo com Quarkus 4.0 e 60 livros no PostgreSQL.

### Os dois estilos

```java
@ApplicationScoped
public class BookRepository implements PanacheRepository<Book> {
    public List<Book> big() {
        return list("pages > ?1", Sort.by("title"), 500);
    }
}
```

| | Na entidade | Repositório |
|---|---|---|
| Uso | `Book.big()` | `books.big()` |
| Código | Menos | Uma classe a mais |
| Trocar em um teste unitário | Mais difícil: são métodos estáticos | Fácil: é um objeto comum |
| Bom para | Serviços pequenos | Muitas regras, muitos testes |

### Consultas curtas

Você escreve só a parte depois do `where`:

| Você escreve | Significa |
|---|---|
| `list("title", "t5")` | `where title = 't5'` |
| `list("pages > ?1", 100)` | `where pages > 100` |
| `list("order by pages desc")` | Todos, ordenados |
| `update("pages = 1 where title = ?1", "t2")` | Muda direto no banco |

**Passe sempre os valores como parâmetros.** Juntar na consulta um texto digitado pelo usuário abre a porta para SQL injection.

### Páginas

```java
PanacheQuery<Book> query = Book.find("pages > ?1", Sort.by("pages"), 100);
List<Book> second = query.page(Page.of(1, 25)).list();    // a primeira é a página 0
long total = query.count();
```

Ordene sempre. Sem ordem, o banco pode repetir um item em duas páginas.

### Trazendo só o que precisa

```java
public record BookTitle(String title) { }

List<BookTitle> titles = Book.find("pages > ?1", 500).project(BookTitle.class).list();
```

A consulta busca só a coluna `title`.

### Cuidados

- **Um nome errado compila**: `list("titel", ...)` só falhou ao rodar. Se você quer que o compilador confira, veja o [Jakarta Data](jakarta-data-repositories).
- **Mudar já salva**: dentro de uma transação, `book.pages = 999` vai para o banco, sem chamar nada.
- **Nenhum ou vários**: `firstResult()` dá `null` se não há nenhum. `singleResult()` lança um erro se há mais de um.

## Trade-offs

- **A entidade ganha dois trabalhos**: dados e acesso ao banco. Em um sistema grande, o repositório mantém as coisas separadas.
- **Continua sendo Hibernate**: o carregamento lazy e as [consultas demais](interceptors-and-statementinspector) continuam existindo.
- **Outro tipo de id**: estenda `PanacheEntityBase` e declare o seu próprio `@Id`. Decida isso no começo.

## Documentation Links

- [Guia Hibernate ORM com Panache](https://quarkus.io/guides/hibernate-orm-panache) (guia dedicado com exemplos completos de active-record e repository, abreviação de query, paginação e ordenação)
- [Guia Hibernate ORM](https://quarkus.io/guides/hibernate-orm) (referencia o Panache como a alternativa simplificada ao uso direto de Hibernate ORM/JPA)
