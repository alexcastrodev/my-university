---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The same code, with two kinds of data, in Java 25:

| Data | Bucket sort | `Arrays.sort` |
|---|---|---|
| 1 million numbers, well spread from 0 to 1 | **7 ms** | 61 ms |
| 100 thousand numbers, all very close together | **835 ms** | 5 ms |

In the first line it is almost 9 times faster. In the second, more than 150 times slower, with 10 times less data. The code did not change: the data did.

This lesson shows how bucket sort works, and how to know if your data is good for it.

## Use Cases

- Random numbers, or measurements known to be well spread over a range.
- Dividing a large volume of data into ranges, to sort each range on a different machine.
- Understanding why some algorithms depend on **how** the data is distributed.

## Deep Dive

### Separate, sort a little, join

For n numbers between 0 and 1, create n **buckets**. Each one receives a small range. The number `x` goes to bucket `x × n`, rounded down.

With 8 numbers, there are 8 buckets, and each one covers 0.125:

| Bucket | Numbers |
|---|---|
| 0 | 0.10, 0.05 |
| 1 | 0.15 |
| 2 | 0.30 |
| 3 | |
| 4 | 0.60 |
| 5 | |
| 6 | 0.75 |
| 7 | 0.95, 0.90 |

Everything in bucket 1 is smaller than everything in bucket 2. So it is enough to sort inside each bucket, and read them in order.

### The code

There is no need to create a list for each bucket. The same counting of [counting sort](counting-sort) says where each bucket ends in a single array:

```java
static double[] bucketSort(double[] a) {   // keys from 0 up to, not including, 1
    int n = a.length;
    int[] end = new int[n];
    for (double x : a) end[(int) (x * n)]++;
    for (int b = 1; b < n; b++) end[b] += end[b - 1];
    double[] out = new double[n];
    for (double x : a) out[--end[(int) (x * n)]] = x;
    for (int i = 1; i < n; i++) {   // insertion sort: each key is already close to its place
        double x = out[i];
        int j = i;
        while (j > 0 && out[j - 1] > x) { out[j] = out[j - 1]; j--; }
        out[j] = x;
    }
    return out;
}
```

The last loop is [insertion sort](elementary-sorts-selection-insertion-shellsort) over the whole array. It is fast here because no number has to leave its bucket: it only walks past the neighbors in the same one.

### Watch the separation

```viz
type: formula
capacity = 8
slot = floor(number(item) * capacity)
---
0.75
0.1
0.3
0.95
0.05
0.6
0.9
0.15
```

### Why it is fast with spread data

With n numbers in n buckets, the average is 1 per bucket. Of course, they do not fall one in each. In the test with 1 million:

- 37% of the buckets were **empty**;
- the fullest one had **8** numbers.

Sorting 8 numbers with insertion sort is almost nothing. The total is proportional to n.

### Why it is slow with data close together

Insertion sort inside a bucket with m numbers costs about m². In the same code:

| Data | Fullest bucket | Bucket sort | `Arrays.sort` |
|---|---|---|---|
| 1 million, well spread | 8 | 7 ms | 61 ms |
| 1 million, more of them close to 0 | 31,148 | 100 ms | 62 ms |
| 100 thousand, all in the same bucket | 100,000 | 835 ms | 5 ms |

The middle line is the common one in real life. Prices, salaries and response times have many small values and few large ones. Nothing looks wrong, and the gain is already gone.

### Protect yourself

- **Look before**: count how many fall in the fullest bucket. If it is large, use another sort.
- **Sort large buckets with `Arrays.sort`**: the worst case goes from n² to n × log n.
- **Choose the limits from a sample**: instead of equal ranges, take some items, sort them, and use them as limits. Systems that sort data across many machines do this.

## Trade-offs

- **It bets on the distribution**: [mergesort](mergesort) does not care about it. If you do not know the data, do not bet.
- **It needs a known range**: for numbers from `min` to `max`, use `(x - min) / (max - min)`. The largest one gives exactly 1, which is out of the array: put it in the last bucket.
- **Extra memory**: another array of numbers, and one of counters.
- **Against an attacker**: whoever sends the data can put everything in one bucket. Do not use it with data from strangers without the protection above.

## Documentation Links

- [Introduction to Algorithms, 4th Edition — Cormen, Leiserson, Rivest, Stein](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — Chapter 8 "Sorting in Linear Time", Section 8.4 "Bucket sort" — doc
- [Bucket sort — Wikipedia](https://en.wikipedia.org/wiki/Bucket_sort) — doc
