---
version: 1.1
updatedAt: 2026-12-24
title: "Designing Google Maps"
description: "To find a route among 1 million crossings, Dijkstra visited 902 thousand. With 8 landmarks calculated beforehand, 1,279, and the same route. Map tiles, routes and arrival time."
difficulty: Advanced
readingTime: 5
tags: [Geospatial, Routing Algorithms, Scalability, Caching]
prerequisites: ["Graph algorithms basics", "Designing a Proximity Service"]
related:
  - {label: "Designing a Proximity Service", slug: proximity-service}
  - {label: "Caching Strategies and CDNs", slug: caching-strategies-and-cdns}
  - {label: "Polyglot Persistence", slug: polyglot-persistence}
---

## Overview

I made a map with 1 million crossings, with common streets and avenues 4 times faster, and asked for a route that crosses it. All the ways below found the **same** best route:

| Algorithm | Crossings visited | Time |
|---|---|---|
| Dijkstra | 902,370 | 850 ms |
| A*, with the straight distance | 444,780 | 541 ms |
| A*, with 8 landmarks | **1,279** | **29 ms** |

The last one took 5.3 seconds to prepare, once. A maps application is a sequence of decisions of this type: calculate beforehand what does not change.

There are three systems: **drawing** the map, **finding** the route and **estimating** the time. The tests are in Node.js 24.

## Drawing: The World in Tiles

The map is divided into squares. At each zoom level, each square becomes four:

| Zoom | Tiles |
|---|---|
| 0 | 1, the whole world |
| 14 | 268 million, a neighborhood |
| 21 | 4.4 trillion, a building |

The address is calculated by the phone: `/{zoom}/{x}/{y}`. As the tile is the same for everybody and changes little, it stays in a [CDN](caching-strategies-and-cdns), and your server almost does not see the requests.

Today **vector tiles** are used: the lines and names go, and the phone draws them. They are smaller, rotate, change language and have a dark mode, without another image. Tiles of the ocean are not even generated.

## Finding: The Route

Crossings are points, streets are lines, and the weight is the **time** to go through it. Dijkstra opens in all directions, like water spreading. A* prefers those that seem to lead to the destination.

The question is how to estimate what is missing. The straight distance is too optimistic. The landmarks are better:

1. Choose 8 points at the edges of the map.
2. Calculate the time from each one to all the crossings. Keep it.
3. If landmark M is 50 minutes from the destination and 20 from here, at least 30 are missing.

```mermaid
flowchart LR
    M["Landmark"] -->|"20 min"| A["Here"]
    M -->|"50 min"| D["Destination"]
    A -.->|"at least 30 min"| D
```

Never estimating more than the real value is what guarantees the best route.

With **traffic**, the times only increase in relation to the free street. So the landmarks calculated with free streets continue to be valid. Closing a street too. My test used streets with equal times in both directions; with one-way streets, two tables per landmark are necessary.

Real engines, such as OSRM and Valhalla, use stronger ideas: shortcuts already calculated between the important roads. Nobody goes from São Paulo to Rio looking at every small street in between.

## Estimating: The Arrival Time

- **The base** is the usual time of each stretch, by day of the week and hour.
- **The present** comes from phones that are driving there. The position is joined to the most probable street, since the GPS errs by several meters.
- **For a long trip**, use the traffic predicted for the time when you will **pass** there, and not the one now.

The phone groups the positions and sends them every 15 seconds or more, to save battery. For traffic, remove the identification: the average of a street does not need to know who passed.

## During the Trip

The phone keeps the route and the tiles around it, and continues without a signal. It is also the phone that notices a wrong turn. The server only comes in to recalculate and warn of a new accident.

## Do Not Write This

Use OpenStreetMap data, with MapLibre on the screen and OSRM or Valhalla for routes, or a paid API. Before choosing, compare the price per thousand requests with your traffic: it is where the bill surprises.

## Trade-offs

- **Calculating beforehand**: quick routes, and changes in the map require preparing again.
- **Landmarks**: easy to adapt to traffic, and slower than ready shortcuts.
- **Vector tiles**: small and flexible, and more work for the phone.

## Interview Questions

- Why does Dijkstra visit almost the whole map?
- Why can the estimate never be larger than the real value?
- Why do the landmarks remain valid with traffic?
- Why do the tiles stay in a CDN?

## References

- [Alex Xu and Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Chapter 3, "Google Maps"](https://bytebytego.com)
- [Geisberger, Sanders, Schultes, Delling, "Contraction Hierarchies: Faster and Simpler Hierarchical Routing in Road Networks" (WEA 2008)](https://link.springer.com/chapter/10.1007/978-3-540-68552-4_24)
- [OpenStreetMap Wiki, "Slippy map tilenames" — the z/x/y tile addressing scheme and zoom-level math](https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames)
- [DeepMind, "Traffic prediction with advanced Graph Neural Networks" — how ETA models learn over the road network](https://deepmind.google/discover/blog/traffic-prediction-with-advanced-graph-neural-networks/)
