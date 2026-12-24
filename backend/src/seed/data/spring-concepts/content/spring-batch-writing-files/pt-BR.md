---
version: 1.1
updatedAt: 2026-12-24
title: Escrevendo Arquivos no Spring Batch
summary: Como gravar arquivos CSV, JSON e divididos com o Spring Batch, por que o quoteCharacter gera um CSV inválido e como impedir que um job que falhou deixe um arquivo que parece pronto.
---
## Objective

O `FlatFileItemWriter` grava os itens em um arquivo de texto e sabe continuar depois de um erro. Esta lição mostra como usá-lo e dois problemas que aparecem em exportações reais: a opção que coloca aspas **gera um CSV inválido**, e um job que falhou deixa um arquivo que parece completo.

## Use Cases

- Exportar os produtos do dia para um parceiro.
- Gerar um JSON ou um arquivo com colunas fixas.
- Dividir uma exportação muito grande em arquivos menores.

## Deep Dive

Testei tudo com Spring Batch 6.1.

### Um CSV que aguenta dados reais

A forma mais curta é `.delimited().names("id", "name", "price")`. Ela junta os valores com uma vírgula, e nada mais:

| Nome do produto | O que gravou | Está certo? |
|---|---|---|
| `Mesa` | `1,Mesa,1` | sim |
| `Mesa, grande` | `1,Mesa, grande,1` | **não: virou 4 colunas** |
| `Tela 24", preta`, com `quoteCharacter("\"")` | `"2","Tela 24", preta","2"` | **não: a aspa interna não foi escapada** |

Em um CSV, uma aspa dentro do texto precisa ser dobrada. O `quoteCharacter` só coloca aspas em volta. Nenhum erro aparece: quem descobre o problema é quem lê o arquivo. Escreva a linha você mesmo:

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

Li esse arquivo de novo com o Spring Batch e com o módulo `csv` do Python. Vírgulas, aspas e quebras de linha chegaram intactas.

### Um erro no meio, e o reinício

Gravei 10 itens em chunks de 4, com um erro no segundo chunk:

| Momento | Conteúdo do arquivo |
|---|---|
| depois do erro | 1 a 4, e o rodapé |
| depois do reinício | 1 a 10, e o rodapé uma vez |

O writer mantém cada chunk na memória e só grava no disco no commit. No reinício, ele corta o arquivo na última posição salva e continua.

### Um arquivo que falhou parece pronto

Repare na primeira linha da tabela: o job **falhou**, e o arquivo está lá, com cabeçalho e rodapé. Outro programa pode coletá-lo sem saber.

Grave com outro nome e só renomeie no fim:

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

O `publish` só roda se o step anterior terminar. No meu teste, o `products.csv` não existia depois do erro e apareceu depois do reinício. Renomear no mesmo disco é imediato: ninguém vê metade de um arquivo.

### JSON e outros formatos

```java
new JsonFileItemWriterBuilder<Product>()
    .name("jsonWriter")
    .resource(new FileSystemResource("products.json"))
    .jsonObjectMarshaller(new JacksonJsonObjectMarshaller<>())
    .build();
```

Ele grava um array, e o arquivo continua válido depois de um erro e depois de um reinício. Para colunas fixas, use `.formatted().format("%-5s%-10s%08.2f")`. Para XML, existe o `StaxEventItemWriter`.

### Dividindo em vários arquivos

```java
new MultiResourceItemWriterBuilder<Product>()
    .name("splitWriter")
    .resource(new FileSystemResource("products.csv"))
    .itemCountLimitPerResource(10_000)
    .delegate(csvWriter)
    .build();
```

Ele cria `products.csv.1`, `products.csv.2` e assim por diante. Com um limite de 10 e chunks de 4, cada arquivo teve exatamente 10 linhas. Textos antigos dizem que a divisão só acontece entre chunks. Na versão 6, isso não é mais verdade.

## Trade-offs

- **O arquivo final precisa estar no mesmo disco do temporário.** Entre discos diferentes, o `ATOMIC_MOVE` dá erro.
- **Uma exportação vazia cria um arquivo vazio.** Se você prefere nenhum arquivo, use `shouldDeleteIfEmpty(true)` e adapte o step `publish`.
- **Cada execução nova apaga o arquivo anterior.** Coloque a data no nome para manter o histórico.
- **O `FlatFileItemWriter` não é seguro para várias threads.** Coloque-o dentro de um `SynchronizedItemStreamWriter` ou gere um arquivo por partição e junte todos no fim.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 6, "Writing data", sections 6.1-6.2, "Data-writing concepts" / "Writing files", p. 158-179 — doc
- [Spring Batch Reference — Flat Files (`FlatFileItemWriter`)](https://docs.spring.io/spring-batch/reference/readers-and-writers/flat-files.html) — doc
- [Spring Batch Reference — XML Item Readers and Writers (`StaxEventItemWriter`)](https://docs.spring.io/spring-batch/reference/readers-and-writers/xml-reading-writing.html) — doc
