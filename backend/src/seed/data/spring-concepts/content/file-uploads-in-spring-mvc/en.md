---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Receive files without exhausting the memory and without trusting what the client says about them. The name, the type and the size come from outside, and any of the three can lie.

## Use Cases

- Profile photo, import of a spreadsheet, attachment of a document.
- Large files, of hundreds of megabytes.
- Reviewing the security of an existing upload.

## Deep Dive

### The basics

```java
@PostMapping("/documents")
DocumentId upload(@RequestParam MultipartFile file) throws IOException { ... }
```

```bash
curl -F file=@report.pdf https://.../documents
```

The defaults of Spring Boot are small, 1 MB per file and 10 MB per request. Above that, the answer is `413`. Raise it only as much as you need:

```properties
spring.servlet.multipart.max-file-size=20MB
spring.servlet.multipart.max-request-size=25MB
```

The proxy in front also has a limit. In nginx it is `client_max_body_size`, also 1 MB.

### getBytes() places everything in memory

A file of 300 MB, on a JVM with `-Xmx160m`:

| Code | Result |
|---|---|
| `file.getBytes()` | `OutOfMemoryError: Java heap space`, answer 500 |
| `file.transferTo(path)` | 200 in 0.7 s |

The `MultipartFile` is already on the disk: the server writes there what passes the memory threshold. `transferTo` moves or copies. `getBytes` brings it to the heap, and a few simultaneous users bring the application down.

If you need to read the content, use `getInputStream()` and process it in pieces.

### The name can be a path

```java
Path.of("/data/uploads").resolve(file.getOriginalFilename())
```

Sending `filename=../../etc/cron.d/x`, the result was **`/etc/cron.d/x`**. It is a path traversal: the attacker chooses where to write.

Do not try to clean the name. Generate your own, and keep the original only as text in the database:

```java
var id = UUID.randomUUID();
file.transferTo(uploads.resolve(id.toString()));
repository.save(new Document(id, file.getOriginalFilename(), size));
```

### The type is a declaration of the client

I sent an HTML with a script, saying that it was `foto.png` of the type `image/png`. `getContentType()` answered `image/png`. The first bytes said the truth: `3c 73 63 72` is `<scr`.

```java
private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A};

static boolean isPng(MultipartFile file) throws IOException {
    try (var in = file.getInputStream()) {
        return Arrays.equals(in.readNBytes(PNG.length), PNG);
    }
}
```

Work with a **list of accepted types**, never of forbidden ones. For many formats, Apache Tika recognizes them. Even so, the beginning can be right and the rest malicious. For images, opening and saving again eliminates what is not an image.

### Returning the file is where the attack happens

An HTML served from your domain executes with the session of whoever opens it. When delivering:

```java
return ResponseEntity.ok()
    .contentType(document.verifiedType())
    .header("X-Content-Type-Options", "nosniff")
    .header("Content-Disposition",
        ContentDisposition.attachment().filename(document.name(), UTF_8).build().toString())
    .body(resource);
```

`attachment` makes the browser download instead of opening. Better still, serve from another domain, without cookies. And check whether the user can see **that** document, not only whether they are logged in.

### Large files: do not pass through the application

With object storage (S3 and compatible ones), generate a **pre-signed URL** and let the browser send directly. The application only authorizes and records (see `object-storage-and-direct-upload`).

If it needs to pass through, receive the pure body, without `multipart`, and copy from one side to the other:

```java
@PutMapping("/documents/{id}/content")
void upload(@PathVariable UUID id, InputStream body) throws IOException {
    Files.copy(body, uploads.resolve(id.toString()));
}
```

Here the limits of `multipart` **do not apply**: count the bytes and stop.

### Before publishing it

- Limit of size, and of files per user.
- Your own name, outside the folder of the site.
- Type checked by the content.
- Antivirus, if other people will open it.
- A task that deletes the files without a record in the database, and vice versa.

## Trade-offs

- **The local disk does not survive a new container** nor is it shared by two instances. For anything beyond one machine, use object storage.
- **Saving in the database** gives transaction and a single backup, and is good for small files. With large ones, the backup and the replication suffer.
- **Checking the content costs time.** For heavy checks, accept, mark as "under analysis" and process afterward.
- **Compressed files can explode.** A few kilobytes become gigabytes when opened. Limit the uncompressed size.

## Documentation Links

- [Spring Framework: Multipart](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-methods/multipart-forms.html) - doc
- [OWASP: File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) - doc
