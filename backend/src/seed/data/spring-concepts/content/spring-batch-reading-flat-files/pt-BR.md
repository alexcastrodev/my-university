---
version: 1.1
updatedAt: 2026-12-24
title: Lendo Arquivos Flat no Spring Batch
summary: Como ler arquivos CSV, de colunas fixas e JSON com o Spring Batch, e o que acontece com charset errado, colunas trocadas, linhas vazias e vírgula decimal, caso a caso.
---
## Objective

O `FlatFileItemReader` lê um arquivo de texto linha por linha e transforma cada linha em um objeto. Arquivos reais têm acentos, vírgulas dentro do texto e linhas vazias. Esta lição mostra o que o reader faz em cada um desses casos. Alguns dão erro, e os piores **gravam dados errados sem aviso.**

## Use Cases

- Importar um CSV que outra empresa envia.
- Ler um arquivo de banco com colunas de tamanho fixo.
- Ler um JSON grande sem carregar tudo na memória.

## Deep Dive

Testei tudo com Spring Batch 6.1.

### Um CSV

```java
record Product(String id, String name, BigDecimal price) {}

@Bean
@StepScope
FlatFileItemReader<Product> productReader(@Value("#{jobParameters['input.file']}") String file) {
  return new FlatFileItemReaderBuilder<Product>()
      .name("productReader")
      .resource(new FileSystemResource(file))
      .encoding("UTF-8")
      .linesToSkip(1)
      .delimited()
      .names("id", "name", "price")
      .targetType(Product.class)
      .build();
}
```

O `names` dá um nome a cada posição da linha, e o `targetType` cria o record usando esses nomes. Eles precisam ser iguais aos nomes do record, na mesma quantidade. O reader mantém só o chunk atual na memória e salva a posição para permitir um reinício.

### O que acontece com arquivos imperfeitos

| No arquivo | Resultado |
|---|---|
| `"Mesa, grande"` | funciona: a vírgula dentro das aspas faz parte do texto |
| `"diz ""oi"""` | funciona: vira `diz "oi"` |
| uma linha com uma coluna a menos | erro: `expected 3 actual 2` |
| uma linha vazia no meio ou no fim | erro: `expected 3 actual 0` |
| uma quebra de linha dentro das aspas | erro, por padrão |
| salvo em ISO-8859-1, lido como UTF-8 | **sem erro: `Pão` vira `P�o`** |
| colunas em outra ordem | **sem erro: o preço vai para o `id`** |
| UTF-8 com BOM, sem cabeçalho | **sem erro: o primeiro `id` recebe um caractere invisível** |

Os três últimos merecem cuidado. O `names` não olha o cabeçalho: ele só dá nomes às posições.

- **Charset:** combine com quem envia o arquivo e declare o `encoding`.
- **Ordem:** compare o cabeçalho com o que você espera. O `skippedLinesCallback` recebe as linhas que foram puladas. Lance uma exceção se forem diferentes.
- **Quebra de linha dentro das aspas:** acrescente `.recordSeparatorPolicy(new DefaultRecordSeparatorPolicy())`.

### Números com vírgula decimal

No Brasil e em Portugal, os arquivos usam `1.234,56`. Com o `targetType`, isso dá `NumberFormatException`. Converta você mesmo:

```java
.delimited().delimiter(";")
.names("id", "name", "price")
.fieldSetMapper(fields -> new Product(
    fields.readString("id"),
    fields.readString("name"),
    new BigDecimal(fields.readString("price").replace(".", "").replace(",", "."))))
```

### Colunas de tamanho fixo

Troque `delimited()` por:

```java
.fixedLength()
.columns(new Range(1, 4), new Range(5, 14), new Range(15, 21))
.names("id", "name", "price")
```

As posições começam em **1** e incluem a última. Os espaços do final vêm junto: `name` chegou como `"Mesa      "`. Remova-os com `strip()`.

### JSON

Para um arquivo com um array, `[{...}, {...}]`:

```java
new JsonItemReaderBuilder<Product>()
    .name("jsonReader")
    .resource(new FileSystemResource("products.json"))
    .jsonObjectReader(new JacksonJsonObjectReader<>(Product.class))
    .build();
```

Para um objeto por linha (NDJSON), esse reader falha, porque exige um array. Use o reader de linhas:

```java
new FlatFileItemReaderBuilder<Product>()
    .name("ndjsonReader")
    .resource(new FileSystemResource("products.ndjson"))
    .lineMapper((line, number) -> jsonMapper.readValue(line, Product.class))
    .build();
```

## Trade-offs

- **Um arquivo vazio termina como `COMPLETED`.** Se isso não deveria acontecer, verifique a quantidade de itens lidos no `afterStep` (veja `spring-batch-execution-listeners`).
- **Mantenha o `strict` ligado.** Ele é o padrão e dá erro quando o arquivo não existe. Com `strict(false)`, o job termina como `COMPLETED`, com um aviso só no log.
- **Pule linhas ruins com um limite.** Use `skip(FlatFileParseException.class)` e registre cada uma (veja `spring-batch-fault-tolerant-step-configuration`).
- **Prefira JSON ou CSV a colunas fixas** quando puder escolher. No formato fixo, uma coluna nova quebra todo mundo.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 5, "Reading data", sections 5.1-5.2, "Data reading concepts" / "Reading flat files", p. 117-135 — doc
- [Spring Batch Reference — Flat Files](https://docs.spring.io/spring-batch/reference/readers-and-writers/flat-files.html) — doc
- [Spring Batch Reference — JSON Item Reading and Writing](https://docs.spring.io/spring-batch/reference/readers-and-writers/json-reading-writing.html) — doc
