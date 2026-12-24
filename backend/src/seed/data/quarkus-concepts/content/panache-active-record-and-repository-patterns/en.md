---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Panache takes away the repeated code of Hibernate. The entity itself already knows how to save and search:

```java
@Entity
public class Book extends PanacheEntity {      // it already has the id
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

If you prefer the entity separate from the database, there is a second style, with a repository. They do the same, and this lesson shows how to choose.

## Use Cases

- Simple services, with few rules.
- Taking away repeated repository code.
- Paged lists.

## Deep Dive

I ran everything with Quarkus 4.0 and 60 books in PostgreSQL.

### The two styles

```java
@ApplicationScoped
public class BookRepository implements PanacheRepository<Book> {
    public List<Book> big() {
        return list("pages > ?1", Sort.by("title"), 500);
    }
}
```

| | In the entity | Repository |
|---|---|---|
| Use | `Book.big()` | `books.big()` |
| Code | Less | One more class |
| Swapping it in a unit test | Harder: they are static methods | Easy: it is a common object |
| Good for | Small services | Many rules, many tests |

### Short queries

You write only the part after `where`:

| You write | It means |
|---|---|
| `list("title", "t5")` | `where title = 't5'` |
| `list("pages > ?1", 100)` | `where pages > 100` |
| `list("order by pages desc")` | All, sorted |
| `update("pages = 1 where title = ?1", "t2")` | Changes directly in the database |

**Always pass the values as parameters.** Joining text typed by the user into the query opens the door to SQL injection.

### Pages

```java
PanacheQuery<Book> query = Book.find("pages > ?1", Sort.by("pages"), 100);
List<Book> second = query.page(Page.of(1, 25)).list();    // the first is page 0
long total = query.count();
```

Always sort. Without order, the database can repeat an item on two pages.

### Bringing only what you need

```java
public record BookTitle(String title) { }

List<BookTitle> titles = Book.find("pages > ?1", 500).project(BookTitle.class).list();
```

The query only searches for the column `title`.

### Careful

- **A wrong name compiles**: `list("titel", ...)` only failed when running. If you want the compiler to check, see [Jakarta Data](jakarta-data-repositories).
- **Changing already saves**: inside a transaction, `book.pages = 999` goes to the database, without calling anything.
- **None or many**: `firstResult()` gives `null` if there is none. `singleResult()` throws an error if there is more than one.

## Trade-offs

- **The entity gains two jobs**: data and access to the database. In a large system, the repository keeps things separate.
- **It is still Hibernate**: lazy loading and [too many queries](interceptors-and-statementinspector) continue to exist.
- **Another type of id**: extend `PanacheEntityBase` and declare your own `@Id`. Decide this at the beginning.

## Documentation Links

- [Hibernate ORM with Panache guide](https://quarkus.io/guides/hibernate-orm-panache) — dedicated guide with full active-record and repository examples, query shorthand, pagination, and sorting.
- [Hibernate ORM guide](https://quarkus.io/guides/hibernate-orm) — references Panache as the simplified alternative to direct Hibernate ORM/JPA usage.
