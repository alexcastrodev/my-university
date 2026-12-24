---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Someone types `cas`, and you want to suggest the words that begin with this. The structure that all the books show for this is the **trie**: a tree in which each step is a letter.

I made one with 1 million random words, in Java 25, and compared it with a `TreeSet`, which already comes with Java:

| | Trie | `TreeSet` |
|---|---|---|
| Memory | **548 MB** | 39 MB, plus 56 MB for the texts |
| 1,000 searches, 10 suggestions each | 2.45 ms | **2.01 ms** |
| Code to write | about 40 lines | 5 lines |

In this case, the trie lost in everything. This lesson shows how it works, why it is still useful, and what to use for suggestions.

## Use Cases

- Suggesting words while someone types.
- Finding the route of an IP address: the longest prefix wins.
- Finding which words of a dictionary appear in a text.

## Deep Dive

### Each step is a letter

The words `casa`, `caso` and `cor`:

```mermaid
graph TD
  R(("start")) -->|c| C(( ))
  C -->|a| A(( ))
  A -->|s| S(( ))
  S -->|a| W1["casa"]
  S -->|o| W2["caso"]
  C -->|o| O(( ))
  O -->|r| W3["cor"]
```

The beginning `cas` is stored only once. To find a word, follow its letters. The number of steps is the **size of the word**, with 10 words or with 10 million.

Each node also says if a word ends there. Without this, you would not know if `cas` is a word or only the beginning of another.

### The code

```java
class Trie {
    private static class Node {
        final TreeMap<Character, Node> next = new TreeMap<>();
        boolean word;
    }
    private final Node root = new Node();

    void add(String text) {
        Node now = root;
        for (char c : text.toCharArray()) now = now.next.computeIfAbsent(c, k -> new Node());
        now.word = true;
    }

    List<String> startingWith(String prefix, int limit) {
        Node now = root;
        for (char c : prefix.toCharArray()) {
            now = now.next.get(c);
            if (now == null) return List.of();
        }
        var found = new ArrayList<String>();
        collect(now, new StringBuilder(prefix), limit, found);
        return found;
    }

    private void collect(Node now, StringBuilder text, int limit, List<String> found) {
        if (found.size() == limit) return;
        if (now.word) found.add(text.toString());
        now.next.forEach((letter, node) -> {
            text.append(letter);
            collect(node, text, limit, found);
            text.setLength(text.length() - 1);
        });
    }
}
```

### Where 548 MB come from

Each node is an object, with its own map inside. And most nodes serve only one word: after the first few letters, the paths no longer meet.

Real versions save memory by joining a path without forks into a single node. It is the **compressed** trie, or radix tree. PostgreSQL has one in the SP-GiST index, and the Linux kernel uses one for IP routes.

### The simple way

In a sorted list, all the words with the same beginning are **together**. Find the first one, and continue while the beginning is the same:

```java
static List<String> startingWith(TreeSet<String> words, String prefix, int limit) {
    return words.tailSet(prefix).stream()
            .takeWhile(w -> w.startsWith(prefix))
            .limit(limit)
            .toList();
}
```

It is the same idea as [binary search](binary-search), and works in any sorted structure. It is also how a database uses a common index for `LIKE 'cas%'`.

If the words do not change, a sorted `String[]` takes even less memory.

### When the trie wins

- **The longest prefix**: for the address 10.1.2.3, find the most specific route. The trie finds it in one descent.
- **Many words at the same time**: walk through a text once, and find all the words of a dictionary. It is the Aho-Corasick algorithm, made on a trie.
- **Typing one letter at a time**: store the current node, and each new letter is only one step.

## Trade-offs

- **For suggestions, start with a sorted structure**: `TreeSet`, a sorted array, or the index of the database.
- **The best suggestions are not the first in the alphabet**: people want the most used ones. This needs a weight for each word.
- **Accents and capital letters**: store a normalized version, and show the original.
- **Typing errors**: a trie looks for the exact beginning. For errors, see [edit distance](edit-distance-levenshtein), or use a search engine.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 5.2 "Tries", pp. 730-753 — book
- [Princeton Algorithms, 4th Ed. — Tries (companion site)](https://algs4.cs.princeton.edu/52trie/) — doc
