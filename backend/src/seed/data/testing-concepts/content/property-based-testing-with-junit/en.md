---
version: 1.0
updatedAt: 2026-12-24
---
## Objective

An example test says: "for this input, this output". It only finds the errors that you imagined. A **property-based test** says something that is true for **any** input, and the computer creates the inputs.

This lesson tests a CSV writer. Three examples passed. One property, with 1,000 random cases, found two problems in less than 0.1 second. And it delivered the smallest example that fails: a single quote mark.

Everything here uses only JUnit and 20 lines of Java, executed with JUnit 6.1.3 and Java 25.

## Use Cases

- Functions that go and come back: write and read, encrypt and decrypt, compress and decompress.
- Calculations with rules: the parts add up to the total, the result is in order.
- Exchanging a slow and simple version for a fast one: the two need to give the same result.

## Deep Dive

### Three green tests

The method joins fields with commas. If a field has a comma, it goes in quotes:

```java
static String write(List<String> fields) {
    return fields.stream()
            .map(f -> f.contains(",") ? "\"" + f + "\"" : f)
            .collect(Collectors.joining(","));
}
```

And the tests pass:

```java
@Test
void examples() {
    assertEquals(List.of("ana", "10"), Csv.read(Csv.write(List.of("ana", "10"))));
    assertEquals(List.of("silva, ana", "10"), Csv.read(Csv.write(List.of("silva, ana", "10"))));
    assertEquals(List.of("", ""), Csv.read(Csv.write(List.of("", ""))));
}
```

Do you see what is missing? It is hard, because whoever writes the code and the test forgets the same things.

### A property

Instead of thinking about cases, think about a **rule**: reading what was written gives back the same fields.

```java
@Test
void readingGivesBackWhatWasWritten() {
    Property.forAll(CsvTest::fields, CsvTest::smaller, f -> Csv.read(Csv.write(f)).equals(f));
}
```

The rule has no expected value. It works for any list.

### Creating the inputs

```java
static List<String> fields(Random random) {
    return Stream.generate(() -> text(random)).limit(random.nextInt(1, 6)).toList();
}

static String text(Random random) {
    return random.ints(random.nextInt(8), 0, 5)
            .mapToObj(i -> "ab ,\"".substring(i, i + 1))       // few letters, and the dangerous ones
            .collect(Collectors.joining());
}
```

The seed makes everything repeatable: seed 0 always creates the same list.

### The engine, with nothing but Java

```java
class Property {
    static <T> void forAll(Function<Random, T> generate, Function<T, Stream<T>> smaller, Predicate<T> rule) {
        for (long seed = 0; seed < 1_000; seed++) {
            T first = generate.apply(new Random(seed));
            if (holds(rule, first)) continue;
            T small = first;
            while (true) {                                     // look for a simpler case that also fails
                var next = smaller.apply(small).filter(v -> !holds(rule, v)).findFirst();
                if (next.isEmpty()) break;
                small = next.get();
            }
            fail("seed " + seed + "\n  smallest: " + small + "\n  original: " + first);
        }
    }

    private static <T> boolean holds(Predicate<T> rule, T value) {
        try { return rule.test(value); } catch (RuntimeException e) { return false; }
    }
}
```

When something fails, it does not deliver the first case. It **reduces**: takes out a field or a letter, and checks if it still fails. It repeats until it cannot take out anything else. The test says how to reduce:

```java
static Stream<List<String>> smaller(List<String> fields) {      // without one field, or without one letter
    var out = new ArrayList<List<String>>();
    for (int i = 0; i < fields.size(); i++) {
        var fewer = new ArrayList<>(fields);
        String field = fewer.remove(i);
        if (!fewer.isEmpty()) out.add(fewer);
        for (int c = 0; c < field.length(); c++) {
            var shorter = new ArrayList<>(fields);
            shorter.set(i, field.substring(0, c) + field.substring(c + 1));
            out.add(shorter);
        }
    }
    return out.stream();
}
```

### What it found

**First: the empty list.** In the first version, the generator also created lists without any field:

```
seed 0
  smallest: []
  original: []
```

An empty list and a list with one empty text give the same line. So it is impossible to know which one it was. This is not an error in the code: it is a **question that nobody had asked**. Here, the decision was that a line always has at least one field, and the generator began to create from 1 to 5.

**Second: the quote mark.**

```
seed 0
  smallest: ["]
  original: [" a,bb]
```

The method only looked for commas. A quote inside a field needs to be doubled:

```java
.map(f -> f.contains(",") || f.contains("\"") ? "\"" + f.replace("\"", "\"\"") + "\"" : f)
```

With this, the 1,000 cases pass, in about 1 ms.

The reduction is worth gold. I took 2,000 different failures, with 16 characters on average. **All** of them were reduced to the same `["]`.

### The generator decides everything

I tested the version with the error using 1 million cases of each generator:

| Letters used | Cases that fail | First failure |
|---|---|---|
| 5 chosen: `a`, `b`, space, comma, quote | 67% | seed 0 |
| ASCII characters | 3% | seed 11 |
| Almost any Unicode character | 0.004% | seed **30,966** |
| Only from `a` to `z` | **0%** | never |

"More random" is not better. With any character, 1,000 cases would pass, and you would trust the code. Choose few values, and put the dangerous ones among them: empty, zero, negative, repeated, the separator itself.

### How to find properties

| Type | Example |
|---|---|
| Go and come back | `read(write(x)) = x` |
| Something that does not change | sorting keeps the same elements |
| Doing it twice is the same as once | removing duplicates, normalizing |
| Two ways, same result | the fast version and the simple one |
| Easy to check, hard to calculate | the route found really connects the two cities |

"It does not throw an exception" is the weakest one, but it is already a beginning.

### Using a library

- **jqwik** is the best known in Java. It has ready generators, and reduces by itself. Three things to know in December 2026: the project says that it is in **maintenance mode**, the current version uses the JUnit 5 platform, and its authors ask that AI coding agents do not use it.
- If the inputs are bytes or text from outside, look at [fuzzing with Jazzer](fuzzing-java-with-jazzer): it observes which parts of the code each input reaches.

For few properties, the 20 lines above are enough.

## Trade-offs

- **It does not replace the examples**: they show how to use the code, and are easier to read. Keep both.
- **Keep the failure**: when it finds an error, write an example test with the smallest case.
- **Fixed or new seeds**: fixed ones never fail by surprise in the CI, but always test the same thing. An option is to use fixed ones in the CI, and new ones every night, always showing the seed.
- **Do not copy the code into the test**: if the rule repeats the calculation, it has the same errors.
- **When there is no clear rule**, compare two executions: it is [metamorphic testing](metamorphic-testing).

## Documentation Links

- [Claessen and Hughes, "QuickCheck: a lightweight tool for random testing of Haskell programs", ICFP 2000](https://doi.org/10.1145/351240.351266)
- [John Hughes, "How to Specify It!", 2020](https://doi.org/10.1007/978-3-030-47147-7_4)
- [jqwik User Guide](https://jqwik.net/docs/current/user-guide.html)
