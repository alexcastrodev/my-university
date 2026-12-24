---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A list of 2,000 products, asked to the same API with different settings:

| Setting | Size | Time |
|---|---|---|
| Without compression | 361 KB | 0.7 ms |
| With compression, default level | **35 KB** | 0.8 ms |
| With compression, **maximum** level | 25 KB | **376 ms** |

Ten times smaller, for almost nothing. But "maximum" was a trap: each request took 470 times longer.

This lesson shows how to turn it on, which level to use, and when compressing is dangerous.

## Use Cases

- An API with large lists, used on cell phones.
- An application in a container, without nginx or a CDN in front.
- Discovering why the answers arrive without compression.

## Deep Dive

I measured on Linux, with .NET 10.0.16 and 11.0.1, client and server on the same machine. On a real network, the smaller size saves much more time.

### Turning it on

```csharp
builder.Services.AddResponseCompression(o => o.EnableForHttps = true);   // see "Security"

var app = builder.Build();
app.UseResponseCompression();      // before the routes
```

The browser says which formats it understands, in the `Accept-Encoding` header, and the server chooses one:

| The browser accepts | .NET 10 sends | .NET 11 sends |
|---|---|---|
| `gzip, br` | Brotli (`br`) | Brotli |
| `gzip, br, zstd` | Brotli | **Zstandard** (`zstd`) |
| Nothing | Without compression | Without compression |

### Which level?

| Level | gzip | Brotli |
|---|---|---|
| `Fastest` (default) | 59 KB, 0.7 ms | 36 KB, 0.8 ms |
| `Optimal` | 38 KB, 1.7 ms | 34 KB, 1.3 ms |
| `SmallestSize` | 38 KB, 3.0 ms | 25 KB, **376 ms** |

Stay with the default. The maximum is for files that you compress only once, when publishing, as [MapStaticAssets](static-files-and-mapstaticassets) does.

The Zstandard of .NET 11, at its default, gave 35 KB in 0.6 ms: the best of the table.

### What is not compressed

- **Images and videos**: they are already compressed. My PNG went out untouched.
- **Types out of the list**: add yours in `MimeTypes`.
- **Small answers should not be, but are**: 11 bytes became **15**. There is no minimum size.

### Security

In HTTPS, the compression comes **turned off**. The reason is an attack called BREACH: if the same page has a secret **and** a text that the attacker chooses, the compressed size gives hints about the secret.

- A list of products: you can turn it on.
- A page with a form, that repeats what came in the URL: do not compress it.

If a proxy takes care of the HTTPS, the application sees only HTTP, and compresses even without `EnableForHttps`. The risk is the same.

### Do I need to do this?

If there is an nginx or a CDN in front, let it do it: it can keep the answer ready, and ignore the small ones. See who is compressing:

```bash
curl -s -D - -o /dev/null -H "Accept-Encoding: br" https://your-site/list
```

Look for `content-encoding: br`.

## Trade-offs

- **It uses the processor in each request.** Between two services on the same network, it may not be worth it.
- **Do it in only one place**, in the application or in the proxy.
- **If you use a cache in front**, check that it respects `Vary: Accept-Encoding`, which .NET sends. If not, somebody can receive a format that they do not understand.

## Lab

In this lab you get an API with four endpoints (370 KB of JSON, the same body as `application/x-ndjson`, an 11 byte JSON body and a 50 KB `image/png`) and no compression. You register the middleware, extend the MIME types, read the HTTPS decision from configuration and make the provider order configurable. The tests ask for each encoding and assert `Content-Encoding`, `Vary` and the size of what travels. The lab targets `net11.0` and needs the .NET 11 SDK. No Docker and no certificate: the tests play HTTPS by using an `https://localhost` base address.

**The scenario**

- `Program.cs`: the four endpoints and a generated catalog of 2,000 products.
- Two configuration keys: `Compression:EnableForHttps` and `Compression:PreferBrotli`, set by the tests.

**What you will do, step by step**

1. **Register compression (TODO-00).** HTTPS flag from the configuration, MIME types as the defaults plus `application/x-ndjson`, and Brotli then Gzip only when `PreferBrotli` is true.
2. **Add the middleware (TODO-01).** Put it before the endpoints.

**How you know you are done**

`dotnet test` is green. For each test you should be able to say who decided: the client's `Accept-Encoding`, the provider order, the MIME type list or the HTTPS flag. You should also be able to say why the 11 byte body grew.

**Optional challenges**

- **TODO-02:** write down two ways to leave small bodies uncompressed and pick one.
- **TODO-03:** set the Gzip level to `SmallestSize`, compare the size with the default and say what you paid.

**Prerequisites:** Minimal APIs, middleware order, what `Accept-Encoding` is and the .NET 11 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The starter compiles and the compression tests fail until you complete the TODOs.

## Documentation Links

- [Response compression in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/response-compression) (doc)
- [Breaking change: response compression always emits Vary: Accept-Encoding, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/breaking-changes/11/response-compression-always-vary) (doc)
- [RFC 8878: Zstandard Compression and the application/zstd Media Type](https://datatracker.ietf.org/doc/html/rfc8878) (doc)
- [BREACH (security exploit), Wikipedia](https://en.wikipedia.org/wiki/BREACH) (doc)
- [Vary header, MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Vary) (doc)
