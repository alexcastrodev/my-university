---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

On July 20, 2016, Stack Overflow was down for 34 minutes. The cause was a regular expression that removed spaces from the start and end of a line, and a post with about 20,000 spaces in a row. No attack, no bug in the common sense: the expression was correct, and slow.

The Java engine tries one path, and when it fails it goes back and tries another. This is called **backtracking**. With some expressions, the number of paths grows so much that a short text occupies a CPU for minutes. When the text comes from outside, this is an attack with a name: **ReDoS**.

This concept shows, with times measured on Java 25, which expressions explode, what the JDK already solves by itself, and four defenses.

## Use Cases

- **Validating a field** that any person fills in: email, name, phone number.
- **Reviewing an expression** copied from the internet.
- **Processing logs** or text files with lines of any size.
- **Letting the user write the expression**, in a search or in a filter rule.

## Deep Dive

### What Java already solved, and what it did not

The classic example of ReDoS is `(a+)+`, against many letters `a` and a `!` at the end. There are countless ways to divide the letters among the repetitions, and the engine tried them all:

| Expression, with 30 letters | Java 8 | Java 25 |
|---|---|---|
| `(a+)+` | more than 8 s | 0.4 ms |
| `([a-zA-Z0-9]+[._-]?)+@example\.com` | more than 8 s | 0.3 ms |

Since Java 9, the engine remembers in which positions a repetition has already failed, and does not try again. Most of the examples in articles about ReDoS no longer work in current Java. This gives a false sense of security, because the protection has gaps:

| Expression on Java 25 | Text | Time |
|---|---|---|
| `([a-z]+)+\1!` | 25 letters | 503 ms |
| the same | 30 letters | **more than 10 s** |
| `(.*a){12}` | 30 letters | 2.1 s |
| the same | 35 letters | **more than 10 s** |

The first has a **backreference** (`\1`), and in this case the JDK turns the optimization off: with it, the result could be wrong. The second repeats a `.*` 12 times.

### The slow one that nobody sees: quadratic

The Stack Overflow case was not exponential. To remove spaces from the end, `\s+$` starts at the first space, goes to the end, does not find the end of the line, and starts again from the second space:

| Spaces followed by an `x` | `\s+$` with `find()` | `stripTrailing()` |
|---|---|---|
| 10,000 | 231 ms | 0.01 ms |
| 20,000 | 903 ms | less than 0.01 ms |
| 40,000 | 3.9 s | less than 0.01 ms |
| 80,000 | **15.3 s** | 0.01 ms |

Twice the text, four times the time. It passes all the tests, because nobody tests with 80,000 spaces. Ten requests like this occupy ten CPUs.

### It can also fail before being slow

`(a|b)*` looks harmless. With a text of 5,000 letters, it throws `StackOverflowError`: each turn of a group with alternatives uses more stack. `[ab]*` does the same thing, and accepted 100,000 letters in 2 ms. A `catch (Exception e)` does not catch this error.

### Defense 1: limit the size

It is the cheapest one, and it solves the quadratic case: with 1,000 characters, `\s+$` takes 2.5 ms. An email has at most 254 characters, so check it **before** the expression:

```java
if (email.length() > 254 || !EMAIL.matcher(email).matches()) throw new InvalidEmail();
```

With Bean Validation, `@Size` next to `@Pattern` does not guarantee this: by default the constraints run in no particular order. Use a group sequence, or limit the body size.

The limit does not solve everything: `([a-z]+)+\1!` hangs with 30 letters.

### Defense 2: write it without ambiguity

The question to ask: **is there more than one way of matching the same text?** If a repetition is inside another, or two neighbors accept the same character, the answer is usually yes.

```java
"([a-zA-Z0-9]+[._-]?)+@"               // the separator is optional: "aaa" can be divided in many ways
"[a-zA-Z0-9]+([._-][a-zA-Z0-9]+)*@"    // the separator is required: there is only one way
```

When it cannot be rewritten, the **possessive** quantifier (`++`, `*+`) forbids going back: what it took, it does not give back. `(?:[a-zA-Z0-9]++[._-]?)++@example\.com` rejected 5,000 letters in 0.8 ms. Test the valid cases again, because a possessive quantifier can reject something that was accepted before.

And often the best expression is none: `strip()`, `startsWith()`, `indexOf()`, `split()` by one character.

### Defense 3: an engine that does not go back

RE2/J, from Google, follows all the paths at the same time, and its time is linear in the size of the text:

| | Java 25 | RE2/J 1.8 |
|---|---|---|
| `(.*a){12}`, 35 letters | more than 10 s | 7 ms |
| `(.*a){12}`, 80,000 letters | | 39 ms |
| `\s+$`, 80,000 spaces | 15.3 s | 2.2 ms |
| a simple expression in a log line | **47 ns** | 281 ns |

The price: it was 6 times slower in the simple case, and it does not accept backreferences (`invalid escape sequence: \1`). It is the right choice when **the user writes the expression**, because then there is no review that protects you.

### Defense 4: a time limit

The Java API has no time limit, and interrupting the thread does nothing: after `interrupt()`, it was still running. A `Future.get` with a time limit gives back the answer to the user, but the CPU stays busy in the background.

What works is to hand over a text that gives up by itself, since the engine reads each character through `charAt`:

```java
record LimitedText(CharSequence text, long deadline) implements CharSequence {
    public char charAt(int i) {
        if (System.nanoTime() > deadline) throw new IllegalStateException("regex took too long");
        return text.charAt(i);
    }
    public int length() { return text.length(); }
    public CharSequence subSequence(int a, int b) { return new LimitedText(text.subSequence(a, b), deadline); }
    public String toString() { return text.toString(); }
}

pattern.matcher(new LimitedText(input, System.nanoTime() + 100_000_000)).matches();
```

In the test, with 60 letters, it stopped at 100 ms. Reading the clock at each character has a cost: in the version tested, I did it once every 1,024 reads.

### Finding them in the code

Search for `Pattern.compile`, `matches(`, `replaceAll(`, `split(` and `@Pattern`, and look only at those that receive **text from outside**. For each one, write a test with the worst text you can imagine: many repeated characters, and one at the end that makes it fail.

```java
@Test void rejects_a_hostile_text_quickly() {
    assertTimeoutPreemptively(Duration.ofMillis(200), () -> validator.isValid("a".repeat(5_000) + "!"));
}
```

Staicu and Pradel did this search in JavaScript: with 25 flaws found in popular libraries, 339 of 2,846 popular websites were vulnerable to at least one.

## Trade-offs

- **The size limit is the first defense, always.** It costs one line. The others come when it is not enough.
- **Validating an email with a perfect expression is not worth it.** Check that there is something, an `@` and something else, limit the size, and send a confirmation message.
- **RE2/J is one more dependency** and is slower in the simple cases. Use it where the expression comes from outside, not everywhere.
- **Do not trust in the version of Java alone.** The optimization of Java 9 is an implementation detail, and it turns off without any warning when someone adds a `\1`.
- **Compiling once** also matters: 378 ns compiling each time, against 56 ns with a `static final Pattern`.

## Documentation Links

- [OWASP: Regular expression Denial of Service](https://owasp.org/www-community/attacks/Regular_expression_Denial_of_Service_-_ReDoS) - doc
- [Russ Cox: Regular Expression Matching Can Be Simple And Fast](https://swtch.com/~rsc/regexp/regexp1.html) - doc
- [Staicu and Pradel: Freezing the Web, a Study of ReDoS Vulnerabilities (USENIX Security 2018)](https://www.usenix.org/system/files/conference/usenixsecurity18/sec18-staicu.pdf) - doc
- [Stack Overflow: Outage Postmortem, July 20, 2016](https://stackstatus.tumblr.com/post/147710624694/outage-postmortem-july-20-2016) - doc
- [Java 25: java.util.regex.Pattern](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/regex/Pattern.html) - doc
- [RE2/J: linear time regular expression matching in Java](https://github.com/google/re2j) - doc
