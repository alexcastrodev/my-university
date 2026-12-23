---
version: 1.0
updatedAt: 2026-12-23
title: "Cabeçalhos de segurança e CSP estrita no Spring Security"
summary: "A mesma página com um furo de XSS, aberta no Chrome: sem CSP, os dois ataques rodaram. Com um nonce, nenhum. O que o Spring Security já envia, e a parte que ele não tem como adivinhar."
---
## Objective

Um XSS é quando o texto de um usuário vira código na página de outro. A defesa principal é escapar tudo o que vai para a tela. Funciona até o dia em que alguém esquece, em um lugar entre mil.

A **Content Security Policy**, CSP, é a segunda tranca. É um cabeçalho da resposta que diz ao navegador quais scripts ele pode rodar. O atacante consegue pôr o `<script>` dele na página, e o navegador se recusa a executar.

Este conceito mostra o que o Spring Security já envia, o que falta, e uma página com um furo de verdade aberta no Chrome, com e sem CSP.

## Use Cases

- **Aplicações que geram HTML** no servidor, com Thymeleaf ou JSP.
- **Uma página única servida pelo Spring** (Angular, React).
- **Telas que mostram conteúdo de usuários**: comentários, nomes, mensagens.
- **Responder a uma auditoria de segurança**, que sempre pergunta por esses cabeçalhos.

## Deep Dive

### O que já vem

Com o Spring Security no classpath, e nenhuma configuração, a resposta tem:

```text
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Cache-Control: no-cache, no-store, max-age=0, must-revalidate
X-XSS-Protection: 0
```

- **`nosniff`**: o navegador não adivinha o tipo. Um `.txt` com JavaScript dentro não vira script.
- **`X-Frame-Options: DENY`**: ninguém põe a sua página dentro de outra, para roubar cliques.
- **`no-store`**: dados privados não ficam no cache do navegador.
- **`X-XSS-Protection: 0`**: desliga um filtro antigo dos navegadores, que criava mais problemas do que resolvia. O zero é de propósito.

Com HTTPS há também o `Strict-Transport-Security`, que proíbe voltar para HTTP. No meu teste, em HTTP, ele não apareceu, e é o comportamento correto.

**A CSP não vem.** O Spring não tem como adivinhar quais scripts são seus.

### Uma página com um furo

Fiz uma página que escreve o termo da busca sem escapar, e abri no Chrome com dois ataques no endereço: um `<img onerror=...>` e um `<script>`.

| Página | O nosso script | `<img onerror>` | `<script>` |
|---|---|---|---|
| sem CSP | rodou | **rodou** | **rodou** |
| com CSP | rodou | bloqueado | bloqueado |

O furo é o mesmo nas duas. Na segunda, não deu para explorar.

### Lista de endereços, ou nonce?

A primeira ideia é listar os sites permitidos: `script-src 'self' cdn.example.com`. Pesquisadores do Google analisaram as políticas de mais de um milhão de sites em 2016, e viram que **94,7% das políticas distintas podiam ser contornadas**. O motivo: CDNs grandes hospedam bibliotecas antigas que servem para rodar qualquer coisa, e muita gente acrescenta `'unsafe-inline'` só para funcionar.

A recomendação é um **nonce**: um número aleatório, novo a cada resposta. Só rodam os scripts que o têm. O atacante escreve o ataque antes, e não sabe o número.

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

E no template:

```html
<script nonce="${cspNonce}" src="/app.js"></script>
```

Cada pedaço tem uma função:

- **`'nonce-...'`**: só scripts com este número.
- **`'strict-dynamic'`**: um script seu pode carregar outros. Sem isso, muitas bibliotecas param.
- **`object-src 'none'`** e **`base-uri 'none'`**: fecham dois jeitos antigos de contornar.
- **`frame-ancestors 'none'`**: a versão moderna do `X-Frame-Options`.

### O nonce tem que mudar

Se a página vai para o cache de uma CDN, todos recebem o mesmo número, o atacante lê, e a proteção acabou. Páginas com nonce não podem ter cache compartilhado. Para HTML estático, como em uma aplicação de página única, use o **hash** do script no lugar do nonce: `'sha256-...'`.

### Ligar sem quebrar

Um evento no HTML, `onclick="..."`, deixa de funcionar, e vai haver alguns. Faça em etapas:

1. Envie o cabeçalho com outro nome: `Content-Security-Policy-Report-Only`. O navegador não bloqueia nada, e só avisa.
2. Acrescente `report-to` ou `report-uri` com um endereço seu, e veja o que aparece. Extensões do navegador geram ruído.
3. Mova os `onclick` para um arquivo `.js`, com `addEventListener`.
4. Quando estiver quieto, troque o nome do cabeçalho.

## Trade-offs

- **Não substitui o escape.** Com CSP, o atacante ainda põe um formulário falso na página, ou muda o texto. Ela reduz o dano, e o furo tem que ser fechado.
- **`'unsafe-inline'` anula quase tudo.** Se a política só funciona com ele, ainda há trabalho a fazer, e é melhor saber.
- **Uma API que só devolve JSON ganha pouco.** Ali, `default-src 'none'; frame-ancestors 'none'` basta, e não custa nada.
- **Scripts de terceiros são a parte difícil.** Chat, analytics e propaganda carregam outros, e mudam sem avisar. Cada um é código de outra pessoa rodando com a sessão do seu usuário.
- **`Strict-Transport-Security` é difícil de desfazer.** O navegador lembra por meses. Comece com um tempo curto, e cuidado com `includeSubDomains`.

## Documentation Links

- [Weichselbaum et al., "CSP Is Dead, Long Live CSP!" (ACM CCS 2016)](https://research.google/pubs/csp-is-dead-long-live-csp-on-the-insecurity-of-whitelists-and-the-future-of-content-security-policy/) - doc
- [Spring Security: Security HTTP Response Headers](https://docs.spring.io/spring-security/reference/servlet/exploits/headers.html) - doc
- [web.dev: Mitigate XSS with a strict Content Security Policy](https://web.dev/articles/strict-csp) - doc
- [W3C: Content Security Policy Level 3](https://www.w3.org/TR/CSP3/) - doc
