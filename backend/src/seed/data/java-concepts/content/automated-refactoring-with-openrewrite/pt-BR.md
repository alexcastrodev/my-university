---
version: 1.0
updatedAt: 2026-12-23
title: "Refatoração automática com OpenRewrite"
summary: "Um projeto foi do Spring Boot 2.7 com Java 8 ao Boot 4.0 com Java 25 em dois comandos, com os testes passando. E três comportamentos mudaram sem ninguém avisar. O que a ferramenta faz bem, e o que continua sendo seu."
---
## Objective

Aplicar a mesma mudança em milhares de arquivos, de um jeito repetível: atualizar um framework, trocar uma biblioteca, renomear uma API. E saber onde termina a responsabilidade da ferramenta, porque um projeto que compila não é um projeto que funciona igual.

## Use Cases

- Sair do Spring Boot 2 ou 3, do Java 8 ou do JUnit 4.
- Uma mudança em uma biblioteca interna usada por dezenas de serviços.
- Uma regra para a empresa inteira: "ninguém mais usa este método".

## Deep Dive

### Dois comandos

Um projeto pequeno em Spring Boot 2.7.18, Java 8 e JUnit 4:

```bash
mvn org.openrewrite.maven:rewrite-maven-plugin:run \
  -Drewrite.recipeArtifactCoordinates=org.openrewrite.recipe:rewrite-spring:RELEASE \
  -Drewrite.activeRecipes=org.openrewrite.java.spring.boot4.UpgradeSpringBoot_4_0
```

E depois o mesmo com `rewrite-migrate-java` e `org.openrewrite.java.migrate.UpgradeToJava25`.

| Receita | Tempo | Resultado |
|---|---|---|
| Spring Boot 4.0 | 58 s, com downloads | 3 arquivos alterados |
| Java 25 | 13 s | só o `pom.xml` |
| a segunda, de novo | 8 s | nenhuma mudança |

O projeto compilou e **todos os testes passaram**. Uma parte da diferença:

```diff
-import javax.servlet.http.HttpServletRequest;
+import jakarta.servlet.http.HttpServletRequest;

-    @RequestMapping(value = "/orders", method = RequestMethod.GET)
+    @GetMapping("/orders")

-        if (o instanceof NewOrder) {
-            NewOrder n = (NewOrder) o;
+        if (o instanceof NewOrder n) {

-        assertEquals("size", 0, controller.list(null).size());
+        assertEquals(0, controller.list(null).size(), "size");

-    @Test(expected = NullPointerException.class)
+    @Test
     public void rejectsNull() {
+        assertThrows(NullPointerException.class, () -> {

-spring.redis.host=cache
+spring.data.redis.host=cache
```

Veja o `assertEquals`: do JUnit 4 para o 5, a mensagem passou do primeiro para o último argumento. Isso não é buscar e substituir.

### Por que não é um `sed`

O OpenRewrite monta uma árvore do código com os **tipos resolvidos**, e com os espaços e comentários guardados (eles chamam de *Lossless Semantic Tree*). Por isso ele sabe a diferença entre dois métodos de mesmo nome:

```yaml
# rewrite.yml, na raiz do projeto
type: specs.openrewrite.org/v1beta/recipe
name: com.example.RenameCustomerName
displayName: Rename Customer.getNome
description: Rename Customer.getNome to getName.
recipeList:
  - org.openrewrite.java.ChangeMethodName:
      methodPattern: com.example.Customer getNome()
      newMethodName: getName
```

```java
m.put("customer", new Customer().getNome());   // virou getName()
m.put("city", new City().getNome());           // intacto: é outra classe
```

Um `sed` teria mudado os dois, e também o comentário que citava `getNome`. E a formatação do que não mudou fica idêntica, o que torna o diff possível de revisar.

Uma **receita** é isso: um passo, ou uma lista de outras receitas. `UpgradeSpringBoot_4_0` é uma lista com muitas menores dentro.

### O que mudou sem avisar

A mesma aplicação, antes e depois, com o build verde nas duas:

| Requisição | Boot 2.7 | Boot 4.0 |
|---|---|---|
| `GET /orders/` (com barra no fim) | 200 | **404** |
| um `Date` no JSON | `1970-01-01T00:00:00.000+00:00` | `1970-01-01T00:00:00.000Z` |
| `{"qty": null}` em um campo `int` | 200, com zero | **400** |

Nenhuma das três é um bug, nem do Spring nem da ferramenta: são decisões documentadas das versões novas. Mas nenhum teste do projeto as cobria, e o cliente que chama com a barra no fim descobre em produção.

A receita muda o **código**. O **comportamento** continua sendo responsabilidade sua:

1. Antes de migrar, grave as respostas reais dos principais endpoints (veja `strangler-fig-and-characterization-tests`).
2. Leia o guia de migração procurando o que muda **sem** erro de compilação.
3. Compare as respostas depois.

### Como usar em um projeto de verdade

1. **Comece com o build verde e o repositório limpo.** A ferramenta precisa compilar para resolver os tipos. Uma classe que ela não consegue resolver é ignorada sem muito barulho.
2. **`dryRun` primeiro.** Ele escreve `target/rewrite/rewrite.patch` e não muda nada.
3. **Uma receita por commit**, com o nome da receita na mensagem. Se algo der errado na revisão, você desfaz e roda de novo. Ninguém resolve conflito à mão em código gerado.
4. **Ajustes manuais em commits separados.** Quem revisa precisa saber o que uma pessoa escreveu.
5. **Uma versão por vez.** Do 2.7 para o 3.5, deploy, e depois o 4.0. A receita consegue pular, mas se algo quebrar, você não saberá qual versão causou.

Leia com atenção o diff do `pom.xml`. Aqui, ela acrescentou a dependência direta de `jakarta.servlet-api` e, na receita do Java 25, a configuração do agente do Mockito no Surefire. As duas são razoáveis, e nenhuma foi pedida.

### Muitos repositórios

O ganho cresce com a quantidade. Para 40 serviços, um script clona cada um, roda a receita e abre um PR, e os testes de cada repositório dizem quais precisam de uma pessoa.

É também um jeito melhor de publicar uma mudança que quebra uma biblioteca interna: junto com a versão 2, entregue a receita que leva da 1 para a 2. Quem escreve a biblioteca sabe o que mudou, e faz o trabalho uma vez só.

### Como verificação

```bash
mvn org.openrewrite.maven:rewrite-maven-plugin:dryRun \
  -Drewrite.activeRecipes=com.example.RenameCustomerName \
  -DfailOnDryRunResults=true
```

No CI, ele falha se alguém trouxer de volta o que a receita tirou. A propriedade não tem o prefixo `rewrite.`: com o prefixo, ela foi ignorada e o build passou. Escolha poucas regras: uma verificação que reescreve o estilo do time inteiro gera mais discussão que valor.

## Trade-offs

- **Automático não quer dizer sem revisão.** A maior parte é mecânica, e o pouco que importa fica escondido no meio. É por isso que vale separar os commits.
- **Escrever uma receita em Java dá trabalho.** Para uma mudança em 15 lugares, a IDE resolve em segundos. Compensa acima de uma centena, ou com vários repositórios.
- **Reflexão, strings e SQL não têm tipos.** Um nome de classe em um XML ou em um `Class.forName` pode ficar para trás.
- **O `RELEASE` no comando** traz a mais nova a cada vez. Em um script usado por várias pessoas, fixe a versão, para todos gerarem o mesmo diff.
- **Confira a licença.** O núcleo é Apache, mas muitas receitas estão sob a Moderne Source Available License: ela permite aplicá-las ao seu código, e restringe vender um produto baseado nelas.

## Documentation Links

- [OpenRewrite: Lossless Semantic Trees](https://docs.openrewrite.org/concepts-and-explanations/lossless-semantic-trees) - doc
- [OpenRewrite: Maven plugin](https://docs.openrewrite.org/reference/rewrite-maven-plugin) - doc
- [Spring Boot 4.0 Migration Guide](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide) - doc
- [OpenRewrite: Licensing](https://docs.openrewrite.org/licensing/openrewrite-licensing) - doc
