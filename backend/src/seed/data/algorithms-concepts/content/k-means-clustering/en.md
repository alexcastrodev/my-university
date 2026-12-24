---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You have thousands of customers and want to divide them into groups of similar ones, without saying beforehand what the groups are. **k-means** does this with two steps that repeat.

It is simple, and it is easy to trust it too much. I created 2,000 points in 10 very clear groups, and ran it 200 times in Java 25:

| How to choose the start | Found the right groups |
|---|---|
| Random points | **16** of 200 |
| Points far from one another | **127** of 200 |

In the other attempts it finished without any error, with the wrong answer. This lesson shows the algorithm, and how not to fall into this.

## Use Cases

- Dividing customers, products, or documents into groups.
- Reducing the colors of an image.
- Speeding up similarity search: look only in the nearest groups.

## Deep Dive

### Two steps

Choose `k` centers. Then repeat:

1. Each point goes to the **nearest center**.
2. Each center goes to the **middle** of its points.

Stop when no point changes group.

```java
static double[][] kMeans(double[][] points, double[][] centers) {
    int[] group = new int[points.length];
    Arrays.fill(group, -1);
    for (boolean changed = true; changed; ) {
        changed = false;
        for (int i = 0; i < points.length; i++) {           // 1. each point goes to the nearest center
            int best = 0;
            for (int c = 1; c < centers.length; c++)
                if (distance(points[i], centers[c]) < distance(points[i], centers[best])) best = c;
            if (group[i] != best) { group[i] = best; changed = true; }
        }
        double[][] sum = new double[centers.length][points[0].length];
        int[] size = new int[centers.length];
        for (int i = 0; i < points.length; i++) {           // 2. each center goes to the middle of its points
            size[group[i]]++;
            for (int d = 0; d < sum[0].length; d++) sum[group[i]][d] += points[i][d];
        }
        for (int c = 0; c < centers.length; c++)
            if (size[c] > 0) for (int d = 0; d < sum[0].length; d++) centers[c][d] = sum[c][d] / size[c];
    }
    return centers;
}

static double distance(double[] a, double[] b) {            // squared: enough for comparing
    double sum = 0;
    for (int d = 0; d < a.length; d++) sum += (a[d] - b[d]) * (a[d] - b[d]);
    return sum;
}
```

Each step reduces the total distance, or leaves it equal. So it always stops. With 1 million points and 10 groups, it took 3.5 seconds.

### Why it gets it wrong

It goes down to the nearest valley, as in [gradient descent](gradient-descent). If two centers start in the same group, they divide it in half. And another center is left with two groups. No small move fixes this.

On average, with a random start, the total distance was 4.4 times that of the best. In the worst case, 8.9 times.

### A better start

**k-means++**: the first center is random. For the next ones, draw a point with a chance proportional to the **square of its distance** to the nearest center. Whoever is far has more chance.

It went from 8% to 64% of correct answers. And as each attempt is independent, **run it several times and keep the smallest total**. With 5 attempts, by calculation, the chance of one being right goes above 99%.

### How many groups?

The algorithm does not say. More groups always give a smaller distance, so it is no use choosing the smallest. Look at where it **stops falling quickly**:

| k | Total distance |
|---|---|
| 7 | 32,988 |
| 8 | 23,300 |
| 9 | 13,427 |
| **10** | **3,842** |
| 11 | 3,674 |
| 12 | 3,524 |

Up to 10, each group helps a lot. Afterwards, almost nothing. In real data, this elbow is rarely so clear.

### The mistake of scale

I grouped 1,000 customers by age (18 to 79) and income (1,000 to 20,000). The three centers:

| Average age | Average income |
|---|---|
| 49 | 4,210 |
| 49 | 10,846 |
| 47 | 17,053 |

Age had **no** influence. A difference of 1,000 in income weighs much more than one of 50 years. Put everything on the same scale before: subtract the average, and divide by the standard deviation.

## Trade-offs

- **It only finds round groups**: with groups in the form of a ring or a strip, use DBSCAN.
- **One very distant point pulls the center**: remove the extreme ones before, or use k-medoids.
- **It always finds groups**, even in completely random data. Check if they make sense for whoever will use them.
- **Categories do not have a middle**: the average of "blue" and "green" does not exist. Use k-modes.
- **In practice, use a library**: `KMeans` of scikit-learn already uses k-means++. Look at the number of attempts, `n_init`.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Section 33.1 "Clustering", pp. 1005-1014](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
