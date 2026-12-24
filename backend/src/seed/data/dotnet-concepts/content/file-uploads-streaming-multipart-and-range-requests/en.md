---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

To fill a pool, you can carry all the water in your arms at once, or use a hose. Receiving a file is the same. I sent 500 MB to the same server in three ways:

| How it receives | Memory used | Temporary disk |
|---|---|---|
| Everything in memory (`MemoryStream`) | **960 MB** | 0 |
| `IFormFile`, the common way | 11 MB | 477 MB |
| Directly from the body to the file | 10 MB | 0 |

With the first one, a few people sending videos at the same time knock down the server.

## Use Cases

- Receiving photos, PDFs and videos.
- Letting a player jump to minute 40 without downloading everything before.
- Protecting yourself from whoever sends a malicious file.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### Small files

```csharp
app.MapPost("/photos", [RequestSizeLimit(5_000_000)] async (IFormFile file, CancellationToken ct) =>
{
    var extension = await DetectAsync(file, ct);
    if (extension is null)
        return Results.BadRequest("Send a PNG or a JPEG.");

    var name = $"{Guid.NewGuid():N}{extension}";
    await using var target = File.Create(Path.Combine(folder, name));
    await file.CopyToAsync(target, ct);
    return Results.Ok(new { name });
}).DisableAntiforgery();
```

```csharp
static async Task<string?> DetectAsync(IFormFile file, CancellationToken ct)
{
    var start = new byte[8];
    await using var stream = file.OpenReadStream();
    await stream.ReadAtLeastAsync(start, start.Length, throwOnEndOfStream: false, ct);
    return start switch
    {
        [0x89, 0x50, 0x4E, 0x47, ..] => ".png",
        [0xFF, 0xD8, 0xFF, ..] => ".jpg",
        _ => null
    };
}
```

`IFormFile` keeps what passes of 64 KB in a temporary file, and that is why the memory does not grow.

`DisableAntiforgery` is right when the login goes by token. If your login is by **cookie**, do not use it: protect the form with the anti-forgery token.

### Never trust the name

I sent a file with the name `/etc/passwd`, and joined it with the folder of the application:

```text
Path.Combine("/tmp/data", "/etc/passwd")          ->  /etc/passwd
Path.Combine("/tmp/data", "../../etc/cron.d/x")   ->  /etc/cron.d/x
```

It left the folder. Whoever chooses the name would choose **where** to write on your server. That is why, in the example, the name is a new `Guid`. If you need the original, keep it in the database, only to show.

### Never trust the type

I sent a text file saying it was `image/png`. `file.ContentType` said `image/png`: it only repeats what the customer wrote.

`DetectAsync` looks at the first bytes, which are a signature of each format. It helps, but does not guarantee: a file can begin as an image and carry something else. So keep the files outside the folder of the site, and if strangers send them, pass them through an antivirus.

### The size limit

By default, ASP.NET Core accepts up to 30 million bytes (about 28.6 MB). I sent 31 million, and received **413**.

Change it by route, with `RequestSizeLimit`: small for a photo, large only where there is video. For forms, there is a second limit, of 128 MB, in `FormOptions.MultipartBodyLengthLimit`.

And remember the proxy: nginx refuses more than 1 MB, if you do not change `client_max_body_size`.

### Large files: the hose

```csharp
app.MapPost("/videos", [RequestSizeLimit(2_000_000_000)] async (HttpRequest request, CancellationToken ct) =>
{
    var name = $"{Guid.NewGuid():N}.mp4";
    await using var target = File.Create(Path.Combine(folder, name));
    await request.Body.CopyToAsync(target, ct);
    return Results.Ok(new { name });
});
```

Here there is no form: the body of the request **is** the file. In the browser, `fetch("/videos", { method: "POST", body: file })` does this.

### Giving the file back

```csharp
app.MapGet("/videos/{id:guid}", (Guid id) =>
{
    var path = Path.Combine(folder, $"{id:N}.mp4");
    return File.Exists(path)
        ? Results.File(path, "video/mp4", enableRangeProcessing: true)
        : Results.NotFound();
});
```

With `enableRangeProcessing`, the client can ask for a piece. In a file of 1,000 bytes:

| Request | Answer |
|---|---|
| Without `Range` | 200, 1,000 bytes |
| `Range: bytes=0-99` | **206**, 100 bytes |
| `Range: bytes=950-` | 206, 50 bytes |
| `Range: bytes=2000-` | 416: this piece does not exist |

It is what lets a video jump to the middle, and a download continue from where it stopped. Without the option, it always sent everything.

### Straight to the storage

If the files go to S3 or to Azure Blob, the best is not to pass through your API. It only signs an address with an expiry date, and the browser sends directly. In a test on .NET 10, 100 MB arrived in the storage, and the API received 0 bytes.

### When the internet drops

On a cell phone, a large upload will fail in the middle. The **tus** protocol continues from where it stopped, and `tusdotnet` is a library for it. I tested on .NET 10: it dropped with 42 of 105 MB, and only the rest was sent.

## Trade-offs

- **The local disk is not shared.** With two servers, the photo stays on only one. Use a common storage.
- **Whoever sends slowly holds a connection.** Limit how many uploads each person can do.
- **Delete what was left over.** An upload that failed in the middle leaves a piece of file in the folder.

## Documentation Links

- [Upload files in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/models/file-uploads) (doc)
- [Kestrel options and limits, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/kestrel/options) (doc)
- [IHttpMaxRequestBodySizeFeature, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.http.features.ihttpmaxrequestbodysizefeature) (doc)
- [FormOptions, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.http.features.formoptions) (doc)
- [MultipartReader, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.webutilities.multipartreader) (doc)
- [Minimal API parameter binding (IFormFile, forms), Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding) (doc)
- [Results.File, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.http.results.file) (doc)
- [FileResult.EnableRangeProcessing, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.mvc.fileresult.enablerangeprocessing) (doc)
- [ContentDispositionHeaderValue, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.net.http.headers.contentdispositionheadervalue) (doc)
- [RFC 9110, HTTP Semantics (Range, If-Range, Expect), IETF](https://datatracker.ietf.org/doc/html/rfc9110) (doc)
- [RFC 6266, Content-Disposition in HTTP, IETF](https://datatracker.ietf.org/doc/html/rfc6266) (doc)
- [RFC 8187, Character Set and Language Encoding for HTTP Header Parameters, IETF](https://datatracker.ietf.org/doc/html/rfc8187) (doc)
- [RFC 7578, Returning Values from Forms: multipart/form-data, IETF](https://datatracker.ietf.org/doc/html/rfc7578) (doc)
- [tus resumable upload protocol 1.0.0, tus.io](https://tus.io/protocols/resumable-upload) (doc)
- [tusdotnet, GitHub](https://github.com/tusdotnet/tusdotnet) (doc)
- [File Upload Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) (doc)
- [Uploading objects with presigned URLs, Amazon S3 User Guide](https://docs.aws.amazon.com/AmazonS3/latest/userguide/PresignedUrlUploadObject.html) (doc)
