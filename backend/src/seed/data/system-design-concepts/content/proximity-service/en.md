---
version: 1.1
updatedAt: 2026-12-24
title: "Designing a Proximity Service"
description: "Among 3 million shops, finding those up to 2 km away took 104 ms without an index and 0.9 ms with a spatial one. Two common indexes took 2.4 ms. How to search by distance, and why the neighboring cell cannot be forgotten."
difficulty: Intermediate
readingTime: 5
tags: [Geospatial, Sharding, Caching, Scalability]
prerequisites: ["Geohashing / Quadtree basics", "Consistent Hashing"]
related:
  - {label: "Consistent Hashing", slug: consistent-hashing}
  - {label: "Caching Strategies and CDNs", slug: caching-strategies-and-cdns}
  - {label: "Designing Nearby Friends", slug: nearby-friends}
  - {label: "Designing Google Maps", slug: designing-google-maps}
---

## Overview

"Which shops are up to 2 km from me?" I put 3 million shops in 300 cities and asked for those near a point in São Paulo. There are 68.

| How | Time |
|---|---|
| Without an index | 104 ms |
| Two common indexes, latitude and longitude | 2.4 ms |
| Spatial index in PostgreSQL | **0.9 ms** |
| Redis, `GEOSEARCH` | **0.2 ms** |

The usual advice says that two common indexes do not work. Here they worked reasonably. The advice is about the work wasted, and this lesson shows where it appears.

I ran the tests with PostgreSQL 18 and Redis 8.

## What the Common Index Does

An index on latitude finds a **strip** that goes around the whole world. The one on longitude finds another. The database crosses the two:

| | Rows read in the index |
|---|---|
| Strip of latitude | 5,951 |
| Strip of longitude | 3,954 |
| In both, and up to 2 km | **68** |

The more shops there are at the same latitude in other cities, the more is wasted. The spatial index groups by proximity in the two directions, and goes straight to the region.

## In PostgreSQL

```sql
CREATE EXTENSION cube;
CREATE EXTENSION earthdistance;

CREATE INDEX shop_place ON shop USING gist (ll_to_earth(lat, lon));

SELECT id FROM shop
WHERE earth_box(ll_to_earth(-23.55, -46.63), 2000) @> ll_to_earth(lat, lon)
  AND earth_distance(ll_to_earth(lat, lon), ll_to_earth(-23.55, -46.63)) <= 2000;
```

The two conditions are necessary. The first uses the index and finds a **box**. The second removes the corners of the box, which are outside the circle.

The 20 nearest, without a maximum distance, took 0.3 ms with the same index (`ORDER BY ... <-> ... LIMIT 20`).

`earthdistance` already comes with PostgreSQL and treats the Earth as a sphere, which is enough here. For neighborhoods, delivery areas and routes, use **PostGIS**.

## Do Not Calculate With Degrees

A degree of latitude has about 111 km everywhere. One of longitude depends on where you are:

| | 1 degree of longitude |
|---|---|
| Equator | 111 km |
| São Paulo | 102 km |
| Oslo | 56 km |

Whoever uses "0.02 degree" as 2 km in both directions finds half of the width in Oslo.

## Cells: Geohash

Geohash divides the world into rectangles and gives a text to each one. Equal beginnings are places close together, so a common index is enough: `WHERE cell LIKE '6gyf4b%'`.

```mermaid
flowchart TB
    P["My position"] --> C["My cell"]
    C --> V["+ the 8 neighbors"]
    V --> D["Calculate the real distance"]
    D --> R["Remove those outside the radius"]
```

The trap is the border. Two points **14 meters** apart, in Greenwich:

- `gcpuzg`
- `u10hb5`

Nothing in common. In a simulation with cells of 1.2 by 0.6 km, only **21%** of the places up to 1 km away were in the same cell as the person. Always search the 8 neighbors too, with cells at least the size of the radius.

Cells serve very well for a cache, for dividing data among machines and for counting ("how many cars in this area").

## The Complete Service

Shops change little and are read a lot. So:

- **One table and one spatial index** handle most cases, with copies for reading.
- **Cache by cell**, and not by exact position, which almost never repeats.
- **Return little**: identifier, name and distance, 20 at a time.
- **Filter in the same query** ("open now", "pizza"). Filtering later can leave the page empty.
- **The person's position is personal data.** Do not write it to the logs.

For what moves all the time, see [Nearby Friends](nearby-friends).

## Trade-offs

- **PostgreSQL**: filters and distance together, and it is already in your project.
- **Redis**: faster, only by position, and one more copy to maintain.
- **Cells**: simple and good for a cache, and require care at the borders.

## Interview Questions

- What is wasted with an index on latitude?
- Why are there two conditions in the PostgreSQL query?
- Why can two places 14 meters apart have such different cells?
- Why does one degree of longitude not have a fixed size?

## References

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 1, "Proximity Service"](https://bytebytego.com)
- [Google, "S2 Geometry Library" — cell hierarchy, Hilbert curve, and region coverer](https://s2geometry.io/)
- [Movable Type Scripts, "Geohash" — bit interleaving, precision table, and neighbour calculation](https://www.movable-type.co.uk/scripts/geohash.html)
