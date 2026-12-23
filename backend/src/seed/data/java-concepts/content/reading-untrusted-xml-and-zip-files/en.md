---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A customer uploads an order in XML, or a ZIP with photos. The code to read it has five lines, copied from the documentation, and works.

What few people know is that both formats can **give orders** to whoever reads them. An XML can ask the parser to open a file of your server. A ZIP can choose where its files will be written. And both can be small when they arrive and enormous when opened.

This concept runs the attacks on Java 25, with the default settings, and shows the few lines that close each one.

## Use Cases

- **Importing files from customers or partners**: orders, invoices, spreadsheets.
- **Formats that are XML or ZIP inside**: SVG, DOCX, XLSX, EPUB, SAML, RSS.
- **Reviewing old code** that has `DocumentBuilderFactory.newInstance()` or `ZipInputStream`.

## Deep Dive

### XML that reads your files

XML lets you define shortcuts, called **entities**, at the top of the document. An entity can point to a file or to a URL:

```xml
<!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]>
<order><customer>&x;</customer></order>
```

Reading this with each one of the APIs of the JDK, with nothing configured:

| API | Result |
|---|---|
| `DocumentBuilderFactory` | **the content of the file** |
| `XMLInputFactory` (StAX) | **the content of the file** |
| `TransformerFactory` | **the content of the file** |

If the application returns the value, shows it on a screen or puts it in an error message, the attacker reads the file. With an `http://` address, your server makes a request on the internal network for them. The attack is called **XXE**, *XML external entity*.

The defense is to refuse the `DOCTYPE`, which almost no real document needs:

```java
static Document parse(InputStream untrusted) throws Exception {
    var factory = DocumentBuilderFactory.newInstance();
    factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
    return factory.newDocumentBuilder().parse(untrusted);
}

XMLInputFactory stax = XMLInputFactory.newInstance();
stax.setProperty(XMLInputFactory.SUPPORT_DTD, false);
```

With this, the attack turns into an exception, and a normal document continues to be read.

### Close it everywhere with one option

The problem with the solution above is that it has to be remembered in every place, and there are half a dozen factories. Java 25 has a switch for the entire process:

```bash
java -Djdk.xml.dtd.support=deny -jar app.jar
```

I repeated the attack, with the code without any protection, and DOM and StAX refused the document. The JDK also brings a stricter file ready, `conf/jaxp-strict.properties.template`, to use with `-Djava.xml.config.file`: it allows a `DOCTYPE` with internal entities, and blocks the external ones.

These options are for the parser **of the JDK**. If there is another one on the classpath, like Xerces or Woodstox, it may be the one that answers, and it has its own settings. Do both: the option in the process, and the setting in the code that reads things from outside.

### XML that grows

Entities can use other entities. Ten levels, each one repeating the previous one ten times, turn 546 bytes into 10 GB of text. It is the *billion laughs* attack. The JDK already defends itself:

```text
JAXP00010001: The parser has encountered more than "2500" entity expansions in this document
```

Refusing the `DOCTYPE` solves this one too.

### ZIP that writes outside the folder

The name of each file inside a ZIP is a free text. Nothing prevents it from being `../../app/config.yml`. With the code that everyone writes, `Files.copy(zip, target.resolve(entry.getName()))`, the file `../fora.txt` was written **outside** the destination. If it overwrites a script or a configuration, the attacker runs code. The name is **zip slip**.

The complete version, with the limits:

```java
static final long MAX_BYTES = 100L << 20;
static final int MAX_FILES = 1000;

static void unzip(InputStream untrusted, Path target) throws IOException {
    Path root = target.toAbsolutePath().normalize();
    long total = 0;
    int files = 0;
    byte[] buffer = new byte[8192];
    try (var zip = new ZipInputStream(untrusted)) {
        for (ZipEntry e; (e = zip.getNextEntry()) != null; ) {
            if (++files > MAX_FILES) throw new IOException("too many entries");
            Path file = root.resolve(e.getName()).normalize();
            if (!file.startsWith(root)) throw new IOException("entry outside the target: " + e.getName());
            if (e.isDirectory()) { Files.createDirectories(file); continue; }
            Files.createDirectories(file.getParent());
            try (var out = Files.newOutputStream(file, StandardOpenOption.CREATE_NEW)) {
                for (int n; (n = zip.read(buffer)) > 0; ) {
                    if ((total += n) > MAX_BYTES) throw new IOException("too large after unpacking");
                    out.write(buffer, 0, n);
                }
            }
        }
    }
}
```

Results: a normal ZIP was extracted. The one with `../x.txt` and the one with an absolute path, `/tmp/abs.txt`, were refused, and nothing was written.

The comparison has to be between `Path` objects. With text, a neighboring folder passes:

```java
"/data/in-other/x".startsWith("/data/in");                    // true
Path.of("/data/in-other/x").startsWith(Path.of("/data/in"));  // false
```

### ZIP that grows

A file with 1 GB of zeros compresses to about 1 MB. The limit on the size of the upload does not see this. So count the bytes **while unpacking**, as in the code above: it stopped at 100 MB.

Do not trust the size that the ZIP declares. Reading as a stream, `getSize()` returned `-1`, unknown, and in other cases it is a number written by whoever created the file.

`CREATE_NEW` is there on purpose: it refuses to overwrite a file that already exists.

### Before both

If you choose the format, choose one that does not give orders. JSON has no entities and does not open files. And run the import with few permissions: a process that cannot read secrets does not deliver them.

## Trade-offs

- **Refusing `DOCTYPE` breaks some legitimate documents.** Old formats and some publishing ones use it. For them, use the strict configuration, which blocks only what is external.
- **The option for the whole process may surprise a library.** Turn it on first in the test environment, with real files.
- **The limits are yours.** 100 MB and 1,000 files are an example. Use what your largest legitimate customer sends, with some slack.
- **If it stops in the middle, there are files left.** Extract into a new temporary folder, and move it only at the end.
- **This does not check what is inside the files.** A photo can be a script with another name. See `file-uploads-in-spring-mvc`.

## Documentation Links

- [OWASP: XML External Entity Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/XML_External_Entity_Prevention_Cheat_Sheet.html) - doc
- [Oracle: JAXP Security Guide, Java 25](https://docs.oracle.com/en/java/javase/25/security/java-api-xml-processing-jaxp-security-guide.html) - doc
