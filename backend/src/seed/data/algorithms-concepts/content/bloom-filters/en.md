---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Is this email already registered? With 1 million emails, in Java 25:

| How | Memory | Wrong answers |
|---|---|---|
| `HashSet<String>` | 107 MB | none |
| Bloom filter | **1.2 MB** | 1% |

It uses almost 90 times less memory because it does **not store the emails**. In return, it sometimes makes a mistake. But only to one side:

- "**No**" is always true.
- "**Yes**" means "probably".

This lesson shows how this is possible, how to choose the size, and the mistakes to avoid.

## Use Cases

- Avoiding a trip to the disk or the network: if the filter says no, there is no need to go. Databases such as Cassandra and RocksDB have one for each file.
- Checking if a password is in a list of leaked ones, before asking the complete list.
- Not showing the same article twice: missing one by mistake is acceptable.

## Deep Dive

### Bits and hashes

There is an array of bits, all 0, and some hash functions. Each function turns a text into a position.

- **Add**: calculate the positions and set those bits to 1.
- **Ask**: calculate the same positions. If **any** of them is 0, it was never added. If all are 1, it probably was.

Example with 3 positions per item:

| Operation | Positions | Result |
|---|---|---|
| Add `ana` | 2, 5, 11 | these bits become 1 |
| Add `bia` | 4, 8, 11 | these bits become 1 |
| Ask `caio` | 5, 9, 11 | 9 is 0: **certainly not** |
| Ask `davi` | 2, 4, 8 | all are 1: "probably". It is a mistake |

Nobody added `davi`. His bits were turned on by others. And a real one never gets a "no": its bits were turned on, and nothing turns them off.

### The code

```java
static class BloomFilter {
    final long[] bits;
    final long size;
    final int hashes;

    BloomFilter(int items, double errorRate) {
        size = (long) Math.ceil(-items * Math.log(errorRate) / (Math.log(2) * Math.log(2)));
        hashes = Math.max(1, (int) Math.round((double) size / items * Math.log(2)));
        bits = new long[(int) ((size + 63) / 64)];
    }

    void add(String key) {
        long h1 = hash(key, 17), h2 = hash(key, 31);
        for (int i = 0; i < hashes; i++) {
            long bit = Math.floorMod(h1 + i * h2, size);
            bits[(int) (bit >>> 6)] |= 1L << bit;
        }
    }

    boolean mightContain(String key) {
        long h1 = hash(key, 17), h2 = hash(key, 31);
        for (int i = 0; i < hashes; i++) {
            long bit = Math.floorMod(h1 + i * h2, size);
            if ((bits[(int) (bit >>> 6)] & 1L << bit) == 0) return false;   // for sure
        }
        return true;   // probably
    }

    static long hash(String key, long seed) {
        long h = seed;
        for (int i = 0; i < key.length(); i++) h = (h ^ key.charAt(i)) * 0x100000001b3L;
        h ^= h >>> 32;
        h *= 0x9E3779B97F4A7C15L;
        return h ^ h >>> 29;
    }
}
```

There is no need for 7 different hash functions. Two are enough, combined: `h1 + i × h2`. It is a known result of Kirsch and Mitzenmacher.

Java has no Bloom filter in its library. In a real project, use the one from Guava, which has been tested much more than this one.

### Choosing the size

You choose the error, and the size comes out of it. It does not depend on the length of the texts. Measured with 1 million items, and 1 million questions about texts that were not there:

| Desired error | Memory | Hashes | Measured error | Said "no" by mistake |
|---|---|---|---|---|
| 10% | 0.6 MB | 3 | 10.08% | 0 |
| 1% | 1.2 MB | 7 | 1.00% | 0 |
| 0.1% | 1.8 MB | 10 | 0.10% | 0 |

Each 10 times less error costs only 0.6 MB more. It is about 4.8 bits per item.

### When it gets too full

The filter does not grow. With the filter made for 1 million and 1% of error:

| Items added | Measured error |
|---|---|
| 1 million | 1% |
| 2 million | **15.7%** |
| 4 million | **67.8%** |

There is no exception and no warning. It simply starts to say "yes" to almost everything, and stops being useful. Count how many you added, and create a larger one before the limit.

## Trade-offs

- **It does not remove**: turning off a bit could erase another item. A counting filter, with a small counter in place of each bit, allows it, and uses more memory.
- **It does not list**: you cannot recover what was added.
- **"Yes" needs a second check**: if being wrong is serious, confirm at the source. The filter only avoids most of the trips.
- **If it fits in memory, use a `HashSet`**: it is exact and simple.

## Documentation Links

- [Burton H. Bloom, "Space/Time Trade-offs in Hash Coding with Allowable Errors," Communications of the ACM, Vol. 13, No. 7 (1970), pp. 422-426](https://dl.acm.org/doi/10.1145/362686.362692) — paper
- [Adam Kirsch, Michael Mitzenmacher, "Less Hashing, Same Performance: Building a Better Bloom Filter," ESA 2006](https://link.springer.com/chapter/10.1007/11841036_42) — paper
- [Bloom filter — Wikipedia](https://en.wikipedia.org/wiki/Bloom_filter) — doc
