---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A sound is a list of numbers. Which notes are in it? The **Fourier transform** answers. The **FFT** is the fast way of calculating it, and is in your phone, in MP3, in Wi-Fi, and in medical images.

It also solves a problem that seems to have nothing to do with sound: multiplying two long sequences. Measured in Java 25:

| Numbers in each | All with all | With FFT |
|---|---|---|
| 1,000 | **0.2 ms** | 1.1 ms |
| 10,000 | 26 ms | **11 ms** |
| 100,000 | 3,061 ms | **88 ms** |

This lesson explains the idea without the heavy mathematics, and shows when the result comes out wrong.

## Use Cases

- Analyzing sound, vibration, and radio signals.
- Compressing images and music.
- Multiplying very large numbers.
- Applying filters: blur in an image, echo in a sound.

## Deep Dive

### Finding the notes

I created 4,096 points of a sound with two notes: one that goes back and forth 440 times, and a weaker one, 1,000 times. I added a lot of random noise. In the list of numbers, you cannot see anything.

The FFT gives the strength of each frequency:

| Frequency | Strength |
|---|---|
| **440** | 2,044 |
| **1000** | 1,032 |
| 1782 (the strongest noise) | 188 |

The two notes appear clearly, and the first with double the strength of the second, as I had created them.

### Multiplying sequences

Multiplying 12 by 34 in the way you learned at school is this: each digit with each digit, adding those of the same position.

`[2, 1] × [4, 3] = [8, 10, 3]`, which is 8 + 100 + 300 = 408.

With 100 thousand digits in each one, that is 10 billion multiplications.

### The detour that is faster

A list of numbers can be seen as a curve: `2 + 1x`. And a curve can be described in two ways:

- by the **numbers** in front of each x;
- by **points** through which it passes.

Multiplying two curves by the numbers is slow. By the points, it is trivial: at each x, multiply one value by the other. So:

```mermaid
graph LR
  A["Numbers"] -->|FFT| B["Points"]
  B -->|"multiply one by one"| C["Points of the result"]
  C -->|"FFT back"| D["Numbers of the result"]
```

### Why the FFT is fast

Calculating one point uses all the n numbers. With n points, it would be n² again. The trick is to choose very special points, distributed around a circle of complex numbers.

With them, the problem of size n becomes two of size n/2: the numbers in **even** positions and those in **odd** ones. And the two halves serve for two points at the same time. It is the same division as [merge sort](mergesort), and the same time: `n log n`.

### The code

`re` and `im` are the two parts of each complex number.

```java
static void fft(double[] re, double[] im, boolean back) {  // the size is a power of 2
    int n = re.length;
    if (n == 1) return;
    double[] evenRe = new double[n / 2], evenIm = new double[n / 2];
    double[] oddRe = new double[n / 2], oddIm = new double[n / 2];
    for (int i = 0; i < n / 2; i++) {
        evenRe[i] = re[2 * i]; evenIm[i] = im[2 * i];
        oddRe[i] = re[2 * i + 1]; oddIm[i] = im[2 * i + 1];
    }
    fft(evenRe, evenIm, back);
    fft(oddRe, oddIm, back);
    for (int k = 0; k < n / 2; k++) {
        double angle = (back ? 2 : -2) * Math.PI * k / n;
        double cos = Math.cos(angle), sin = Math.sin(angle);
        double r = oddRe[k] * cos - oddIm[k] * sin, i = oddRe[k] * sin + oddIm[k] * cos;
        re[k] = evenRe[k] + r;         im[k] = evenIm[k] + i;
        re[k + n / 2] = evenRe[k] - r; im[k + n / 2] = evenIm[k] - i;
    }
}

static long[] multiply(int[] a, int[] b) {                 // a[i] multiplies x to the power i
    int size = Integer.highestOneBit(a.length + b.length) * 2;
    double[] aRe = new double[size], aIm = new double[size], bRe = new double[size], bIm = new double[size];
    for (int i = 0; i < a.length; i++) aRe[i] = a[i];
    for (int i = 0; i < b.length; i++) bRe[i] = b[i];
    fft(aRe, aIm, false);
    fft(bRe, bIm, false);
    for (int i = 0; i < size; i++) {                       // one simple product for each point
        double r = aRe[i] * bRe[i] - aIm[i] * bIm[i];
        aIm[i] = aRe[i] * bIm[i] + aIm[i] * bRe[i];
        aRe[i] = r;
    }
    fft(aRe, aIm, true);
    long[] out = new long[a.length + b.length - 1];
    for (int i = 0; i < out.length; i++) out[i] = Math.round(aRe[i] / size);
    return out;
}
```

### When the result comes out wrong

The FFT uses `double`, which rounds. At the end, `Math.round` fixes it, if the error is less than 0.5. I multiplied two sequences of 65,536 numbers:

| Numbers up to | Wrong results |
|---|---|
| 1,000 | 0 |
| 100,000 | 0 |
| 1,000,000 | **121,494 of 131,071** |

There is no warning. If the size times the square of the largest number approaches 10¹⁵, be suspicious. The solution is to divide the numbers into smaller parts, or to use the version with whole numbers and remainders, called NTT.

## Trade-offs

- **Small sequences**: the simple way wins. Good libraries change by themselves: `BigInteger` uses other methods according to the size.
- **Size as a power of 2**: fill in with zeros. If you forget to leave space for the result, the end mixes with the beginning.
- **For real use, choose a library**: this version creates many arrays. JTransforms and FFTW are far faster.
- **A frequency that changes over time**: the FFT says which notes there are, not **when**. For this, cut the sound into short pieces.

## Documentation Links

- [Introduction to Algorithms, 4th Edition](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — Cormen, Leiserson, Rivest, Stein — Chapter 30 "Polynomials and the FFT", Sections 30.1-30.3, pp. 879-898 — doc
