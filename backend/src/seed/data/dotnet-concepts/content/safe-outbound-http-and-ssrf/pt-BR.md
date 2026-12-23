---
version: 1.0
updatedAt: 2026-12-23
title: "HTTP de Saída Seguro e SSRF"
summary: "Quando o servidor busca uma URL escolhida pelo usuário, o que importa é o IP da conexão. O que cada defesa deixa passar no .NET 11 (IPv6, DNS, redirecionamento) e um HttpClient que confere o endereço no ConnectCallback."
---
## Objective

Um webhook, uma imagem importada por URL, a prévia de um link: em todos, o servidor faz uma requisição para um endereço escolhido por um usuário. O servidor fica dentro da rede e alcança bancos, painéis administrativos e o serviço de metadados da nuvem. Fazê-lo chamar o que não deveria é **SSRF** (Server-Side Request Forgery).

Conferir o texto da URL não resolve, porque o que importa é o IP da conexão. No .NET, o lugar certo para a verificação é o `ConnectCallback` do `SocketsHttpHandler`, que roda na hora de conectar. Este concept mostra o que cada defesa deixa passar e monta um cliente seguro. As saídas vêm do .NET 11.

Teste só em sistemas seus ou que você tem autorização para testar.

## Use Cases

- **Webhooks**, em que o cliente cadastra o destino.
- **Importação por URL**: imagens, documentos, feeds.
- **Prévias de links e geração de PDF** a partir de HTML.
- **Qualquer `HttpClient`** cujo endereço venha, mesmo em parte, de dados do usuário.

## Deep Dive

### O problema

```csharp
app.MapGet("/preview", (string url, HttpClient http) => http.GetStringAsync(url));
```

Com `url=http://127.0.0.1:8080/secret`, devolveu o conteúdo de um endpoint interno. Na nuvem, o alvo clássico é `http://169.254.169.254/`, que pode entregar credenciais.

### Defesa 1: comparar o nome

Recusar `Uri.Host` igual a `localhost` ou `127.0.0.1`:

| URL | `Uri.Host` | Lista | Resultado |
|---|---|---|---|
| `http://2130706433:8080/...` | `127.0.0.1` | recusou | |
| `http://0x7f000001:8080/...` | `127.0.0.1` | recusou | |
| `http://[::1]:8080/...` | `[::1]` | passou | **segredo devolvido** |
| `http://[::ffff:127.0.0.1]:8080/...` | `[::ffff:127.0.0.1]` | passou | **segredo devolvido** |
| `http://evil.example:8080/...` | `evil.example` | passou | **segredo devolvido** |

A classe `Uri` normaliza um endereço IPv4 escrito como número, então dois truques que funcionam em outras linguagens falham aqui. O IPv6 passa, e também um domínio comum cujo registro DNS aponta para `127.0.0.1`. Qualquer dono de um domínio pode criar esse registro.

### Defesa 2: resolver e conferir antes

Chamar `Dns.GetHostAddressesAsync` e depois `GetAsync` fecha os casos anteriores e deixa dois furos:

- **Redirecionamento.** O `HttpClient` segue redirecionamentos por padrão. Um servidor público respondeu `302` para `http://127.0.0.1:8080/secret`, e o segredo foi devolvido.
- **DNS rebinding.** O nome é resolvido duas vezes, uma por você e outra pelo cliente. Um servidor DNS malicioso pode responder primeiro com um IP público e depois com um interno.

Nos dois, o que foi verificado não é o que foi usado.

### Defesa 3: conferir ao conectar

O `ConnectCallback` substitui a abertura da conexão. Você resolve o nome uma vez, confere, e conecta **naqueles** endereços:

```csharp
public static class SafeHttp
{
    private static readonly IPNetwork[] Blocked =
    [
        .. new[]
        {
            "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
            "172.16.0.0/12", "192.0.0.0/24", "192.168.0.0/16", "198.18.0.0/15",
            "224.0.0.0/4", "240.0.0.0/4",
            "::/128", "::1/128", "64:ff9b::/96", "fc00::/7", "fe80::/10", "ff00::/8",
        }.Select(n => IPNetwork.Parse(n)),
    ];

    public static bool IsPublic(IPAddress ip)
    {
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        return !Blocked.Any(n => n.Contains(ip));
    }

    public static SocketsHttpHandler CreateHandler() => new()
    {
        AllowAutoRedirect = false,
        UseProxy = false,
        ConnectTimeout = TimeSpan.FromSeconds(2),
        ConnectCallback = async (context, ct) =>
        {
            var host = context.DnsEndPoint.Host;
            var addresses = await Dns.GetHostAddressesAsync(host, ct);
            if (addresses.Length == 0 || !addresses.All(IsPublic))
                throw new HttpRequestException($"Blocked address: {host}");

            var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
            try
            {
                await socket.ConnectAsync(addresses, context.DnsEndPoint.Port, ct);
                return new NetworkStream(socket, ownsSocket: true);
            }
            catch
            {
                socket.Dispose();
                throw;
            }
        },
    };
}
```

```csharp
builder.Services.AddHttpClient("untrusted", c => c.Timeout = TimeSpan.FromSeconds(5))
    .ConfigurePrimaryHttpMessageHandler(SafeHttp.CreateHandler);
```

Todas as URLs da tabela, mais `169.254.169.254` e `10.0.0.5`, deram:

```
HttpRequestException: Blocked address: evil.example
```

Com os redirecionamentos ligados, o filtro também bloqueou o segundo passo, porque cada conexão nova passa pelo callback. O TLS continua funcionando: o callback entrega a conexão TCP, e o handler faz o handshake TLS por cima dela com o nome original.

Dois detalhes fáceis de esquecer:

- **`MapToIPv4`.** Sem ele, `::ffff:127.0.0.1` é um endereço IPv6 que não está em nenhuma das faixas IPv4.
- **`UseProxy = false`.** Com um proxy, o callback recebe o endereço do proxy, e é o proxy que se conecta ao destino. Nesse caso, a regra precisa estar no proxy.

### Quando você conhece os destinos

Se os destinos possíveis são conhecidos, não aceite uma URL. Aceite um identificador e busque o endereço na sua configuração. Não há o que contornar.

## Trade-offs

- **Um cliente separado para URLs não confiáveis.** O filtro também bloquearia os seus serviços internos. Use um cliente nomeado só para os endereços que vêm de usuários.
- **A lista de faixas é sua para manter.** O .NET não tem um método pronto para "endereço público". Compare com os registros de endereços especiais da IANA, e cubra com testes.
- **Aplicação e rede.** O callback cobre este cliente. Um SDK de nuvem ou um navegador que gera PDF abre as próprias conexões. Uma regra de saída na rede cobre tudo. Use as duas.
- **Não devolva o erro por inteiro.** A diferença entre "recusada" e "timeout" permite mapear a rede interna. Responda com uma mensagem genérica e registre o detalhe no log.
- **Limite também tamanho e tempo.** Um endereço que envia um corpo sem fim é outro ataque. Use `Timeout` e `MaxResponseContentBufferSize`.

## Documentation Links

- [Uses and Abuses of Server-Side Requests, Pellegrino et al., RAID 2016](https://doi.org/10.1007/978-3-319-45719-2_18) (paper)
- [SocketsHttpHandler.ConnectCallback, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.socketshttphandler.connectcallback) (doc)
- [IPNetwork, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.ipnetwork) (doc)
- [SSRF Prevention Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) (doc)
