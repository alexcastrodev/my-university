---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A phone asks for the same product list 30 times a day, and it changed once. In the other 29, the server queried, assembled and sent the same thing.

HTTP has solved this for decades, with a few headers. The response carries a label of its version, the **ETag**. The next time, the client shows the label it has, and the server answers "it did not change" (`304`), with no body.

The same label solves another problem: two people editing the same record, and one erasing the work of the other without noticing.

## Use Cases

- **Lists and details** that are read a lot and change little.
- **Mobile applications**, where each kilobyte and each second count.
- **Clients that ask from time to time** whether there is something new.
- **Editing screens** used by more than one person.

## Deep Dive

### Two questions, two headers

- **For how long can I use it without asking?** `Cache-Control: max-age=60`. For one minute, the client does not even call the server.
- **After that, did it change?** `ETag: "v1"`. The client sends `If-None-Match: "v1"`, and receives `304` or the new content.

They complement each other. The first saves the entire trip, and accepts showing something up to 60 seconds old. The second always asks, and saves the body.

### The easy way saves half

Spring has a ready filter, which calculates the ETag from the response:

```java
@Bean
FilterRegistrationBean<ShallowEtagHeaderFilter> etag() {
    var filter = new FilterRegistrationBean<>(new ShallowEtagHeaderFilter());
    filter.addUrlPatterns("/catalog/*");
    return filter;
}
```

I measured a list of 1,000 products, which takes 50 ms to assemble:

| | Status | Body | Time | Queried? |
|---|---|---|---|---|
| no ETag | 200 | 44 KB | 52 ms | yes |
| filter, second time | **304** | 0 | **54 ms** | **yes** |
| version, second time | **304** | 0 | **1 ms** | **no** |

The filter needs the complete response to calculate the label. So it assembles everything, compares, and throws it away. It saves the network, which on a phone is already a lot, and saves nothing on the server.

### The good way: a version that is cheap to find out

```java
@GetMapping("/products")
List<Product> products(WebRequest request, HttpServletResponse response) {
    response.setHeader("Cache-Control", CacheControl.maxAge(Duration.ofSeconds(60)).cachePrivate().getHeaderValue());
    if (request.checkNotModified("v" + catalog.version())) return null;   // 304
    return catalog.findAll();                                             // the expensive part
}
```

If it did not change, the expensive part does not even run. The version can be the `@Version` column of one record, or, for a list, `max(updated_at)` together with the count, because deleting a row does not change the maximum.

Set the `Cache-Control` **before** returning. The RFC says that the `304` must repeat the headers that the `200` would have, and in my first version it came out without it.

### Be careful with what is private

| Header | Who can keep it |
|---|---|
| `private, max-age=60` | only the browser of the person |
| `public, max-age=60` | also a CDN or proxy in the middle |
| `no-cache` | they can keep it, but have to ask every time |
| `no-store` | nobody |

The name `no-cache` deceives: it **allows** keeping. For a bank statement, it is `no-store`.

`public` on a response that depends on who is logged in is a data leak: the CDN gives one person's page to the next. Spring Security already sends `no-store` by default on everything, so caching is always a decision of yours, endpoint by endpoint. And if the response changes with a header, like the language, declare `Vary: Accept-Language`.

### Two people editing

Ana and Rui open the same product, at version 1. Ana changes the price to 12. Rui, who still sees 10 on his screen, changes the name and saves everything. The price goes back to 10, and nobody knows.

With the ETag, whoever saves says which version they were looking at, in `If-Match`:

```java
@PutMapping("/products/{id}")
ResponseEntity<Product> update(@PathVariable long id, @RequestBody Change change,
                               @RequestHeader(value = "If-Match", required = false) String ifMatch) {
    if (ifMatch == null) return ResponseEntity.status(428).build();
    return service.updateIfVersion(id, change, ifMatch)
            .map(p -> ResponseEntity.ok().eTag("\"" + p.version() + "\"").body(p))
            .orElseGet(() -> ResponseEntity.status(412).build());
}
```

| | Response |
|---|---|
| Ana: `If-Match: "1"` | 200, and the ETag becomes `"2"` |
| Rui: `If-Match: "1"` | **412** Precondition Failed |
| someone without the header | **428** Precondition Required |

In the end, the price was still 12. Rui's screen receives the `412`, shows what changed, and he decides.

The comparison has to be in the database, in the same command that writes, or two requests pass at the same time:

```sql
UPDATE product SET name = ?, price = ?, version = version + 1
WHERE id = ? AND version = ?;
```

If it changed 0 rows, it is `412`. With JPA, `@Version` does the same, but be careful: it compares with the version of the entity that **you have just loaded**, and not with that of the user's screen. You need to compare the one that came in the header. See `jpa-optimistic-and-pessimistic-locking`.

### Files with a name that changes

For JavaScript, CSS and images, there is something better than asking: put the content in the name, `app.3f9a1c.js`, and send `max-age=31536000, immutable`. The name changes when the content changes, so it never needs to be checked. The page that points to them is the one that stays with `no-cache`.

## Trade-offs

- **There is no way to call back what you have already let them keep.** If you send `max-age=86400` with an error, the clients keep it for a day. Start with short times.
- **ETag per server.** If each instance calculates a different label for the same content, the cache never matches. Use something that comes from the data.
- **With compression**, some servers change the ETag or make it weak (`W/"..."`). For `If-None-Match` it is fine. `If-Match` requires a strong one.
- **It does not replace the cache on the server.** It helps a client that already came. For the first access of many, use Redis or a CDN.
- **`If-Match` is work for whoever uses the API.** On an internal screen used by one person, "the last one wins" may be enough. Decide, and write it down.

## Documentation Links

- [RFC 9110: HTTP Semantics, conditional requests](https://www.rfc-editor.org/rfc/rfc9110.html) - doc
- [RFC 9111: HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111.html) - doc
- [RFC 6585: 428 Precondition Required](https://www.rfc-editor.org/rfc/rfc6585) - doc
- [Spring Framework: HTTP Caching](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-caching.html) - doc
