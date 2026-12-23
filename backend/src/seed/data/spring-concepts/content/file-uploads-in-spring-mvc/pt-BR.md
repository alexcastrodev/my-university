---
version: 1.0
updatedAt: 2026-12-23
title: "Upload de arquivos no Spring MVC"
summary: "Um arquivo de 300 MB derrubou o getBytes() por falta de memória, e o nome ../../etc/cron.d/x saiu da pasta de uploads. Como receber, conferir, guardar e devolver arquivos sem confiar no que o cliente declara."
---
## Objective

Receber arquivos sem esgotar a memória e sem confiar no que o cliente diz sobre eles. O nome, o tipo e o tamanho vêm de fora, e qualquer um dos três pode mentir.

## Use Cases

- Foto de perfil, importação de uma planilha, anexo de um documento.
- Arquivos grandes, de centenas de megabytes.
- Revisar a segurança de um upload que já existe.

## Deep Dive

### O básico

```java
@PostMapping("/documents")
DocumentId upload(@RequestParam MultipartFile file) throws IOException { ... }
```

```bash
curl -F file=@report.pdf https://.../documents
```

Os padrões do Spring Boot são pequenos, 1 MB por arquivo e 10 MB por requisição. Acima disso, a resposta é `413`. Aumente só o necessário:

```properties
spring.servlet.multipart.max-file-size=20MB
spring.servlet.multipart.max-request-size=25MB
```

O proxy na frente também tem um limite. No nginx é `client_max_body_size`, também de 1 MB.

### getBytes() coloca tudo na memória

Um arquivo de 300 MB, em uma JVM com `-Xmx160m`:

| Código | Resultado |
|---|---|
| `file.getBytes()` | `OutOfMemoryError: Java heap space`, resposta 500 |
| `file.transferTo(path)` | 200 em 0,7 s |

O `MultipartFile` já está no disco: o servidor grava ali o que passa do limite de memória. `transferTo` move ou copia. `getBytes` traz para o heap, e alguns usuários simultâneos derrubam a aplicação.

Se precisar ler o conteúdo, use `getInputStream()` e processe em pedaços.

### O nome pode ser um caminho

```java
Path.of("/data/uploads").resolve(file.getOriginalFilename())
```

Enviando `filename=../../etc/cron.d/x`, o resultado foi **`/etc/cron.d/x`**. É um path traversal: o atacante escolhe onde gravar.

Não tente limpar o nome. Gere o seu, e guarde o original só como texto no banco:

```java
var id = UUID.randomUUID();
file.transferTo(uploads.resolve(id.toString()));
repository.save(new Document(id, file.getOriginalFilename(), size));
```

### O tipo é uma declaração do cliente

Enviei um HTML com um script, dizendo que era `foto.png` do tipo `image/png`. `getContentType()` respondeu `image/png`. Os primeiros bytes diziam a verdade: `3c 73 63 72` é `<scr`.

```java
private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A};

static boolean isPng(MultipartFile file) throws IOException {
    try (var in = file.getInputStream()) {
        return Arrays.equals(in.readNBytes(PNG.length), PNG);
    }
}
```

Trabalhe com uma **lista de tipos aceitos**, nunca de proibidos. Para muitos formatos, o Apache Tika os reconhece. Mesmo assim, o começo pode estar certo e o resto ser malicioso. Para imagens, abrir e salvar de novo elimina o que não é imagem.

### Devolver o arquivo é onde o ataque acontece

Um HTML servido do seu domínio executa com a sessão de quem o abre. Ao entregar:

```java
return ResponseEntity.ok()
    .contentType(document.verifiedType())
    .header("X-Content-Type-Options", "nosniff")
    .header("Content-Disposition",
        ContentDisposition.attachment().filename(document.name(), UTF_8).build().toString())
    .body(resource);
```

`attachment` faz o navegador baixar em vez de abrir. Melhor ainda, sirva de outro domínio, sem cookies. E confira se o usuário pode ver **aquele** documento, não só se está logado.

### Arquivos grandes: não passe pela aplicação

Com armazenamento de objetos (S3 e compatíveis), gere uma **URL pré-assinada** e deixe o navegador enviar direto. A aplicação só autoriza e registra (veja `object-storage-and-direct-upload`).

Se precisar passar por ela, receba o corpo puro, sem `multipart`, e copie de um lado para o outro:

```java
@PutMapping("/documents/{id}/content")
void upload(@PathVariable UUID id, InputStream body) throws IOException {
    Files.copy(body, uploads.resolve(id.toString()));
}
```

Aqui os limites de `multipart` **não valem**: conte os bytes e pare.

### Antes de publicar

- Limite de tamanho, e de arquivos por usuário.
- Nome próprio, fora da pasta do site.
- Tipo conferido pelo conteúdo.
- Antivírus, se outras pessoas vão abrir.
- Uma tarefa que apaga os arquivos sem registro no banco, e vice-versa.

## Trade-offs

- **O disco local não sobrevive a um novo contêiner** nem é compartilhado por duas instâncias. Para qualquer coisa além de uma máquina, use armazenamento de objetos.
- **Guardar no banco** dá transação e um só backup, e serve para arquivos pequenos. Com os grandes, o backup e a replicação sofrem.
- **Conferir o conteúdo custa tempo.** Para verificações pesadas, aceite, marque como "em análise" e processe depois.
- **Arquivos compactados podem explodir.** Poucos kilobytes viram gigabytes quando abertos. Limite o tamanho descompactado.

## Documentation Links

- [Spring Framework: Multipart](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-methods/multipart-forms.html) - doc
- [OWASP: File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) - doc
