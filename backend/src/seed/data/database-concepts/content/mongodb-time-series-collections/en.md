---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

For measurements that arrive all the time, such as those of sensors, MongoDB has a special collection. In my test, it used 60 times less disk, and calculated averages 13 times faster. But with one wrong field in the configuration, it became **worse** than a common collection. This lesson shows the difference.

## Use Cases

- Keep measurements of sensors or of servers.
- Calculate the average per hour or per day.
- Delete old measurements by itself.

## Deep Dive

I ran everything with MongoDB 8.3 and 200,000 measurements, from 20 sensors.

### Create

```javascript
db.createCollection("readings", {
  timeseries: { timeField: "at", metaField: "sensor", granularity: "seconds" },
  expireAfterSeconds: 60 * 60 * 24 * 90
})

db.readings.insertOne({ at: new Date(), sensor: { id: 3, room: "A" }, temperature: 21.4 })
```

| Field | What it is |
|---|---|
| `timeField` | when. Required, and of type `Date` |
| `metaField` | **who** measured. Almost never changes |
| The others | the measured values |

`expireAfterSeconds` deletes by itself: here, after 90 days.

### Why it is smaller

It joins the measurements of the same sensor, in the same period, into a block. The names of the fields are saved once, and only the differences between the values are kept.

| | Disk | Blocks | Average per hour of one sensor |
|---|---|---|---|
| Common collection | 5.57 MB | | 27 ms |
| Time series | **0.09 MB** | 1,120 | **2 ms** |
| Time series, wrong `metaField` | 6.74 MB | 200,000 | 41 ms |

My values repeat a lot, so the gain in disk of real data will be smaller. The proportion between the lines is what matters.

### The error that ruins everything

In the last line, I put in the `metaField` an identifier that changes with **each measurement**. Each block had only one measurement. In the `metaField`, place only what identifies the source: the sensor, the room, the server. The request number, the user and the value go outside.

### Calculate

```javascript
db.readings.aggregate([
  { $match: { "sensor.id": 3, at: { $gte: ISODate("2026-12-01") } } },
  { $group: { _id: { $dateTrunc: { date: "$at", unit: "hour" } }, average: { $avg: "$temperature" } } },
  { $sort: { _id: 1 } }
])
```

There is already an index by sensor and time, without your creating it.

For hours without a measurement, `$densify` creates the missing points and `$fill` fills in the value: between 1 and 4, with two hours missing, it gave 2 and 3.

### What it does not do

| I tried | Result |
|---|---|
| `updateMany` with a filter by a measured value | error: only by the `metaField` |
| A unique index | error: not supported |
| Insert the same measurement twice | **saved the two** |
| Without the time field | error |

The third deserves attention: if the sensor resends after a failure, you will have duplicates. Handle it when receiving, or when calculating.

`granularity` can only be increased (from `seconds` to `minutes`), never decreased. Choose the one closest to the interval of your measurements.

## Trade-offs

- **An event is not a measurement.** If you will correct it later, like an order, use a common collection.
- **A lot of data, and SQL?** TimescaleDB, on PostgreSQL, or ClickHouse are more suitable. This collection goes well when MongoDB is already in use.

## Documentation Links

- [MongoDB Documentation — Time Series Collections](https://www.mongodb.com/docs/manual/core/timeseries-collections/) — doc
- [MongoDB Documentation — Time Series Collection Limitations](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-limitations/) — doc
- [MongoDB Documentation — Set Granularity for Time Series Data](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-granularity/) — doc
- [MongoDB Documentation — About Time Series Data (bucketing and the bucket catalog)](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-bucketing/) — doc
- [MongoDB Documentation — Create and Query a Time Series Collection (field reference)](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-procedures/) — doc
- [MongoDB Documentation — Time Series Collections Considerations (metaField, cardinality, granularity)](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-considerations/) — doc
- [MongoDB Documentation — Best Practices for Time Series Collections](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-best-practices/) — doc
- [MongoDB Documentation — Set up Automatic Removal for Time Series Collections (TTL)](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-automatic-removal/) — doc
- [MongoDB Documentation — Aggregation and Operator Considerations for Time Series](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-aggregations-operators/) — doc
