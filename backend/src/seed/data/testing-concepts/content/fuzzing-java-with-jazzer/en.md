---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Find inputs that break your code and that nobody would think of. A **fuzzer** generates millions of inputs and observes which parts of the code each one reaches, to get deeper and deeper. In Java, the tool is **Jazzer**, and it runs inside JUnit.

## Use Cases

- Code that reads data coming from outside: files, messages, protocols, tokens.
- A parser written by hand.
- Libraries that receive input from users you do not control.

## Deep Dive

### Where it came from

In 1990, Barton Miller and his students sent random characters to the utilities of several UNIX systems, and many of them crashed. The idea is still the same. What changed is that today the fuzzer looks inside the program.

### The code to be tested

A small binary format: the letters `MSG1`, a type, the number of fields and, for each field, the size in two bytes and the text.

```java
public static Message decode(byte[] data) {
    if (data.length < 6 || data[0] != 'M' || data[1] != 'S' || data[2] != 'G' || data[3] != '1')
        throw new IllegalArgumentException("not a message");
    var in = ByteBuffer.wrap(data, 4, data.length - 4);
    int type = in.get();
    int count = in.get();
    var fields = new ArrayList<String>();
    for (int i = 0; i < count; i++) {
        if (in.remaining() < 2) throw new IllegalArgumentException("truncated");
        int size = in.getShort();
        if (size > in.remaining()) throw new IllegalArgumentException("truncated");
        var text = new byte[size];
        in.get(text);
        fields.add(new String(text, UTF_8));
    }
    return new Message(type, fields);
}
```

It checks the header, the end of the data and the size. It looks careful. There is a bug.

### Pure random does not get there

Sending random bytes for 10 seconds: **3 million inputs, none passed the header**. The chance of guessing four letters is 1 in 4 billion.

### With Jazzer

```java
class MessageFuzzTest {
    @FuzzTest(maxDuration = "40s")
    void decode(byte @NotNull [] data) {
        try {
            Message.decode(data);
        } catch (IllegalArgumentException expected) { }   // refusing is the correct behavior
    }
}
```

```bash
JAZZER_FUZZ=1 mvn test -Dtest=MessageFuzzTest
```

In less than 2 seconds, and with about 73 thousand executions:

```
java.lang.NegativeArraySizeException: -6563
    at x.Message.decode(Message.java:14)
Base64: TVNHMQok5l0K
```

The nine bytes are `M S G 1`, type 10, 36 fields and the size `e6 5d`. As `getShort` has a sign, this is **-6563**. A negative number passes `size > in.remaining()`, and creating the array fails.

### How it guessed the header

Jazzer changes the bytecode to record which paths each input executes. An input that gets one step further is kept and becomes the base for the next ones. It also observes the comparisons: when the code compares with `'M'`, it tries `M`.

The assertion is almost always the same: **no unexpected exception**. It is possible to ask for more: `decode(encode(m))` equals `m`, or two implementations give the same answer.

### The failure becomes a test

Save the bytes in the folder that the test looks for:

```
src/test/resources/x/MessageFuzzTestInputs/decode/negative-size
```

Without the variable `JAZZER_FUZZ`, the same `@FuzzTest` executes only the files of this folder, as a normal and fast test. With the bug, it fails. With the correction, it passes:

```java
int size = Short.toUnsignedInt(in.getShort());
```

After the correction, the fuzzer ran another 40 seconds: 10 million executions, no failure.

### A detail of the installation

With JUnit 6 declared directly and Jazzer 0.30, Maven mixed versions of JUnit and no test was discovered ("failed to discover tests"). Importing the `junit-bom` in `dependencyManagement` aligned the versions.

### Where to run

- **In each build**: only the saved files. It takes one second.
- **Every night**: 10 to 30 minutes with `JAZZER_FUZZ=1`, keeping the generated inputs from one night to the next.
- **Open source**: Google's OSS-Fuzz runs it for free, for accepted projects.

### Beyond exceptions

Jazzer also recognizes some dangerous behaviors, such as deserializing data controlled by the input or executing a command with it. And an input that takes too long or uses too much memory is also a finding: it is a denial of service with a few bytes.

## Trade-offs

- **It only finds what it can perceive.** A wrong value without an exception goes unnoticed. Write a check whenever you can.
- **It does not have an end.** Ten million executions without a failure are a good sign, not a proof.
- **It needs fast and isolated code.** A database, network or global state makes each execution slow and the failures not repeatable. Fuzz the parser, not the endpoint.
- **For business rules it gives little.** There, examples, properties and metamorphic relations are better (see `metamorphic-testing`).
- **The best is not to have your own parser.** A mature library has already gone through this for years.

## Documentation Links

- [Jazzer](https://github.com/CodeIntelligenceTesting/jazzer) - doc
- [Barton Miller, Lars Fredriksen and Bryan So, "An empirical study of the reliability of UNIX utilities", Communications of the ACM, 1990](https://doi.org/10.1145/96267.96279) - paper
- [The Fuzzing Book](https://www.fuzzingbook.org/) - doc
- [OSS-Fuzz](https://google.github.io/oss-fuzz/) - doc
