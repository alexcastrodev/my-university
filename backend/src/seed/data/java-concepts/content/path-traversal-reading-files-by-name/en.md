---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

An endpoint delivers invoices: `/files?name=invoice-10.pdf`. The code joins the folder with the name and returns the file. Someone asks for `../../etc/passwd`, and receives it.

**Path traversal** is one of the oldest flaws there are, and keeps appearing because the obvious fixes do not work. This concept tests five versions of the same function against five attacks, and shows which one holds, and how to not need any of them.

## Use Cases

- **Downloads** in which the name comes in the URL.
- **Templates, reports, translations** chosen by a parameter.
- **Tools and scripts** that receive a path from another person.
- **Reviewing code** that calls `resolve` or `new File` with something from outside.

## Deep Dive

### The flaw

```java
Path file = Path.of("/data/uploads").resolve(name);
return Files.readString(file);
```

`resolve` does two things that surprise people:

- `..` goes up a folder, as in the terminal.
- If the name is an **absolute** path, it **replaces** the base. `resolve("/etc/passwd")` is `/etc/passwd`. (The old `new File(base, name)` does not do this: it glues one to the other.)

### Five versions, five attacks

There is a secret file outside the folder, another in the neighboring folder `uploads-private`, and a symbolic link inside `uploads` pointing to the secret:

| Version | `../secret.txt` | `....//secret.txt` | absolute path | `../uploads-private/x.txt` | link |
|---|---|---|---|---|---|
| only `resolve` | **leaked** | not found | **leaked** | **leaked** | **leaked** |
| removing `../` from the name | not found | **leaked** | **leaked** | not found | **leaked** |
| `normalize` + `startsWith` of **text** | blocked | not found | blocked | **leaked** | **leaked** |
| `normalize` + `startsWith` of **`Path`** | blocked | not found | blocked | blocked | **leaked** |
| the previous one + `toRealPath` | blocked | not found | blocked | blocked | blocked |

Three lessons in this table:

- **Cleaning the name does not work.** Removing `../` from `....//` leaves exactly `../`. The fix created the attack.
- **Comparing text is not comparing folders.** `/data/uploads-private` starts with `/data/uploads`. `Path.startsWith` compares folder by folder, and does not fall for it. `String.startsWith` does.
- **`normalize` does not look at the disk.** It only solves the `..` on paper. Whoever knows where a link leads is `toRealPath`.

### The version that held

```java
static Path inside(Path base, String name) throws IOException {
    Path file = base.resolve(name).normalize();
    if (!file.startsWith(base)) throw new SecurityException("outside the folder");
    Path real = file.toRealPath();                                   // follows the links
    if (!real.startsWith(base.toRealPath())) throw new SecurityException("outside, by link");
    return real;
}
```

`base` must be absolute and normalized. `toRealPath` needs the file to exist, so to **create** a file, apply it to the parent folder.

The link only matters if someone can create links in there: a shared folder, a ZIP or a repository extracted by the user. If only your application writes in the folder, the first check is enough.

### Better: do not receive a name

The user does not need to know the name of the file on the disk. They ask for an **id**, and the database says the rest:

```java
var doc = repository.findByIdAndOwner(id, user.id()).orElseThrow(NotFoundException::new);
return Files.newInputStream(base.resolve(doc.storedName()));   // a name that YOU generated
```

The `..` has nowhere to go in. And the code answers a question that the path check never asks: **is this invoice theirs?** Without it, `invoice-11.pdf` is inside the right folder, and belongs to another customer. See `object-level-authorization-and-idor`.

For a small, fixed set, such as templates, use a list: `Map.of("invoice", "invoice.html", "receipt", "receipt.html")`. What is not in the map does not exist.

## Trade-offs

- **The second barrier is the operating system.** An application running as an ordinary user, in a container with a read-only disk, leaks much less when the code fails.
- **Do not count on the server.** Many refuse `..` in the URL path, but the parameter `?name=` usually passes, and `%2e%2e%2f` arrives already decoded.
- **There is a window between checking and opening.** Someone who can write in the folder may exchange the file for a link in between. In that case, do not share the folder.
- **Do not return the path in the error message.** `NoSuchFileException: /data/uploads/x` tells how your disk is organized.
- **On Windows there are other cases**: `\\`, `C:` and reserved names. If the application runs there, test there.
- **For ZIP files the rule is the same**, with a limit on size too: `reading-untrusted-xml-and-zip-files`.

## Documentation Links

- [CWE-22: Path Traversal](https://cwe.mitre.org/data/definitions/22.html) - doc
- [OWASP: Path Traversal](https://owasp.org/www-community/attacks/Path_Traversal) - doc
- [java.nio.file.Path, Java 25](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/file/Path.html) - doc
