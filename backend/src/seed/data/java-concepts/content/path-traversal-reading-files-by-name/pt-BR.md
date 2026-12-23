---
version: 1.0
updatedAt: 2026-12-23
title: "Path traversal: ler arquivos pelo nome"
summary: "Cinco versões da mesma função contra cinco ataques, e só uma resistiu. Por que limpar o ../ criou o ataque, por que uma pasta vizinha passa no startsWith de texto, e como não precisar de nada disso."
---
## Objective

Um endpoint entrega faturas: `/files?name=invoice-10.pdf`. O código junta a pasta com o nome e devolve o arquivo. Alguém pede `../../etc/passwd`, e recebe.

O **path traversal** é uma das falhas mais antigas que existem, e continua aparecendo porque as correções óbvias não funcionam. Este conceito testa cinco versões da mesma função contra cinco ataques, e mostra qual resiste, e como não precisar de nenhuma.

## Use Cases

- **Downloads** em que o nome vem na URL.
- **Modelos, relatórios, traduções** escolhidos por um parâmetro.
- **Ferramentas e scripts** que recebem um caminho de outra pessoa.
- **Revisar código** que chama `resolve` ou `new File` com algo de fora.

## Deep Dive

### A falha

```java
Path file = Path.of("/data/uploads").resolve(name);
return Files.readString(file);
```

O `resolve` faz duas coisas que surpreendem:

- `..` sobe uma pasta, como no terminal.
- Se o nome é um caminho **absoluto**, ele **substitui** a base. `resolve("/etc/passwd")` é `/etc/passwd`. (O antigo `new File(base, name)` não faz isso: ele cola um no outro.)

### Cinco versões, cinco ataques

Há um arquivo secreto fora da pasta, outro na pasta vizinha `uploads-private`, e um link simbólico dentro de `uploads` que aponta para o secreto:

| Versão | `../secret.txt` | `....//secret.txt` | caminho absoluto | `../uploads-private/x.txt` | link |
|---|---|---|---|---|---|
| só `resolve` | **vazou** | não achou | **vazou** | **vazou** | **vazou** |
| tirando `../` do nome | não achou | **vazou** | **vazou** | não achou | **vazou** |
| `normalize` + `startsWith` de **texto** | bloqueou | não achou | bloqueou | **vazou** | **vazou** |
| `normalize` + `startsWith` de **`Path`** | bloqueou | não achou | bloqueou | bloqueou | **vazou** |
| a anterior + `toRealPath` | bloqueou | não achou | bloqueou | bloqueou | bloqueou |

Três lições nesta tabela:

- **Limpar o nome não funciona.** Tirar `../` de `....//` deixa exatamente `../`. A correção criou o ataque.
- **Comparar texto não é comparar pastas.** `/data/uploads-private` começa com `/data/uploads`. O `Path.startsWith` compara pasta por pasta, e não cai nessa. O `String.startsWith` cai.
- **O `normalize` não olha o disco.** Ele só resolve os `..` no papel. Quem sabe aonde um link leva é o `toRealPath`.

### A versão que resistiu

```java
static Path inside(Path base, String name) throws IOException {
    Path file = base.resolve(name).normalize();
    if (!file.startsWith(base)) throw new SecurityException("outside the folder");
    Path real = file.toRealPath();                                   // segue os links
    if (!real.startsWith(base.toRealPath())) throw new SecurityException("outside, by link");
    return real;
}
```

A `base` precisa ser absoluta e normalizada. O `toRealPath` precisa que o arquivo exista, então para **criar** um arquivo, aplique-o na pasta de cima.

O link só importa se alguém consegue criar links ali: uma pasta compartilhada, um ZIP ou um repositório extraído pelo usuário. Se só a sua aplicação escreve na pasta, a primeira conferência basta.

### Melhor: não receba um nome

O usuário não precisa saber o nome do arquivo no disco. Ele pede um **id**, e o banco diz o resto:

```java
var doc = repository.findByIdAndOwner(id, user.id()).orElseThrow(NotFoundException::new);
return Files.newInputStream(base.resolve(doc.storedName()));   // um nome que VOCÊ gerou
```

O `..` não tem por onde entrar. E o código responde a uma pergunta que a conferência do caminho nunca faz: **esta fatura é dele?** Sem isso, `invoice-11.pdf` está dentro da pasta certa, e é de outro cliente. Veja `object-level-authorization-and-idor`.

Para um conjunto pequeno e fixo, como modelos, use uma lista: `Map.of("invoice", "invoice.html", "receipt", "receipt.html")`. O que não está no mapa não existe.

## Trade-offs

- **A segunda barreira é o sistema operacional.** Uma aplicação que roda como usuário comum, em um contêiner com disco só de leitura, vaza muito menos quando o código falha.
- **Não conte com o servidor.** Muitos recusam `..` no caminho da URL, mas o parâmetro `?name=` costuma passar, e `%2e%2e%2f` chega já decodificado.
- **Há uma janela entre conferir e abrir.** Quem consegue escrever na pasta pode trocar o arquivo por um link nesse meio. Nesse caso, não compartilhe a pasta.
- **Não devolva o caminho na mensagem de erro.** `NoSuchFileException: /data/uploads/x` conta como o seu disco está organizado.
- **No Windows há outros casos**: `\\`, `C:` e nomes reservados. Se a aplicação roda lá, teste lá.
- **Para arquivos ZIP a regra é a mesma**, com limite de tamanho também: `reading-untrusted-xml-and-zip-files`.

## Documentation Links

- [CWE-22: Path Traversal](https://cwe.mitre.org/data/definitions/22.html) - doc
- [OWASP: Path Traversal](https://owasp.org/www-community/attacks/Path_Traversal) - doc
- [java.nio.file.Path, Java 25](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/file/Path.html) - doc
