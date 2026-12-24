---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`0.1 + 0.2` gives `0.30000000000000004` in `float`. In money, this becomes a cent that nobody can explain. This lesson shows the size of the error, which type to use, and the two other places where cents disappear: rounding and splitting.

## Use Cases

- Choose the type of a price column.
- Discover why the total of the invoice differs by one cent.
- Split a value into installments.

## Deep Dive

I ran everything with PostgreSQL 17.

### The error, measured

I added 0.10 one million times. The correct value is 100,000:

| Type | Result |
|---|---|
| `real` | **100958.34** |
| `double precision` (`float8`) | 100000.00000133288 |
| `numeric(12,2)` | 100000.00 |
| `bigint`, in cents | 10000000 |

`real` was wrong by 958. `float8` was off by a little, but the comparison `0.1 + 0.2 = 0.3` is already **false**: a verification of "was everything paid?" fails.

The reason: `float` saves fractions in base 2, and 0.1 does not have an exact end in this base, just as 1/3 does not in ours.

```viz
type: moves
mark 0 | "0.1" is stored as 0.1000000000000000055511151231257827021181583404541015625, the nearest binary64 value, not the exact decimal.
mark 1 | "0.2" is stored as 0.200000000000000011102230246251565404236316680908203125, also not exact.
mark 2 | Adding the two stored approximations gives 0.3000000000000000444089209850062616169452667236328125, which prints as 0.30000000000000004, not 0.3.
---
0.1
0.2
sum
```

### And the speed?

In the sum of 1 million rows: `float8` 31 ms, `numeric` 43 ms, `bigint` 32 ms. The difference does not justify the risk.

### What to use

```sql
create table invoices (
  amount   numeric(12, 2) not null,
  currency char(3)        not null
);
```

- **`numeric(12, 2)`:** the default choice. It is exact, and easy to read.
- **`bigint` in cents:** used by payment APIs. It is exact and fast. Be careful with the currencies: the yen has no cents, and the Kuwaiti dinar has three places.
- **`money`:** avoid it. The format depends on the configuration of the server, and it does not save the currency.

For measurements, such as temperature or distance, `float8` is the correct type.

### Rounding: per item or in the total?

Three items of 0.10, with 23% tax:

| When to round | Tax |
|---|---|
| on each item | **0.06** |
| only in the total | **0.07** |

Both calculations are correct, and give different numbers. The law or the contract says which one to use. Write the rule in only one place, and save the calculated value, to not recalculate it differently later.

`round` also changes according to the type: `round(2.5)` is **3** in `numeric` and **2** in `float8`.

### Splitting

100 divided by 3 gives 33.33, and 3 × 33.33 = **99.99**. One cent disappeared. Calculate the last installment by subtraction:

```sql
select round(100 / 3.0, 2)             as first_two,   -- 33.33
       100 - 2 * round(100 / 3.0, 2)   as last_one;    -- 33.34
```

And be careful with integers: `7 / 2` is 3, and `7 / 2.0` is 3.5.

### In the application

The type must be exact along the entire path. In Java, use `BigDecimal` created from text: `new BigDecimal("0.10")`. In C#, `decimal`. In JavaScript, `number` is a `float`: the `pg` driver returns `numeric` as text, and converting with `Number()` brings the problem back.

## Trade-offs

- **`numeric` without a precision accepts any quantity of places.** Define it, so that 10.999 is not saved by mistake.
- **For exchange rates and unit prices, use more places,** such as `numeric(18, 6)`, and round only at the end.
- **Changing a `float` column to `numeric` does not recover** what was already lost. Compare the totals with the original documents.

## Documentation Links

- [PostgreSQL Documentation — Numeric Types (numeric, decimal, real, double precision)](https://www.postgresql.org/docs/current/datatype-numeric.html) — doc
- [Java SE 25 API — BigDecimal](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/math/BigDecimal.html) — doc
- [David Goldberg, "What Every Computer Scientist Should Know About Floating-Point Arithmetic" (hosted by Oracle)](https://docs.oracle.com/cd/E19957-01/806-3568/ncg_goldberg.html) — doc
- [MDN — Number.prototype.toFixed()](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number/toFixed) — doc
