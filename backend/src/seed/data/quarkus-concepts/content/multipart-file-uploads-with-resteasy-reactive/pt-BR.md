---
version: 1.1
updatedAt: 2026-12-24
title: "Uploads de Arquivo Multipart com RESTEasy Reactive"
summary: "Um arquivo HTML com um script disse que era uma imagem PNG, e o Quarkus acreditou. Como receber arquivos, quais limites existem por padrão, e o que conferir antes de guardar."
---
## Objective

Receber uma foto junto com outros dados do formulário exige um método:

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
        String name = UUID.randomUUID().toString();          // nunca o nome enviado pelo usuário
        Files.copy(file.uploadedFile(), java.nio.file.Path.of("/data/photos", name));
    }
}
```

Funciona. Mas não confie no que chega. Mandei um **HTML com um script**, dizendo que era uma imagem:

| O que o Quarkus mostrou | Valor |
|---|---|
| `file.contentType()` | `image/png` |
| O conteúdo de verdade | `<script>alert(1)</script>` |

O tipo é só o que quem enviou escreveu. Esta lição mostra como receber, os limites, e o que conferir.

## Use Cases

- Enviar uma foto de perfil ou um documento.
- Importar uma planilha.
- Um formulário com arquivos e dados na mesma requisição.

## Deep Dive

Rodei tudo com Quarkus 4.0, mandando arquivos com o `curl`.

### Cada parte

| Parâmetro | Recebe |
|---|---|
| `@RestForm String` | Um campo comum |
| `@RestForm FileUpload` | Um arquivo |
| `@RestForm @PartType(APPLICATION_JSON) Info` | Uma parte em JSON, já convertida |
| `@RestForm(FileUpload.ALL) List<FileUpload>` | Todos os arquivos |

Se o arquivo não vem, o parâmetro é `null`. Não há erro automático.

### O arquivo é temporário

O Quarkus guarda o arquivo em uma pasta temporária, e o apaga ao responder. Olhei depois, e ele não existia mais. Copie **dentro** do método. Se você deixar para uma tarefa que roda depois, ela não vai encontrar nada.

### Limites

| O que mandei | Resposta |
|---|---|
| Arquivo de 3 KB | 200 |
| Campo de texto de 3 KB | **413** |
| Arquivo de 11 MB | **413** |

São dois limites diferentes:

```properties
# a requisição inteira: 10 MB por padrão
quarkus.http.limits.max-body-size=50M
# cada campo de texto: 2 KB por padrão
quarkus.http.limits.max-form-attribute-size=1M
```

O segundo só vale para campos, e não para arquivos. É o que surpreende: um comentário um pouco maior já falha. Depois de aumentar os dois, ambos passaram.

### Antes de guardar um arquivo

- **Crie você o nome.** Mandei o nome `../../etc/x.png`, e ele chegou como `x.png`. Mesmo assim, duas pessoas podem mandar `foto.png`, e uma apagaria a da outra.
- **Olhe o conteúdo**, e não o tipo enviado. Um PNG começa com bytes fixos, e uma biblioteca como o Apache Tika os reconhece.
- **Guarde fora da pasta do site**, e entregue com `Content-Disposition: attachment`. Assim, um HTML não roda no navegador de alguém.
- **Exija login**, e limite quantos cada pessoa pode mandar.

## Trade-offs

- **Arquivos grandes passam pela sua aplicação**: para vídeos, é melhor o navegador mandar direto ao armazenamento (S3, por exemplo), com um endereço temporário.
- **Aumentar o limite vale para todos**: o valor conta para a aplicação inteira, e não só para esta rota.
- **Para só JSON, não use multipart**: um corpo normal é mais simples.

## Documentation Links

- [Guia Quarkus REST: seção de dados de formulário multipart](https://quarkus.io/guides/rest) (doc)
