---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Some results are big: a receipt, a PDF, an email, the JSON of an API with 40 fields. Writing one `assertEquals` per field is tiring, so people check two or three, and the rest is left without a test.

**Snapshot testing**, or approval testing, inverts the work. The test saves the whole result in a file. You read it, and **approve** it. From then on, any difference makes the test fail and shows exactly what changed.

This concept uses ApprovalTests in Java, and also shows what this type of test does not catch.

## Use Cases

- **Big text**: an email, a receipt, a report, generated SQL, HTML.
- **The contract of an API**: any field that appears, disappears or changes its name.
- **Old code without tests**: record what it does today, before changing it. These are the characterization tests of `strangler-fig-and-characterization-tests`.
- **Error messages** and the output of command line tools.

## Deep Dive

### The first time

```xml
<dependency>
    <groupId>com.approvaltests</groupId>
    <artifactId>approvaltests</artifactId>
    <version>32.2.0</version>
    <scope>test</scope>
</dependency>
```

```java
@Test
void receipt() {
    Approvals.verify(receiptFor(order));
}
```

The first run **fails**, on purpose: there is nothing approved yet. It creates `ReceiptTest.receipt.received.txt` next to the test. You open it, check that it is right, and rename it to `ReceiptTest.receipt.approved.txt`. This file goes into git, and the `received` goes into `.gitignore`.

The next runs compare. If they are different, the test fails, and locally it opens your comparison tool.

### What common asserts let through

The receipt of a purchase, with a normal test next to it:

```java
assertTrue(receipt.contains("coffee"));
assertTrue(receipt.contains("Total"));
assertEquals(7, receipt.lines().count());
```

I introduced three bugs, one at a time:

| Bug | Asserts | Snapshot |
|---|---|---|
| the receipt always shows quantity 1 | **passed** | failed |
| the last line disappeared | failed | failed |
| the tax is rounded down, and not to the nearest | **passed** | **passed** |

In the first, the receipt said `coffee 1 x 1.20 = 2.40`, and the asserts found "coffee" and "Total" and were satisfied. The snapshot sees everything.

The third one is the honest part. The tax on this purchase was 3.7605, which gives 3.76 with both roundings. **A snapshot sees all of the result, and only the examples that you chose.** For rules of calculation, write normal tests with the difficult cases.

### What changes at each run

With an order id and the current time in the text, the test failed in all runs, without any bug. There are two solutions. The best is to control the source: receive a `Clock` and an id generator, and pass fixed ones in the test.

When it is not possible, erase it before comparing:

```java
Approvals.verify(receipt, new Options(Scrubbers.scrubAll(
        new GuidScrubber(),
        new RegExScrubber("\\d{4}-\\d\\d-\\d\\dT[\\d:.]+Z", "[time]"))));
```

The approved file became:

```text
Receipt guid_1 [time]
coffee     2 x   1.20 =     2.40
bread      1 x   0.90 =     0.90
cheese     3 x   4.35 =    13.05
Tax        3.76
Total      20.11
Thank you, visit us again
```

`GuidScrubber` numbers the ids: the same one always becomes `guid_1`. So you still notice if an id that should repeat has changed. Other things that vary: the order of a `HashMap`, the language and the time zone of the machine, line breaks on Windows.

### In code review

The `.approved` file is where this technique gains or loses its value. In the pull request, the difference appears as text:

```diff
-Total      20.11
+Total      20.10
```

Whoever reviews sees the effect of the change, and not only the code. This works if the file is small and readable. With 3,000 lines, nobody reads it, and approving becomes a reflex.

### In the build

On the build server, a test without an approved file must fail, never create one and pass. ApprovalTests failed in this case with `Failed Approval`. In other tools, check this option: in some, accepting new snapshots is the default outside CI.

## Trade-offs

- **It says that something changed, not that it is wrong.** Who decides is you, each time. A normal assert says what the rule is.
- **Many snapshots break together.** Changing one word in the footer makes 80 tests fail. The temptation is to approve all without looking, and a real bug goes along. Test pieces, and not the whole page in each test.
- **The first approval is the most important.** If you approve a wrong result, the test starts to **protect the bug**. In old code this is intentional; in new code, it is a trap.
- **Not for one value.** `assertEquals(20.11, total)` is better: the expected value is in the test, and not in another file.
- **Name the test well.** The file gets its name, and it is all that the reviewer has to understand what it is.

## Documentation Links

- [ApprovalTests.Java](https://github.com/approvals/ApprovalTests.Java) - doc
- [ApprovalTests: documentation and videos](https://approvaltests.com/) - doc
