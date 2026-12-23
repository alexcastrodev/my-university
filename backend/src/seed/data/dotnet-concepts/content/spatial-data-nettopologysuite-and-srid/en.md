---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

"Stores within 5 km" looks like a simple query, and gives wrong or slow results for reasons that do not appear in the code. The coordinates were swapped, the distance came in degrees, or the database calculated the distance to every row.

EF Core works with spatial data through **NetTopologySuite** (NTS), which gives the types (`Point`, `Polygon`), and the database does the calculation. The speed comes from an index for data in more than one dimension: the R-tree, described by Guttman in 1984, or a variation of it.

The outputs come from EF Core 11 with PostgreSQL 17 and PostGIS 3.5. The ideas also apply to SQL Server.

## Use Cases

- **Finding what is nearby**: stores, drivers, properties.
- **Knowing whether a point is inside an area**: delivery zones, neighborhoods.
- **Sorting by distance** and showing how far each one is.

## Deep Dive

### Setup

```bash
dotnet add package Npgsql.EntityFrameworkCore.PostgreSQL.NetTopologySuite
```

```csharp
options.UseNpgsql(connectionString, o => o.UseNetTopologySuite());
```

```csharp
public class Shop
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public required Point Location { get; set; }
}

modelBuilder.HasPostgresExtension("postgis");
modelBuilder.Entity<Shop>(b =>
{
    b.Property(s => s.Location).HasColumnType("geography (point, 4326)");
    b.HasIndex(s => s.Location).HasMethod("gist");
});
```

`4326` is the **SRID**: the number that says which coordinate system the values are in. 4326 is the one of GPS, in degrees of longitude and latitude.

### Mistake 1: the order is longitude, latitude

`Point` receives `x, y`. In a map, x is the **longitude**, and people say "latitude and longitude":

```csharp
static Point At(double latitude, double longitude) => new(longitude, latitude) { SRID = 4326 };
```

| | Distance to Lisbon |
|---|---|
| Porto, correct | 273.9 km |
| Lisbon with the values swapped | 7,251.7 km |

No error: the swapped point is a valid place, in the middle of the Indian Ocean. The database also does not protect you from impossible values. A point with longitude 200 and latitude 95 was accepted and saved as `POINT (-160 85)`. Validate at the entrance, and create points in one single method with named parameters.

### Mistake 2: distance in degrees

| Where | Lisbon to Porto |
|---|---|
| `lisbon.Distance(porto)` in memory (NTS) | 2.4885 |
| column `geometry (point, 4326)` | 2.4885 |
| column `geography (point, 4326)` | **273,900 meters** |

`geometry` treats the values as a flat plane, so the result is in the unit of the coordinates: degrees, which are not a distance. A degree of longitude measures 111 km at the equator and zero at the pole. `geography` calculates on the globe, in meters.

NTS in memory is always flat. The same LINQ expression gives meters in the database and degrees after a `ToList()`. Calculate the distance **in the query**:

```csharp
var shops = await db.Shops
    .Select(s => new { s.Name, Meters = s.Location.Distance(here) })
    .ToListAsync();
```

### Mistake 3: the query that ignores the index

300,000 points, with a GiST index on the column, looking for those within 5 km:

```csharp
db.Shops.Where(s => s.Location.Distance(here) <= 5000)          // 1,248 ms
db.Shops.Where(s => s.Location.IsWithinDistance(here, 5000))    //     3.6 ms
```

Both returned the same 7 rows. The first becomes `ST_Distance(...) <= 5000`, which calculates the distance to each row. The second becomes `ST_DWithin(...)`, which uses the index to discard almost everything.

The same happens with the closest 10:

```csharp
db.Shops.OrderBy(s => s.Location.Distance(here)).Take(10)                       // 1,077 ms
db.Shops.OrderBy(s => EF.Functions.DistanceKnn(s.Location, here)).Take(10)      //     3.1 ms
```

`DistanceKnn` becomes the `<->` operator, which walks through the index from the closest outwards. (The times come from a laptop with an emulated database. Look at the ratio, and not at the absolute number.)

Check with `ToQueryString()` or with the log what was generated, and with `EXPLAIN` whether the index was used.

### Areas

```csharp
var zone = await db.Zones.FirstOrDefaultAsync(z => z.Area.Covers(point));
```

A polygon is a closed ring: the last point is equal to the first. In `geography`, the direction of the points can matter in some databases (SQL Server uses it to know which side is the inside). If "contains" returns the rest of the world, it is that.

### Sending to the browser

`System.Text.Json` does not know how to serialize a `Point` well. Return your own type with `latitude` and `longitude`, or GeoJSON with the `NetTopologySuite.IO.GeoJSON4STJ` package. In GeoJSON, the order is also longitude, latitude.

## Trade-offs

- **`geography` or `geometry`.** `geography` for GPS points and distances in meters, over any area. `geometry` with a local projected system (in meters) is faster and has more functions, and serves for a city or a country.
- **Two `decimal` columns may be enough.** To show a pin on a map, without searching by distance, latitude and longitude in ordinary columns do the job without an extension.
- **Straight line is not a route.** 5 km in a straight line can be 15 by road. Use the spatial query to reduce the candidates, and a routing service for the few that remain.
- **Location is personal data.** Store only the precision you need, and for as long as you need it.

## Documentation Links

- [R-trees: A Dynamic Index Structure for Spatial Searching, Guttman, SIGMOD 1984](http://www-db.deis.unibo.it/courses/SI-LS/papers/Gut84.pdf) (paper)
- [Spatial data in EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/spatial) (doc)
- [Spatial mapping with NetTopologySuite, Npgsql](https://www.npgsql.org/efcore/mapping/nts.html) (doc)
- [ST_DWithin, PostGIS](https://postgis.net/docs/ST_DWithin.html) (doc)
