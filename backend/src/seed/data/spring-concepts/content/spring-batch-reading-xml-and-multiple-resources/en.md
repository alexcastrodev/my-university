---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

This lesson covers two cases: a large XML, read one element at a time, and a folder with several files, read as if they were only one. In the second, a wrong path makes the job finish with success **without reading anything.**

## Use Cases

- Import an XML catalog that does not fit in memory.
- Process, in one step, all the files that arrived during the day.
- Continue from the correct file after an error.

## Deep Dive

I tested everything with Spring Batch 6.1.

### XML, one element at a time

```xml
<products>
  <product><id>1</id><name>Table</name><price>1.5</price></product>
  <product><id>2</id><name>Chair</name><price>0.9</price></product>
</products>
```

```java
@XmlRootElement(name = "product")
@XmlAccessorType(XmlAccessType.FIELD)
public class Product {
  String id;
  String name;
  BigDecimal price;
}

@Bean
Jaxb2Marshaller productMarshaller() {
  Jaxb2Marshaller marshaller = new Jaxb2Marshaller();
  marshaller.setClassesToBeBound(Product.class);
  return marshaller;
}

@Bean
StaxEventItemReader<Product> xmlReader(Jaxb2Marshaller productMarshaller) {
  return new StaxEventItemReaderBuilder<Product>()
      .name("xmlReader")
      .resource(new FileSystemResource("products.xml"))
      .addFragmentRootElements("product")
      .unmarshaller(productMarshaller)
      .build();
}
```

`addFragmentRootElements` says which element is an item. The reader gives one `<product>` for each call, and the rest of the file stays on the disk.

You need two dependencies, because Java no longer includes JAXB:

```xml
<dependency>
  <groupId>org.springframework</groupId>
  <artifactId>spring-oxm</artifactId>
</dependency>
<dependency>
  <groupId>org.glassfish.jaxb</groupId>
  <artifactId>jaxb-runtime</artifactId>
</dependency>
```

I tested the restart: with chunks of 2 and an error on item 4, the first execution wrote 2 items. The second continued from the third.

### Several files

```java
@Bean
@StepScope
MultiResourceItemReader<Product> allFiles(
    @Value("#{jobParameters['input.files']}") Resource[] files,
    FlatFileItemReader<Product> oneFile) {
  return new MultiResourceItemReaderBuilder<Product>()
      .name("allFiles")
      .resources(files)
      .delegate(oneFile)
      .strict(true)
      .build();
}
```

Start it with `input.files=file:./data/products-*.csv`. The reader goes through the files in the order of the names, and saves in which one it stopped.

**`strict(true)` is the most important line.** Without it, when no file matches the pattern, the job finishes as `COMPLETED` with zero items, and only the log has a warning. This happened in my own test: I wrote `file:m*.csv`, and it found nothing. With `file:./m*.csv`, it found the two files.

### Knowing which file an item came from

Implement `ResourceAware` in the item. The reader calls `setResource` with the file of that line. This helps a lot when somebody asks where a wrong value came from.

## Trade-offs

- **Do not change the folder while the job runs.** The position is saved as "file number 3, line 500". A new file changes the numbers, and the restart continues in the wrong place. Move the files to a folder of this execution before you start.
- **It reads one file at a time.** To read several at the same time, use partitions (see `spring-batch-partitioning`).
- **Do not use XStream with files from others.** It has a history of serious security flaws when it reads data that is not trusted. JAXB reads only the classes that you declare.
- **A simple format costs less.** If you can choose, one JSON per line is easier to read, to cut and to restart than an XML.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 5, "Reading data", sections 5.3-5.4, "Reading XML files" / "Reading file sets", p. 135-139 — doc
- [Spring Batch Reference — XML Item Readers and Writers (`StaxEventItemReader`)](https://docs.spring.io/spring-batch/reference/readers-and-writers/xml-reading-writing.html) — doc
- [Spring Batch Reference — Multi-File Input (`MultiResourceItemReader`)](https://docs.spring.io/spring-batch/reference/readers-and-writers/multi-file-input.html) — doc
