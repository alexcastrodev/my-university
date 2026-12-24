---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

ASP.NET Core has two ways to deliver the files of the `wwwroot` folder. I asked both for the same CSS:

| | `UseStaticFiles` | `MapStaticAssets` |
|---|---|---|
| Size that travels | 23,292 bytes | **741 bytes** |
| Can the browser keep it for a year? | You configure it | Yes, with the special name |
| A file copied later | Delivers it | **404** |

(My CSS is very repetitive. In a real one, the difference is smaller, but it exists.)

`MapStaticAssets` prepares everything when publishing. This lesson shows what it does, and when the old one is still necessary.

## Use Cases

- Making a site load faster, without another tool.
- Avoiding the client seeing the old CSS after an update.
- Delivering files sent by the users.

## Deep Dive

I published and tested on .NET 10.0.16 and 11.0.1, with the same results.

### Turning it on

```csharp
app.MapStaticAssets();
```

When publishing, each file gains compressed versions:

```text
app.css        23292 bytes
app.css.gz      1505 bytes
app.css.br       741 bytes
```

The server chooses the smallest one that the browser accepts. As it is already ready, it does not use the processor in each request.

### Two names for the same file

| Address | What the browser does |
|---|---|
| `/app.css` | Asks every time whether it changed. If not, it receives a `304`, without content |
| `/app.1yorcq15ut.css` | Keeps it for **one year**, without asking |

The strange piece comes from the content. If the CSS changes, the name changes, and nobody sees the old version.

In Razor Pages, MVC and Blazor, the ready template already uses this name. In an HTML written by hand, you link to `app.css`, and stay with the first behavior.

### The file that exists and gives 404

`MapStaticAssets` only knows what existed when publishing. I copied a file into the folder afterwards:

```text
GET /late.txt     404
GET /             404   (index.html exists)
GET /index.html   200
```

It also does not look for `index.html` when somebody asks for `/`. For both cases, use the two together:

```csharp
app.UseDefaultFiles();    // "/" becomes "/index.html"
app.UseStaticFiles();     // looks at the disk
app.MapStaticAssets();    // the prepared ones
```

Now everything answered 200, and `app.css` continued with 741 bytes.

### Files of the users

Do not put them in `wwwroot`. Use another folder, with its own address:

```csharp
app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = new PhysicalFileProvider("/data/uploads"),
    RequestPath = "/uploads"
});
```

**Everything there is public.** If only the owner can see a file, deliver it through a route that checks the login.

## Trade-offs

- **`MapStaticAssets` is the right choice for what is in your project.** The old one is for what arrives later.
- **Images do not gain from it**: JPG and PNG are already compressed.
- **Thousands of files consume memory**, because the list stays loaded. In this case, consider a CDN.
- **A CDN in front** serves people who are far away faster. The names with the piece of the content work well with it.

## Documentation Links

- [Serve static files in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/static-files) (doc)
- [What's new in ASP.NET Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
- [Response compression in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/response-compression) (doc)
- [ASP.NET Core Blazor static files, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/fundamentals/static-files) (doc)
- [Cache-Control header, MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control) (doc)
