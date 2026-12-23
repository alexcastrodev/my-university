---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Choose where to divide a system. In 1972, David Parnas showed that the natural division, by the **steps** of the processing, is the worst one for changing the system later. The best is by **decisions that can change**: each module hides one of them from the others.

## Use Cases

- A small change, such as a new file format, touches ten classes.
- Deciding what stays together in a package, a Maven module or a service.
- Reviewing an interface that shows too much of what is inside.

## Deep Dive

### The example of the paper

A program receives lines of text and prints an index with all the circular shifts, in alphabetical order. Two ways to divide it:

| Division | Modules |
|---|---|
| by steps | read, shift, sort, print |
| by decisions | how the lines are stored, how the shifts are obtained, when the sorting is done |

In the first, all four modules know the structure of the data in memory. If it changes, all of them change. In the second, only one module knows.

### In Java

What the rest of the program needs to know about the lines fits in three methods:

```java
interface Lines {
    int count();
    int words(int line);
    String word(int line, int i);
}

static List<String> index(Lines lines) { ... }   // only uses the interface
```

One implementation stores a list of arrays. Another stores a single `char[]` with the positions. The `index` method did not change by one line, and the result of the two is the same. The decision "how to store" is hidden.

If the interface were `List<String[]> lines()`, the hidden decision would be exposed, and no caller could survive the change.

### The question to ask

For each module: **which decision does it hide?** If the answer is a noun of the business or a technology ("how we calculate the freight", "which supplier sends the SMS"), it is good. If it is a step ("the module that processes"), be suspicious.

Common decisions that deserve to be hidden:

- the format of a file or of an external API;
- the database and its tables;
- a calculation rule that the business changes;
- the choice of a library;
- the order in which things are done.

### Signs that something leaked

```java
// the caller knows that it is a table, the name of the column and the status code
List<Map<String, Object>> rows = customers.query("status = 2");

// the caller knows only what it wants
List<Customer> active = customers.active();
```

- The name of a technology appears in the name of a method: `getFromRedis`.
- A type of a library appears in the signature: `HttpResponse`, `ResultSet`.
- Two classes always change in the same commit. Your Git history shows this better than any diagram.

### Making the compiler protect it

A rule that depends on memory does not last. From the lightest to the heaviest:

1. **Package**: leave the class without `public`. It is free, and almost nobody uses it.
2. **Architecture test**: ArchUnit fails the build when a forbidden dependency appears (see `hexagonal-architecture-ports-and-adapters`).
3. **Java module**: `exports` only the package of the interface (see `java-platform-module-system`).
4. **Build module**: a separate Maven or Gradle project.

A separate service is not on this list. It adds network, deploy and partial failure, and does not correct a bad division: two services that change together are worse than two classes that change together.

### Deep modules

John Ousterhout gives a complementary measure: a good module offers a lot behind a **small** interface. The files of the operating system are the classic example: five operations hide disks, cache and permissions. The opposite is the class that only passes the call on:

```java
class OrderService { Order find(String id) { return repository.find(id); } }
```

It has the cost of a layer and does not hide anything.

## Trade-offs

- **You need to guess what will change**, and will be wrong at times. Hide what has already changed once, or that depends on third parties. The rest can wait.
- **Each border is code to read.** An interface with a single implementation that hides nothing is only one more file.
- **It can cost performance.** The paper itself warns: many small calls between modules may be slow. In Java the compiler removes almost all of this cost. Between services it does not.
- **Duplicating can be better than sharing.** Two modules that use the same class for different reasons become tied to each other.

## Documentation Links

- [David Parnas, "On the Criteria To Be Used in Decomposing Systems into Modules", Communications of the ACM, 1972](https://doi.org/10.1145/361598.361623) - paper
- [ArchUnit User Guide](https://www.archunit.org/userguide/html/000_Index.html) - doc
