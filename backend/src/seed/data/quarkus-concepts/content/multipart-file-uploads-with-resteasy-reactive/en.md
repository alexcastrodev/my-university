---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Receiving a photo together with other data of the form takes one method:

```java
@Path("/photos")
public class PhotoResource {

    record Info(String name) { }

    @POST
    @Consumes(MediaType.MULTIPART_FORM_DATA)
    public void upload(@RestForm String description,
                       @RestForm("photo") FileUpload file,
                       @RestForm @PartType(MediaType.APPLICATION_JSON) Info info) throws IOException {
        if (file == null) throw new BadRequestException("photo is required");
        String name = UUID.randomUUID().toString();          // never the name sent by the user
        Files.copy(file.uploadedFile(), java.nio.file.Path.of("/data/photos", name));
    }
}
```

It works. But do not trust what arrives. I sent an **HTML with a script**, saying that it was an image:

| What Quarkus showed | Value |
|---|---|
| `file.contentType()` | `image/png` |
| The real content | `<script>alert(1)</script>` |

The type is only what the sender wrote. This lesson shows how to receive, the limits, and what to check.

## Use Cases

- Sending a profile photo or a document.
- Importing a spreadsheet.
- A form with files and data in the same request.

## Deep Dive

I ran everything with Quarkus 4.0, sending files with `curl`.

### Each part

| Parameter | Receives |
|---|---|
| `@RestForm String` | A common field |
| `@RestForm FileUpload` | A file |
| `@RestForm @PartType(APPLICATION_JSON) Info` | A part in JSON, already converted |
| `@RestForm(FileUpload.ALL) List<FileUpload>` | All the files |

If the file does not come, the parameter is `null`. There is no automatic error.

### The file is temporary

Quarkus keeps the file in a temporary folder, and erases it when answering. I looked afterwards, and it no longer existed. Copy it **inside** the method. If you leave it for a task that runs later, it will not find anything.

### Limits

| What I sent | Answer |
|---|---|
| File of 3 KB | 200 |
| Text field of 3 KB | **413** |
| File of 11 MB | **413** |

There are two different limits:

```properties
# the whole request: 10 MB by default
quarkus.http.limits.max-body-size=50M
# each text field: 2 KB by default
quarkus.http.limits.max-form-attribute-size=1M
```

The second only applies to fields, and not to files. It is the one that surprises: a comment a little longer already fails. After raising the two, both passed.

### Before keeping a file

- **Create the name yourself.** I sent the name `../../etc/x.png`, and it arrived as `x.png`. Even so, two people can send `photo.png`, and one would erase the other.
- **Look at the content**, and not at the type sent. A PNG starts with fixed bytes, and a library such as Apache Tika recognizes them.
- **Keep it outside the folder of the site**, and deliver it with `Content-Disposition: attachment`. So, an HTML does not run in the browser of somebody.
- **Ask for login**, and limit how many each person can send.

## Trade-offs

- **Large files pass through your application**: for videos, it is better for the browser to send them directly to the storage (S3, for example), with a temporary address.
- **Raising the limit is for everybody**: the value counts for the whole application, and not only for this route.
- **For only JSON, do not use multipart**: a normal body is simpler.

## Documentation Links

- [Quarkus REST guide — multipart form data section](https://quarkus.io/guides/rest) — doc
