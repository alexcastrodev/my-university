---
version: 1.1
updatedAt: 2026-12-24
title: Lendo XML e Múltiplos Resources no Spring Batch
summary: Como ler um XML grande um elemento por vez e vários arquivos como um só, e por que strict(true) impede um job de terminar com sucesso sem ler nada.
---
## Objective

Esta lição cobre dois casos: um XML grande, lido um elemento por vez, e uma pasta com vários arquivos, lidos como se fossem um só. No segundo, um caminho errado faz o job terminar com sucesso **sem ler nada.**

## Use Cases

- Importar um catálogo em XML que não cabe na memória.
- Processar, em um step, todos os arquivos que chegaram no dia.
- Continuar do arquivo certo depois de um erro.

## Deep Dive

Testei tudo com Spring Batch 6.1.

### XML, um elemento por vez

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

O `addFragmentRootElements` diz qual elemento é um item. O reader entrega um `<product>` por chamada, e o resto do arquivo fica no disco.

Você precisa de duas dependências, porque o Java não inclui mais o JAXB:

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

Testei o reinício: com chunks de 2 e um erro no item 4, a primeira execução gravou 2 itens. A segunda continuou do terceiro.

### Vários arquivos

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

Inicie com `input.files=file:./data/products-*.csv`. O reader percorre os arquivos na ordem dos nomes e salva em qual parou.

**O `strict(true)` é a linha mais importante.** Sem ele, quando nenhum arquivo combina com o padrão, o job termina como `COMPLETED` com zero itens, e só o log tem um aviso. Isso aconteceu no meu próprio teste: escrevi `file:m*.csv`, e ele não achou nada. Com `file:./m*.csv`, achou os dois arquivos.

### Saber de qual arquivo veio um item

Implemente `ResourceAware` no item. O reader chama `setResource` com o arquivo daquela linha. Isso ajuda muito quando alguém pergunta de onde veio um valor errado.

## Trade-offs

- **Não mude a pasta com o job rodando.** A posição é salva como "arquivo número 3, linha 500". Um arquivo novo muda os números, e o reinício continua no lugar errado. Mova os arquivos para uma pasta desta execução antes de iniciar.
- **Ele lê um arquivo por vez.** Para ler vários ao mesmo tempo, use partições (veja `spring-batch-partitioning`).
- **Não use o XStream com arquivos de terceiros.** Ele tem um histórico de falhas graves de segurança ao ler dados não confiáveis. O JAXB só lê as classes que você declara.
- **Um formato simples custa menos.** Se você puder escolher, um JSON por linha é mais fácil de ler, de cortar e de reiniciar do que um XML.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 5, "Reading data", sections 5.3-5.4, "Reading XML files" / "Reading file sets", p. 135-139 — doc
- [Spring Batch Reference — XML Item Readers and Writers (`StaxEventItemReader`)](https://docs.spring.io/spring-batch/reference/readers-and-writers/xml-reading-writing.html) — doc
- [Spring Batch Reference — Multi-File Input (`MultiResourceItemReader`)](https://docs.spring.io/spring-batch/reference/readers-and-writers/multi-file-input.html) — doc
