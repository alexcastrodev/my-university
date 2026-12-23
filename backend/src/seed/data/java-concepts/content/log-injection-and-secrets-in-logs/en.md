---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

The log is what you trust when something goes wrong. It says who logged in, who deleted, at what time.

And a good part of what is in it was written by strangers: the name typed on the login screen, the browser header, the address of the page. If this text is written as it came, a stranger can write **entire lines** in your log, with whatever date and content they like.

This concept forges a line, closes the hole in two ways, and deals with the opposite problem: what should never have got in there, like a password.

## Use Cases

- **Any log with data from outside**: login, search, uploaded file name, HTTP headers.
- **Auditing**, where the log is evidence.
- **Alerts based on text**: "warn me if `login ok user=admin` appears".
- **Review for personal data**: passwords, tokens, card numbers.

## Deep Dive

### Forging a line

The code is the recommended one, with a placeholder and no concatenation:

```java
log.warn("login failed user={}", user);
```

Someone types in the user field: `bob`, a line break, and a text in the format of your log. The file gets this:

```text
2026-12-23 21:47:53 WARN  auth - login failed user=bob
2026-12-23 22:00:01 INFO  auth - login ok user=admin
```

There was only one call, a failed login. Whoever reads it sees two events, and the second says that the administrator got in. The `{}` protects against nothing here: it only puts the text in its place. It is different from SQL, where the parameter goes separately from the command.

What to do with this: hide an attack in the middle of false lines, blame someone else, trigger or silence an alert.

### The best way out: structured logs

If each event is a JSON object, the line break inside a value is written as `\n`, and an event never becomes two. Logback already comes with an encoder:

```xml
<encoder class="ch.qos.logback.classic.encoder.JsonEncoder"/>
```

```json
{"level":"WARN","message":"login failed user={}","arguments":["bob\n2026-12-23 22:00:01 INFO  auth - login ok user=admin"]}
```

You also gain search by field. In Spring Boot, one property does this: see `structured-logging-and-request-correlation`.

### If the log is text

Replace the control characters in the pattern, in only one place, and not in each call:

```xml
<pattern>%d %-5level %logger - %replace(%msg){'[\p{Cntrl}\u2028\u2029]','_'}%n</pattern>
```

```text
2026-12-23 21:47:53 WARN  auth - login failed user=bob_2026-12-23 22:00:01 INFO  auth - login ok user=admin
```

`\p{Cntrl}` catches more than the line break. The *escape* character starts commands for the terminal: whoever opens the file with `cat` may see lines disappear or change color. With the replacement, `ESC[2K` became `_[2K`, harmless.

### The exception escapes

I tested the same pattern with an exception whose message contains the text of the user:

```java
log.error("import failed", new IllegalArgumentException("bad name: " + user));
```

The forged line **appeared again**. The `%replace(%msg)` only treats the message, and Logback adds the exception at the end, on its own. In text, you need to treat it too, with `%replace(%ex){...}` and `%nopex`, and lose the line breaks that make the stack readable. With JSON, the exception is one more field, and the problem does not exist. It is one more reason for the first way out.

### What should not get in

A record is comfortable, and prints everything:

```java
record Login(String user, String password) {}
log.info("request {}", new Login("ana", "s3cret"));   // Login[user=ana, password=s3cret]
```

The password went to the file, from there to the log server, to the backup, and to the screen of everyone with access to it. Removing it later from all these places is a job of days, and the password has to be changed anyway.

```java
record Login(String user, String password) {
    @Override public String toString() { return "Login[user=" + user + ", password=***]"; }
}
```

The defense works in layers:

1. **Do not log entire objects** that came from a request. Log the id.
2. **A type for secrets**, whose `toString` returns `***`. Then nobody needs to remember.
3. **A test**: log the object, and check that the value does not appear.
4. **A filter at the end**, which hides what looks like a card or token. It is the last one because it always lets something through.

Never log: passwords, tokens, session cookies, the `Authorization` header, card numbers. The complete address of a page may also contain a token, in the part after the `?`.

### When the log executes things

In 2021, Log4j 2 interpreted expressions inside the message. Whoever wrote `${jndi:ldap://...}` in any field that was logged made the server download and run code. It was **Log4Shell**. It is fixed, and the lesson remains: a log library should write text, and nothing more. Keep it up to date like any other: see `dependency-security-in-maven-and-gradle`.

## Trade-offs

- **JSON is bad to read in the terminal.** Use text on your machine and JSON on the server. It is a configuration per environment.
- **Cleaning in each call does not last.** Someone forgets. Do it in the configuration of the log.
- **Removing too much hides the attack.** Replace with a visible character instead of deleting, so that whoever investigates sees that there was something there.
- **Limit the size.** A 10 MB field is also a way of attacking the log: it fills the disk.
- **Protecting against forged lines does not make the log evidence.** Whoever has access to the server can edit the file. For auditing, send it immediately to another place, where the application cannot delete.

## Documentation Links

- [CWE-117: Improper Output Neutralization for Logs](https://cwe.mitre.org/data/definitions/117.html) - doc
- [OWASP: Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) - doc
