---
version: 1.1
updatedAt: 2026-12-24
title: "Aspire: AppHost, ServiceDefaults e deployment"
summary: "Um comando subiu dois serviços, um encontrou o outro sem nenhum endereço configurado, e os traces apareceram em uma tela. O que é o Aspire 17, como usar, e por que o AddProject ficou obsoleto."
---
## Objective

O seu sistema tem uma API, um site e um banco. Uma pessoa nova entra no time. Quantos passos até tudo rodar no computador dela? Subir o banco, copiar a conexão, descobrir as portas, iniciar cada projeto na ordem certa...

O **Aspire** põe isso em um projeto pequeno, escrito em C#. É o maestro da orquestra: não toca, mas diz a cada um quando entrar. Rodei um comando só:

```text
depois de 11 s   http://localhost:5302/   ->   web says: hello from the API
```

O site chamou a API, e eu não escrevi o endereço da API em lugar nenhum.

## Use Cases

- Subir o sistema inteiro com um comando no computador de cada pessoa.
- Ver logs, traces e métricas de todos os serviços em uma tela, sem instalar nada.
- Gerar um arquivo de Docker Compose ou de Kubernetes a partir da mesma descrição.

## Deep Dive

Rodei tudo com o Aspire 17.0.2 no .NET 10.0.16. Em uma imagem só com o .NET 11, a aplicação não iniciou: o modelo do 17.0.2 pede o .NET 10.

### Se você tem uma versão mais antiga

Até a versão 13, você escrevia `builder.AddProject<Projects.Shop_Api>("api")`. Na 17, isso dá o aviso `CS0618`, de obsoleto, e o substituto pede o caminho do projeto: `AddDotnetProject("api", "../Shop.Api/Shop.Api.csproj")`. A migração está nas [notas do Aspire 17](https://aspire.dev/whats-new/aspire-17/).

### O AppHost: o maestro

```bash
dotnet new install Aspire.ProjectTemplates
dotnet new aspire -n Shop
```

Ele cria dois projetos, o `Shop.AppHost` e o `Shop.ServiceDefaults`. No AppHost, você descreve o sistema:

```csharp
var builder = DistributedApplication.CreateBuilder(args);

var ordersDb = builder.AddConnectionString("orders-db");

var api = builder.AddDotnetProject("api", "../Shop.Api/Shop.Api.csproj")
    .WithHttpHealthCheck("/health")
    .WithReference(ordersDb);

builder.AddDotnetProject("web", "../Shop.Web/Shop.Web.csproj")
    .WithReference(api)
    .WaitFor(api);

builder.Build().Run();
```

- `WithReference(api)`: o site precisa saber onde a API está;
- `WaitFor(api)`: só inicie o site quando a API estiver saudável;
- `AddConnectionString`: o banco já existe, e o valor vem da configuração do AppHost.

Se você tem o Docker, `builder.AddPostgres("pg").AddDatabase("orders-db")` sobe um banco para você.

### Em cada serviço

```csharp
var builder = WebApplication.CreateBuilder(args);
builder.AddServiceDefaults();
builder.Services.AddHttpClient("api", c => c.BaseAddress = new("http://api"));

var app = builder.Build();
app.MapDefaultEndpoints();
app.MapGet("/", async (IHttpClientFactory http) =>
    "web says: " + await http.CreateClient("api").GetStringAsync("/hello"));
app.Run();
```

O endereço é `http://api`: o **nome** dado no AppHost. Ao iniciar, o Aspire dá ao site uma variável de ambiente:

```text
services__api__http__0=http://localhost:5301
```

Não há mágica. Iniciei os dois sem o Aspire, pondo essa variável à mão, e funcionou igual. Sem ela, a chamada falhou: `Name or service not known (api:80)`.

### ServiceDefaults: a mesma base para todos

O `AddServiceDefaults` é um arquivo comum, dentro do seu projeto, que você pode ler e mudar. Ele liga:

- logs, métricas e traces com [OpenTelemetry](opentelemetry-logs-metrics-and-traces);
- `/health` e `/alive`. **Só em desenvolvimento**: em `Production`, recebi 404. Para o seu servidor, mapeie você mesmo;
- a busca de serviços pelo nome;
- novas tentativas em cada `HttpClient`. Cuidado com pagamentos: veja [resiliência](resilience-retries-timeouts-and-circuit-breakers).

### Rodando

```bash
dotnet run --project Shop.AppHost
```

Abre um **painel**, com o estado, os logs e os traces de todos. A visita ao site apareceu ali como um trace com 3 passos, atravessando os dois serviços.

Existe também uma ferramenta, instalada com `dotnet tool install -g Aspire.Cli`. O `aspire describe` mostra o estado, e o `aspire stop` desliga tudo.

### Quando nada inicia

Esqueci o valor da conexão. Nenhum erro apareceu, e o site nunca respondeu. O `aspire describe` contou por quê:

```text
api         Waiting
orders-db   ValueMissing
web         Waiting
```

A API esperava o valor, e o site esperava a API. Quando tudo fica parado, olhe quem é o primeiro da fila.

### Para produção

Com o pacote `Aspire.Hosting.Docker` e a linha `builder.AddDockerComposeEnvironment("compose")`, rodei `aspire publish -o out`:

```yaml
web:
  image: "${WEB_IMAGE}"
  environment:
    HTTP_PORTS: "${WEB_PORT}"
    services__api__http__0: "http://api:${API_PORT}"
```

Ele usa a mesma variável. As imagens e senhas vêm vazias em um arquivo `.env`, para você preencher. Leia o resultado antes de usar: é um ponto de partida.

## Trade-offs

- **Para um projeto só, é demais.** Começa a valer com dois serviços, ou com um serviço mais um banco e um cache.
- **Muda rápido.** Da 13 para a 17, o método principal mudou. Reserve tempo para atualizar.
- **Não é obrigatório em produção.** Você pode usá-lo só no computador do time, e continuar com o seu deploy.

## Documentation Links

- [What is Aspire?, aspire.dev](https://aspire.dev/get-started/what-is-aspire/) (doc)
- [Service defaults, aspire.dev](https://aspire.dev/fundamentals/service-defaults/) (doc)
- [Telemetry, aspire.dev](https://aspire.dev/fundamentals/telemetry/) (doc)
- [Explore the Aspire dashboard, aspire.dev](https://aspire.dev/dashboard/explore/) (doc)
- [Deploy with Aspire, aspire.dev](https://aspire.dev/deployment/deploy-with-aspire/) (doc)
- [What's new in Aspire 13.4, Microsoft Aspire blog](https://devblogs.microsoft.com/aspire/whats-new-aspire-13-4/) (doc)
