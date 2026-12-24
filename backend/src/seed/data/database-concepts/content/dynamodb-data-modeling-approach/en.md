---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In SQL, you design the tables first, and the searches come afterwards. In DynamoDB it is the opposite: you list the searches, and design the key for them. If you change the order, you pay in each search. This lesson does the entire process with a small store.

## Use Cases

- Design the first table of a project.
- Review a design before creating the table.
- Explain to a team that comes from SQL why the order changes.

## Deep Dive

### Step 1: write the searches

Before any table, one line per search, with what you have in hand:

| # | Search | I have |
|---|---|---|
| 1 | The profile of a user | user |
| 2 | The last 10 orders of a user | user |
| 3 | An order with its items | order |
| 4 | The open orders, of everyone | nothing |

Go through each screen and each address of the API. Add how many times per second, and how many items return. If you cannot fill in this table, **it is not yet time for DynamoDB**.

### Step 2: put together what is read together

Items with the same `PK` are read in a single search. Start with the searches that bring several things:

| Item | PK | SK |
|---|---|---|
| User | `USER#1` | `PROFILE` |
| Order | `USER#1` | `ORDER#2026-12-24#77` |
| Item of the order | `ORDER#77` | `ITEM#1` |

Searches 1 and 2 are solved. For the third, the items of the order are in their own partition.

### Step 3: solve the rest with an index

Search 4 has no user. Create an index (GSI) with other keys, and fill them in only in the open orders:

| Item | GSI1PK | GSI1SK |
|---|---|---|
| Open order | `OPEN` | `2026-12-24#77` |
| Closed order | (does not have it) | |

In my test, with 5,000 orders, this search consumed 12 units, against 586 of reading everything.

### Step 4: check the limits

| Question | Limit |
|---|---|
| Can an item grow without stopping? | 400 KB |
| Does a partition receive a lot of traffic? | 1,000 writes and 3,000 reads per second |
| Can the search of the index come late? | the index does not have strong reading |

In step 3, `OPEN` is one partition for the entire store. With thousands of orders per second, divide it: `OPEN#0` to `OPEN#9`, and search all ten.

### Step 5: test before creating

*DynamoDB Local* returns the units of each search with `ReturnConsumedCapacity: "TOTAL"`. Write one test per line of the table of step 1. The free tool *NoSQL Workbench* helps to draw.

### And when a new search appears?

It will appear. It is common for an index to solve it: see `dynamodb-migration-strategies-for-single-table-design`. If new searches appear every week, prefer SQL.

## Trade-offs

- **Repeated data is normal here.** The name of the customer is copied to the order. Decide, for each copy, if it needs to be updated.
- **The key cannot be changed** in an item that exists: it is necessary to delete and create. Do not put in it anything that changes, such as the e-mail.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020) — Chapter 7, "How to approach data modeling in DynamoDB", p. 127-149](https://www.dynamodbbook.com/) — doc
- [AWS Documentation — Best Practices for Designing and Architecting with DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/best-practices.html) — doc
- [AWS Documentation — NoSQL Design for DynamoDB (identify access patterns first)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-general-nosql-design.html) — doc
- [AWS Documentation — Best Practices for Using Secondary Indexes in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-indexes.html) — doc
- [AWS Documentation — PartiQL for DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ql-reference.html) — doc
- [AWS Documentation — NoSQL Workbench for DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/workbench.html) — doc
