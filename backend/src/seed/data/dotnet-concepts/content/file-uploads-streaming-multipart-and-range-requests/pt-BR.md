---
version: 1.1
updatedAt: 2026-12-24
title: "Upload de Arquivos, Streaming Multipart e Range Requests"
summary: "Um arquivo de 500 MB gastou 1 GB de memória de um jeito, e 10 MB de outro. Como receber arquivos sem derrubar o servidor, por que nunca usar o nome mandado pelo cliente, e como deixar um vídeo pular para o meio."
---
## Objective

Para encher uma piscina, você pode carregar toda a água nos braços de uma vez, ou usar uma mangueira. Receber um arquivo é igual. Mandei 500 MB para o mesmo servidor de três jeitos:

| Como recebe | Memória usada | Disco temporário |
|---|---|---|
| Tudo na memória (`MemoryStream`) | **960 MB** | 0 |
| `IFormFile`, o jeito comum | 11 MB | 477 MB |
| Direto do corpo para o arquivo | 10 MB | 0 |

Com o primeiro, algumas pessoas mandando vídeos ao mesmo tempo derrubam o servidor.

## Use Cases

- Receber fotos, PDFs e vídeos.
- Deixar um player pular para o minuto 40 sem baixar tudo antes.
- Proteger-se de quem manda um arquivo malicioso.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### Arquivos pequenos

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

O `IFormFile` guarda o que passa de 64 KB em um arquivo temporário, e por isso a memória não cresce.

O `DisableAntiforgery` está certo quando o login vai por token. Se o seu login é por **cookie**, não o use: proteja o formulário com o token antifalsificação.

### Nunca confie no nome

Mandei um arquivo com o nome `/etc/passwd`, e juntei com a pasta da aplicação:

```text
Path.Combine("/tmp/data", "/etc/passwd")          ->  /etc/passwd
Path.Combine("/tmp/data", "../../etc/cron.d/x")   ->  /etc/cron.d/x
```

Saiu da pasta. Quem escolhe o nome escolheria **onde** gravar no seu servidor. Por isso, no exemplo, o nome é um `Guid` novo. Se você precisa do original, guarde-o no banco, só para mostrar.

### Nunca confie no tipo

Mandei um arquivo de texto dizendo que era `image/png`. O `file.ContentType` disse `image/png`: ele só repete o que o cliente escreveu.

O `DetectAsync` olha os primeiros bytes, que são uma assinatura de cada formato. Ajuda, mas não garante: um arquivo pode começar como imagem e carregar outra coisa. Então guarde os arquivos fora da pasta do site e, se são estranhos que os mandam, passe-os por um antivírus.

### O limite de tamanho

Por padrão, o ASP.NET Core aceita até 30 milhões de bytes (cerca de 28,6 MB). Mandei 31 milhões, e recebi **413**.

Mude por rota, com o `RequestSizeLimit`: pequeno para uma foto, grande só onde há vídeo. Para formulários, existe um segundo limite, de 128 MB, em `FormOptions.MultipartBodyLengthLimit`.

E lembre do proxy: o nginx recusa mais de 1 MB, se você não mudar o `client_max_body_size`.

### Arquivos grandes: a mangueira

```csharp
app.MapPost("/videos", [RequestSizeLimit(2_000_000_000)] async (HttpRequest request, CancellationToken ct) =>
{
    var name = $"{Guid.NewGuid():N}.mp4";
    await using var target = File.Create(Path.Combine(folder, name));
    await request.Body.CopyToAsync(target, ct);
    return Results.Ok(new { name });
});
```

Aqui não há formulário: o corpo do pedido **é** o arquivo. No navegador, `fetch("/videos", { method: "POST", body: file })` faz isso.

### Devolvendo o arquivo

```csharp
app.MapGet("/videos/{id:guid}", (Guid id) =>
{
    var path = Path.Combine(folder, $"{id:N}.mp4");
    return File.Exists(path)
        ? Results.File(path, "video/mp4", enableRangeProcessing: true)
        : Results.NotFound();
});
```

Com o `enableRangeProcessing`, o cliente pode pedir um pedaço. Em um arquivo de 1.000 bytes:

| Pedido | Resposta |
|---|---|
| Sem `Range` | 200, 1.000 bytes |
| `Range: bytes=0-99` | **206**, 100 bytes |
| `Range: bytes=950-` | 206, 50 bytes |
| `Range: bytes=2000-` | 416: esse pedaço não existe |

É o que deixa um vídeo pular para o meio, e um download continuar de onde parou. Sem a opção, ele sempre mandou tudo.

### Direto para o armazenamento

Se os arquivos vão para o S3 ou para o Azure Blob, o melhor é não passar pela sua API. Ela só assina um endereço com prazo de validade, e o navegador manda direto. Em um teste no .NET 10, 100 MB chegaram ao armazenamento, e a API recebeu 0 bytes.

### Quando a internet cai

Em um celular, um envio grande vai falhar no meio. O protocolo **tus** continua de onde parou, e o `tusdotnet` é uma biblioteca para ele. Testei no .NET 10: caiu com 42 de 105 MB, e só o resto foi enviado.

## Trade-offs

- **O disco local não é compartilhado.** Com dois servidores, a foto fica em um só. Use um armazenamento comum.
- **Quem manda devagar segura uma conexão.** Limite quantos envios cada pessoa pode fazer.
- **Apague o que sobrou.** Um envio que falhou no meio deixa um pedaço de arquivo na pasta.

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
