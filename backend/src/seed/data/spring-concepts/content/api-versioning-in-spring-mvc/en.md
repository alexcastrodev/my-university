---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

An API used by others cannot change freely: removing a field breaks programs you cannot see. **Versioning** lets the old and new contracts exist side by side while the clients move. Since Spring Framework 7, the version is part of the mapping, next to the path and the method.

The technical part is the smaller one. Espinha, Zaidman and Gross studied the evolution of the Google Maps, Twitter, Facebook and Netflix APIs. For Google Maps v2, the announced period of 1 year became 3 years, plus a 6 month extension, and even so many developers waited until the last moment. Turning a version off is a communication problem, and the HTTP headers for that also exist in Spring.

The outputs come from Spring Boot 4.2.1.

## Use Cases

- **Changing the format of a response** that external clients or mobile applications use.
- **Keeping an old version** while the clients migrate.
- **Announcing the end of a version** in a way that programs can read.

## Deep Dive

### Before: is a new version needed?

Adding an optional field or a new endpoint does not break a client that ignores what it does not know. Removing, renaming, changing a type or making a field mandatory does. Only the second group needs a version. The cheapest version is the one that was not created.

### The mapping

```properties
spring.mvc.apiversion.use.header=API-Version
spring.mvc.apiversion.default=1.0
```

```java
@RestController
@RequestMapping("/orders")
class OrderController {

    @GetMapping(path = "/{id}", version = "1.0")
    OrderV1 v1(@PathVariable int id) { ... }

    @GetMapping(path = "/{id}", version = "2.0+")
    OrderV2 v2(@PathVariable int id) { ... }
}
```

`"2.0"` answers only that version. `"2.0+"` answers that one and the following ones, until another method declares a higher version. An endpoint that did not change needs no copy in each version.

| `API-Version` | Result |
|---|---|
| (missing) | v1, because of `default` |
| `1.0` or `1` | v1 |
| `2.0` | v2 |
| `2.5`, `3.0` | **400** |
| `abc` | 400 |

`2.5` gives 400 even with `2.0+`: the application only accepts versions it knows, which are the ones that appear in the mappings. To publish 3.0 with changes in only a few endpoints, declare it. The others then answer it with the `2.0+` method:

```properties
spring.mvc.apiversion.supported=3.0
```

### The two configurations that surprise

**Without `default`, the version becomes mandatory for everything.** Turning on only `use.header`, an endpoint that has no version at all stopped working:

```
GET /stock/1   (no version in the mapping, no header)   ->  400 Bad Request
```

In an existing API, that breaks all current clients on the day of the deploy.

**With `required=false` and no `default`, whoever does not send a version gets the newest:**

```
GET /orders/1   (no header)   ->  v2
```

An old client, which has never heard of versions, changes contract by itself. For an API that already has users, the safe option is `default` with the version they use today.

### Where the version goes

| Strategy | Property | Example |
|---|---|---|
| header | `use.header=API-Version` | `API-Version: 2.0` |
| path | `use.path-segment=0` | `/2.0/orders/7` |
| parameter | `use.query-parameter=v` | `/orders/7?v=2.0` |
| media type | `use.media-type-parameter[application/json]=v` | `Accept: application/json;v=2.0` |

In the path, it is visible in logs, easy to test in a browser, and easy to cache. But it applies to the entire application: with `path-segment=0`, `GET /stock/1` gave 400, because `stock` is not a version. All the paths need to include the segment, as in `/{version}/stock/{id}`.

In the header, the address of the resource does not change. If there is a cache or a CDN in the way, the response needs `Vary: API-Version`, or one client will receive the version of another.

Choose one, and use it in the entire API.

### Announcing the end

```java
@Configuration
class VersioningConfig implements WebMvcConfigurer {

    @Override
    public void configureApiVersioning(ApiVersionConfigurer configurer) {
        var handler = new StandardApiVersionDeprecationHandler();
        handler.configureVersion("1.0")
                .setDeprecationDate(ZonedDateTime.parse("2027-01-15T00:00:00Z"))
                .setSunsetDate(ZonedDateTime.parse("2027-07-15T00:00:00Z"))
                .setDeprecationLink(URI.create("https://example.com/v1"));
        configurer.setDeprecationHandler(handler);
    }
}
```

Every v1 response started coming with:

```
Deprecation: @1799971200
Sunset: Thu, 15 Jul 2027 00:00:00 GMT
Link: <https://example.com/v1>; rel="deprecation"; type="text/html"
```

`Deprecation` (RFC 9745) says from when it should not be used. `Sunset` (RFC 8594) says when it stops working. The v2 responses do not have them. Few people read headers, so also send a direct notice, and measure who still calls v1: without that number, the shutdown date is a guess.

### The client

The interface clients (see `http-service-clients-with-import-http-services`) also know about versions:

```properties
spring.http.serviceclient.shop.apiversion.insert.header=API-Version
```

```java
@GetExchange(url = "/orders/{id}", version = "2.0")
OrderV2 order(@PathVariable int id);
```

## Trade-offs

- **Each version is code to maintain.** Fixes and tests are repeated. Keep the difference at the edge: two response formats over the same service, and not two services.
- **One version for the entire API or per endpoint.** For the entire API it is easier to explain. Per endpoint it changes less. The Spring mapping supports both, and `supported` with `+` gives the first without copying methods.
- **A short or long period.** In the case of Google Maps, the authors suggest that the long period may have led to relaxing. A clear date, with reminders and with usage measured, is worth more than a distant date.
- **Internal APIs may not need it.** If you deploy both sides, it is simpler to add the new field, migrate the client and remove the old one.

## Documentation Links

- [Web API Growing Pains: Loosely Coupled yet Strongly Tied (Espinha, Zaidman and Gross, Journal of Systems and Software, 2015)](https://doi.org/10.1016/j.jss.2014.10.014) - paper
- [Spring Framework Reference: API Versioning](https://docs.spring.io/spring-framework/reference/web/webmvc-versioning.html) - doc
- [RFC 9745: The Deprecation HTTP Response Header Field](https://www.rfc-editor.org/rfc/rfc9745) - doc
- [RFC 8594: The Sunset HTTP Header Field](https://www.rfc-editor.org/rfc/rfc8594) - doc
