---
version: 1.0
updatedAt: 2026-12-23
title: "HTTP de saída e proteção contra SSRF"
summary: "Quando o servidor busca uma URL escolhida pelo usuário, conferir o texto da URL não basta. Cinco formas de contornar a verificação, reproduzidas (IP como número, IPv6, DNS, redirecionamento, DNS rebinding), e o InetAddressFilter do Spring Boot, que confere o endereço na hora da conexão."
---
## Objective

"Cole a URL da sua foto", "cadastre o endereço do seu webhook", "gere uma prévia deste link". Em todos, o **servidor** faz uma requisição para um endereço escolhido pelo usuário. E o servidor está dentro da rede: ele alcança bancos, painéis administrativos e o serviço de metadados do provedor de nuvem, que o usuário não alcança. Fazer o servidor chamar o que não deveria é **SSRF** (Server-Side Request Forgery).

A defesa comum, conferir a URL antes de chamar, falha de várias formas, porque o texto da URL não é o endereço da conexão. Este concept mostra cada falha em uma aplicação com Spring Boot 4.2.1, e o `InetAddressFilter`, que confere o endereço no momento certo: ao conectar.

Teste só em sistemas seus ou que você tem autorização para testar.

## Use Cases

- **Webhooks**, em que o cliente cadastra o destino.
- **Importação por URL**: imagens, documentos, feeds.
- **Prévias de links e geração de PDF** a partir de HTML.
- **Qualquer `RestClient`** cujo endereço venha, mesmo em parte, de dados do usuário.

## Deep Dive

### O problema

```java
@GetMapping("/preview")
String preview(@RequestParam String url) {
    return restClient.get().uri(URI.create(url)).retrieve().body(String.class);
}
```

Com `url=http://127.0.0.1:8080/internal/secret`, a resposta foi o conteúdo de um endpoint interno. Na nuvem, o alvo clássico é `http://169.254.169.254/`, que pode entregar as credenciais da máquina.

### Defesa 1: uma lista de nomes proibidos

Recusar `localhost` e `127.0.0.1` bloqueou só o que estava escrito exatamente assim:

| URL | Lista | Resultado |
|---|---|---|
| `http://127.0.0.1:8080/...` | recusou | |
| `http://2130706433:8080/...` | passou | **segredo devolvido** |
| `http://[::1]:8080/...` | passou | **segredo devolvido** |
| `http://[::ffff:127.0.0.1]:8080/...` | passou | **segredo devolvido** |
| `http://evil.example:8080/...` | passou | **segredo devolvido** |

O número `2130706433` é `127.0.0.1` escrito como inteiro. E o último é um domínio comum, cujo registro DNS aponta para `127.0.0.1`. Qualquer dono de um domínio pode fazer isso. Não existe lista de nomes que resolva.

### Defesa 2: resolver o nome e conferir o IP

```java
InetAddress address = InetAddress.getByName(uri.getHost());
if (address.isLoopbackAddress()) throw new IllegalArgumentException("blocked");
return restClient.get().uri(uri).retrieve().body(String.class);
```

Melhor, e ainda com dois furos.

**Redirecionamento.** A URL do usuário aponta para um servidor legítimo, que responde `302` para `http://127.0.0.1:8080/internal/secret`. A verificação viu o primeiro endereço, e o cliente seguiu para o segundo. Segredo devolvido.

**DNS rebinding.** O nome é resolvido duas vezes: uma na verificação e outra na conexão. Um servidor DNS controlado pelo atacante dá um IP público na primeira e `127.0.0.1` na segunda. No teste, com o cache de DNS do Java desligado, segredo devolvido. Com o cache padrão (30 segundos) as duas consultas deram o mesmo IP, o que dificulta o ataque, mas um cache não é um controle de segurança. A técnica é conhecida dos navegadores: Jackson e colegas mostraram em 2007 que lá fixar o IP não bastava.

Os dois têm a mesma causa: **o que foi verificado não é o que foi usado**.

### Defesa 3: conferir na conexão

Desde o Boot 4.1, o `InetAddressFilter` é aplicado pelo próprio cliente HTTP, ao IP a que ele está prestes a se conectar:

```java
@Configuration
class OutboundHttpConfig {

    @Bean
    InetAddressFilter httpClientInetAddressFilter() {
        return InetAddressFilter.externalAddresses();
    }
}
```

Todas as URLs da tabela, o redirecionamento, o rebinding, `169.254.169.254` e `10.0.0.5`:

```
FilteredHostException: Filtered host 'evil.example'
```

Há uma resolução só, e cada redirecionamento passa pelo filtro de novo.

### Quem não está coberto

Com o bean acima, na mesma aplicação:

```
RestClient.Builder injetado:   FilteredHostException
RestClient.create():           segredo devolvido
```

O bean só vale para os clientes que o Spring Boot configura: o `RestClient.Builder` injetado e as interfaces de `@ImportHttpServices`. Um cliente criado à mão, um SDK de nuvem, uma biblioteca de PDF ou um navegador que renderiza HTML ficam de fora. Procure todos os lugares de onde a aplicação faz requisições.

### Interno e externo na mesma aplicação

O filtro global também bloqueia as suas chamadas a serviços internos: o cliente declarativo que apontava para `localhost` parou de funcionar. Aplique o filtro só ao cliente que recebe URLs de terceiros:

```java
@Component
class UntrustedUrlClient {

    private final RestClient client;

    UntrustedUrlClient() {
        HttpClientSettings settings = HttpClientSettings.defaults()
                .withInetAddressFilter(InetAddressFilter.externalAddresses())
                .withRedirects(HttpRedirects.DONT_FOLLOW)
                .withTimeouts(Duration.ofSeconds(1), Duration.ofSeconds(3));
        this.client = RestClient.builder()
                .requestFactory(ClientHttpRequestFactoryBuilder.jdk().build(settings))
                .build();
    }
}
```

Sem redirecionamentos, a menos que você precise deles, e com timeouts curtos: um endereço que nunca responde também é um ataque.

### Quando você conhece os destinos

Se os destinos possíveis são conhecidos, não aceite uma URL. Aceite um identificador, e pegue o endereço da sua configuração:

```java
URI target = partners.get(partnerId);   // o usuário escolhe quem, e não onde
```

É a melhor das defesas, porque não há o que contornar.

## Trade-offs

- **Aplicação e rede.** O filtro cobre os clientes desta aplicação. Uma regra de saída na rede (uma `NetworkPolicy` do Kubernetes, um security group, um proxy de saída) cobre tudo, inclusive a biblioteca que você esqueceu. Use as duas.
- **Com um proxy de saída, o filtro enxerga o proxy.** A documentação avisa: é o proxy que se conecta ao destino, então a regra precisa estar nele.
- **Não devolva a resposta nem o erro por inteiro.** Mesmo sem mostrar o conteúdo, a diferença entre "conexão recusada" e "timeout" permite mapear a rede interna. Responda com uma mensagem genérica, e registre o detalhe no log.
- **Proteja também os alvos.** Serviços internos devem exigir autenticação, e o serviço de metadados da nuvem tem uma versão que exige um token (IMDSv2 na AWS). O SSRF é grave quando a rede interna confia em quem está dentro.

## Documentation Links

- [Uses and Abuses of Server-Side Requests (Pellegrino, Catakoglu, Balzarotti e Rossow, RAID 2016)](https://doi.org/10.1007/978-3-319-45719-2_18) - paper
- [Protecting Browsers from DNS Rebinding Attacks (Jackson et al., ACM CCS 2007)](https://crypto.stanford.edu/dns/dns-rebinding.pdf) - paper
- [Spring Boot Reference: InetAddress Filtering and SSRF Protection](https://docs.spring.io/spring-boot/reference/io/rest-client.html) - doc
- [OWASP: SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) - doc
