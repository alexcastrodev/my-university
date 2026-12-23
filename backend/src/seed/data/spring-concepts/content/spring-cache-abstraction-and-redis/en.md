---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

`@Cacheable` stores the result of a method and gives it back on the next call with the same arguments, without running the method. It takes one line, and it creates four questions the line does not answer: for how long the value is valid, who erases it when the data changes, what happens when a hundred requests arrive just after it expires, and what happens when the cache is down.

The third has a name, **cache stampede**. Vattani, Chierichetti and Lowenstein describe it in a 2015 paper with a simple calculation: with 10 accesses per second and 3 seconds to recompute, 30 requests will recompute the same item. The load arrives at the database at the exact moment it has lost its protection.

This concept answers the four with Spring Boot 4.2.1 and Valkey 8 (compatible with Redis), and shows an option that does not do what its name suggests.

## Use Cases

- **Data read often and changed rarely**: catalog, configuration, exchange rate.
- **Results that are expensive to compute**, such as a report or a call to a paid API.
- **Sharing the result between instances** of the same application, which a local cache does not do.

Do not use a cache to hide a query without an index. Fix the query, and then see whether a cache is still needed.

## Deep Dive

### The minimum

```java
@EnableCaching
@SpringBootApplication
class Application {}

@Service
class PriceService {
    @Cacheable("prices")
    public String price(String sku) { return slowLookup(sku); }

    @CacheEvict("prices")
    public void change(String sku, String price) { ... }
}
```

With `spring-boot-starter-cache` and `spring-boot-starter-data-redis`, Boot configures Redis as the storage. Without Redis on the classpath, it uses a map in memory, with no expiration and no size limit.

`@Cacheable` is applied by a proxy: a call through `this` runs the method every time (see `spring-aop-proxies-aspects-and-self-invocation`).

### Always set an expiration

```properties
spring.cache.redis.time-to-live=10m
```

Without it, an entry in Redis never expires. The TTL is the maximum time that an error in your eviction lasts, and there is always one that nobody foresaw: a change made straight in the database, another service, a script.

### The stampede, and the option that does not help

50 threads ask for the same absent key, and loading takes 100 ms:

| Configuration | Loads |
|---|---|
| `@Cacheable` | 50 |
| `@Cacheable(sync = true)`, local cache | 1 |
| `@Cacheable(sync = true)`, Redis with the Boot default | **50** |
| `@Cacheable(sync = true)`, Redis with a locking writer | 1 |

`sync = true` **asks** the provider to compute only once, and each one honors it in its own way. The writer that Boot configures for Redis takes no lock, so the option is accepted and has no effect. To make it work:

```java
@Bean
RedisCacheManager cacheManager(RedisConnectionFactory connections) {
    var config = RedisCacheConfiguration.defaultCacheConfig()
        .entryTtl(Duration.ofMinutes(10))
        .serializeValuesWith(SerializationPair.fromSerializer(RedisSerializer.json()));
    return RedisCacheManager.builder(RedisCacheWriter.lockingRedisCacheWriter(connections))
        .cacheDefaults(config)
        .build();
}
```

The lock is for the **whole cache**, not for the key, so loading one price makes the other prices wait. The paper goes another way, with no lock: each reader may decide, at random and with a growing chance as the expiration approaches, to renew the value early. In practice, two cheap measures solve most cases: a random variation in the TTL, so that keys do not expire together, and a small local cache in front of Redis.

### What goes into Redis

By default, the value is serialized with Java serialization. A plain `record` fails:

```
IllegalStateException: Cannot serialize value of type Money without a serializer
```

Adding `implements Serializable` makes the error go away and creates two problems: the content cannot be read from outside, and a change in the class can break the reading of what is already stored. Use JSON, as in the configuration above, and change the name of the cache when the format changes (`prices-v2`).

### Null is stored too

A method that returned `null` was called twice, and ran once. This is good, because it protects the database from repeated searches for something that does not exist. It is bad when the item is created right after. Choose:

```java
@Cacheable(cacheNames = "prices", unless = "#result == null")
```

### Eviction and the transaction

`@CacheEvict` acts after the method returns, and does nothing if it throws. When it is called inside a larger transaction, that is still **before** the commit. In between, another request can read the old value from the database and store it again, and it stays wrong until the TTL.

`RedisCacheManager.builder(...).transactionAware()` postpones the eviction. Reading the cache from inside the transaction, 150 ms after the eviction:

| Cache manager | Inside the transaction | After the commit |
|---|---|---|
| Boot default | already removed | removed |
| `transactionAware()` | still there | removed |

A second detail: with the Lettuce client, which is the default, Spring Data Redis writes and evicts **asynchronously**. The method returns before Redis applies the change, and a read made right after an eviction may still find the old value. When that matters, for instance in a test, configure the writer with `immediateWrites()`.

Even so there is a small window between the commit and the eviction. A cache is eventually consistent, and data that cannot be old for a second should not come from it.

### When Redis goes down

The application did not even start answering from the database. The call to the method failed:

```
RedisConnectionFailureException: Unable to connect to Redis
```

For a cache that is only an optimization, treat its failure as an absence:

```java
@Configuration
class CacheErrors implements CachingConfigurer {
    @Override public CacheErrorHandler errorHandler() { return new LoggingCacheErrorHandler(); }
}
```

With it, the method ran normally with Redis stopped, and the error went to the log.

Set a short timeout as well (`spring.data.redis.timeout=200ms`), or each request will wait for a connection that does not come. And check whether the database can take the load without the cache. If it cannot, the cache is not an optimization, it is a mandatory part of the system, and it needs to be operated as such.

## Trade-offs

- **Local or shared.** A local cache (Caffeine) has no network and no serialization, and each instance has its own copy, which can disagree with the others. Redis is shared, costs a trip over the network, and is one more thing that goes down.
- **Long TTL or short TTL.** A long one takes more load off the database and leaves errors alive for longer. Start short and increase by looking at the hit rate.
- **The annotation is comfortable and hides the key.** By default the key is made of all the arguments. An argument that does not change the result, such as a request id, makes the cache useless, and one that is missing mixes data between users:
  ```java
  @Cacheable("orders")
  public List<Order> mine() { return orders.of(currentUser()); }   // same key for everyone
  ```
- **Personal data needs care.** Once in Redis, it is one more place to protect, expire and erase.

## Documentation Links

- [Optimal Probabilistic Cache Stampede Prevention (Vattani, Chierichetti and Lowenstein, VLDB 2015)](https://doi.org/10.14778/2757807.2757813) - paper
- [Spring Framework Reference: Cache Abstraction](https://docs.spring.io/spring-framework/reference/integration/cache.html) - doc
- [Spring Framework Reference: Declarative Annotation-based Caching](https://docs.spring.io/spring-framework/reference/integration/cache/annotations.html) - doc
- [Spring Boot Reference: Caching](https://docs.spring.io/spring-boot/reference/io/caching.html) - doc
- [Spring Data Redis: Redis Cache](https://docs.spring.io/spring-data/redis/reference/redis/redis-cache.html) - doc
