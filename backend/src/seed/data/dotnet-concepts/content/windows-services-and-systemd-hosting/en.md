---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You ran `dotnet run` on the server and closed the terminal. The application closed too. You need somebody to take care of it: to start it with the machine, to restart it when it falls, and to keep its logs.

On Linux, it is **systemd**. On Windows, they are the **Windows Services**. .NET knows how to talk to both.

But they only restart it if the program says that it **failed**. I made a background task break, and looked at the exit code (0 means "all right"):

| Version | Exit code | Is it restarted? |
|---|---|---|
| .NET 10 | **0** | **no** |
| .NET 11 | 134 | yes |

On .NET 10, the program broke and said goodbye politely.

## Use Cases

- A virtual machine or a server in the company, without Kubernetes.
- A small computer in a shop or in a factory.
- An internal tool on a Windows server.

## Deep Dive

The exit codes and the closing I measured on .NET 10.0.16 and 11.0.1. The measurements with systemd are from .NET 10, on Debian. For .NET 11, the "yes" of the table comes from the rule of systemd: `on-failure` restarts whoever ends with an error or is interrupted. The Windows part comes from the documentation: I did not run it.

### In the code

```bash
dotnet add package Microsoft.Extensions.Hosting.Systemd
dotnet add package Microsoft.Extensions.Hosting.WindowsServices
```

```csharp
builder.Services.AddSystemd();
builder.Services.AddWindowsService(o => o.ServiceName = "Shop");
builder.Services.Configure<HostOptions>(o => o.ShutdownTimeout = TimeSpan.FromSeconds(45));
```

The first two lines do nothing when you run it by the terminal. The same program works in the three places.

### On Linux

Create the file `/etc/systemd/system/shop.service`:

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

The last one shows the logs.

### Three lines that deceive

**`WorkingDirectory`.** Without it, the program starts in the folder `/`, and does not find `appsettings.json`. It gives no error: it seems that your configuration disappeared.

**`Type=notify`.** systemd waits for .NET to say "I am ready". It needs `AddSystemd` in the code. Without it, systemd waits, gives up and **kills** an application that was fine.

**`User`.** Without it, the application runs as administrator of the machine. Create a user only for it.

### Failing out loud

To be restarted on .NET 10 too:

```csharp
protected override async Task ExecuteAsync(CancellationToken stoppingToken)
{
    try
    {
        await ProcessQueueAsync(stoppingToken);
    }
    catch (Exception) when (!stoppingToken.IsCancellationRequested)
    {
        Environment.ExitCode = 1;    // tells the system that it failed
        throw;
    }
}
```

I tested it: the exit code became 1.

### Closing without cutting the work

When stopping, the system sends a warning, and waits. There are two clocks:

| Clock | Where | Default |
|---|---|---|
| .NET waits for your tasks | `ShutdownTimeout` | 30 s |
| systemd waits for .NET | `TimeoutStopSec` | 90 s |

I had a task that needed 4 more seconds to finish:

| `ShutdownTimeout` | Did the work finish? | Exit code |
|---|---|---|
| 10 s | yes | 0 |
| 2 s | **no, it was cut** | **0** |

Look at the second line: work lost, and no warning. Leave the clocks in this order: your longest task, less than `ShutdownTimeout`, less than `TimeoutStopSec`.

### Only the errors

With `AddSystemd`, each line of the log carries its level, and you can ask:

```bash
journalctl -u shop -p err
```

Without it, this command showed **nothing**, even with errors in the log.

### On Windows

```powershell
sc.exe create "Shop" binpath= "C:\Shop\Shop.exe" start= auto
sc.exe failure "Shop" reset= 86400 actions= restart/5000
```

The space after `binpath=` is mandatory. The logs go to the Event Viewer, and by default only from `Warning` on.

## Trade-offs

- **The server is yours**: updates, disk, certificates. In a [container platform](containerizing-dotnet-sdk-publish-dockerfile-chiseled), a part of this is not.
- **One machine is one point of failure.** If it stops, the service stops.
- **Do not expose Kestrel directly on port 80.** A normal user does not have permission, and an nginx in front solves it, together with HTTPS.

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
