---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Find out whether the tests would notice a bug. Coverage says which lines ran. Mutation testing changes the code on purpose, one small defect at a time, and shows which defects no test noticed.

## Use Cases

- The coverage is at 100% and bugs still reach production.
- Reviewing the tests of a rule with money, limits or permissions.
- Deciding which test is missing, instead of writing more tests at random.

## Deep Dive

### 100% coverage, 36% of the defects found

```java
public long cost(long total, int kg, boolean member) {
    if (total < 0 || kg <= 0) throw new IllegalArgumentException("invalid order");
    if (total >= 10_000) return 0;      // free shipping
    long cost = 1_000 + kg * 50L;
    if (kg > 30) cost += 1_500;         // heavy
    if (member) cost = cost / 2;
    return cost;
}
```

```java
@Test void free()        { assertEquals(0, s.cost(20_000, 5, false)); }
@Test void paid()        { assertTrue(s.cost(5_000, 5, false) > 0); }
@Test void heavyMember() { assertTrue(s.cost(5_000, 40, true) > 0); }
@Test void invalid()     { /* assertThrows for both cases */ }
```

JaCoCo reports 11 of 11 lines and 10 of 10 branches. PIT reports:

```
Line Coverage (for mutated classes only): 11/11 (100%)
Generated 14 mutations Killed 5 (36%)
```

Nine defects survived. Among them: exchanging `kg * 50` for `kg / 50`, adding the heavy fee to nobody, and multiplying the member price by 2 instead of dividing. The tests run these lines, but `> 0` accepts almost any value.

### Vocabulary

- **Mutant**: a copy of the code with one small change, such as `>=` becoming `>`.
- **Killed**: some test failed. That is what we want.
- **Survived**: all the tests passed with the defect inside.
- **Test strength**: killed mutants over the mutants that some test executed.

### Setting it up

```xml
<plugin>
  <groupId>org.pitest</groupId>
  <artifactId>pitest-maven</artifactId>
  <version>1.31.1</version>
  <configuration>
    <targetClasses><param>com.shop.pricing.*</param></targetClasses>
    <mutationThreshold>80</mutationThreshold>
  </configuration>
  <dependencies>
    <dependency>
      <groupId>org.pitest</groupId>
      <artifactId>pitest-junit5-plugin</artifactId>
      <version>1.2.3</version>
    </dependency>
  </dependencies>
</plugin>
```

```
mvn test-compile org.pitest:pitest-maven:mutationCoverage
```

PIT changes the bytecode in memory, so it does not recompile the project for each mutant, and runs only the tests that pass through the changed line. With JUnit 5 or 6, the `pitest-junit5-plugin` is required.

### A survivor points to the missing test

| Survivor | Missing test |
|---|---|
| `>=` became `>` in the limit of 10,000 | exactly 10,000, and 9,999 |
| `>` became `>=` in the 30 kg | exactly 30, and 31 |
| `*` became `/` | compare the exact value |

One parameterized test, with the limits and the exact values, solves all of them:

```java
@ParameterizedTest
@CsvSource({
    "10000,  5, false,    0",
    " 9999,  5, false, 1250",
    " 5000, 30, false, 2500",
    " 5000, 31, false, 4050",
    " 5000, 40, true,  2250",
    "    0,  1, false, 1050" })
void cost(long total, int kg, boolean member, long expected) {
    assertEquals(expected, s.cost(total, kg, member));
}
```

Now PIT kills 14 of 14. The line coverage is the same 100% as before.

### In the pipeline

With `mutationThreshold`, the build fails:

```
Mutation score of 36 is below threshold of 80
```

Start with only one important package and with a limit a little below the current value.

### What the research says

Just et al. compared mutants with 357 real faults of 5 open source projects. The ability to detect mutants correlates with the ability to detect real faults, independently of the coverage.

Petrovic et al. describe how Google uses this at scale: it mutates **only the code changed in the review**, discards irrelevant mutants and limits the quantity per line. Nobody reads a report with thousands of survivors.

## Trade-offs

- **It takes time.** This class took 4 seconds. A whole system can take hours. Choose the packages with rules, and leave out controllers, configuration and DTOs.
- **100% is not a goal.** Some mutants are **equivalent**: the change does not alter any visible behavior, and no test can kill them.
- **It only works with fast and stable tests.** A test that fails sometimes kills mutants by chance (see `flaky-tests-causes-and-fixes`).
- **It does not find missing requirements.** If nobody wrote the rule, there is no line to mutate.

## Documentation Links

- [PIT: mutation testing for Java](https://pitest.org/) - doc
- [PIT: Maven quick start](https://pitest.org/quickstart/maven/) - doc
- [Just et al., "Are Mutants a Valid Substitute for Real Faults in Software Testing?", FSE 2014](https://doi.org/10.1145/2635868.2635929) - paper
- [Petrovic et al., "Practical Mutation Testing at Scale: A View from Google", IEEE TSE](https://doi.org/10.1109/tse.2021.3107634) - paper
