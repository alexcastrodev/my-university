---
version: 1.1
updatedAt: 2026-12-24
title: "Windows Services e Hospedagem com systemd"
summary: "A tarefa quebrou, o programa fechou dizendo que estava tudo bem, e o Linux não o iniciou de novo. Como deixar uma aplicação .NET rodando por meses em um servidor, sem um terminal aberto."
---
## Objective

Você rodou `dotnet run` no servidor e fechou o terminal. A aplicação fechou junto. Você precisa de alguém para cuidar dela: iniciá-la com a máquina, reiniciá-la quando cai, e guardar os logs.

No Linux, é o **systemd**. No Windows, são os **Serviços do Windows**. O .NET sabe conversar com os dois.

Mas eles só reiniciam se o programa diz que **falhou**. Fiz uma tarefa de segundo plano quebrar, e olhei o código de saída (0 significa "tudo certo"):

| Versão | Código de saída | É reiniciado? |
|---|---|---|
| .NET 10 | **0** | **não** |
| .NET 11 | 134 | sim |

No .NET 10, o programa quebrou e se despediu com educação.

## Use Cases

- Uma máquina virtual ou um servidor na empresa, sem Kubernetes.
- Um computador pequeno em uma loja ou em uma fábrica.
- Uma ferramenta interna em um servidor Windows.

## Deep Dive

Os códigos de saída e o fechamento eu medi no .NET 10.0.16 e no 11.0.1. As medições com o systemd são do .NET 10, no Debian. No .NET 11, o "sim" da tabela vem da regra do systemd: o `on-failure` reinicia quem termina com erro ou é interrompido. A parte do Windows vem da documentação: não a rodei.

### No código

```bash
dotnet add package Microsoft.Extensions.Hosting.Systemd
dotnet add package Microsoft.Extensions.Hosting.WindowsServices
```

```csharp
builder.Services.AddSystemd();
builder.Services.AddWindowsService(o => o.ServiceName = "Shop");
builder.Services.Configure<HostOptions>(o => o.ShutdownTimeout = TimeSpan.FromSeconds(45));
```

As duas primeiras linhas não fazem nada quando você roda pelo terminal. O mesmo programa serve nos três lugares.

### No Linux

Crie o arquivo `/etc/systemd/system/shop.service`:

```ini
[Unit]
Description=Shop API
After=network.target

[Service]
Type=notify
User=shop
WorkingDirectory=/opt/shop
ExecStart=/opt/shop/Shop
Environment=ASPNETCORE_URLS=http://127.0.0.1:8080
Restart=on-failure
RestartSec=2
TimeoutStopSec=60

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now shop
journalctl -u shop -f
```

A última mostra os logs.

### Três linhas que enganam

**`WorkingDirectory`.** Sem ela, o programa inicia na pasta `/`, e não acha o `appsettings.json`. Não dá erro: parece que a sua configuração sumiu.

**`Type=notify`.** O systemd espera o .NET dizer "estou pronto". Ele precisa do `AddSystemd` no código. Sem isso, o systemd espera, desiste e **mata** uma aplicação que estava bem.

**`User`.** Sem ela, a aplicação roda como administradora da máquina. Crie um usuário só para ela.

### Falhando em voz alta

Para ser reiniciado também no .NET 10:

```csharp
protected override async Task ExecuteAsync(CancellationToken stoppingToken)
{
    try
    {
        await ProcessQueueAsync(stoppingToken);
    }
    catch (Exception) when (!stoppingToken.IsCancellationRequested)
    {
        Environment.ExitCode = 1;    // conta ao sistema que falhou
        throw;
    }
}
```

Testei: o código de saída virou 1.

### Fechando sem cortar o trabalho

Ao parar, o sistema manda um aviso, e espera. São dois relógios:

| Relógio | Onde | Padrão |
|---|---|---|
| O .NET espera as suas tarefas | `ShutdownTimeout` | 30 s |
| O systemd espera o .NET | `TimeoutStopSec` | 90 s |

Eu tinha uma tarefa que precisava de mais 4 segundos para terminar:

| `ShutdownTimeout` | O trabalho terminou? | Código de saída |
|---|---|---|
| 10 s | sim | 0 |
| 2 s | **não, foi cortado** | **0** |

Veja a segunda linha: trabalho perdido, e nenhum aviso. Deixe os relógios nesta ordem: a sua tarefa mais longa, menor que o `ShutdownTimeout`, menor que o `TimeoutStopSec`.

### Só os erros

Com o `AddSystemd`, cada linha do log leva o seu nível, e você pode pedir:

```bash
journalctl -u shop -p err
```

Sem ele, esse comando não mostrou **nada**, mesmo com erros no log.

### No Windows

```powershell
sc.exe create "Shop" binpath= "C:\Shop\Shop.exe" start= auto
sc.exe failure "Shop" reset= 86400 actions= restart/5000
```

O espaço depois de `binpath=` é obrigatório. Os logs vão para o Visualizador de Eventos, e por padrão só a partir de `Warning`.

## Trade-offs

- **O servidor é seu**: atualizações, disco, certificados. Em uma [plataforma de contêineres](containerizing-dotnet-sdk-publish-dockerfile-chiseled), uma parte disso não é.
- **Uma máquina é um ponto único de falha.** Se ela para, o serviço para.
- **Não exponha o Kestrel direto na porta 80.** Um usuário normal não tem permissão, e um nginx na frente resolve, junto com o HTTPS.

## Documentation Links

- [Create a Windows Service using BackgroundService, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/windows-service) (doc)
- [Host ASP.NET Core in a Windows Service, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/windows-service) (doc)
- [Host ASP.NET Core on Linux with Nginx (systemd unit), Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/linux-nginx) (doc)
- [SystemdHostBuilderExtensions, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.extensions.hosting.systemdhostbuilderextensions) (doc)
- [WindowsServiceLifetimeHostBuilderExtensions, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.extensions.hosting.windowsservicelifetimehostbuilderextensions) (doc)
- [systemd.service, freedesktop.org](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html) (doc)
- [sd_notify, freedesktop.org](https://www.freedesktop.org/software/systemd/man/latest/sd_notify.html) (doc)
- [systemd.exec (sandboxing options), freedesktop.org](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html) (doc)
- [systemd-analyze security, freedesktop.org](https://www.freedesktop.org/software/systemd/man/latest/systemd-analyze.html) (doc)
- [sc create, Microsoft Learn](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/sc-create) (doc)
- [New-Service, Microsoft Learn](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/new-service) (doc)
- [Service user accounts, Microsoft Learn](https://learn.microsoft.com/en-us/windows/win32/services/service-user-accounts) (doc)
- [.NET Generic Host (ShutdownTimeout), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/generic-host) (doc)
