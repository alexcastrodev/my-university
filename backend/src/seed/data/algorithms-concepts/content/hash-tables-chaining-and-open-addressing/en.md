---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I put 32,768 texts in a simple hash table:

| Keys | My table | `HashMap` |
|---|---|---|
| Normal | 0.2 ms | 0.5 ms |
| All with the **same hash** | **1,042 ms** | 4.0 ms |

A **hash table** calculates the position from the key itself, so it does not search: it goes straight there. It is the fastest structure to answer "what is the value of this key?". And it depends completely on the keys spreading out.

## Use Cases

- `HashMap`, `HashSet`, objects in JavaScript, dictionaries in Python.
- Counting, removing repeated ones, grouping.
- Joining two lists without two nested loops.
- Databases: *hash join*, and hash indexes.

## Deep Dive

### From the Key to the Position

`"ana".hashCode()` gives a number, and the rest of the division by the size of the table gives a position. The `& 0x7fffffff` removes the sign, because the rest of a negative number would be negative.

There are infinite texts and few positions, so two keys **will** want the same one. This is a **collision**, and it is normal: with 23 people, there is already a 50% chance of two having a birthday on the same day.

### First Solution: a List in Each Position

```java
class SmallMap<K, V> {
    private static class Entry<K, V> {
        final K key;
        V value;
        final Entry<K, V> next;

        Entry(K key, V value, Entry<K, V> next) {
            this.key = key;
            this.value = value;
            this.next = next;
        }
    }

    @SuppressWarnings("unchecked")
    private final Entry<K, V>[] slots = new Entry[1024];

    private int slot(K key) {
        return (key.hashCode() & 0x7fffffff) % slots.length;
    }

    V get(K key) {
        for (var e = slots[slot(key)]; e != null; e = e.next)
            if (e.key.equals(key)) return e.value;
        return null;
    }

    void put(K key, V value) {
        int i = slot(key);
        for (var e = slots[i]; e != null; e = e.next)
            if (e.key.equals(key)) { e.value = value; return; }
        slots[i] = new Entry<>(key, value, slots[i]);
    }
}
```

```mermaid
flowchart LR
    A["slot 0"] --> B["ana: 7"]
    C["slot 1"] --> D["bia: 3"] --> E["leo: 9"]
    F["slot 2: empty"]
```

Compare **`equals`**, and not only the hash: two different keys can have the same hash. This one has a fixed size, to be short. A real one grows.

### Second Solution: the Next Free Position

Without lists: if the place is occupied, try the next one. It uses less memory, and neighbors are quick to read. I measured how many positions it looks at, with 1 million:

| How full | Finds an existing one | Discovers that it does not exist |
|---|---|---|
| 50% | 1.5 | 2.5 |
| 75% | 2.5 | 8.5 |
| 87.5% | 4.5 | 32.7 |
| 95% | 10.5 | **189.5** |

The occupied ones form blocks, and the blocks join. Up to 75%, all well. Beyond that, it falls off a cliff. That is why these tables grow early.

And removing is delicate: if you simply empty the position, whoever passed through it is lost. Either leave a mark of "removed", or put the next ones back.

### Growing

Java's `HashMap` doubles at 75% and redistributes everything. It is expensive and rare: see [amortized analysis](amortized-analysis). If you know that there will be 1 million, use `HashMap.newHashMap(1_000_000)`.

### The Attack

`"Aa"` and `"BB"` have the same `hashCode()` in Java. Combining the two, it is easy to create thousands of texts with the same hash. Whoever sends them as fields of a form makes the server work for seconds with one request.

`HashMap` defends itself: with more than 8 in the same position, it changes the list for a tree. That is why it took 4 ms. Other languages mix a secret number, drawn at the start, into the hash. In any case, limit the number of fields in a request.

### Two Rules for Your Keys

1. **`equals` and `hashCode` together.** Equal ones need the same hash. A `record` does it for you.
2. **Do not change a key that is already inside.** I put an object in a `HashSet`, changed a field used in the hash and asked: `contains` returned `false`, with the object there inside, and `size()` equal to 1.

## Trade-offs

- **Without order**: "the next one after this" or "from A to C" needs a `TreeMap`.
- **Lists**: tolerate being full, and use more memory. **Next position**: compact and fast, and needs free space.
- **Constant on average**, and not always. The worst case exists, and can be provoked.

## Documentation Links

- [Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 3.4 "Hash Tables," pp. 458-483](https://algs4.cs.princeton.edu/34hash/) — doc
- [Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 11 "Hash Tables," Sections 11.1-11.4, pp. 272-299](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
- [Object.hashCode() — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Object.html#hashCode()) — doc
- [Hash table — Wikipedia](https://en.wikipedia.org/wiki/Hash_table) — doc
