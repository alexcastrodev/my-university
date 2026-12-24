---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You search for one row among 10 million. I measured it in PostgreSQL 18:

| How | Pages of 8 KB read | Time |
|---|---|---|
| Without an index | 54,055 | 228 ms |
| With an index | **4** | less than 0.1 ms |

Of these 4, 3 are of the index and 1 is of the table. And the index has 27,422 pages. How does it find the right one by looking at only 3?

The answer is the **B-tree**, the structure behind almost every database index. It was made for a simple fact: reading from disk is slow, and comes in blocks. So each block needs to be used to the maximum.

## Use Cases

- Database indexes: PostgreSQL, MySQL, Oracle, SQL Server.
- File systems: NTFS, APFS, Btrfs.
- Finding by value, by range (`BETWEEN`), and already in order (`ORDER BY`).

## Deep Dive

### Few levels

A [binary tree](binary-search-trees) has 1 key per node, and 2 paths. With 1 million keys, you go down about 20 levels. If each one is a disk read, that is 20 reads.

Put many keys in each node, and the tree becomes low. With 1 million random keys, in Java 25:

| Keys per node, at most | Levels | Nodes |
|---|---|---|
| 2 | 16 | 745,469 |
| 10 | 7 | 146,114 |
| 100 | 4 | 14,491 |
| 300 | **3** | 4,669 |

In the PostgreSQL index, each leaf page had about 367 keys. With 3 levels, this gives tens of millions of rows. One more level gives billions.

And the top pages are almost always in memory, because everyone passes through them.

### How it searches

Inside a node, the keys are in order. A [binary search](binary-search) says between which two keys yours is, and this gives **the only** child where it can be. One node per level, and that is all.

### How it grows

The tree does not grow at the bottom. When a node fills up, it divides in two, and the key in the middle **goes up** to the parent. If the parent fills up, it also divides. If this reaches the top, a new top appears.

That is why all the leaves are always at the **same depth**, without any rotation. With at most 3 keys per node:

```viz
type: btree
node a keys=10 | Insert 10. One node, one key.
node a keys=10,20 | Insert 20. It fits.
node a keys=10,20,30 | Insert 30. Now it is full: 3 keys.
remove a | Insert 40. There would be 4 keys. It divides.
node r keys=30 | The key 30 goes up, and becomes a new top.
node a keys=10,20 parent=r index=0 | The smaller ones stay on the left.
node b keys=40 parent=r index=1 | The larger ones, on the right.
node b keys=40,50 parent=r index=1 | Insert 50. It is larger than 30: right.
node b keys=40,50,60 parent=r index=1 | Insert 60. Right again. Full.
remove b | Insert 70. The node on the right divides.
node r keys=30,60 | The key 60 goes up. The top still has room, so the height does not change.
node b keys=40,50 parent=r index=1 | Between 30 and 60.
node c keys=70 parent=r index=2 | Larger than 60.
node b keys=35,40,50 parent=r index=1 | Insert 35. Between 30 and 60: the middle node.
```

### The code

```java
class BTree {
    private record Split(int key, Node right) {}
    private static class Node {
        final List<Integer> keys = new ArrayList<>();
        final List<Node> children = new ArrayList<>();      // empty in a leaf
    }
    private final int max;                                  // the most keys in a node
    private Node root = new Node();

    BTree(int max) { this.max = max; }

    boolean contains(int key) {
        for (Node now = root; ; ) {
            int i = Collections.binarySearch(now.keys, key);
            if (i >= 0) return true;
            if (now.children.isEmpty()) return false;
            now = now.children.get(-i - 1);                 // the only child where it can be
        }
    }

    void add(int key) {
        Split split = add(root, key);
        if (split == null) return;
        Node top = new Node();                              // the tree grows at the top
        top.keys.add(split.key());
        top.children.addAll(List.of(root, split.right()));
        root = top;
    }

    private Split add(Node now, int key) {
        int i = Collections.binarySearch(now.keys, key);
        if (i >= 0) return null;
        i = -i - 1;
        if (now.children.isEmpty()) now.keys.add(i, key);
        else {
            Split below = add(now.children.get(i), key);
            if (below != null) { now.keys.add(i, below.key()); now.children.add(i + 1, below.right()); }
        }
        if (now.keys.size() <= max) return null;

        int middle = now.keys.size() / 2;                   // full: the middle key goes up
        Node right = new Node();
        int up = now.keys.get(middle);
        right.keys.addAll(now.keys.subList(middle + 1, now.keys.size()));
        now.keys.subList(middle, now.keys.size()).clear();
        if (!now.children.isEmpty()) {
            right.children.addAll(now.children.subList(middle + 1, now.children.size()));
            now.children.subList(middle + 1, now.children.size()).clear();
        }
        return new Split(up, right);
    }
}
```

### Order of insertion matters

I inserted 2 million rows with a UUID as the key, in PostgreSQL 18:

| Key | Time | Size of the index |
|---|---|---|
| `uuidv4()`, random | 4.5 s | 78 MB |
| `uuidv7()`, in order of time | **2.3 s** | **60 MB** |

A random key falls in any page. Full pages divide in half, and there are holes left over. A key in order always goes to the last page, and PostgreSQL fills it almost to the end.

### B-tree and B+tree

Databases use a variation, the **B+tree**: all the keys are in the leaves, and the leaves are linked in a line. To read a range, find the beginning and follow the line, without going up again.

## Trade-offs

- **Each index makes writing slower**: each `INSERT` updates all the indexes of the table.
- **The order of the columns**: an index on `(city, name)` helps to search by city, and almost does not help to search only by name.
- **Many writes**: LSM trees, as in Cassandra and RocksDB, write more quickly, and pay for this in reading.
- **In memory, in Java**: use `TreeMap`. The B-tree was thought of for blocks, although it also takes good advantage of the processor cache.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Chapter 18 "B-Trees", Sections 18.1-18.3, pp. 501-516 — book
- [PostgreSQL Documentation — Index Types (B-Tree)](https://www.postgresql.org/docs/current/indexes-types.html) — doc
- [MySQL 8.4 Reference Manual — Comparison of B-Tree and Hash Indexes](https://dev.mysql.com/doc/refman/8.4/en/index-btree-hash.html) — doc
