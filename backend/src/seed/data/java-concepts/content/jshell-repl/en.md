---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

JShell is the command-line REPL (Read-Evaluate-Print Loop) that ships with the JDK since JDK 9 (JEP 222): it lets you type an expression, a statement, a method, or even a class directly at a prompt and see it evaluated immediately, without writing a class with a `main` method, saving a `.java` file, or compiling anything first.

## Use Cases

- Trying out an unfamiliar API method (does `String.repeat()` trim whitespace? what does `List.of()` do with a `null`?) in seconds, without creating a project.
- Testing a regular expression or a stream pipeline against sample data before pasting it into real code.
- Prototyping a small algorithm or a new class/interface interactively, keeping state across snippets while it takes shape.
- Teaching or learning a language feature: showing exactly what an expression evaluates to, one line at a time.
- Quickly checking the behavior of a checked exception, a numeric conversion, or an edge case without the ceremony of `try`/`catch` and a `main` method.

## Deep Dive

### Starting a session and evaluating a bare statement

JShell is a command-line tool: run `jshell` and it drops into an interactive prompt.

```
$ jshell
|  Welcome to JShell -- Version 25
|  For an introduction type: /help intro

jshell> System.out.println("This is a simple Java program.");
This is a simple Java program.
```

No `class`, no `public static void main(String[] args)` — JShell wraps every snippet in a synthetic class and method behind the scenes, so the same code that runs in JShell is still valid Java, just missing the framework `javac` would otherwise require.

### Variables and state across snippets

Declaring a variable at the prompt adds it as a `static` field of that synthetic class, and its value persists across snippets:

```
jshell> int count;
count ==> 0

jshell> count = 10;
count ==> 10

jshell> System.out.println("Reciprocal: " + 1.0 / count);
Reciprocal: 0.1
```

JShell also accepts multiline constructs, prompting with `...>` until the snippet is syntactically complete:

```
jshell> for (count = 0; count < 3; count++)
   ...> System.out.println(count);
0
1
2
```

### Evaluating a bare expression: the `$1`, `$2` ... variables

An expression doesn't need a surrounding statement at all — JShell evaluates it and stores the result in an implicit numbered variable:

```
jshell> 3.0 / 16.0
$1 ==> 0.1875

jshell> $1 * 2
$2 ==> 0.375
```

`$1`, `$2`, ... behave like any other variable: they can be reassigned, printed, or used inside a later expression, which makes chaining quick calculations without naming everything painless.

### Methods, classes, and interfaces without the boilerplate

A stand-alone method becomes a `static` method of the synthetic class, callable with no receiver:

```
jshell> double reciprocal(double d) { return 1 / d; }
|  created method reciprocal(double)

jshell> reciprocal(4.0)
$3 ==> 0.25
```

Classes and interfaces work the same way — declare one, then instantiate and use it immediately in the same session:

```
jshell> class MyClass {
   ...>     double val;
   ...>     MyClass(double v) { val = v; }
   ...>     double reciprocal() { return 1 / val; }
   ...> }
|  created class MyClass

jshell> new MyClass(10.0).reciprocal()
$4 ==> 0.1
```

JShell even supports forward references: a method can call another method that hasn't been defined yet, as long as it exists by the time the first one is actually invoked.

### Auto-imported packages

JShell starts with a default set of common packages already imported, so code that would need an explicit `import` in a regular source file just works:

```
jshell> FileInputStream fin = new FileInputStream("myfile.txt");
```

`FileInputStream` works without an `import` because JShell already starts with some. On Java 25 there is a single one, `import module java.base`, which covers `java.util`, `java.io`, `java.time`, `java.util.concurrent` and everything else in that module. On Java 21 it was a list of ten packages. What is in another module, such as `java.sql` or `java.util.prefs`, still needs an `import`. Type `/imports` to see what is active.

### The `/` commands

Everything that isn't Java code and starts with `/` is a JShell command, used to inspect or manage the session rather than the code itself:

```
jshell> int start = 0;
start ==> 0

jshell> int end = 10;
end ==> 10

jshell> /vars
|    int start = 0
|    int end = 10

jshell> /methods
|    double reciprocal(double)

jshell> /list
   1 : int start = 0;
   2 : int end = 10;
   3 : double reciprocal(double d) { return 1 / d; }
```

`/edit` opens an editor window for a snippet (`/edit`, `/edit 3`, or `/edit start` to edit by number or name); `/save file` and `/open file` persist a session to a file and reload it later; `/exit` ends the session. `/help` (or `/?`) lists every available command.

## Trade-offs

- **Fast feedback vs. no persistence by default** — nothing survives past `/exit` unless it's explicitly saved with `/save`, so JShell is best for throwaway exploration, not for building anything meant to last beyond the session.
- **Convenience hides the framework** — the synthetic class and method that make bare statements work are invisible, which is great for speed but can obscure *why* a top-level `return` or a stand-alone method is legal here but wouldn't compile as-is in a real `.java` file.
- **What works at the prompt may not compile in a file.** A loose line that throws a checked exception is accepted, and the exception appears if it happens. But inside a method JShell demands the `throws` or the `try`, just like `javac`:

```
jshell> FileInputStream fin = new FileInputStream("myfile.txt");
|  Exception java.io.FileNotFoundException: myfile.txt (No such file or directory)

jshell> void read() { new FileInputStream("myfile.txt"); }
|  Error:
|  unreported exception java.io.FileNotFoundException; must be caught or declared to be thrown
```

## Lab

In this lab you get the `SnippetEvaluator` class with two empty methods and use the embeddable JShell API (`jdk.jshell.JShell`) to run Java code that only exists as a `String` at run time. The core idea is to realize that the interactive `jshell` is just a shell: the engine underneath is a live evaluation session that accumulates state between snippets until it is closed.

**The scenario**

A Java program receives pieces of code as text and must return the value each one produces, without compiling anything by hand. `jdk.jshell` ships with the JDK, with no extra dependency and no module flags.

- `SnippetEvaluator.evaluate()`: takes one snippet (`"2 + 2"`) and returns its value as a `String` (`"4"`).
- `SnippetEvaluator.evaluateAll()`: takes several snippets and runs them together, so a variable declared in one is still there for the next.

Two details from the README are worth knowing first. `eval()` returns a `List<SnippetEvent>` because one snippet can affect others (redefining a method updates whatever used it), and the event for what you just submitted is the last one in the list. And a declaration needs its terminating semicolon (`"int x = 5;"`), while a bare expression (`"2 + 2"`) does not.

**What you will do, step by step**

1. **Evaluate one snippet (TODO-00).** In `evaluate()`, create an engine with `JShell.builder().build()` inside a try-with-resources (it is `AutoCloseable`), call `eval(expression)` and return the event's `value()`, which is a `String` or `null` when the snippet produces no value (a statement, for example).
2. **Share the session (TODO-01).** In `evaluateAll()`, open exactly ONE `JShell` instance for the whole call, evaluate each expression against it, in order, and close it at the end. Return the values in the same order. This is what makes `"int x = 5;"` followed by `"x * 2"` work: opening one instance per snippet would throw the state away.

**How you know you are done**

`mvn test` is all green. You should be able to explain why `evaluateAll()` cannot simply call `evaluate()` in a loop and what closing the `JShell` does to the declared variables.

**Prerequisites:** basic Java syntax and try-with-resources.

**How to run it:** clone the repository, go into `java-concepts/jshell-repl` and run `mvn test` (or, from the root, `mvn -pl java-concepts/jshell-repl test`). Both methods start by throwing `UnsupportedOperationException("Not implemented yet.")` with the hint in the `TODO-NN` comment, so the red tests are your checklist.

## Documentation Links

- [Introduction to JShell — Java SE 25](https://docs.oracle.com/en/java/javase/25/jshell/introduction-jshell.html) — doc
- [The jshell Command — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jshell.html) — doc
