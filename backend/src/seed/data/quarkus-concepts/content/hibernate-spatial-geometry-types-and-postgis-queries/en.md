---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

"Which stores are up to 5 km from me?" PostgreSQL answers this with the **PostGIS** extension, and Hibernate knows how to save a point of the map:

```java
@Entity
public class Store {
    @Id @GeneratedValue Long id;
    String name;
    Point place;          // org.locationtech.jts.geom.Point
}
```

With 300 thousand stores, I searched for those up to 50 km away:

| | Time |
|---|---|
| Without an index | 870 ms |
| With an index for places | **6.3 ms** |

This lesson shows how to save, how to search in **meters**, and three easy mistakes.

## Use Cases

- "Near me": stores, drivers, houses for sale.
- Knowing if an address is inside a delivery area.
- Saving routes.

## Deep Dive

I ran everything with Quarkus 4.0 and PostGIS 3.5. The PostGIS image ran in emulation on my machine, so look at the difference between the times, and not at each one. You need the `hibernate-spatial` dependency (`org.hibernate.orm`) and, in the database:

```sql
create extension if not exists postgis;
```

### Saving a point

```java
static final GeometryFactory MAP = new GeometryFactory(new PrecisionModel(), 4326);

store.place = MAP.createPoint(new Coordinate(-8.6291, 41.1579));   // longitude, latitude
```

`4326` is the code of the coordinates of the GPS. It is called SRID.

### Mistake 1: changing the order

People say "latitude, longitude". Here it is the opposite: **longitude first**. I changed the order in a point in Porto, and it ended up 7,499 km away. No error appeared.

### Mistake 2: thinking that the number is in meters

In a common column, the distance comes in **degrees**:

| Store | `distance` | In meters |
|---|---|---|
| Gaia | 0.022 | 2,119 |
| Lisbon | 2.49 | 273,925 |
| São Paulo | 75.04 | 8,168,605 |

So, searching with "500" gives the whole planet, and not 500 meters. To use meters, convert to `geography`:

```sql
select name from store
where st_dwithin(place::geography,
                 st_setsrid(st_makepoint(:lon, :lat), 4326)::geography,
                 5000)
```

It is native SQL. In Quarkus, use `em.createNativeQuery`.

### Mistake 3: forgetting the SRID

With `new GeometryFactory()`, the SRID becomes 0. Saving **worked**, and only afterwards the queries failed: `Operation on mixed SRID geometries`. Have a single `GeometryFactory` in the whole project, as above.

### The index

```sql
create index on store using gist ((place::geography));
```

It must be on the same expression used in the search. With an index only on `place`, the time stayed the same.

### In JPQL

```java
select s.name from Store s where distance(s.place, :point) < 0.05
select s.name from Store s where within(s.place, :area) = true
```

Both work, in degrees. But `dwithin(...)` alone, which appears in many examples, was refused by this version of Hibernate. Call it like this: `function('st_dwithin', s.place, :point, 0.05) = true`.

## Trade-offs

- **You become tied to PostGIS**: exchanging the database becomes a project.
- **`geography` is more expensive to calculate**: in exchange, the answer is in meters and correct in the whole world.
- **For few places, you do not need this**: with 200 stores, two number columns and a calculation in Java are enough.
- **In the tests, use the image with PostGIS**: the common PostgreSQL image does not have the extension.

## Documentation Links

- [Hibernate ORM guide — Hibernate Spatial section — Quarkus guide](https://quarkus.io/guides/hibernate-orm) — doc
- [Hibernate ORM User Guide — Spatial](https://docs.hibernate.org/orm/7.4/userguide/html_single/#spatial) — doc
