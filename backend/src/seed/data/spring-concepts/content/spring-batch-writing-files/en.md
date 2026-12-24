---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`FlatFileItemWriter` writes the items to a text file and knows how to continue after an error. This lesson shows how to use it, and two problems that appear in real exports: the option that puts quotes **generates an invalid CSV**, and a job that failed leaves a file that looks complete.

## Use Cases

- Export the products of the day to a partner.
- Generate a JSON or a file with fixed columns.
- Divide a very large export into smaller files.

## Deep Dive

I tested everything with Spring Batch 6.1.

### A CSV that survives real data

The shortest form is `.delimited().names("id", "name", "price")`. It joins the values with a comma, and nothing else:

| Name of the product | What it wrote | Is it correct? |
|---|---|---|
| `Table` | `1,Table,1` | yes |
| `Table, large` | `1,Table, large,1` | **no: it became 4 columns** |
| `Screen 24", black`, with `quoteCharacter("\"")` | `"2","Screen 24", black","2"` | **no: the inner quote was not escaped** |

In a CSV, a quote inside the text must be doubled. `quoteCharacter` only puts quotes around it. No error appears: the problem is discovered by who reads the file. Write the line yourself:

```java
@Bean
FlatFileItemWriter<Product> csvWriter() {
  return new FlatFileItemWriterBuilder<Product>()
      .name("csvWriter")
      .resource(new FileSystemResource("products.csv.part"))
      .headerCallback(header -> header.write("id,name,price"))
      .lineAggregator(product -> Stream.of(product.id(), product.name(), product.price())
          .map(ExportConfiguration::quote)
          .collect(Collectors.joining(",")))
      .build();
}

static String quote(Object value) {
  String text = value == null ? "" : value.toString();
  return "\"" + text.replace("\"", "\"\"") + "\"";
}
```

I read this file again with Spring Batch and with the `csv` module of Python. Commas, quotes and line breaks arrived intact.

### An error in the middle, and the restart

I wrote 10 items in chunks of 4, with an error in the second chunk:

| Moment | Content of the file |
|---|---|
| after the error | 1 to 4, and the footer |
| after the restart | 1 to 10, and the footer once |

The writer keeps each chunk in memory and writes to the disk only in the commit. In the restart, it cuts the file at the last saved position and continues.

### A file that failed looks ready

Notice the first row of the table: the job **failed**, and the file is there, with a header and a footer. Another program can collect it without knowing.

Write with another name, and rename it only at the end:

```java
@Bean
Job exportProducts(JobRepository jobRepository, Step writeFile) {
  Step publish = new StepBuilder("publish", jobRepository)
      .tasklet((contribution, context) -> {
        Files.move(Path.of("products.csv.part"), Path.of("products.csv"),
            StandardCopyOption.ATOMIC_MOVE);
        return RepeatStatus.FINISHED;
      })
      .build();
  return new JobBuilder("exportProducts", jobRepository).start(writeFile).next(publish).build();
}
```

`publish` runs only if the previous step finishes. In my test, `products.csv` did not exist after the error, and appeared after the restart. Renaming on the same disk is immediate: nobody sees half of a file.

### JSON and other formats

```java
new JsonFileItemWriterBuilder<Product>()
    .name("jsonWriter")
    .resource(new FileSystemResource("products.json"))
    .jsonObjectMarshaller(new JacksonJsonObjectMarshaller<>())
    .build();
```

It writes one array, and the file continues valid after an error and after a restart. For fixed columns, use `.formatted().format("%-5s%-10s%08.2f")`. For XML, there is `StaxEventItemWriter`.

### Dividing into several files

```java
new MultiResourceItemWriterBuilder<Product>()
    .name("splitWriter")
    .resource(new FileSystemResource("products.csv"))
    .itemCountLimitPerResource(10_000)
    .delegate(csvWriter)
    .build();
```

It creates `products.csv.1`, `products.csv.2` and so on. With a limit of 10 and chunks of 4, each file had exactly 10 lines. Old texts say that the division happens only between chunks. In version 6, this is no longer true.

## Trade-offs

- **The final file must be on the same disk as the temporary one.** Between different disks, `ATOMIC_MOVE` gives an error.
- **An empty export creates an empty file.** If you prefer no file, use `shouldDeleteIfEmpty(true)`, and adapt the `publish` step.
- **Each new execution deletes the previous file.** Put the date in the name to keep the history.
- **`FlatFileItemWriter` is not safe for several threads.** Put it inside a `SynchronizedItemStreamWriter`, or generate one file for each partition and join them at the end.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 6, "Writing data", sections 6.1-6.2, "Data-writing concepts" / "Writing files", p. 158-179 — doc
- [Spring Batch Reference — Flat Files (`FlatFileItemWriter`)](https://docs.spring.io/spring-batch/reference/readers-and-writers/flat-files.html) — doc
- [Spring Batch Reference — XML Item Readers and Writers (`StaxEventItemWriter`)](https://docs.spring.io/spring-batch/reference/readers-and-writers/xml-reading-writing.html) — doc
