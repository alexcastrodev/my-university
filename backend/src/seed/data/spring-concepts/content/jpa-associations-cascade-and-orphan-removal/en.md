---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Map relationships between entities without paying for SQL you did not ask for. The same order with ten items can cost 14 or 24 commands, depending on **one annotation**.

## Use Cases

- An order and its items, a post and its tags, a person and a passport.
- Understanding why saving a list deletes and inserts everything again.
- Reviewing a mapping before it goes to production.

## Deep Dive

### The table has only one owner

In the database, the relationship is **one column**: `item.order_id`. In Java there may be two sides, `order.items` and `item.order`. JPA needs to know which one writes the column: it is the **owning side**, almost always the `@ManyToOne`. The other says `mappedBy`, which means "look there".

```java
@Entity
class Order {
    @Id @GeneratedValue Long id;

    @OneToMany(mappedBy = "order", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<Item> items = new ArrayList<>();

    void add(Item item)    { items.add(item);    item.order = this; }
    void remove(Item item) { items.remove(item); item.order = null; }
}

@Entity
class Item {
    @Id @GeneratedValue Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    Order order;
}
```

The methods `add` and `remove` keep both sides equal. Adding only to the list failed with `not-null property references a null or transient value`. If the column accepted null, it would be worse: it would save without the relationship and without an error.

### Three ways of mapping, three bills

An order with 10 items, SQL commands counted by Hibernate:

| Mapping | Save | Remove 1 item |
|---|---|---|
| `@OneToMany` alone | 24 | **13** |
| `@OneToMany` + `@JoinColumn` | 24 | 4 |
| bidirectional with `mappedBy` | **14** | 3 |

- **Alone**, without anything else, creates a third table. To remove one item, it deletes all the rows of that order and inserts the 9 that remain.
- With **`@JoinColumn`**, it inserts each item without the order and then does an `UPDATE` to fill the column.
- With **`mappedBy`**, the item is already born with the order.

And there is a fourth, often the best: **do not have the list**. Only the `@ManyToOne`, and a query when you need the items. Adding an item cost 1 command, without loading the others.

### Cascade and orphanRemoval

- **`cascade`** repeats on the children what you do to the parent: save, delete.
- **`orphanRemoval`** deletes the child that left the list.

Use both only when the child does not exist without the parent. Never in a `@ManyToOne` with `CascadeType.REMOVE`: deleting an item would delete the order. Nor in a `@ManyToMany`: deleting a post would delete the tags that others use.

Deleting an order with 10 items cost 13 commands, one per item. For thousands, use a `DELETE` in JPQL or `ON DELETE CASCADE` in the database.

### ManyToMany: Set, not List

Removing 1 of the 20 tags of a post:

| Type | SQL |
|---|---|
| `List<Tag>` | **22**: deletes all and inserts 19 |
| `Set<Tag>` | 3 |

With a `List` that accepts repetition, Hibernate does not know which row to delete. If the relationship has a date or an author, it stops being a `@ManyToMany`: create the entity `PostTag`.

### OneToOne: LAZY that is not

```java
@OneToOne(mappedBy = "person", fetch = FetchType.LAZY)
Passport passport;
```

Listing 50 people made **51 queries**, even with `LAZY`. On the side without the column, Hibernate needs to know whether the field is null or not, and to know it, it queries. Listing the 50 passports, which have the column, made 1.

Solution: keep only the owning side, with `@MapsId`, and look for the passport by the same id of the person.

### Common rules

- `@ManyToOne` and `@OneToOne` are `EAGER` by default. Always write `LAZY`, and bring what you need in the query (see `jpa-fetching-n-plus-one-entity-graphs-and-open-in-view`).
- Do not put the relationships in `toString` nor in `hashCode`: it triggers queries or goes into an infinite loop. Beware of the Lombok `@Data`.
- Do not return entities in the JSON.

### Discover it in your project

```properties
spring.jpa.properties.hibernate.generate_statistics=true
```

And in a test, `statistics.getPrepareStatementCount()` allows failing the build when a change increases the number of commands.

## Trade-offs

- **The bidirectional one requires discipline.** Two sides to keep equal. Without the helper methods, it is a source of bugs.
- **A list in the entity invites loading everything.** A customer with 50,000 orders should not have `getOrders()`.
- **`cascade = ALL` hides what is deleted.** In important data, prefer to delete explicitly, or to mark as inactive.
- **If the relationships get in the way more than they help**, Spring Data JDBC or plain SQL are legitimate choices.

## Documentation Links

- [Hibernate ORM User Guide](https://docs.hibernate.org/stable/orm/userguide/html_single/) - doc
- [Jakarta Persistence 3.2](https://jakarta.ee/specifications/persistence/3.2/) - doc
