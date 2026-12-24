---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Java allows a class inside another. The difference between the types looks like a detail, but one of them **holds on to the object outside**. I created 10 reports of 10 MB, kept only a small object from each one, and asked for the memory back:

| The small object is | Reports that stayed in memory |
|---|---|
| Of an inner class that uses the report | **10: 100 MB** |
| Of a `static` class | 0 |

The difference is one word. The rule of this lesson: **write `static`, unless you need the object outside**.

## Use Cases

- A small type that only makes sense together with another, such as the node of a list.
- Understanding why the memory does not go down.
- Choosing between lambda, anonymous class and `record`.

## Deep Dive

I ran everything with Java 25.

### With and without `static`

```java
class Report {
    private final byte[] data = new byte[10_000_000];
    private String title = "Sales";

    class Line {                     // inner: holds on to the Report
        String heading() { return title; }
    }

    static class Total {             // static nested: is on its own
        final String title;
        Total(String title) { this.title = title; }
    }
}
```

`Line` uses the `title` of the report. For this, Java puts a hidden field in it, `this$0`, that points to the `Report`. While the `Line` exists, the `Report` does too, with its 10 MB.

To create each one:

```java
var report = new Report();
Report.Line line = report.new Line();          // needs a report
Report.Total total = new Report.Total("Sales"); // does not
```

If the inner class uses nothing from outside, the current compiler takes the hidden field out, and the report was released in my test. Do not count on this: one more line of code brings the field back.

### A lambda does the same

```java
Supplier<String> heading() {
    return () -> title;          // holds on to the whole object
}

Supplier<String> lightHeading() {
    var copy = title;
    return () -> copy;           // holds only the text
}
```

With the first, the 10 reports stayed in memory. With the second, none. This matters when the lambda **lives for a long time**: in a cache, in a list of listeners, in a scheduled task.

### The four types

| Type | Where | Holds the object outside? |
|---|---|---|
| Static nested | In the class, with `static` | No |
| Inner | In the class, without `static` | Yes, if it uses it |
| Local | Inside a method | Yes, if it uses it |
| Anonymous | In the middle of an expression | Yes, if it uses it |

Local and anonymous classes can use the variables of the method, as long as they never change. If they change, it does not compile: `must be final or effectively final`.

### Anonymous class or lambda?

```java
class Screen {
    String name = "screen";

    void test() {
        Runnable anonymous = new Runnable() {
            String name = "anonymous";
            public void run() { System.out.println(this.name); }   // anonymous
        };
        Runnable lambda = () -> System.out.println(this.name);     // screen
        anonymous.run();
        lambda.run();
    }
}
```

`this` changes its meaning: in the anonymous class, it is the anonymous object. In the lambda, it is the object outside.

Use a lambda when the interface has only one method to write. Use an anonymous class when there are two or more, or when you need a field.

### Only for data, use `record`

A `record` inside a class is always `static`, and already comes with a constructor and `equals`: `record Total(String title, int cents) {}`.

## Trade-offs

- **Inside or in another file**: inside, it says "this only exists because of that one". If others start using it, take it out.
- **Inner has its place**: an iterator that walks through its own collection needs it, and lives for a short time.
- **More than one level is hard to read**: a class inside a class inside a class asks for a file of its own.

## Documentation Links

- [Inner Classes and Enclosing Instances — JLS 8.1.3 (Java SE 25)](https://docs.oracle.com/javase/specs/jls/se25/html/jls-8.html#jls-8.1.3) — doc
- [Local Class and Interface Declarations — JLS 14.3 (Java SE 25)](https://docs.oracle.com/javase/specs/jls/se25/html/jls-14.html#jls-14.3) — doc
- [Anonymous Class Declarations — JLS 15.9.5 (Java SE 25)](https://docs.oracle.com/javase/specs/jls/se25/html/jls-15.html#jls-15.9.5) — doc
- [Nested Classes — The Java Tutorials](https://docs.oracle.com/javase/tutorial/java/javaOO/nested.html) — doc
- [Lambda Expressions — The Java Tutorials](https://docs.oracle.com/javase/tutorial/java/javaOO/lambdaexpressions.html) — doc
- [JEP 395: Records — relaxed static members in inner classes, local records](https://openjdk.org/jeps/395) — doc
