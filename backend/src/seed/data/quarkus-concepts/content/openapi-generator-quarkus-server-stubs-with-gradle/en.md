---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The documentation of the API says one thing, and the code does another. It happens when the two are written separately. The solution: write the **contract** (an OpenAPI file), and generate the Java interface from it.

You only implement:

```java
public class ProductResource implements ProductsApi {
    @Override
    public Product getProduct(Long id) { return new Product().id(id).name("pen"); }

    @Override
    public void createProduct(Product product) { }
}
```

Then I added a parameter `currency` to the contract, without touching the Java:

```text
error: ProductResource is not abstract and does not override
abstract method getProduct(Long,String) in ProductsApi
```

The code did not compile until I solved it. This lesson assembles this project.

## Use Cases

- Agreeing on the API with another team before programming.
- Preventing the documentation from becoming old.
- Generating the validations that are already in the contract.

## Deep Dive

I ran everything with Quarkus 4.0, Gradle 9 and OpenAPI Generator 7.24.

### The contract

```yaml
paths:
  /products/{id}:
    get:
      operationId: getProduct        # becomes the name of the method
      tags: [Products]               # becomes ProductsApi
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

### The build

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

Two details that are easy to forget: `library = 'quarkus'` does not work alone, since the generator is called `jaxrs-spec`. And without the last two lines, the code is generated but nobody compiles it.

### What came out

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

The rules of the contract became validation, without me writing anything. I sent a name with one letter and a negative price:

```text
400 Constraint Violation
  price: must be greater than or equal to 0
  name: size must be between 2 and 2147483647
```

### The options that change the most

| Option | Result |
|---|---|
| `interfaceOnly: 'true'` | Only interfaces. **Always use it** |
| Without it | Classes with `return Response.ok().entity("magic!")`, and your code inside a generated file |
| `returnResponse: 'false'` | Returns `Product`, which the compiler checks |
| `returnResponse: 'true'` | Returns `Response`, which accepts anything |
| `supportAsync` and `useMutiny` | Returns `Uni<Product>`. `useMutiny` alone changed nothing |

## Trade-offs

- **The generated code is not yours**: do not edit it nor commit it. It is created again at each build.
- **The contract becomes a source file**: a mistake in it breaks the build. Review it as code.
- **It checks the shape, and not the content**: you can implement everything and return the wrong product. Tests are still necessary.
- **The opposite path also exists**: Quarkus generates the OpenAPI file from the Java. If only your team uses the API, it is simpler.

## Documentation Links

- [OpenAPI Generator — Plugins (Maven, Gradle, Mill)](https://openapi-generator.tech/docs/plugins/) — doc
- [OpenAPI Generator — jaxrs-spec generator reference](https://github.com/OpenAPITools/openapi-generator/blob/master/docs/generators/jaxrs-spec.md) — doc
