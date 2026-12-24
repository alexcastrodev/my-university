---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`FlatFileItemReader` reads a text file line by line and turns each line into an object. Real files have accents, commas inside the text and empty lines. This lesson shows what the reader does in each of these cases. Some give an error, and the worst ones **save wrong data without a warning.**

## Use Cases

- Import a CSV that another company sends.
- Read a bank file with columns of fixed size.
- Read a large JSON without loading everything into memory.

## Deep Dive

I tested everything with Spring Batch 6.1.

### A CSV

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

`names` gives a name to each position of the line, and `targetType` creates the record using these names. They must be the same as the names of the record, in the same quantity. The reader keeps only the current chunk in memory, and saves its position to allow a restart.

### What happens with imperfect files

| In the file | Result |
|---|---|
| `"Table, large"` | works: the comma inside the quotes is part of the text |
| `"say ""hi"""` | works: it becomes `say "hi"` |
| a line with a missing column | error: `expected 3 actual 2` |
| an empty line in the middle or at the end | error: `expected 3 actual 0` |
| a line break inside the quotes | error, by default |
| saved in ISO-8859-1, read as UTF-8 | **no error: `Pão` becomes `P�o`** |
| columns in a different order | **no error: the price goes to the `id`** |
| UTF-8 with BOM, without a header | **no error: the first `id` receives an invisible character** |

The last three deserve care. `names` does not look at the header: it only gives names to the positions.

- **Charset:** agree on it with who sends the file, and declare `encoding`.
- **Order:** compare the header with what you expect. `skippedLinesCallback` receives the lines that were skipped. Throw an exception if they are different.
- **Line break inside the quotes:** add `.recordSeparatorPolicy(new DefaultRecordSeparatorPolicy())`.

### Numbers with a decimal comma

In Brazil and Portugal, files use `1.234,56`. With `targetType`, this gives `NumberFormatException`. Convert it yourself:

```java
.delimited().delimiter(";")
.names("id", "name", "price")
.fieldSetMapper(fields -> new Product(
    fields.readString("id"),
    fields.readString("name"),
    new BigDecimal(fields.readString("price").replace(".", "").replace(",", "."))))
```

### Columns with a fixed size

Change `delimited()` to:

```java
.fixedLength()
.columns(new Range(1, 4), new Range(5, 14), new Range(15, 21))
.names("id", "name", "price")
```

The positions start at **1**, and include the last one. The spaces at the end come together: `name` arrived as `"Mesa      "`. Remove them with `strip()`.

### JSON

For a file with an array, `[{...}, {...}]`:

```java
new JsonItemReaderBuilder<Product>()
    .name("jsonReader")
    .resource(new FileSystemResource("products.json"))
    .jsonObjectReader(new JacksonJsonObjectReader<>(Product.class))
    .build();
```

For one object per line (NDJSON), this reader fails, because it requires an array. Use the line reader:

```java
new FlatFileItemReaderBuilder<Product>()
    .name("ndjsonReader")
    .resource(new FileSystemResource("products.ndjson"))
    .lineMapper((line, number) -> jsonMapper.readValue(line, Product.class))
    .build();
```

## Trade-offs

- **An empty file finishes as `COMPLETED`.** If this should not happen, check the number of items read in `afterStep` (see `spring-batch-execution-listeners`).
- **Keep `strict` on.** It is the default, and gives an error when the file does not exist. With `strict(false)`, the job finishes as `COMPLETED`, with a warning only in the log.
- **Skip bad lines with a limit.** Use `skip(FlatFileParseException.class)` and record each one (see `spring-batch-fault-tolerant-step-configuration`).
- **Prefer JSON or CSV to fixed columns** when you can choose. In the fixed format, a new column breaks everybody.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 5, "Reading data", sections 5.1-5.2, "Data reading concepts" / "Reading flat files", p. 117-135 — doc
- [Spring Batch Reference — Flat Files](https://docs.spring.io/spring-batch/reference/readers-and-writers/flat-files.html) — doc
- [Spring Batch Reference — JSON Item Reading and Writing](https://docs.spring.io/spring-batch/reference/readers-and-writers/json-reading-writing.html) — doc
