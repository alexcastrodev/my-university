---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

"The system needs to be available 99.99% of the time" sounds good, until you do the math: it is 4 minutes per month. This lesson transforms percentages into minutes, shows how to measure, and helps to choose a number that you can keep.

## Use Cases

- Agree with the business on an availability number.
- Decide if a maintenance fits the month.
- Measure what the user really received.

## Deep Dive

### In minutes

| Target | Per month (30 days) | Per year |
|---|---|---|
| 99% | 7 h 12 min | 3 days and 15 h |
| 99.9% | 43 min | 8 h 46 min |
| 99.95% | 22 min | 4 h 23 min |
| 99.99% | **4 min 19 s** | 53 min |
| 99.999% | 26 s | 5 min |

Compare with real events. An automatic failover took 23 seconds in my test with Patroni: with 99.99%, 11 of them fit in the month. With 99.999%, **one** fits. A failure that waits for a person to wake up already consumes the month of 99.99%.

### The parts multiply

If the application depends on three services, each with 99.9%, the total is 99.9% × 99.9% × 99.9% = **99.7%**. This is 2 h 9 min per month, and not 43 minutes. It is not possible to promise more than what your cloud provider guarantees to you, without having a second path.

### Three words

| | What it is | Example |
|---|---|---|
| SLI | what you measure | % of requests answered in less than 1 s |
| SLO | your internal target | 99.9% per month |
| SLA | the contract, with a fine | 99.5% per month |

Keep the SLA below the SLO. The space between them is your time to react.

### Measure from the outside

The database does not record that it was off. A program in another place, making the same path as the user every minute, does:

```sql
create table probe (
  at timestamptz primary key default now(),
  ok boolean not null,
  ms int not null
);

select round(100.0 * count(*) filter (where ok and ms < 1000) / count(*), 3) as available
from probe
where at >= now() - interval '30 days';
```

Store the measurements in another database. And count slowness as failure: for whoever waits 30 seconds, the system is down.

### The error budget

With 99.9%, you have 43 minutes per month to **spend**. It serves for decisions:

- there is a lot left: update, test the failover, release features;
- it is over: only corrections, until the month turns.

A target always exceeded by a lot also says something: perhaps you are paying for more than you need.

### And maintenance?

Decide, in writing, if the planned stop counts. For the user, it is the same thing. If you can do the exchange in 1.4 second, it is simpler to count everything.

## Trade-offs

- **Each nine costs much more than the previous one.** From 99.9% to 99.99%, manual reaction is no longer an option.
- **An average hides the hour.** Ten minutes on Sunday morning and ten minutes on Black Friday are the same number.
- **Start by measuring one month,** and only then promise.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020) — Chapter 3, "Minimizing Downtime", recipe "Determining acceptable losses", p. 88-90 — doc
- [Google SRE Book — Service Level Objectives](https://sre.google/sre-book/service-level-objectives/) — doc
- [Google SRE Workbook — Implementing SLOs (error budgets)](https://sre.google/workbook/implementing-slos/) — doc
- [AWS — Amazon RDS Service Level Agreement](https://aws.amazon.com/rds/sla/) — doc
- [Google Cloud — Cloud SQL Service Level Agreement](https://cloud.google.com/sql/sla) — doc
- [AWS Documentation — Maintaining a DB instance (Multi-AZ standby-first patching + automatic failover)](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_UpgradeDBInstance.Maintenance.html) — doc
