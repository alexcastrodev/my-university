---
version: 1.1
updatedAt: 2026-12-24
title: "OpenAPI Generator: Geração de Código Contract-First com o Plugin Maven"
summary: Como o openapi-generator-maven-plugin transforma uma spec OpenAPI em interfaces de controller Spring e DTOs durante o build, usando generatorName=spring, a escolha de library e interfaceOnly mais o delegate pattern para manter a lógica escrita à mão fora do código gerado.
---
## Objective

O plugin Maven do OpenAPI Generator transforma uma especificação OpenAPI (YAML/JSON) em código-fonte Java — interfaces de controller, DTOs e stubs de client — durante o build do Maven, para que o contrato seja a única fonte de verdade em vez de DTOs escritos à mão que vão se desalinhando da API documentada.

## Use Cases

- Desenvolvimento API-first: a especificação OpenAPI é escrita (ou desenhada colaborativamente) antes de qualquer código Java, e tanto o formato do controller quanto os modelos de request/response são gerados a partir dela.
- Manter as classes de request/response de uma API pública perfeitamente sincronizadas com sua documentação publicada — os DTOs *são* a especificação, não um espelho manual dela.
- Gerar um client Java tipado para uma API de terceiros ou interna a partir do seu documento OpenAPI publicado, em vez de escrever chamadas `RestTemplate`/`WebClient` e DTOs na mão.
- Times grandes onde backend e frontend/consumidores concordam num contrato primeiro, e depois geram seus respectivos códigos de client/server independentemente a partir do mesmo arquivo.

## Deep Dive

### O contrato

Tudo começa neste arquivo, `src/main/resources/api.yaml`:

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

### O plugin, para o Spring Boot 4

O plugin roda antes da compilação. Testei esta configuração com o Spring Boot 4.2.1:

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

O projeto precisa só de `spring-boot-starter-webmvc` e `spring-boot-starter-validation`. O que cada opção faz:

| Opção | Efeito |
|---|---|
| `interfaceOnly` | gera a interface, e você escreve o controller |
| `skipDefaultInterface` | o compilador exige que você implemente toda operação |
| `useTags` | o nome da interface vem da tag: `PetApi` |
| `useSpringBoot4`, `useJackson3` | código para Spring Boot 4 e Jackson 3 |
| `documentationProvider=none`, `openApiNullable=false` | nenhuma biblioteca a mais |
| `useRecords` | modelos como records do Java |

Só com `interfaceOnly`, o código **não compilou**: as classes geradas usam anotações do Swagger, e o projeto não tem essa biblioteca.

### Você escreve só o controller

```java
@RestController
public class PetController implements PetApi {

    @Override
    public ResponseEntity<Pet> getPetById(Long petId) {
        return ResponseEntity.ok(new Pet(petId, "Rex"));
    }
}
```

Os caminhos, os parâmetros e a validação ficam na interface gerada.

### A validação pode responder 500 em vez de 400

O contrato diz `minimum: 1` para `petId`. Chamei `/pets/0` com duas configurações:

| `useSpringBuiltInValidation` | Resposta para `/pets/0` |
|---|---|
| `false`, o padrão | **500** |
| `true` | 400 |

Com `false`, a interface recebe `@Validated`. O erro vira uma `ConstraintViolationException`, que o Spring Boot não transforma em 400. Para o corpo de um `POST`, as duas configurações responderam 400.

**A resposta não é conferida.** Devolvi um pet com o nome `x`, que quebra o `minLength: 2`, e o client recebeu 200. Escreva um teste para as respostas.

### Quando o contrato muda, o build falha

Troquei o `operationId` de `getPetById` para `findPet`, e a compilação parou:

```
PetController is not abstract and does not override abstract method findPet(Long)
```

Esta é a maior vantagem: a diferença aparece no build, e não em produção.

### O lado do client

Com `<library>spring-http-interface</library>`, o mesmo contrato gera uma interface de client. O Spring cria a implementação:

```java
@Configuration
@ImportHttpServices(group = "pets", types = PetApi.class)
public class ClientConfig {
}
```

```properties
spring.http.serviceclient.pets.base-url=https://pets.example.com
```

Aqui, `PetApi` é a interface gerada para o client. Isso precisa de `spring-boot-starter-restclient`. Depois, receba `PetApi` no construtor e chame `getPetById(3L)`.

## Trade-offs

- **Nunca edite um arquivo gerado.** Acrescentei uma linha ao `PetApi.java`, e o build seguinte apagou. O seu código vai na classe que implementa a interface.
- **Você depende do gerador.** Uma versão nova pode mudar o código que ele cria. Fixe a versão do plugin, e leia a diferença quando atualizar.
- **O contrato precisa de cuidado.** Os nomes das operações viram os nomes dos métodos. Um `operationId` ruim vira uma API ruim em Java.
- **Não vale a pena para uma API interna pequena.** Se um só time escreve e chama, controllers e DTOs feitos à mão são mais simples.

## Documentation Links

- [OpenAPI Generator — Plugins (Maven, Gradle, Mill)](https://openapi-generator.tech/docs/plugins/) — doc
- [OpenAPI Generator — Spring generator reference](https://openapi-generator.tech/docs/generators/spring) — doc
