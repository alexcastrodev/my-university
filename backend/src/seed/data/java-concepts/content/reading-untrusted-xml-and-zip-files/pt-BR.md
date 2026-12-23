---
version: 1.0
updatedAt: 2026-12-23
title: "Ler XML e ZIP de terceiros com segurança"
summary: "No Java 25, três APIs de XML com a configuração padrão entregam um arquivo do servidor a quem mandar o documento certo. Um ZIP pode gravar fora da pasta. As poucas linhas que fecham cada ataque."
---
## Objective

Um cliente envia um pedido em XML, ou um ZIP com fotos. O código para ler tem cinco linhas, copiadas da documentação, e funciona.

O que pouca gente sabe é que os dois formatos podem **dar ordens** a quem lê. Um XML pode pedir ao parser que abra um arquivo do seu servidor. Um ZIP pode escolher onde os arquivos dele serão gravados. E os dois podem ser pequenos ao chegar e enormes ao abrir.

Este conceito roda os ataques no Java 25, com a configuração padrão, e mostra as poucas linhas que fecham cada um.

## Use Cases

- **Importar arquivos de clientes ou parceiros**: pedidos, notas fiscais, planilhas.
- **Formatos que são XML ou ZIP por dentro**: SVG, DOCX, XLSX, EPUB, SAML, RSS.
- **Revisar código antigo** que tem `DocumentBuilderFactory.newInstance()` ou `ZipInputStream`.

## Deep Dive

### XML que lê os seus arquivos

O XML permite definir atalhos, chamados **entidades**, no topo do documento. Uma entidade pode apontar para um arquivo ou para uma URL:

```xml
<!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]>
<order><customer>&x;</customer></order>
```

Lendo isso com cada uma das APIs do JDK, sem configurar nada:

| API | Resultado |
|---|---|
| `DocumentBuilderFactory` | **o conteúdo do arquivo** |
| `XMLInputFactory` (StAX) | **o conteúdo do arquivo** |
| `TransformerFactory` | **o conteúdo do arquivo** |

Se a aplicação devolve o valor, mostra em uma tela ou põe em uma mensagem de erro, o atacante lê o arquivo. Com um endereço `http://`, o seu servidor faz uma requisição na rede interna por ele. O ataque se chama **XXE**, *XML external entity*.

A defesa é recusar o `DOCTYPE`, de que quase nenhum documento real precisa:

```java
static Document parse(InputStream untrusted) throws Exception {
    var factory = DocumentBuilderFactory.newInstance();
    factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
    return factory.newDocumentBuilder().parse(untrusted);
}

XMLInputFactory stax = XMLInputFactory.newInstance();
stax.setProperty(XMLInputFactory.SUPPORT_DTD, false);
```

Com isso, o ataque vira uma exceção, e um documento normal continua sendo lido.

### Feche em todo lugar com uma opção

O problema da solução acima é que ela tem que ser lembrada em cada lugar, e há meia dúzia de fábricas. O Java 25 tem uma chave para o processo inteiro:

```bash
java -Djdk.xml.dtd.support=deny -jar app.jar
```

Repeti o ataque, com o código sem nenhuma proteção, e DOM e StAX recusaram o documento. O JDK também traz um arquivo mais rígido pronto, `conf/jaxp-strict.properties.template`, para usar com `-Djava.xml.config.file`: ele permite um `DOCTYPE` com entidades internas, e bloqueia as externas.

Essas opções são do parser **do JDK**. Se houver outro no classpath, como Xerces ou Woodstox, pode ser ele que responde, e ele tem as próprias configurações. Faça as duas coisas: a opção no processo, e a configuração no código que lê o que vem de fora.

### XML que cresce

Entidades podem usar outras entidades. Dez níveis, cada um repetindo o anterior dez vezes, transformam 546 bytes em 10 GB de texto. É o ataque *billion laughs*. O JDK já se defende:

```text
JAXP00010001: The parser has encountered more than "2500" entity expansions in this document
```

Recusar o `DOCTYPE` resolve este também.

### ZIP que grava fora da pasta

O nome de cada arquivo dentro de um ZIP é um texto livre. Nada impede que seja `../../app/config.yml`. Com o código que todo mundo escreve, `Files.copy(zip, target.resolve(entry.getName()))`, o arquivo `../fora.txt` foi gravado **fora** do destino. Se ele sobrescreve um script ou uma configuração, o atacante executa código. O nome é **zip slip**.

A versão completa, com os limites:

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

Resultados: um ZIP normal foi extraído. O que tinha `../x.txt` e o que tinha um caminho absoluto, `/tmp/abs.txt`, foram recusados, e nada foi gravado.

A comparação tem que ser entre objetos `Path`. Com texto, uma pasta vizinha passa:

```java
"/data/in-other/x".startsWith("/data/in");                    // true
Path.of("/data/in-other/x").startsWith(Path.of("/data/in"));  // false
```

### ZIP que cresce

Um arquivo com 1 GB de zeros comprime para cerca de 1 MB. O limite de tamanho do upload não vê isso. Então conte os bytes **enquanto descompacta**, como no código acima: ele parou em 100 MB.

Não confie no tamanho que o ZIP declara. Lendo como fluxo, `getSize()` devolveu `-1`, desconhecido, e em outros casos é um número escrito por quem criou o arquivo.

O `CREATE_NEW` está ali de propósito: ele recusa sobrescrever um arquivo que já existe.

### Antes dos dois

Se é você quem escolhe o formato, escolha um que não dá ordens. JSON não tem entidades e não abre arquivos. E rode a importação com poucas permissões: um processo que não consegue ler segredos não os entrega.

## Trade-offs

- **Recusar `DOCTYPE` quebra alguns documentos legítimos.** Formatos antigos e alguns de editoração usam. Para eles, use a configuração rígida, que bloqueia só o que é externo.
- **A opção para o processo inteiro pode surpreender uma biblioteca.** Ligue primeiro no ambiente de teste, com arquivos reais.
- **Os limites são seus.** 100 MB e 1.000 arquivos são um exemplo. Use o que o seu maior cliente legítimo envia, com alguma folga.
- **Se parar no meio, sobram arquivos.** Extraia em uma pasta temporária nova, e só mova no fim.
- **Isso não confere o que há dentro dos arquivos.** Uma foto pode ser um script com outro nome. Veja `file-uploads-in-spring-mvc`.

## Documentation Links

- [OWASP: XML External Entity Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/XML_External_Entity_Prevention_Cheat_Sheet.html) - doc
- [Oracle: JAXP Security Guide, Java 25](https://docs.oracle.com/en/java/javase/25/security/java-api-xml-processing-jaxp-security-guide.html) - doc
