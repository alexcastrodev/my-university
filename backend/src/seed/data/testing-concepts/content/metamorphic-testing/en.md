---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Test code whose correct answer you do not know. Instead of checking **the** result, check the relationship between **two** results: if I add a filter, the new list must be a part of the previous one. This is **metamorphic testing**.

## Use Cases

- Search, recommendation and sorting, where nobody knows the right list by heart.
- Calculations and simulations without an official value to compare.
- Machine learning models and calls to language models.

## Deep Dive

### The problem of the oracle

A common test needs an **oracle**: something that says what the right answer is. For `2 + 2` it is easy. For "search for shoe among 40 products, from 5 to 12 euros, page 2", the person writing the test ends up executing the code and copying the result. That test only says that the code continues doing what it did.

A **metamorphic relation** avoids the question. Change the input in a known way and say what must happen to the output.

### Five relations for a search

| Change in the input | What must happen |
|---|---|
| add a filter | the result is a subset of the previous one |
| divide the price range in two | the two parts add up to the whole, without repetition |
| write the text in uppercase | nothing changes |
| shuffle the stored data | nothing changes |
| ask page by page | the pages together are the full list |

In code, with random data and a fixed seed:

```java
@Test
void twoRangesAddUpToTheWhole() {
    for (int seed = 0; seed < 500; seed++) {
        var random = new Random(seed);
        var data = data(random);
        int cut = random.nextInt(20);

        var below = ids(all(data, new Query("", null, cut)));      // price < cut
        var above = ids(all(data, new Query("", cut, null)));      // price >= cut
        int sum = below.size() + above.size();
        below.addAll(above);

        assertEquals(sum, below.size(), "repeated, seed " + seed);
        assertEquals(ids(all(data, new Query("", null, null))), below, "missing, seed " + seed);
    }
}
```

No expected list was written. The seed in the message allows repeating the failure.

### Do they find bugs?

Three common bugs were placed in the search, one at a time. Each relation ran with 500 seeds:

| Relation | `<=` instead of `<` in the minimum | uppercase not ignored | sorting without a tiebreaker |
|---|---|---|---|
| filter gives a subset | 0 | 0 | 0 |
| two ranges add up | **441** | 0 | 0 |
| uppercase changes nothing | 0 | **500** | 0 |
| order of the data does not matter | 0 | 0 | **500** |
| pages together are the list | 0 | 0 | 0 |

Two lessons here:

- **Each relation sees one type of bug.** One is not enough, and the first idea (the subset) found none of the three.
- The bug of the third column is the famous "the same product appears on two pages": two products with the same price, and the database decides the order. The relation of the pages did not catch it because the data did not change between one page and another. Shuffling did.

### Where to look for relations

- **Adding**: one more filter, one more item in the cart.
- **Dividing and joining**: the total of the two halves is the total of the whole.
- **Changing what does not matter**: order, uppercase, spaces, time zone, unit.
- **Going and coming back**: `decode(encode(x))` equals `x`.
- **Doing it twice**: applying the discount again changes nothing.
- **Scaling**: twice the quantity, twice the price, if there is no progressive discount.

Ask someone from the business: "what can I change without the answer changing?". The answer becomes a test.

### With machine learning

There is no exact answer, but there are relations: exchanging the name of a person should not change the credit score, and rewriting the question with synonyms should not change the classification. Measure the **rate** of violations and place a limit, because the model will violate some.

### Difference from property-based testing

They are close. A property speaks about one execution ("the list is sorted"), and a metamorphic relation compares two or more. The generator of random data serves both.

## Trade-offs

- **It does not prove that the answer is right.** A search that always returns an empty list satisfies all five relations. Keep some examples with a known answer.
- **A wrong relation gives a false alarm.** "Double the quantity doubles the price" stops being true when a progressive discount appears. Confirm with the business.
- **At least two executions per test.** In slow code, reduce the number of seeds.
- **Finding good relations requires knowing the domain.** It is the difficult part, and also the most useful one.

## Documentation Links

- [Tsong Yueh Chen and others, "Metamorphic Testing: A Review of Challenges and Opportunities", ACM Computing Surveys, 2018](https://doi.org/10.1145/3143561) - paper
