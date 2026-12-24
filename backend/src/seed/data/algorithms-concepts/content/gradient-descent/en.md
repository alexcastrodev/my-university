---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You are on a mountain, in the fog, and want to reach the bottom. You cannot see anything, but you can feel the slope of the ground. So you take a step downwards, feel it again, and repeat.

This is **gradient descent**. It is how neural networks and language models are trained: the "height" is the error, and each step reduces it a little.

I used it to find the relation between the size and the price of 200 houses, in Java 25:

| Numbers | Size of the step | Steps |
|---|---|---|
| As they came | 0.0001 | **never**: it became `NaN` |
| As they came | 0.00005 | 1,000,000 |
| On the same scale | 0.1 | **50** |

This lesson shows the code, how to choose the step, and why the scale changes everything.

## Use Cases

- Training neural networks and other models.
- Adjusting a curve to data.
- Minimizing any smooth function, when there is no ready formula.

## Deep Dive

### The slope says where to go

The derivative says how much the error goes up if you increase the number a little. If it is positive, decrease. If it is negative, increase. In other words: **walk against it**.

`new = old - step × slope`

Close to the bottom, the slope is small, and the steps become short by themselves.

### The size of the step

I looked for the bottom of `x²`, which is 0, starting at 10:

| Step | First positions | What happens |
|---|---|---|
| 0.1 | 8, 6.4, 5.1, 4.1, 3.3 | arrives slowly |
| 0.9 | -8, 6.4, -5.1, 4.1, -3.3 | jumps from side to side, but arrives |
| 1.1 | -12, 14.4, -17.3, 20.7, -24.9 | **goes further and further away** |

Too small, it takes long. Too large, it explodes. In AI, this number is called **learning rate**, and is the first one to adjust.

### Drawing the best line

Hours of study and grade: 1 → 52, 2 → 61, 3 → 68, 4 → 81, 5 → 88. Which line passes closest?

```java
static double[] fitLine(double[] x, double[] y, double rate, int steps) {   // y is about a * x + b
    double a = 0, b = 0;
    for (int s = 0; s < steps; s++) {
        double slopeA = 0, slopeB = 0;
        for (int i = 0; i < x.length; i++) {
            double error = a * x[i] + b - y[i];
            slopeA += 2 * error * x[i] / x.length;
            slopeB += 2 * error / x.length;
        }
        a -= rate * slopeA;                    // walk against the slope
        b -= rate * slopeB;
    }
    return new double[] {a, b};
}
```

With a step of 0.05 and 1,000 steps, it arrives at `grade = 9.2 × hours + 42.4`, the exact answer. With 0.1, after only 10 steps, `a` was already -424.

### Why the scale changes everything

In the houses, the size goes up to 200, and the other number is always 1. The slope of one is thousands of times stronger than that of the other. A step that is safe for the first is tiny for the second.

The mountain becomes a long and narrow valley: you hit the walls, and almost do not advance.

The solution is one line: subtract the average and divide by the standard deviation. The valley becomes a round bowl, and 50 steps are enough.

If your training does not converge, check this **before** changing the model.

### It can stop in the wrong valley

The function `x⁴ - 3x² + x` has two valleys:

| Start | Arrives at | Height |
|---|---|---|
| -2 | -1.30 | **-3.51** |
| 2 | 1.13 | -1.07 |

Whoever starts on the right stops in the worse valley, and does not know. For a line, this does not happen: there is only one valley. For neural networks, there are many, but in practice several of them are good enough.

### With a lot of data

Calculating the slope with all of the data at each step is slow. Use a small random part, such as 32 examples. The direction is a little wrong, but you take many more steps. It is **stochastic** gradient descent (SGD). Adam, which is widely used, also adjusts the step for each number.

## Trade-offs

- **For a line, there is a direct formula**: use a library. This one is for when there is no formula, or there is too much data for it.
- **When to stop**: when the error almost stops falling, or when it starts to go up in data that the model has not seen.
- **`NaN` means a step that is too large**, almost always. Divide it by 10.
- **It needs a slope**: if the function has steps, such as "number of correct answers", exchange it for a smooth one.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Section 33.3 "Gradient descent", pp. 1023-1037](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
