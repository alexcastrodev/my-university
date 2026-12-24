---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The OpenAPI Generator Maven plugin turns an OpenAPI spec (YAML/JSON) into Java source — controller interfaces, DTOs, and client stubs — during the Maven build, so the contract is the single source of truth instead of hand-written DTOs drifting away from the documented API.

## Use Cases

- API-first development: the OpenAPI spec is written (or designed collaboratively) before any Java code, and both the controller shape and the request/response models are generated from it.
- Keeping a public API's request/response classes perfectly in sync with its published documentation — the DTOs *are* the spec, not a manual mirror of it.
- Generating a typed Java client for a third-party or internal API from its published OpenAPI document, instead of hand-rolling `RestTemplate`/`WebClient` calls and DTOs.
- Large teams where the backend and frontend/consumer teams agree on a contract first, then generate their respective client/server code independently from the same file.

## Deep Dive

### The contract

Everything starts from this file, `src/main/resources/api.yaml`:

```yaml
openapi: 3.0.3
info: { title: Pets, version: "1" }
paths:
  /pets/{petId}:
    get:
      tags: [pet]
      operationId: getPetById
      parameters:
        - name: petId
          in: path
          required: true
          schema: { type: integer, format: int64, minimum: 1 }
      responses:
        "200":
          description: ok
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Pet" }
components:
  schemas:
    Pet:
      type: object
      required: [name]
      properties:
        id: { type: integer, format: int64 }
        name: { type: string, minLength: 2 }
```

### The plugin, for Spring Boot 4

The plugin runs before the compilation. I tested this configuration with Spring Boot 4.2.1:

```xml
<plugin>
    <groupId>org.openapitools</groupId>
    <artifactId>openapi-generator-maven-plugin</artifactId>
    <version>7.28.0</version>
    <executions>
        <execution>
            <goals><goal>generate</goal></goals>
            <configuration>
                <inputSpec>${project.basedir}/src/main/resources/api.yaml</inputSpec>
                <generatorName>spring</generatorName>
                <apiPackage>com.example.api</apiPackage>
                <modelPackage>com.example.model</modelPackage>
                <configOptions>
                    <interfaceOnly>true</interfaceOnly>
                    <skipDefaultInterface>true</skipDefaultInterface>
                    <useTags>true</useTags>
                    <useSpringBoot4>true</useSpringBoot4>
                    <useJackson3>true</useJackson3>
                    <useSpringBuiltInValidation>true</useSpringBuiltInValidation>
                    <documentationProvider>none</documentationProvider>
                    <openApiNullable>false</openApiNullable>
                    <useRecords>true</useRecords>
                </configOptions>
            </configuration>
        </execution>
    </executions>
</plugin>
```

The project needs only `spring-boot-starter-webmvc` and `spring-boot-starter-validation`. What each option does:

| Option | Effect |
|---|---|
| `interfaceOnly` | generates the interface, and you write the controller |
| `skipDefaultInterface` | the compiler requires you to implement every operation |
| `useTags` | the name of the interface comes from the tag: `PetApi` |
| `useSpringBoot4`, `useJackson3` | code for Spring Boot 4 and Jackson 3 |
| `documentationProvider=none`, `openApiNullable=false` | no extra libraries |
| `useRecords` | models as Java records |

With only `interfaceOnly`, the code **did not compile**: the generated classes use annotations from Swagger, and the project does not have that library.

### You write only the controller

```java
@RestController
public class PetController implements PetApi {

    @Override
    public ResponseEntity<Pet> getPetById(Long petId) {
        return ResponseEntity.ok(new Pet(petId, "Rex"));
    }
}
```

The paths, the parameters and the validation are in the generated interface.

### The validation can answer 500 instead of 400

The contract says `minimum: 1` for `petId`. I called `/pets/0` with two configurations:

| `useSpringBuiltInValidation` | Answer to `/pets/0` |
|---|---|
| `false`, the default | **500** |
| `true` | 400 |

With `false`, the interface receives `@Validated`. The error becomes a `ConstraintViolationException`, which Spring Boot does not turn into a 400. For the body of a `POST`, the two configurations answered 400.

**The response is not checked.** I returned a pet with the name `x`, which breaks `minLength: 2`, and the client received 200. Write a test for the responses.

### When the contract changes, the build fails

I changed `operationId` from `getPetById` to `findPet`, and the compilation stopped:

```
PetController is not abstract and does not override abstract method findPet(Long)
```

This is the biggest advantage: the difference appears in the build, and not in production.

### The client side

With `<library>spring-http-interface</library>`, the same contract generates a client interface. Spring creates the implementation:

```java
@Configuration
@ImportHttpServices(group = "pets", types = PetApi.class)
public class ClientConfig {
}
```

```properties
spring.http.serviceclient.pets.base-url=https://pets.example.com
```

Here `PetApi` is the interface generated for the client. This needs `spring-boot-starter-restclient`. Then receive `PetApi` in the constructor and call `getPetById(3L)`.

## Trade-offs

- **Never edit a generated file.** I added a line to `PetApi.java`, and the next build erased it. Your code goes in the class that implements the interface.
- **You depend on the generator.** A new version can change the code that it creates. Fix the version of the plugin, and read the difference when you update it.
- **The contract needs care.** The names of the operations become the names of the methods. A bad `operationId` becomes a bad API in Java.
- **It is not worth it for a small internal API.** If only one team writes and calls it, controllers and DTOs written by hand are simpler.

## Documentation Links

- [OpenAPI Generator — Plugins (Maven, Gradle, Mill)](https://openapi-generator.tech/docs/plugins/) — doc
- [OpenAPI Generator — Spring generator reference](https://openapi-generator.tech/docs/generators/spring) — doc
