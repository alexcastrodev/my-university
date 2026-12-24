---
version: 1.1
updatedAt: 2026-12-24
title: "OpenAPI Generator: Stubs de Servidor Quarkus com o Plugin Gradle"
summary: "Alguém mudou o contrato da API, e o código parou de compilar na mesma hora. Como gerar as interfaces de um serviço Quarkus a partir de um arquivo OpenAPI, com Gradle."
---
## Objective

A documentação da API diz uma coisa, e o código faz outra. Acontece quando os dois são escritos separadamente. A solução: escreva o **contrato** (um arquivo OpenAPI), e gere a interface Java a partir dele.

Você só implementa:

```java
public class ProductResource implements ProductsApi {
    @Override
    public Product getProduct(Long id) { return new Product().id(id).name("pen"); }

    @Override
    public void createProduct(Product product) { }
}
```

Depois coloquei um parâmetro `currency` no contrato, sem mexer no Java:

```text
error: ProductResource is not abstract and does not override
abstract method getProduct(Long,String) in ProductsApi
```

O código não compilou até eu resolver. Esta lição monta esse projeto.

## Use Cases

- Combinar a API com outro time antes de programar.
- Impedir que a documentação fique velha.
- Gerar as validações que já estão no contrato.

## Deep Dive

Rodei tudo com Quarkus 4.0, Gradle 9 e OpenAPI Generator 7.24.

### O contrato

```yaml
paths:
  /products/{id}:
    get:
      operationId: getProduct        # vira o nome do método
      tags: [Products]               # vira ProductsApi
      parameters:
        - {name: id, in: path, required: true, schema: {type: integer, format: int64}}
      responses:
        "200":
          description: ok
          content:
            application/json:
              schema: {$ref: "#/components/schemas/Product"}
components:
  schemas:
    Product:
      type: object
      required: [name]
      properties:
        id: {type: integer, format: int64}
        name: {type: string, minLength: 2}
        price: {type: number, minimum: 0}
```

### O build

```gradle
plugins {
    id 'java'
    id 'io.quarkus' version '4.0.2'
    id 'org.openapi.generator' version '7.24.0'
}

repositories { mavenCentral() }

dependencies {
    implementation enforcedPlatform('io.quarkus.platform:quarkus-bom:4.0.2')
    implementation 'io.quarkus:quarkus-rest-jackson'
    implementation 'io.quarkus:quarkus-hibernate-validator'
}

openApiGenerate {
    generatorName = 'jaxrs-spec'
    library = 'quarkus'
    inputSpec = file('specs/api.yaml').path
    outputDir = layout.buildDirectory.dir('generated').get().asFile.path
    apiPackage = 'com.example.api'
    modelPackage = 'com.example.model'
    configOptions = [
        interfaceOnly        : 'true',
        returnResponse       : 'false',
        useJakartaEe         : 'true',
        useSwaggerAnnotations: 'false',
        openApiNullable      : 'false'
    ]
}

sourceSets.main.java.srcDir layout.buildDirectory.dir('generated/src/gen/java')
compileJava.dependsOn 'openApiGenerate'
```

Dois detalhes fáceis de esquecer: `library = 'quarkus'` não funciona sozinho, pois o gerador se chama `jaxrs-spec`. E sem as duas últimas linhas, o código é gerado mas ninguém o compila.

### O que saiu

```java
@Path("/products")
public interface ProductsApi {
    @GET
    @Path("/{id}")
    @Produces({ "application/json" })
    @ResponseStatus(200)
    Product getProduct(@PathParam("id") Long id);
}
```

As regras do contrato viraram validação, sem eu escrever nada. Mandei um nome com uma letra e um preço negativo:

```text
400 Constraint Violation
  price: must be greater than or equal to 0
  name: size must be between 2 and 2147483647
```

### As opções que mais mudam

| Opção | Resultado |
|---|---|
| `interfaceOnly: 'true'` | Só interfaces. **Use sempre** |
| Sem ela | Classes com `return Response.ok().entity("magic!")`, e o seu código dentro de um arquivo gerado |
| `returnResponse: 'false'` | Devolve `Product`, que o compilador confere |
| `returnResponse: 'true'` | Devolve `Response`, que aceita qualquer coisa |
| `supportAsync` e `useMutiny` | Devolve `Uni<Product>`. O `useMutiny` sozinho não mudou nada |

## Trade-offs

- **O código gerado não é seu**: não edite nem faça commit dele. Ele é criado de novo a cada build.
- **O contrato vira um arquivo de código**: um erro nele quebra o build. Revise-o como código.
- **Ele confere o formato, e não o conteúdo**: você pode implementar tudo e devolver o produto errado. Os testes continuam necessários.
- **O caminho contrário também existe**: o Quarkus gera o arquivo OpenAPI a partir do Java. Se só o seu time usa a API, é mais simples.

## Documentation Links

- [OpenAPI Generator: Plugins (Maven, Gradle, Mill)](https://openapi-generator.tech/docs/plugins/) (doc)
- [OpenAPI Generator: referência do gerador jaxrs-spec](https://github.com/OpenAPITools/openapi-generator/blob/master/docs/generators/jaxrs-spec.md) (doc)
