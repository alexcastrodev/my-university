---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Apply the same change to thousands of files, in a repeatable way: upgrade a framework, replace a library, rename an API. And know where the tool's responsibility ends, because a project that compiles is not a project that works the same.

## Use Cases

- Leaving Spring Boot 2 or 3, Java 8 or JUnit 4.
- A change of an internal library used by dozens of services.
- A rule for the whole company: "nobody uses this method any more".

## Deep Dive

### Two commands

A small project in Spring Boot 2.7.18, Java 8 and JUnit 4:

```bash
mvn org.openrewrite.maven:rewrite-maven-plugin:run \
  -Drewrite.recipeArtifactCoordinates=org.openrewrite.recipe:rewrite-spring:RELEASE \
  -Drewrite.activeRecipes=org.openrewrite.java.spring.boot4.UpgradeSpringBoot_4_0
```

And then the same with `rewrite-migrate-java` and `org.openrewrite.java.migrate.UpgradeToJava25`.

| Recipe | Time | Result |
|---|---|---|
| Spring Boot 4.0 | 58 s, with downloads | 3 files changed |
| Java 25 | 13 s | only the `pom.xml` |
| the second one, again | 8 s | no change |

The project compiled and **all the tests passed**. Part of the difference:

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

Look at the `assertEquals`: from JUnit 4 to 5 the message went from first to last argument. This is not search and replace.

### Why it is not a `sed`

OpenRewrite builds a tree of the code with the **types resolved**, and with the spaces and comments kept (they call it *Lossless Semantic Tree*). So it knows the difference between two methods with the same name:

```yaml
# rewrite.yml, in the root of the project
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
m.put("customer", new Customer().getNome());   // became getName()
m.put("city", new City().getNome());           // untouched: it is another class
```

A `sed` would have changed both, and also the comment that mentioned `getNome`. And the formatting of what was not changed stays identical, which makes the diff possible to review.

A **recipe** is this: one step, or a list of other recipes. `UpgradeSpringBoot_4_0` is a list with many smaller ones inside.

### What changed without warning

The same application, before and after, with the build green in both:

| Request | Boot 2.7 | Boot 4.0 |
|---|---|---|
| `GET /orders/` (with a slash at the end) | 200 | **404** |
| a `Date` in the JSON | `1970-01-01T00:00:00.000+00:00` | `1970-01-01T00:00:00.000Z` |
| `{"qty": null}` in an `int` field | 200, with zero | **400** |

None of the three is a bug, neither in Spring nor in the tool: they are documented decisions of the new versions. But no test of the project covered them, and the client that calls with a slash at the end finds out in production.

The recipe changes the **code**. The **behavior** is still your responsibility:

1. Before migrating, record the real answers of the main endpoints (see `strangler-fig-and-characterization-tests`).
2. Read the migration guide, looking for what changes **without** a compilation error.
3. Compare the answers afterwards.

### How to use it on a real project

1. **Start with a green build and a clean repository.** The tool needs to compile to resolve the types. A class it cannot resolve is ignored without much noise.
2. **`dryRun` first.** It writes `target/rewrite/rewrite.patch` and changes nothing.
3. **One recipe per commit**, with the name of the recipe in the message. If something goes wrong in the review, you undo and run again. Nobody resolves conflicts by hand in generated code.
4. **Manual adjustments in separate commits.** The reviewer needs to know what a person wrote.
5. **One version at a time.** From 2.7 to 3.5, deploy, and then 4.0. The recipe can jump, but if something breaks, you will not know which version caused it.

Read the diff of the `pom.xml` with attention. Here it added the direct dependency on `jakarta.servlet-api`, and in the Java 25 recipe, the configuration of the Mockito agent in Surefire. Both are reasonable, and neither was asked for.

### Many repositories

The gain grows with the quantity. For 40 services, a script clones each one, runs the recipe and opens a PR, and the tests of each repository say which ones need a person.

It is also a better way to publish a change that breaks an internal library: together with the version 2, deliver the recipe that takes from 1 to 2. Whoever writes the library knows what changed, and does the work once.

### As a check

```bash
mvn org.openrewrite.maven:rewrite-maven-plugin:dryRun \
  -Drewrite.activeRecipes=com.example.RenameCustomerName \
  -DfailOnDryRunResults=true
```

In CI, it fails if someone brings back what the recipe removed. The property has no `rewrite.` prefix: with the prefix, it was ignored and the build passed. Choose few rules: a check that rewrites the style of the whole team creates more discussion than value.

## Trade-offs

- **Automatic does not mean without review.** Most of it is mechanical, and the little that matters is hidden in the middle. That is why it is worth separating the commits.
- **Writing a recipe in Java takes effort.** For a change in 15 places, the IDE does it in seconds. It pays off above a hundred, or with several repositories.
- **Reflection, strings and SQL do not have types.** A class name in an XML or in a `Class.forName` may be left behind.
- **`RELEASE` in the command** brings the newest one each time. In a script used by several people, fix the version, so that everyone generates the same diff.
- **Check the license.** The core is Apache, but many recipes are under the Moderne Source Available License: it allows applying them to your code, and restricts selling a product based on them.

## Documentation Links

- [OpenRewrite: Lossless Semantic Trees](https://docs.openrewrite.org/concepts-and-explanations/lossless-semantic-trees) - doc
- [OpenRewrite: Maven plugin](https://docs.openrewrite.org/reference/rewrite-maven-plugin) - doc
- [Spring Boot 4.0 Migration Guide](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide) - doc
- [OpenRewrite: Licensing](https://docs.openrewrite.org/licensing/openrewrite-licensing) - doc
