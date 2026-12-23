---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

An XSS is when text from a user becomes code on the page of another one. The main defense is to escape everything that goes on the screen. It works until the day someone forgets, in one place out of a thousand.

The **Content Security Policy**, CSP, is the second lock. It is a response header that tells the browser which scripts it can run. The attacker manages to put their `<script>` on the page, and the browser refuses to execute it.

This concept shows what Spring Security already sends, what is missing, and a page with a real hole opened in Chrome, with and without CSP.

## Use Cases

- **Applications that generate HTML** on the server, with Thymeleaf or JSP.
- **A single page served by Spring** (Angular, React).
- **Screens that show content from users**: comments, names, messages.
- **Answering a security audit**, which always asks about these headers.

## Deep Dive

### What already comes

With Spring Security on the classpath, and no configuration, the response has:

```text
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Cache-Control: no-cache, no-store, max-age=0, must-revalidate
X-XSS-Protection: 0
```

- **`nosniff`**: the browser does not guess the type. A `.txt` with JavaScript inside does not become a script.
- **`X-Frame-Options: DENY`**: nobody puts your page inside another one, to steal clicks.
- **`no-store`**: private data does not stay in the browser's cache.
- **`X-XSS-Protection: 0`**: turns off an old filter of the browsers, which created more problems than it solved. The zero is on purpose.

Over HTTPS there is also `Strict-Transport-Security`, which forbids going back to HTTP. In my test, over HTTP, it did not appear, which is the correct behavior.

**CSP does not come.** Spring cannot guess which scripts are yours.

### A page with a hole

I made a page that writes the search term with no escaping, and opened it in Chrome with two attacks in the address: an `<img onerror=...>` and a `<script>`.

| Page | Our script | `<img onerror>` | `<script>` |
|---|---|---|---|
| without CSP | ran | **ran** | **ran** |
| with CSP | ran | blocked | blocked |

The hole is the same in both. In the second, it was not possible to exploit it.

### List of addresses, or nonce?

The first idea is to list the permitted sites: `script-src 'self' cdn.example.com`. Google researchers analyzed the policies of more than a million sites in 2016, and found that **94.7% of the distinct policies could be bypassed**. The reason: large CDNs host old libraries that can be used to run anything, and many people add `'unsafe-inline'` just to make it work.

The recommendation is a **nonce**: a random number, new on each response. Only the scripts that have it run. The attacker writes the attack before, and does not know the number.

```java
class CspNonceFilter extends OncePerRequestFilter {
    private final SecureRandom random = new SecureRandom();

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        byte[] bytes = new byte[16];
        random.nextBytes(bytes);
        String nonce = Base64.getEncoder().encodeToString(bytes);
        request.setAttribute("cspNonce", nonce);
        response.setHeader("Content-Security-Policy",
                "script-src 'nonce-" + nonce + "' 'strict-dynamic'; "
                + "object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
        chain.doFilter(request, response);
    }
}

@Bean
SecurityFilterChain chain(HttpSecurity http) throws Exception {
    return http
            .authorizeHttpRequests(a -> a.anyRequest().authenticated())
            .addFilterBefore(new CspNonceFilter(), HeaderWriterFilter.class)
            .build();
}
```

And in the template:

```html
<script nonce="${cspNonce}" src="/app.js"></script>
```

Each piece has a function:

- **`'nonce-...'`**: only scripts with this number.
- **`'strict-dynamic'`**: a script of yours can load others. Without it, many libraries stop.
- **`object-src 'none'`** and **`base-uri 'none'`**: close two old ways of going around it.
- **`frame-ancestors 'none'`**: the modern version of `X-Frame-Options`.

### The nonce has to change

If the page goes to a CDN cache, everyone receives the same number, the attacker reads it, and the protection is over. Pages with a nonce cannot have a shared cache. For static HTML, as in a single page application, use the **hash** of the script in place of the nonce: `'sha256-...'`.

### Turning it on without breaking

An event in the HTML, `onclick="..."`, stops working, and there will be some. Do it in steps:

1. Send the header with another name: `Content-Security-Policy-Report-Only`. The browser blocks nothing, and only reports.
2. Add `report-to` or `report-uri` with an address of yours, and see what appears. Browser extensions generate noise.
3. Move the `onclick` to a `.js` file, with `addEventListener`.
4. When it is quiet, change the name of the header.

## Trade-offs

- **It does not replace escaping.** With CSP, the attacker still puts a fake form on the page, or changes the text. It reduces the damage, and the hole must be closed.
- **`'unsafe-inline'` cancels almost everything.** If the policy only works with it, there is work left to do, and it is better to know it.
- **An API that only returns JSON gains little.** There, `default-src 'none'; frame-ancestors 'none'` is enough, and costs nothing.
- **Third-party scripts are the difficult part.** Chat, analytics and advertising load others, and change without warning. Each one is code from someone else running with your user's session.
- **`Strict-Transport-Security` is hard to undo.** The browser remembers it for months. Start with a short time, and be careful with `includeSubDomains`.

## Documentation Links

- [Weichselbaum et al., "CSP Is Dead, Long Live CSP!" (ACM CCS 2016)](https://research.google/pubs/csp-is-dead-long-live-csp-on-the-insecurity-of-whitelists-and-the-future-of-content-security-policy/) - doc
- [Spring Security: Security HTTP Response Headers](https://docs.spring.io/spring-security/reference/servlet/exploits/headers.html) - doc
- [web.dev: Mitigate XSS with a strict Content Security Policy](https://web.dev/articles/strict-csp) - doc
- [W3C: Content Security Policy Level 3](https://www.w3.org/TR/CSP3/) - doc
